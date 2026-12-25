"""Street parking in the City of LA, on 50 m squares.   python3 parking.py RAW_DIR OUT_DIR   (needs graph.py's output)

No one publishes how many legal spaces a street has, or how hard one is to find. This estimates both from what is published:
  spaces   the city's curb survey (each stretch between driveways, mostly drawn by 2017), one space per 21 ft, 20 ft kept clear at corners, none where a stretch runs over 800 ft,
           less one for every address ticketed for a red zone or a no-parking or no-stopping sign since 2024
  permit   curbs within 40 m of a permit-parking ticket since 2024; metered: LADOT's list of meters
  cars     cars owned by residents (Census ACS), spread along the streets of their block group
  shops    restaurants, bars and shops, whose visitors also park
  days     weekdays on which street-cleaning tickets are written
Writes parking.json and parking.bin: runs (u32 first square, u32 how many), cars (u16, tenths), then u8 each: free, permit, meter, shops, days (bits 0-4 Monday to Friday; bit 7 = enough mapped curb to judge).
"""
import csv, datetime as dt, io, json, os, sys, time, urllib.parse, urllib.request, zipfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import duckdb, numpy as np, shapefile, shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from scipy.stats import spearmanr
from graph import W, S, E, N, MX, MY, to_xy
from places import STREET

CELL, SINCE, VISIT = 50, 2024, 8                      # VISIT: cars each shop or restaurant brings; the fit with squeeze tickets levels off about here
CURBS = "https://services5.arcgis.com/7nsPwEMP38bSkCjy/arcgis/rest/services/Curbs_layer/FeatureServer/0/query?"
CITY, ACS = "https://data.lacity.org/resource/", "https://www2.census.gov/programs-surveys/acs/summary_file/2024/table-based-SF/data/5YRData/acsdt5y2024-b25044.dat"
GROUPS = "https://www2.census.gov/geo/tiger/GENZ2020/shp/cb_2020_06_bg_500k.zip"
SQUEEZE = "'DOUBLE PARKING','BLOCKING DRIVEWAY','PARKED ON SIDEWALK','FIRE HYDRANT'"   # what people do when there is no space; only used to test the estimate
TICKETS = {"red": (SINCE, "'RED ZONE'"), "permit": (SINCE, "'PREFERENTIAL PARKING'"), "nostop": (SINCE, "'NO STOP/STANDING','NO STOP/STAND','NO PARKING','NO STOP/STAND AM','NO STOP/STAND PM'"), "clean": (2026, "'NO PARK/STREET CLEAN'"), "press": (2025, SQUEEZE)}

def fetch(url, path=None):
    if path and os.path.exists(path): return open(path, "rb").read()
    for k in range(4):
        try: b = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=180).read(); break
        except OSError:
            if k == 3: raise
            time.sleep(2 * 2 ** k)
    if path: open(path, "wb").write(b)
    return b

def download(o):
    os.makedirs(o, exist_ok=True)
    def page(i):
        d = json.loads(fetch(CURBS + urllib.parse.urlencode(dict(where=f"FID>{i} AND FID<={i + 16000}", outFields="FID,CALC_LENGT", returnGeometry="false", returnCentroid="true", outSR=4326, resultType="standard", f="json"))))["features"]
        return [(f["centroid"]["x"], f["centroid"]["y"], f["attributes"]["CALC_LENGT"] or 0) for f in d if "centroid" in f]
    if not os.path.exists(o + "/curb.npy"):
        top = json.loads(fetch(CURBS + urllib.parse.urlencode(dict(where="1=1", returnCountOnly="true", f="json"))))["count"]
        with ThreadPoolExecutor(6) as t: r = [x for p in t.map(page, range(0, top + 50000, 16000)) for x in p]
        assert len(r) > .99 * top, (len(r), top); np.save(o + "/curb.npy", np.array(r))
    tick = lambda k: fetch(CITY + "4f5p-udkv.csv?" + urllib.parse.urlencode({"$select": "loc_lat,loc_long,issue_date,issue_time,violation_description,location", "$limit": 5000000,
        "$where": f"violation_description in ({TICKETS[k][1]}) and issue_date between '{TICKETS[k][0]}-01-01' and '{dt.date.today()}'"}), f"{o}/{k}.csv")
    with ThreadPoolExecutor(4) as t:
        for f in [t.submit(tick, k) for k in TICKETS] + [t.submit(fetch, CITY + "s49e-q6j2.csv?$limit=60000", o + "/meters.csv"), t.submit(fetch, ACS, o + "/cars.dat"), t.submit(fetch, GROUPS, o + "/bg.zip")]: f.result()

