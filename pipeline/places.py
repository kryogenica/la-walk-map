"""Build the starter datasets, the searchable place directory and the map shapes.   python3 places.py RAW_DIR OUT_DIR

Writes sets/<id>.csv (name,lat,lon,count), directory.csv, shapes.json and hoods.bin. Run graph.py first.
"""
import csv, json, os, re, sys, time
from collections import Counter, defaultdict
import duckdb, numpy as np, shapely
import gyms
from scipy.spatial import cKDTree
from access import Access
from graph import W, S, E, N, MX, MY, UNIT, to_xy, quant

BUS_DAY, BUS_DOW = "20270113", "wednesday"           # an ordinary weekday in the current timetable
CHAINS = r"""ralphs|vons|pavilions|albertsons|trader joe|whole foods|sprouts|gelson|erewhon|aldi|food 4 less|smart & final|smart and final|
stater bros|superior grocers|northgate|vallarta|el super|numero uno|h mart|99 ranch|zion market|hannam chain|galleria market|mitsuwa|
tokyo central|nijiya|jons|super a foods|bristol farms|lazy acres|seafood city|island pacific|lassens|co-opportunity|co opportunity|
grocery outlet|big saver|cardenas|food bowl|gigante|amazon fresh|super king|target grocery""".replace("\n", "")
GROCERY = {"grocery_store", "organic_grocery_store", "specialty_foods_store", "health_food_store", "supermarket", "asian_grocery_store",
           "korean_grocery_store", "japanese_grocery_store", "mexican_grocery_store", "international_grocery_store", "farmers_market", "food_and_beverage_store"}
STREET = {"restaurant", "casual_eatery", "coffee_shop", "cafe", "bar", "fast_food_restaurant", "smoothie_juice_bar", "non_alcoholic_beverage_venue",
          "fashion_and_apparel_store", "food_and_beverage_store", "books_music_and_video_store", "flowers_and_gifts_store", "specialty_store",
          "personal_care_and_beauty_store", "pharmacy_and_drug_store", "arts_crafts_and_hobby_store", "toys_and_games_store", "second_hand_store",
          "convenience_store", "art_gallery", "movie_theater", "department_store", "lounge", "animal_and_pet_store", "discount_store"}
GROUPS = {**{k: "Shop" for k in STREET}, "sporting_goods_store": "Shop", "electronics_store": "Shop", "warehouse_club_store": "Shop",
          "restaurant": "Restaurant", "casual_eatery": "Restaurant", "fast_food_restaurant": "Restaurant", "coffee_shop": "Coffee", "cafe": "Coffee",
          "smoothie_juice_bar": "Coffee", "bar": "Bar", "lounge": "Bar", "pharmacy_and_drug_store": "Pharmacy",
          "gym": "Fitness", "fitness_studio": "Fitness", "sport_or_fitness_facility": "Fitness", "swimming_pool": "Fitness", "sport_or_recreation_club": "Fitness",
          "park": "Outdoors", "beach": "Outdoors", "library": "Culture", "museum": "Culture", "theatre_venue": "Culture", "music_venue": "Culture",
          "performing_arts_venue": "Culture", "movie_theater": "Culture", "art_gallery": "Culture", "elementary_school": "School", "preschool": "School", "high_school": "School",
          "food_and_beverage_store": "Grocery"}

xy = lambda lon, lat: ((lon - W) * MX, (lat - S) * MY)
ll = lambda x, y: (round(S + y / MY, 6), round(W + x / MX, 6))
norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())

def dedupe(rows, metres, key=lambda r: norm(r[0])):
    """Merge listings of the same thing that sit within `metres`; rows are (name, lat, lon, ...), best first."""
    seen, out = defaultdict(list), []
    for r in rows:
        x, y = xy(r[2], r[1])
        if any(np.hypot(x - a, y - b) < metres for a, b in seen[key(r)]): continue
        seen[key(r)].append((x, y)); out.append(r)
    return out

