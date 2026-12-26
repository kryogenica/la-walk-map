"""Busy areas: where restaurants, bars and shops cluster, called by places.py after the neighbourhoods are written.

Same idea as the shaded areas on Google Maps, whose own shapes are not available as data: places per hectare, smoothed over about 90 m, cut at three levels.
Writes sets/shops.csv (kind,name,lat,lon,count: the places inside, one row per 60 m block, named after their area; then, with
count 0, every point where a street or path crosses an outline, so a walk is measured to the edge of the shading) and busy.json (outlines and one label per area).
"""
import csv, json, re
from collections import Counter, defaultdict
import contourpy, duckdb, numpy as np, shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from graph import W, S, E, N, MX, MY, UNIT, quant

CELL, SPREAD = 25, 90                                  # metres
LEVELS = [("major", 9, 25), ("busy", 4.5, 20), ("local", 2.8, 15)]   # places per hectare, and the fewest places an outline may hold
MORE = {"music_venue", "theatre_venue", "performing_arts_venue", "museum"}
LIVE = {"meta", "DAC", "AllThePlaces", "Uberall", "Foursquare"}      # counted only when updated in the latest year
FULL = {"blvd": "Boulevard", "ave": "Avenue", "av": "Avenue", "st": "Street", "dr": "Drive", "rd": "Road", "pl": "Place", "ln": "Lane", "hwy": "Highway", "pkwy": "Parkway", "ct": "Court", "cyn": "Canyon", "plz": "Plaza", "cir": "Circle", "bl": "Boulevard", "wy": "Way"}

def street(a):
    m = re.match(r"\d+[a-z]?(?:\s*[-/&]\s*\d+)?\s+(.+)", re.split(r",|#|\b(?:ste|suite|unit|apt|fl|floor|bldg|space|spc)\b", a, flags=re.I)[0].strip(), re.I)
    if not m: return None
    w = [FULL.get(t.lower().strip("."), t.strip(".").capitalize()) for t in m[1].split() if not re.fullmatch(r"[nsew]\.?|north|south|east|west", t, re.I)]
    return " ".join(w[:4]) if w and not re.fullmatch(r"\d+", w[-1]) and len(w) > 1 else None

def streets(out):
    meta = json.load(open(f"{out}/graph.json")); buf = open(f"{out}/graph.bin", "rb").read()
    sec = lambda k: np.frombuffer(buf, meta["sections"][k][0], meta["sections"][k][2], meta["sections"][k][1]); cnt = sec("ecount").astype(np.int64); m = len(cnt)
    order = np.argsort(np.concatenate([np.arange(m) * 3, np.repeat(np.arange(m), cnt) * 3 + 1, np.arange(m) * 3 + 2]), kind="stable"); node = sec("nodes").reshape(-1, 2) * UNIT
    return shapely.linestrings(np.concatenate([node[sec("eu")], sec("geom").reshape(-1, 2) * UNIT, node[sec("ev")]])[order], indices=np.repeat(np.arange(m), cnt + 2))