def main(raw, out):
    o = raw + "/parking"; download(o); db = duckdb.connect(); xy = lambda lo, la: to_xy(np.stack([np.asarray(lo, float), np.asarray(la, float)], 1))
    c = np.load(o + "/curb.npy"); P, L = xy(c[:, 0], c[:, 1]), c[:, 2]; i = np.unique(np.round(P, 1), axis=0, return_index=True)[1]; P, L = P[i], L[i]
    G = np.load(f"{raw}/graph_nodes.npz"); node, u, v, cls, ln = G["xy"], G["eu"], G["ev"], G["ecls"], G["elen"] / 10; road = np.isin(cls, [1, 2, 3, 4])
    corner = cKDTree(node[np.bincount(np.r_[u[road], v[road]], minlength=len(node)) >= 3]).query(P)[0] < 18
    n = np.where((L >= 18) & (L <= 800), np.floor((L - 20 * corner + 3) / 21), 0).clip(0); has = n > 0; Q, left = P[has], n[has]; T = cKDTree(Q)
    csvf = lambda k: f"read_csv('{o}/{k}.csv', all_varchar=true)"; here = f"loc_lat is not null and loc_long::double between {W} and {E} and loc_lat::double between {S} and {N}"
    def spots(k):                                        # one per address: the middle of where its tickets were written
        r = np.array(db.sql(f"select median(loc_long::double), median(loc_lat::double), count(*) from {csvf(k)} where {here} group by upper(regexp_replace(location,'[^A-Za-z0-9]','','g'))").fetchall()); return xy(r[:, 0], r[:, 1]), r[:, 2]
    gone = {}
    for k in ("red", "nostop"):
        d, j = T.query(spots(k)[0], k=4); gone[k] = 0
        for a, b in zip(d, j):
            for q, m in zip(a, b):
                if q < 30 and left[m] > 0: left[m] -= 1; gone[k] += 1; break
    m = np.array([[float(x) for x in r[0].strip("()").split(",")] for r in db.sql(f"select latlng from {csvf('meters')} where latlng is not null").fetchall()]); M = xy(m[:, 1], m[:, 0])
    paid = cKDTree(M).query(Q)[0] < 8; d, j = T.query(M); paid[j[d < 25]] = True
    kind = np.where(paid, 2, np.where(cKDTree(spots("permit")[0]).query(Q)[0] < 40, 1, 0))

    own = {}
    for line in open(o + "/cars.dat"):
        if line.startswith("1500000US06037"): h = line.split("|"); e = lambda k: max(0, float(h[2 * k - 1])); own[h[0][9:]] = sum(k * (e(3 + k) + e(10 + k)) for k in range(1, 6))   # households with k cars, owners then renters
    z = zipfile.ZipFile(o + "/bg.zip"); f = {e: io.BytesIO(z.read(next(x for x in z.namelist() if x.endswith(e)))) for e in (".shp", ".shx", ".dbf")}
    rec = [r for r in shapefile.Reader(shp=f[".shp"], shx=f[".shx"], dbf=f[".dbf"]).iterShapeRecords() if r.record["GEOID"] in own]
    bg = [shapely.transform(shapely.from_geojson(json.dumps(r.shape.__geo_interface__)), to_xy) for r in rec]; many = np.array([own[r.record["GEOID"]] for r in rec])
    home = np.isin(cls, [3, 4, 8]); mid, ln2 = ((node[u] + node[v]) / 2), ln; a, b = shapely.STRtree(bg).query(shapely.points(mid[home]), predicate="within"); w = ln2[home][a]; cars = many[b] * w / np.bincount(b, w, len(bg))[b]

    nx, ny = int((E - W) * MX / CELL) + 1, int((N - S) * MY / CELL) + 1
    def grid(p, w=1):
        i = np.floor(p / CELL).astype(int); ok = ((i >= 0) & (i < [nx, ny])).all(1); g = np.zeros((ny, nx)); np.add.at(g, (i[ok, 1], i[ok, 0]), np.broadcast_to(w, len(p))[ok]); return g
    A = db.sql(f"select geometry from '{raw}/division_area.parquet' where subtype='locality' and names.primary='Los Angeles'").fetchall(); la = shapely.unary_union([shapely.transform(shapely.make_valid(shapely.from_wkb(bytes(r[0]))), to_xy) for r in A]); shapely.prepare(la)
    cx, cy = np.meshgrid((np.arange(nx) + .5) * CELL, (np.arange(ny) + .5) * CELL); city = shapely.contains_xy(la, cx, cy)
    K = STREET; R = db.sql(f"select geometry, sources from '{raw}/place.parquet' where names.primary is not null and coalesce(operating_status,'open')='open' and confidence >= .7 and basic_category in ({','.join(map(repr, sorted(K)))})").fetchall()
    year = max(str(s["update_time"])[:4] for r in R for s in r[1]); g = shapely.get_coordinates(shapely.from_wkb([bytes(r[0]) for r in R if any(str(s["update_time"])[:4] == year and s["dataset"] in ("meta", "DAC", "AllThePlaces", "Uberall", "Foursquare") for s in r[1])]))
    F = {"free": grid(Q[kind == 0], left[kind == 0]), "permit": grid(Q[kind == 1], left[kind == 1]), "meter": grid(M), "shops": grid(to_xy(g)), "cars": grid(mid[home][a], cars)}; F = {k: x * city for k, x in F.items()}
    r = 200 // CELL; yy, xx = np.mgrid[-r:r + 1, -r:r + 1]; disc = (xx ** 2 + yy ** 2 <= r * r).astype(float); near = lambda x: nd.convolve(x, disc, mode="constant")
    curb, streets = near(grid(P, L * .3048) * city), near(grid(mid[road], ln[road]) * city); judge = city & (curb > 400) & (curb > .35 * 2 * streets)      # hill roads without a built curb are not in the survey

    r = db.sql(f"select loc_long::double, loc_lat::double, isodow(issue_date::timestamp) from {csvf('clean')} where {here}").fetchall(); t = np.array(r); p = xy(t[:, 0], t[:, 1]); by = np.stack([grid(p[t[:, 2] == k + 1]) for k in range(5)]); days = np.zeros((ny, nx), np.uint8)
    for k in range(5): days |= ((by[k] >= 2) & (by[k] >= .15 * by.sum(0))).astype(np.uint8) << k

    use = near(F["free"] + F["permit"]); want = near(F["cars"] + VISIT * F["shops"]) + 10; ratio = use / want; press = near(grid(*spots("press")) * city)
    ok = judge & (near(F["cars"]) > 30); yx = np.flatnonzero(ok); s = np.random.default_rng(0).choice(yx, min(20000, len(yx)), replace=False)
    print("curb pieces", len(P), "| miles", round(L.sum() / 5280), "| spaces", {k: int(F[k].sum()) for k in ("free", "permit", "meter")}, "| taken off", gone, "| cars", int(F["cars"].sum()))
    print("judged", f"{judge.sum() / city.sum():.0%} of city squares, {F['cars'][judge].sum() / F['cars'].sum():.0%} of its cars | spaces per 10 cars, percentiles 5 25 50 75 95:", np.percentile(10 * ratio[ok], [5, 25, 50, 75, 95]).round(1))
    print("rank correlation with squeeze tickets per metre of curb", round(spearmanr(ratio.flat[s], press.flat[s] / curb.flat[s])[0], 2), "| spaces alone", round(spearmanr(use.flat[s], press.flat[s] / curb.flat[s])[0], 2))
    fine = near(by.sum(0)) > 0; print("squares with cleaning days", int((days > 0).sum()), "| most in one square", {k: round(float(x.max()), 1) for k, x in F.items()})

    days |= judge.astype(np.uint8) << 7; keep = (days > 0) | sum(x > 0 for x in F.values()).astype(bool); keep = keep.ravel(); e = np.flatnonzero(np.diff(np.r_[0, keep.astype(np.int8), 0])); start, end = e[::2], e[1::2]
    u8 = lambda x: np.minimum(255, np.round(x)).astype(np.uint8).ravel()[keep].tobytes()
    with open(f"{out}/parking.bin", "wb") as fh:
        fh.write(np.stack([start, end - start], 1).astype("<u4").tobytes()); fh.write(np.minimum(65535, np.round(F["cars"].ravel()[keep] * 10)).astype("<u2").tobytes())
        for k in ("free", "permit", "meter", "shops"): fh.write(u8(F[k]))
        fh.write(days.ravel()[keep].tobytes())
    json.dump({"nx": nx, "ny": ny, "cell": CELL, "runs": len(start), "n": int(keep.sum()), "visit": VISIT}, open(f"{out}/parking.json", "w"))
    print("squares", int(keep.sum()), "| MB", round(os.path.getsize(f"{out}/parking.bin") / 1e6, 2))

if __name__ == "__main__":
    main(*sys.argv[1:3])