NOT_PARK = re.compile(r"marine|wildlife refuge|field lab|buffer|unfenced|mitigation|country club|golf|school|private|hoa\b|national monument|national recreation area", re.I)
size = lambda a: f"{a * 2.471:,.0f} acres" if a * 2.471 >= 1.5 else "1 acre" if a * 2.471 >= .75 else "pocket park"

def find_parks(db, raw, out, LU, LG, ha, proj, nodes, access, school):
    """Any public green block you can walk into: parks of every size, recreation grounds, village greens, dog parks, named gardens
    and nature reserves, plus unnamed parks of an acre or more. Left out: golf courses, cemeteries, school fields, plain grass, and park-agency boundaries with homes inside.

    Only the ones the public may enter get entrances; the others are returned in `shut` so the map can say so.
    A park is reached where a street or path actually crosses its edge; only when none is mapped, from the pavement beside it."""
    meta = json.load(open(f"{out}/graph.json")); buf = open(f"{out}/graph.bin", "rb").read()
    sec = lambda k: np.frombuffer(buf, meta["sections"][k][0], meta["sections"][k][2], meta["sections"][k][1])
    cnt = sec("ecount").astype(np.int64); m = len(cnt); st = np.r_[0, np.cumsum(cnt)]
    geom, nd = sec("geom").reshape(-1, 2) * UNIT, sec("nodes").reshape(-1, 2) * UNIT
    order = np.argsort(np.concatenate([np.arange(m) * 3, np.repeat(np.arange(m), cnt) * 3 + 1, np.arange(m) * 3 + 2]), kind="stable")
    lines = shapely.linestrings(np.concatenate([nd[sec("eu")], geom, nd[sec("ev")]])[order], indices=np.repeat(np.arange(m), cnt + 2))
    tree = shapely.STRtree(lines); cls, L = sec("ecls"), sec("elen") / 10
    sch = shapely.STRtree(school)
    pl = db.sql(f"""select names.primary, geometry from '{raw}/place.parquet' where basic_category='park' and confidence >= .7 and coalesce(operating_status,'open')='open'
        and regexp_matches(names.primary, '(?i)park|garden|green|playground|plaza|recreation|field') order by confidence desc, id""").fetchall()
    lname = [r[0] for r in pl]; lt = shapely.STRtree(proj([r[1] for r in pl]))
    green, ent, shut, why = [], [], [], Counter(); bare = 0
    for r, g, a in zip(LU, LG, ha):
        n, sub, c = r[0].strip(), r[1], r[2]
        if shapely.get_dimensions(g) != 2 or NOT_PARK.search(n): continue
        listed = lt.query(g, predicate="dwithin", distance=30) if not n and c in ("park", "dog_park") and a > .02 else []
        if c in ("garden", "nature_reserve", "state_park"): good = bool(n) and a > .1
        elif c in ("park", "dog_park"): good = a > .02 if n or len(listed) else a > .4
        elif c in ("recreation_ground", "village_green"): good = bool(n) and a > .02   # unnamed ones are mostly private courtyards
        else: good = False
        if not good or (not n and len(sch.query(g.representative_point(), predicate="within"))): continue
        shapely.prepare(g); hit = tree.query(g, predicate="intersects")
        homes = hit[cls[hit] == 4]
        if a > 20 and L[homes][shapely.contains(g, lines[homes])].sum() > 12 * a and access.open_share(g) < .8: continue        # a boundary drawn round a neighbourhood
        verdict, reason = access.judge(n, dict(r[4] or {}), g); why[verdict, reason.split(",")[0].split(" by ")[0]] += 1
        if verdict != "public":
            if a > .1: shut.append((n, a, g, verdict))
            continue
        if not n: n = access.unit(g) or (lname[listed[0]] if len(listed) else "")       # only a public park may take its name from a listing
        n = n or ("Unnamed dog park" if c == "dog_park" else "Unnamed park"); green.append((n, a, g))
        rim = g.boundary; shapely.prepare(rim); cross = hit[shapely.intersects(lines[hit], rim)]
        cross = cross[shapely.length(shapely.intersection(lines[cross], g)) > min(12, a * 60 + 3)]
        q = shapely.get_coordinates(shapely.intersection(lines[cross], rim)); gap = 60
        if not len(q):
            bare += 1; gap = 120; q = nodes[tree_near(nodes, g, 25)]
            if not len(q):                                 # long blocks: nearest point on the closest street
                k = tree.query_nearest(g, max_distance=40)
                q = shapely.get_coordinates(shapely.shortest_line(lines[k], g))[::2]
        taken = []
        for p in q:
            if all(np.hypot(*(p - t)) > gap for t in taken): taken.append(p)
        if taken: ent.append((n, a, taken))
    print("parks", len(green), "| reachable", len(ent), "| no mapped way in, so measured from the pavement", bare)
    for (v, w), k in why.most_common(): print(f"  {v:12s}{k:5d}  {w}")
    return green, ent, shut