def busy(raw, out, kinds):
    R = duckdb.connect().sql(f"""select geometry, coalesce(addresses[1].freeform,''), sources from '{raw}/place.parquet' where names.primary is not null and coalesce(operating_status,'open')='open' and confidence >= .7
        and basic_category in ({','.join(repr(x) for x in sorted(kinds | MORE))}) order by id""").fetchall()
    year = max(str(s["update_time"])[:4] for r in R for s in r[2]); R = [r for r in R if any(s["dataset"] in LIVE and str(s["update_time"])[:4] == year for s in r[2])]
    R = [r for r in R if not re.search(r"\bworld wa?y\b", r[1], re.I)]      # the LAX terminals
    g = shapely.get_coordinates(shapely.from_wkb([bytes(r[0]) for r in R])); P = np.stack([(g[:, 0] - W) * MX, (g[:, 1] - S) * MY], 1); road = [street(r[1]) for r in R]
    nx, ny = int((E - W) * MX / CELL) + 1, int((N - S) * MY / CELL) + 1; ok = (P >= 0).all(1) & (P < [nx * CELL, ny * CELL]).all(1); P, road = P[ok], [r for r, k in zip(road, ok) if k]
    at = lambda p: (np.clip((p[:, 1] / CELL).astype(int), 0, ny - 1), np.clip((p[:, 0] / CELL).astype(int), 0, nx - 1))
    many = np.zeros((ny, nx), np.float32); np.add.at(many, at(P), 1); d = nd.gaussian_filter(many, SPREAD / CELL) * 1e4 / CELL ** 2

    level = np.full(d.shape, 9, np.uint8); shades = {}
    for k in range(len(LEVELS) - 1, -1, -1):             # a small outline is dropped with the places in it
        lab, n = nd.label(d > LEVELS[k][1]); big = np.r_[False, nd.sum(many, lab, range(1, n + 1)) >= LEVELS[k][2]]; keep = big[lab]; level[keep] = k
        rings = []
        for line in contourpy.contour_generator(z=np.pad(np.where(keep | (d <= LEVELS[k][1]), d, 0), 1)).lines(LEVELS[k][1]):
            p = shapely.simplify(shapely.linestrings((line - .5) * CELL), 4); c = shapely.get_coordinates(p)
            if len(c) > 3: rings.append(quant(c).ravel().tolist())
        shades[LEVELS[k][0]] = rings

    # one area per peak of a wider smoothing: every busy place belongs to the peak its slope leads up to
    wide = nd.gaussian_filter(many, 170 / CELL); top = (wide == nd.maximum_filter(wide, 15)) & (level < 9); py, px = np.nonzero(top)
    lv = level[at(P)]; q = np.flatnonzero(lv < 9); cy, cx = at(P[q])
    for _ in range(400):                                 # climb
        best = np.full(len(cy), -1.0); by, bx = cy.copy(), cx.copy()
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                y, x = np.clip(cy + a, 0, ny - 1), np.clip(cx + b, 0, nx - 1); v = wide[y, x]; m = v > best; best[m], by[m], bx[m] = v[m], y[m], x[m]
        if (by == cy).all() and (bx == cx).all(): break
        cy, cx = by, bx
    peak = defaultdict(list)
    for i, y, x in zip(q, cy, cx): peak[y, x].append(i)
    G = np.load(f"{raw}/graph_nodes.npz")["xy"]; tree = cKDTree(G); hoods = json.load(open(f"{out}/shapes.json"))["hoods"]; near = np.fromfile(f"{out}/hoods.bin", np.uint16)
    areas, block, called = {}, defaultdict(list), {}
    for (y, x), ids in sorted(peak.items(), key=lambda t: -len(t[1])):
        c = np.array([(x + .5) * CELL, (y + .5) * CELL]); core = [i for i in ids if np.hypot(*(P[i] - c)) < 260] or ids; h = near[tree.query(P[core].mean(0))[1]]; hood = hoods[h][0] if h < 65535 else ""
        st = Counter(road[i] for i in core if road[i]).most_common(1); name = ", ".join(t for t in (st[0][0] if st else "", hood) if t) or "Busy area"; k = int(min(lv[i] for i in ids))
        if name in areas: areas[name][1] = min(k, areas[name][1]); areas[name][4] += len(ids)      # two peaks on one stretch of street
        else: areas[name] = [name, k, *quant(P[core].mean(0)[None])[0].tolist(), len(ids)]
        for i in ids: called[i] = name; block[name, lv[i], int(P[i][0] // 60), int(P[i][1] // 60)].append(i)
    areas = list(areas.values()); lines = streets(out); tree = shapely.STRtree(lines); edge = []
    for k, (kind, *_) in enumerate(LEVELS):
        rings = np.array([shapely.linestrings(np.array(r, float).reshape(-1, 2) * UNIT) for r in shades[kind]]); a, b = tree.query(rings, predicate="intersects")
        p = shapely.get_coordinates(shapely.intersection(rings[a], lines[b])); p = p[np.unique((p // 15).astype(int), axis=0, return_index=True)[1]]
        ids = [i for i in called if lv[i] <= k]; edge += [(kind, called[ids[j]], *q_) for j, q_ in zip(cKDTree(P[ids]).query(p)[1], p.tolist())]
    with open(f"{out}/sets/shops.csv", "w", newline="") as f:
        w = csv.writer(f); w.writerow(["kind", "name", "lat", "lon", "count"])
        for (name, k, *_), ids in block.items():
            p = P[ids].mean(0); w.writerow([LEVELS[k][0], name, f"{S + p[1] / MY:.5f}", f"{W + p[0] / MX:.5f}", len(ids)])
        for kind, name, x, y in edge: w.writerow([kind, name, f"{S + y / MY:.5f}", f"{W + x / MX:.5f}", 0])
    json.dump({"shades": shades, "areas": areas}, open(f"{out}/busy.json", "w"), separators=(",", ":"), ensure_ascii=False)
    print("busy areas", dict(Counter(LEVELS[a[1]][0] for a in areas)), "| places", len(P), "in them", len(q), "| ways in", len(edge), "| km2", {n: round(float((level <= k).sum()) * CELL ** 2 / 1e6, 1) for k, (n, *_) in enumerate(LEVELS)})
    return areas
