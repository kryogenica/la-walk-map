"""Street homelessness on a 100 m grid, from two public sources.   python3 homeless.py RAW_DIR OUT_DIR

Count: people, tents or makeshift shelters, and lived-in vehicles seen on the January 2026 homeless count, by census tract (LAHSA, republished by the
Economic Roundtable). Reports: days in the last 90 with at least one MyLA311 encampment report nearby, and the same weeks a year earlier.
Each square holds totals within a quarter mile, and how many were counted per square on average over its tract (the app adds them up over the user's own
distance). The map draws dots: one per person, tent or vehicle counted, at random along its tract's streets, and one per place reported. Needs graph.py's output. Reports are downloaded afresh on every run, so rerun it to bring them up to date.
"""
import csv, datetime as dt, io, json, os, sys, urllib.parse, urllib.request, zipfile
from collections import defaultdict
import numpy as np, openpyxl, shapefile, shapely
from graph import UNIT, to_xy

COUNT_YEAR = 2026
COUNT = "https://economicrt.org/wp-content/uploads/2026/12/2026-Street-Count-by-Census-Tract.xlsx"
TRACTS = "https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_06_tract_500k.zip"
OLD, NEW = ("requesttype", "latitude", "longitude"), ("type", "geolocation__latitude__s", "geolocation__longitude__s")
REPORTS = {2025: [("h73f-gn57", *OLD), ("73a2-6ar5", *NEW)], 2026: [("2cy6-i7zn", *NEW)]}   # the city changed systems in March 2025; later years are looked up by name
CELL, NEAR, DAYS, SPOT = 100, 402, 90, 30

def fetch(url, path=None):
    if path and os.path.exists(path): return open(path, "rb").read()
    b = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=120).read()
    if path: open(path, "wb").write(b)
    return b

def dataset(y):
    if y not in REPORTS:
        name = f"MyLA311 Cases {y}"; found = json.loads(fetch("https://data.lacity.org/api/catalog/v1?" + urllib.parse.urlencode({"names": name, "domains": "data.lacity.org"})))["results"]
        REPORTS[y] = [(r["resource"]["id"], *NEW) for r in found if r["resource"]["name"] == name]
    return REPORTS[y]

def newest(today):                                       # the last full day the city has published
    for y in (today.year, today.year - 1):
        if not dataset(y): continue
        d, kind, *_ = dataset(y)[-1]; v = json.loads(fetch(f"https://data.lacity.org/resource/{d}.json?" + urllib.parse.urlencode({"$select": "max(createddate) as d", "$where": f"{kind}='Homeless Encampment' and createddate<'{today}'"})))
        if v and v[0].get("d"): return dt.date.fromisoformat(v[0]["d"][:10])
    raise SystemExit("No encampment reports found: the city may have renamed the dataset or its columns")

def reports(first, last):
    out = []
    for y in range(first.year, last.year + 1):
        if not dataset(y): raise SystemExit(f"No MyLA311 dataset found for {y}")
        for d, kind, la, lo in dataset(y):
            q = {"$select": f"createddate,{la} as la,{lo} as lo", "$where": f"{kind}='Homeless Encampment' and createddate>='{first}' and createddate<'{last + dt.timedelta(1)}' and {la} is not null", "$limit": 500000}
            out += [(dt.date.fromisoformat(r["createddate"][:10]), float(r["lo"]), float(r["la"])) for r in csv.DictReader(io.StringIO(fetch(f"https://data.lacity.org/resource/{d}.csv?" + urllib.parse.urlencode(q)).decode()))]
    return out

