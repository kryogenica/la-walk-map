"""Decide whether the public may walk into a green space.

Verdicts: public, private, restricted (ticket, permit or closed), unconfirmed (no record either way).
Evidence, strongest first: park_reviews.csv (looked up by hand), OpenStreetMap access tags, the state's parks inventory (CPAD),
the operator, a city or county web page, who owns the land. Anything on a campus or without a record stays unconfirmed.
"""
import csv, os, re
import numpy as np, pyarrow.parquet as pq, shapely
from collections import defaultdict
from graph import to_xy
from fetch import BBOX

PRIVATE_NAME = re.compile(r"\bprivate\b|\bhoa\b|home ?owners|employees|rv park|apartment|condo|residents", re.I)
GOVERNMENT = re.compile(r"city of|county|department of|parks and rec|recreation and park|laparks|la parks|state park|national park|conservancy|conservation authority|"
                        r"restoration trust|park district|public works|water and power|flood control", re.I)
OFFICIAL_SITE = re.compile(r"laparks\.org|parks\.la|\.gov(/|$)|lacounty|lamountains|smgov|culvercity\.org|weho\.org|beverlyhills\.org|nps\.gov|burbankca|glendale\.ca|"
                           r"cityof|ci\.[a-z-]+\.ca\.us|redondo\.org|elsegundo\.org|lakewoodcity|recreationparks\.net|rsrpd", re.I)
RESERVE = re.compile(r"preserve|wetland|reservoir|stable|league|golf|bowling|youth|equestrian|field|watershed|basin", re.I)
PARK_UNIT = re.compile(r"park\b|recreation area|gardens?\b|playground|plaza|square", re.I)
OTHER_UNIT = re.compile(r"unnamed|parkland|bike|trail|beach|school|harbor view memorial|lunada plaza|community garden", re.I)
COMMON = {"park", "the", "of", "and", "at", "recreation", "center", "los", "angeles", "garden", "gardens", "open", "space", "city", "county", "unnamed", "site"}
words = lambda s: set(re.findall(r"[a-z0-9]+", (s or "").lower().replace("street", "st"))) - COMMON
same = lambda a, b: bool(words(a)) and (words(a) <= words(b) or words(b) and words(b) <= words(a) or len(words(a) & words(b)) >= 2)

def load(path, cols):
    t = pq.read_table(path, columns=cols + ["geom"]).to_pydict(); g = shapely.from_wkb(t.pop("geom"))
    i = np.flatnonzero(shapely.intersects(g, shapely.box(*BBOX)))
    return {c: [t[c][j] for j in i] for c in cols}, shapely.transform(shapely.make_valid(g[i]), to_xy)

