"""Independent check: nearest LA Fitness by SciPy's Dijkstra on the full untrimmed network.   python3 verify.py RAW_DIR DATA_DIR SAMPLE.json"""
import csv, json, sys
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from graph import to_xy
raw, data, sample = sys.argv[1:]
z = np.load(f"{raw}/fullgraph.npz"); ids, uv = np.unique(z["uv"], return_inverse=True); uv = uv.reshape(-1, 2)
pos = np.zeros((len(ids), 2)); pos[uv[:, 0]] = z["a"]; pos[uv[:, 1]] = z["b"]
o = np.lexsort((z["len"], uv.max(1), uv.min(1))); a, b, l = uv.min(1)[o], uv.max(1)[o], z["len"][o]
f = np.r_[True, (np.diff(a) != 0) | (np.diff(b) != 0)]
G = coo_matrix((l[f], (a[f], b[f])), shape=(len(ids),) * 2).tocsr()
tree = cKDTree(pos)
def sources(name):
    p = to_xy(np.array([[float(r["lon"]), float(r["lat"])] for r in csv.DictReader(open(f"{data}/sets/{name}.csv")) if r.get("kind", "la-fitness") == "la-fitness"]))
    d, i = tree.query(p); return d, i
J = json.load(open(sample)); S = J["out"]; P = to_xy(np.array([[s["lon"], s["lat"]] for s in S])); sd, si = tree.query(P)
for name, key in (("gyms", "gym"), ("supermarkets", "market")):
    off, src = sources(name)
    D = dijkstra(G, directed=False, indices=src, limit=6000)[:, si] + off[:, None]
    ref = D.min(0) + sd
    mine = np.array([s[key] if s[key] is not None else np.inf for s in S], float)
    k = np.isfinite(ref) & np.isfinite(mine); e = np.abs(ref[k] - mine[k])
    fly = np.array([np.hypot(*(P - to_xy(np.array([[float(r["lon"]), float(r["lat"])]]))).T) for r in csv.DictReader(open(f"{data}/sets/{name}.csv")) if r.get("kind", "la-fitness") == "la-fitness"]).min(0)
    print(name, k.sum(), "compared; difference median %.0f m, 90th pct %.0f m, max %.0f m" % (np.median(e), np.percentile(e, 90), e.max()),
          "| walk vs straight line %.2fx" % np.median(mine[k] / fly[k]))
g, f = (to_xy(np.array([[x["lon"], x["lat"]] for x in J[k]])) for k in ("goals", "pairs"))
(gd, gi), (fd, fi) = tree.query(g), tree.query(f)
ref = dijkstra(G, directed=False, indices=gi, limit=6000)[:, fi].min(0); mine = np.array([x["d"] if x.get("d") is not None else np.inf for x in J["pairs"]], float)
k = np.isfinite(ref) & np.isfinite(mine) & (fd < 2); e = mine[k] - ref[k]
print("junction to junction", k.sum(), "routes, mean %.0f m; difference median %.1f m, 99th pct %.1f m, max %.1f m" % (ref[k].mean(), np.median(np.abs(e)), np.percentile(np.abs(e), 99), np.abs(e).max()))