def main(raw, out):
    os.makedirs(f"{raw}/homeless", exist_ok=True); meta = json.load(open(f"{out}/graph.json")); buf = open(f"{out}/graph.bin", "rb").read()
    sec = lambda k: np.frombuffer(buf, *(meta["sections"][k][i] for i in (0, 2, 1)))
    nodes = sec("nodes").reshape(-1, 2) * UNIT; ends = np.stack([nodes[sec("eu")], nodes[sec("ev")]]); size = sec("elen").astype(float) + 1; mid = ends.mean(0)   # street pieces, weighted by length
    nx, ny = int(np.ceil(meta["width"] / CELL)), int(np.ceil(meta["height"] / CELL)); cell = np.minimum(mid // CELL, [nx - 1, ny - 1]).astype(int); cell = cell[:, 1] * nx + cell[:, 0]
    r = int(np.ceil(NEAR / CELL)); near = [(i, j) for i in range(-r, r + 1) for j in range(-r, r + 1) if np.hypot(i, j) * CELL <= NEAR]
    def around(a):                                     # add up everything within a quarter mile
        t = np.zeros_like(a)
        for i, j in near: t[max(0, j):ny + min(0, j), max(0, i):nx + min(0, i)] += a[max(0, -j):ny - max(0, j), max(0, -i):nx - max(0, i)]
        return t

    # the count: tract totals spread over the tract's walkable streets
    rows = openpyxl.load_workbook(io.BytesIO(fetch(COUNT, f"{raw}/homeless/count.xlsx")), read_only=True)["Counts"].iter_rows(values_only=True); h = next(rows)
    tot, city = defaultdict(lambda: np.zeros(3)), defaultdict(bool); n = lambda r, *k: sum(r[x] or 0 for x in k)
    for v in rows:
        q = dict(zip(h, v))
        if not q["Tract_Split"]: continue
        t = str(q["Tract_Split"])[:6]; city[t] |= q["LACity"] == 1
        tot[t] += [n(q, "totStreetSingAdult", "totStreetFamMem"), n(q, "totTents", "totEncamp"), n(q, "totCars", "totVans", "totCampers")]
    z = zipfile.ZipFile(io.BytesIO(fetch(TRACTS, f"{raw}/homeless/tracts.zip"))); f = {e: io.BytesIO(z.read(next(x for x in z.namelist() if x.endswith(e)))) for e in (".shp", ".shx", ".dbf")}
    tr = {x.record["TRACTCE"]: shapely.transform(shapely.make_valid(shapely.geometry.shape(x.shape.__geo_interface__)), to_xy) for x in shapefile.Reader(shp=f[".shp"], shx=f[".shx"], dbf=f[".dbf"]).shapeRecords() if x.record["COUNTYFP"] == "037"}
    ids = list(tr); a, b = shapely.STRtree([tr[i] for i in ids]).query(shapely.points(mid), predicate="within"); per = np.bincount(b, size[a], len(ids))
    print("tracts counted", len(tot), "| without a boundary", sorted(set(tot) - set(tr))[:10], "| without streets", sum(per[k] == 0 and tot[i].sum() > 0 for k, i in enumerate(ids) if i in tot))
    share = np.array([tot[i] / per[k] if i in tot and per[k] else np.zeros(3) for k, i in enumerate(ids)]); seen = np.array([i in tot for i in ids]); la = np.array([city[i] if i in tot else False for i in ids])
    spread = [np.bincount(cell[a], share[b, k] * size[a], nx * ny).reshape(ny, nx) for k in range(3)]; count = [np.round(around(x)).astype(np.uint16) for x in spread]
    dense = np.round(sum(spread) * 100).astype(np.uint16)   # hundredths
    order = np.argsort(b, kind="stable"); cut = np.searchsorted(b[order], np.arange(len(ids) + 1)); dots = []
    for k, i in enumerate(ids):
        e = a[order[cut[k]:cut[k + 1]]]; m = int(tot[i].sum()) if i in tot else 0
        if m and len(e): g = np.random.default_rng(int(i)); e = g.choice(e, m, p=size[e] / size[e].sum()); u = g.random((m, 1)); dots.append(ends[0][e] * u + ends[1][e] * (1 - u))
    dots = np.concatenate(dots); inside = lambda p: (p >= 0).all(1) & (p[:, 0] <= meta["width"]) & (p[:, 1] <= meta["height"]); dots = dots[inside(dots)]
    flag = lambda m: (np.bincount(cell[a], m[b], nx * ny) * 2 >= np.maximum(1, np.bincount(cell[a], minlength=nx * ny))).reshape(ny, nx)
    cover = (flag(seen) * 1 + flag(la) * 2 + (np.bincount(cell, minlength=nx * ny) > 0).reshape(ny, nx) * 4).astype(np.uint8)   # 1 counted, 2 City of LA, 4 has streets

    # the reports: distinct days, so one person reporting the same spot a hundred times counts once
    last = newest(dt.datetime.now(dt.timezone(dt.timedelta(hours=-8))).date()); span = dt.timedelta(DAYS - 1); days = []
    then = last.replace(year=last.year - 1, day=min(last.day, 28) if last.month == 2 else last.day)
    for end in (last, then):
        first = end - span; R = reports(first, end); assert len(R) > 5000, f"only {len(R)} reports from {first} to {end}: leave the old data in place"; p = to_xy(np.array([r[1:] for r in R])); grid = np.zeros((DAYS, ny, nx), bool); on = np.array([(r[0] - first).days for r in R]); c = (p // CELL).astype(int)
        for di in range(-r - 1, r + 2):
            for dj in range(-r - 1, r + 2):            # every square whose middle is within a quarter mile of the report
                i, j = c[:, 0] + di, c[:, 1] + dj; ok = (i >= 0) & (j >= 0) & (i < nx) & (j < ny) & (np.hypot((i + .5) * CELL - p[:, 0], (j + .5) * CELL - p[:, 1]) <= NEAR); grid[on[ok], j[ok], i[ok]] = True
        days.append(grid.sum(0).astype(np.uint8))
        if end == last:                                # one dot per place, about a building wide, with how many days it was reported
            ok = inside(p); at, ix = np.unique((p[ok] // SPOT).astype(int), axis=0, return_inverse=True); ix = ix.ravel(); many = np.bincount(ix); spots = np.stack([np.bincount(ix, p[ok][:, k]) / many for k in (0, 1)], 1)
            each = np.bincount(np.unique(np.stack([ix, on[ok]], 1), axis=0)[:, 0]).astype(np.uint8)
        print(first, "to", end, len(R), "reports")
    with open(f"{out}/homeless.bin", "wb") as o:
        pack = lambda p: np.round(p / UNIT).astype(np.uint16)
        for x in (*count, dense, pack(dots), pack(spots), *days, cover, each): o.write(x.tobytes())
    json.dump({"cell": CELL, "nx": nx, "ny": ny, "days": DAYS, "dots": len(dots), "spots": len(spots), "count": f"January {COUNT_YEAR}", "to": str(last), "before": str(then)}, open(f"{out}/homeless.json", "w"))
    print(len(dots), "counted,", len(spots), "places reported,", int((each == 1).sum()), "of them on one day only"); return count, days, cover

if __name__ == "__main__":
    c, d, cover = main(*sys.argv[1:3]); t = sum(x.astype(int) for x in c)
    for name, x, m in (("count", t, cover & 1 > 0), ("days", d[0], cover & 2 > 0)): print(name, "percentiles 50 75 90 95 98 99.5", np.percentile(x[m], [50, 75, 90, 95, 98, 99.5]).round())
    for n, la, lo in (("Hollywood/Highland", 34.1017, -118.3387), ("Skid Row", 34.0437, -118.2447), ("Venice", 33.9870, -118.4730), ("MacArthur Park", 34.0577, -118.2775), ("Culver City", 34.0211, -118.3965), ("Beverly Hills", 34.0670, -118.4000), ("Pasadena", 34.1478, -118.1445), ("Park La Brea", 34.0660, -118.3530)):
        i, j = (to_xy(np.array([[lo, la]]))[0] // CELL).astype(int); print(f"{n:20s} people {c[0][j, i]}, shelters {c[1][j, i]}, vehicles {c[2][j, i]} | report days {d[0][j, i]}, a year earlier {d[1][j, i]} | cover {cover[j, i]}")