class Access:
    def __init__(self, raw, homes, campuses, sites):
        """homes, campuses: polygons; sites: (name, website, point) listings"""
        self.c, self.cg = load(f"{raw}/cpad.parquet", ["ACCESS_TYP", "UNIT_NAME", "AGNCY_NAME", "AGNCY_LEV", "SPEC_USE"])
        self.o, self.og = load(f"{raw}/own.parquet", ["Own_Level", "Own_Agency"])
        self.ct, self.ot = shapely.STRtree(self.cg), shapely.STRtree(self.og)
        self.homes, self.ht, self.campuses, self.kt = homes, shapely.STRtree(homes), campuses, shapely.STRtree(campuses)
        self.sites = [s for s in sites if OFFICIAL_SITE.search(s[1] or "")]; self.st = shapely.STRtree([s[2] for s in self.sites])
        self.reviewed = defaultdict(list)
        for r in csv.DictReader(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "park_reviews.csv"))):
            self.reviewed[r["name"].lower()].append((shapely.Point(to_xy(np.array([[float(r["lon"]), float(r["lat"])]]))[0]), r["verdict"], r["reason"]))

    def share(self, g, tree, geoms, keep=lambda i: True):
        k = [i for i in tree.query(g, predicate="intersects") if keep(i)]
        if not k: return 0, None
        each = shapely.area(shapely.intersection(geoms[k], g))
        return shapely.area(shapely.intersection(shapely.unary_union(geoms[k]), g)) / g.area, k[int(each.argmax())]

    def judge(self, name, tags, g):
        c, a, op = self.c, tags.get("access"), " ".join(tags.get(k, "") for k in ("operator", "owner")).strip()
        for p, verdict, reason in self.reviewed.get(name.lower(), []):
            if g.distance(p) < (100 if name else 1): return verdict, reason
        if a in ("private", "residents") or tags.get("operator:type") == "private" and a != "yes": return "private", "mapped as private"
        if PRIVATE_NAME.search(name): return "private", "private by name"
        if a == "no": return "restricted", "closed to the public"
        if a in ("customers", "permit") or tags.get("fee") == "yes": return "restricted", "needs a ticket or permit"
        free, f = self.share(g, self.ct, self.cg, lambda i: c["ACCESS_TYP"][i] == "Open Access" and c["SPEC_USE"][i] not in ("Golf Course", "Cemetery"))
        shut, k = self.share(g, self.ct, self.cg, lambda i: c["ACCESS_TYP"][i] in ("No Public Access", "Restricted Access") and c["SPEC_USE"][i] != "Golf Course")
        if free >= .35 and free >= shut: return "public", "open access, " + c["AGNCY_NAME"][f]
        if shut >= .35:
            hours = c["AGNCY_LEV"][k] in ("City", "County", "State") and c["SPEC_USE"][k] in (None, "Community Center") or c["SPEC_USE"][k] == "School JUA"
            if c["ACCESS_TYP"][k] == "Restricted Access" and hours and re.search("park|recreation center", name, re.I) and not RESERVE.search(name):   # city parks, some shared with a school
                return "public", "public with limited hours, " + c["AGNCY_NAME"][k]
            return "restricted", {"HOA": "homeowners only", "School JUA": "school grounds, limited hours"}.get(c["SPEC_USE"][k], c["ACCESS_TYP"][k].lower() + ", " + c["AGNCY_NAME"][k])
        if a in ("yes", "permissive", "public"): return "public", "mapped as open to the public"
        if tags.get("operator:type") in ("government", "public") or GOVERNMENT.search(op): return "public", "run by " + (op or "government")
        near = [i for i in self.ct.query(g, predicate="dwithin", distance=150) if same(name, c["UNIT_NAME"][i])]
        if near: return ("public", "open access, " + c["AGNCY_NAME"][near[0]]) if c["ACCESS_TYP"][near[0]] == "Open Access" else ("restricted", c["ACCESS_TYP"][near[0]].lower() + ", " + c["AGNCY_NAME"][near[0]])
        web = [i for i in self.st.query(g, predicate="dwithin", distance=60) if same(name, self.sites[i][0])]
        if web: return "public", "listed by its city or county"
        if self.share(g, self.kt, self.campuses)[0] >= .5: return "unconfirmed", "on a school or college campus"
        own, k = self.share(g, self.ot, self.og, lambda i: self.o["Own_Level"][i] != "Non Profit")
        if own >= .5: return "public", "on public land, " + self.o["Own_Agency"][k]
        if self.share(g, self.ht, self.homes)[0] >= .5: return "private", "inside a housing complex"
        return "unconfirmed", "no public record"

    def absent(self, mapped):
        """Open city, county and state parks the map data lacks: (name, polygon), pieces of a park merged."""
        c, by, out = self.c, defaultdict(list), []
        for i, n in enumerate(c["UNIT_NAME"]):
            if c["ACCESS_TYP"][i] == "Open Access" and not c["SPEC_USE"][i] and c["AGNCY_LEV"][i] in ("City", "County", "State") and PARK_UNIT.search(n or "") and not OTHER_UNIT.search(n):
                by[n, c["AGNCY_NAME"][i]].append(i)
        have = shapely.STRtree(mapped)
        for (n, _), k in by.items():
            g = shapely.make_valid(shapely.unary_union(self.cg[k]))
            if g.area > 800 and self.share(g, have, mapped)[0] < .15: out.append((n, g))
        return out

    def open_share(self, g): return self.share(g, self.ct, self.cg, lambda i: self.c["ACCESS_TYP"][i] == "Open Access")[0]

    def unit(self, g):
        """The state inventory's name for the open park under an unnamed polygon."""
        free, i = self.share(g, self.ct, self.cg, lambda i: self.c["ACCESS_TYP"][i] == "Open Access")
        return self.c["UNIT_NAME"][i] if free >= .35 and not re.search("unnamed", self.c["UNIT_NAME"][i], re.I) else ""