def tree_near(nodes, g, d):
    x0, y0, x1, y1 = g.bounds; i = np.flatnonzero((nodes[:, 0] > x0 - d) & (nodes[:, 0] < x1 + d) & (nodes[:, 1] > y0 - d) & (nodes[:, 1] < y1 + d))
    return i[shapely.dwithin(shapely.points(nodes[i]), g, d)]

def main(raw, out):
    os.makedirs(f"{out}/sets", exist_ok=True)
    t0 = time.time(); db = duckdb.connect()
    def save(name, rows):
        rows = [r for r in rows if W < r[2] < E and S < r[1] < N]
        with open(f"{out}/sets/{name}.csv", "w", newline="") as f:
            w = csv.writer(f); w.writerow(["name", "lat", "lon", "count"])
            for r in rows: w.writerow([r[0], f"{r[1]:.5f}", f"{r[2]:.5f}", r[3] if len(r) > 3 else 1])
        print(f"{name:12s}{len(rows):6d}", flush=True)

    P = db.sql(f"""select names.primary, geometry, basic_category, taxonomy."primary", coalesce(brand.names.primary,''), confidence,
        coalesce(addresses[1].freeform,''), coalesce(addresses[1].locality,'') from '{raw}/place.parquet'
        where names.primary is not null and confidence >= .6 and coalesce(operating_status,'open')='open' order by confidence desc, id""").fetchall()
    g = shapely.get_coordinates(shapely.from_wkb([bytes(r[1]) for r in P]))
    P = [dict(n=r[0].strip(), lat=g[i, 1], lon=g[i, 0], bc=r[2], tax=r[3], brand=r[4], conf=r[5], addr=r[6], city=r[7]) for i, r in enumerate(P)]
    tri = lambda ps: [(p["n"], p["lat"], p["lon"]) for p in ps]

    chain = re.compile(rf"^({CHAINS})\b", re.I)
    bad = re.compile(r"pharmacy|fuel|floral|bakery|deli\b|liquor|atm|starbucks|distribution|corporate|catering", re.I)
    mk = [(m.group(1).lower(), p) for p in P if p["tax"] in GROCERY and not bad.search(p["n"])
          and (m := chain.match(p["n"]) or chain.match(p["brand"]))]
    save("supermarkets", [r[:3] for r in dedupe([(p["n"], p["lat"], p["lon"], c) for c, p in mk], 220, key=lambda r: r[3])])
    save("coffee", dedupe(tri(p for p in P if p["bc"] == "coffee_shop" and p["conf"] >= .75), 120))
    # listings named after the branch ("DOWNEY-FIRESTONE") come from the chain itself; other names under the brand are mistakes
    la = [p for p in P if p["bc"] == "gym" and p["conf"] >= .7 and re.match(r"\d", p["addr"])
          and (re.match("la fitness", p["n"], re.I) or p["brand"] == "LA Fitness" and p["n"].isupper())]
    one = {}
    for p in la: one.setdefault(" ".join(norm(w) for w in p["addr"].split(",")[0].split()[:2]), p)
    la = dedupe([("LA Fitness, " + re.sub(r"(\d)Th\b", r"\1th", p["addr"].split(",")[0].title()), p["lat"], p["lon"]) for p in one.values()], 300, key=lambda r: "")
    gyms.save(gyms.gyms(raw, [r for r in la if W < r[2] < E and S < r[1] < N]), out)

    st = [r for r in dedupe([(p["n"], p["lat"], p["lon"]) for p in P if p["bc"] in STREET and p["conf"] >= .7], 80)]
    grid = defaultdict(list)
    for r in st: x, y = xy(r[2], r[1]); grid[int(x // 60), int(y // 60)].append(r)
    save("shops", [(v[0][0], float(np.mean([r[1] for r in v])), float(np.mean([r[2] for r in v])), len(v)) for v in grid.values()])

    # --- transit ---
    stops = db.sql(f"select * from read_csv('{raw}/rail/stops.txt', all_varchar=true)").fetchall()
    ent = [r for r in stops if r[7] == "2"]; has = {r[8] for r in ent}
    clean = lambda s: re.sub(r"\s+", " ", s.replace(" Station", "")).strip()
    save("rail", [(clean(r[2]), float(r[4]), float(r[5])) for r in ent + [r for r in stops if r[7] == "1" and r[0] not in has]])
    bus = db.sql(f"""with svc as (select service_id from read_csv('{raw}/bus/calendar.txt', all_varchar=true) where {BUS_DOW}='1' and start_date<='{BUS_DAY}' and end_date>='{BUS_DAY}'
          and service_id not in (select service_id from read_csv('{raw}/bus/calendar_dates.txt', all_varchar=true) where date='{BUS_DAY}' and exception_type='2')
          union select service_id from read_csv('{raw}/bus/calendar_dates.txt', all_varchar=true) where date='{BUS_DAY}' and exception_type='1'),
        tr as (select trip_id from read_csv('{raw}/bus/trips.txt', all_varchar=true) where service_id in (from svc)),
        n as (select stop_id, count(*) n, string_agg(distinct route_code, '/') lines from read_csv('{raw}/bus/stop_times.txt', all_varchar=true)
              where trip_id in (from tr) and departure_time >= '07:00:00' and departure_time < '19:00:00' group by 1)
        select stop_name, trim(stop_lat)::double, trim(stop_lon)::double, n, lines from n join read_csv('{raw}/bus/stops.txt', all_varchar=true) using (stop_id) order by n desc, stop_id""").fetchall()
    print("bus stops with service", len(bus))
    save("bus", [(f"{r[0]} (line {'/'.join(sorted(r[4].split('/'))[:3])})", r[1], r[2]) for r in bus if r[3] >= 48])

    # --- parks and trailheads, from polygons + the walking graph ---
    G = np.load(f"{raw}/graph_nodes.npz"); nodes = G["xy"]; tree = cKDTree(nodes)
    LU = db.sql(f"select coalesce(names.primary,''), subtype, class, geometry, source_tags from '{raw}/land_use.parquet' where class in ('park','nature_reserve','recreation_ground','village_green','dog_park','golf_course','cemetery','garden') or subtype='protected'").fetchall()
    proj = lambda gs: shapely.transform(shapely.make_valid(shapely.from_wkb([bytes(b) for b in gs])), to_xy)
    LG = proj([r[3] for r in LU]); ha = shapely.area(LG) / 1e4
    street = np.zeros(len(nodes), bool); trail = np.zeros(len(nodes), bool)
    for k in ("eu", "ev"):
        street[G[k][np.isin(G["ecls"], [1, 2, 3, 4, 8])]] = True; trail[G[k][G["ecls"] == 7]] = True
    pts = shapely.points(nodes)
    area = lambda w: proj([r[0] for r in db.sql(f"select geometry from '{raw}/land_use.parquet' where {w}").fetchall()])
    school = area("subtype='education'"); homes = area("class='residential' and source_tags['residential'] in ('apartments','gated','condominium','trailer_park')")
    web = db.sql(f"select names.primary, websites[1], geometry from '{raw}/place.parquet' where basic_category in ('park','sport_or_fitness_facility') and websites is not null and names.primary is not null").fetchall()
    access = Access(raw, homes, school, [(r[0], r[1], p) for r, p in zip(web, proj([r[2] for r in web]))])
    extra = access.absent(LG[[r[2] not in ("golf_course", "cemetery") and (r[1] != "protected" or r[2] in ("park", "nature_reserve")) for r in LU]])
    print("added from the state inventory", len(extra))
    LU += [(n, "park", "park", None, {}) for n, _ in extra]; LG = np.r_[LG, [g for _, g in extra]]; ha = shapely.area(LG) / 1e4
    green, entrances, shut = find_parks(db, raw, out, LU, LG, ha, proj, nodes, access, school)
    parks = [(f"{n} ({size(a)})", *ll(*q)) for n, a, qs in entrances for q in qs]
    save("parks", parks)
    big = [i for i in range(len(LU)) if LU[i][2] in ("park", "nature_reserve") or LU[i][1] == "protected"]
    skip = re.compile(r"beach|marine|wildlife|field lab|athletic|wetland|unfenced|mitigation|buffer", re.I)
    big = [i for i in big if ha[i] > 35 and not skip.search(LU[i][0])]
    barred = [i for i in big if LU[i][0] and access.judge(LU[i][0], dict(LU[i][4] or {}), LG[i])[0] in ("private", "restricted")]
    print("no trailheads into", [LU[i][0] for i in barred]); big = [i for i in big if i not in set(barred)]; bar = shapely.unary_union(LG[barred])
    heads = np.flatnonzero(street & trail); found = []
    bt = shapely.STRtree(LG[big])
    pi, gi = bt.query(pts[heads], predicate="dwithin", distance=120)
    byhead = defaultdict(list)
    for a, b in zip(pi, gi): byhead[a].append(big[b])
    # keep only trailheads whose trail network goes somewhere: 1.5 km+ of path within 1.2 km
    m = G["ecls"] == 7; mid = (nodes[G["eu"][m]] + nodes[G["ev"][m]]) / 2; tl = G["elen"][m] / 10; tt = cKDTree(mid)
    for a, gs in byhead.items():
        p = nodes[heads[a]]
        if bar.contains(pts[heads[a]]): continue
        if tl[tt.query_ball_point(p, 1200)].sum() < 1500: continue
        named = sorted((g for g in gs if LU[g][0]), key=lambda g: ha[g])
        if named and all(np.hypot(*(p - q[1])) > 200 for q in found): found.append((LU[named[0]][0] + " trailhead", p))
    save("hikes", [(n, *ll(*p)) for n, p in found])

    # --- searchable directory ---
    seen = dedupe([(p["n"], p["lat"], p["lon"], GROUPS[p["bc"]], p["addr"], p["city"]) for p in P if p["bc"] in GROUPS and p["conf"] >= .7], 80)
    with open(f"{out}/directory.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["name", "group", "lat", "lon", "address"])
        for r in sorted(seen, key=lambda r: r[0].lower()): w.writerow([r[0][:60], r[3], f"{r[1]:.5f}", f"{r[2]:.5f}", ", ".join(x for x in (r[4][:40], r[5]) if x)])
    print("directory", len(seen), f"{time.time()-t0:.0f}s", flush=True)

    # --- shapes + neighbourhoods ---
    def rings(gm, tol, amin):
        r = []
        for p in shapely.get_parts(shapely.simplify(gm, tol)):
            if p.geom_type == "Polygon" and p.area > amin: r.append([quant(shapely.get_coordinates(q)).ravel().tolist() for q in (p.exterior, *[h for h in p.interiors if shapely.Polygon(h).area > amin])])
        return r
    box = shapely.box(0, 0, *xy(E, N))
    WA = db.sql(f"select geometry from '{raw}/water.parquet' where subtype in ('ocean','lake','reservoir','water','river','canal','pond','physical')").fetchall()
    wg = proj([r[0] for r in WA]); wg = wg[(shapely.get_dimensions(wg) == 2)]
    wg = shapely.unary_union(shapely.intersection(wg, box))
    calm = np.array([r[2] in ("golf_course", "cemetery") or r[1] == "protected" for r in LU])
    shapes = {"water": rings(wg, 8, 8000), "calm": rings(shapely.unary_union(shapely.intersection(LG[calm & (ha > 1.5)], box)), 10, 12000),
              "green": rings(shapely.unary_union(shapely.intersection([g for _, _, g in green], box)), 3, 150),
              "shut": rings(shapely.unary_union(shapely.intersection([g for _, _, g, _ in shut], box)), 5, 800)}
    say = {"private": "private", "restricted": "limited or no public access", "unconfirmed": "public access not confirmed"}
    named = {}
    for n, a, g in green + [(f"{n} ({say[v]})", a, g) for n, a, g, v in shut if n]:                                # one label per park, on its largest piece
        if n != "Unnamed park" and box.contains(c := g.representative_point()) and a > named.get((n, round(c.x / 1500), round(c.y / 1500)), (0,))[0]: named[n, round(c.x / 1500), round(c.y / 1500)] = (a, c)
    shapes["parks"] = [[k[0], *quant([[c.x, c.y]])[0].tolist(), round(a, 1)] for k, (a, c) in sorted(named.items(), key=lambda t: -t[1][0])]

    D = db.sql(f"select names.primary, subtype, class, geometry from '{raw}/division.parquet' where names.primary is not null and subtype in ('locality','macrohood','neighborhood','microhood')").fetchall()
    junk = re.compile(r"council|historic district|cultural district|preservation|monument|court of|\bplaza$|(?<!manchester )(?<!oxford )(?<!chesterfield )(?<!lafayette park )\bsquare$", re.I)
    D = [r for r in D if not junk.search(r[0])]
    dp = to_xy(shapely.get_coordinates(shapely.from_wkb([bytes(r[3]) for r in D])))
    A = db.sql(f"select names.primary, geometry from '{raw}/division_area.parquet' where subtype='locality'").fetchall()
    ag = proj([r[1] for r in A]); at = shapely.STRtree(ag)
    def inside(p):
        city = np.full(len(p), -1); a, b = at.query(shapely.points(p), predicate="within"); city[a] = b; return city
    nc, dc = inside(nodes), inside(dp)
    ok = np.array([not (r[1] == "locality" and r[0] == "Los Angeles") for r in D])
    hood = np.full(len(nodes), 65535, np.uint16)
    for c in np.unique(nc):
        cand = np.flatnonzero(ok & (dc == c)); me = np.flatnonzero(nc == c)
        if len(cand) == 0: continue
        hood[me] = cand[cKDTree(dp[cand]).query(nodes[me])[1]]
    hood.tofile(f"{out}/hoods.bin")
    rank = lambda r: 0 if r[2] in ("city", "town") else {"macrohood": 1, "locality": 2, "neighborhood": 2, "microhood": 3}[r[1]]
    shapes["hoods"] = [[r[0], rank(r), *quant(dp[i]).tolist(), re.sub(" Council District.*", "", A[dc[i]][0]) if dc[i] >= 0 else ""] for i, r in enumerate(D)]
    json.dump(shapes, open(f"{out}/shapes.json", "w"), separators=(",", ":"))
    print("shapes done", f"{time.time()-t0:.0f}s", [(D[i][0]) for i in np.argsort(-np.bincount(hood[hood < 65535], minlength=len(D)))[:8]])

if __name__ == "__main__":
    main(*sys.argv[1:3])
