"""Build the walking network and base map.   python3 graph.py RAW_DIR OUT_DIR

Every walkable street, sidewalk, crosswalk, alley, stair and trail is an edge. Freeways are drawn but never
walked. Nodes where nothing branches are merged away; edges keep their true length in decimetres.
"""
import json, sys, time
from collections import defaultdict
import numpy as np, pyarrow.parquet as pq, shapely
from fetch import BBOX

W, S, E, N = BBOX
LAT0 = (S + N) / 2
MX, MY = 111320 * np.cos(np.radians(LAT0)), 110950.0   # metres per degree near LA
UNIT = 1.1                                             # metres per stored coordinate step (fits uint16)
CLS = {"primary": 1, "trunk": 1, "secondary": 2, "tertiary": 3, "residential": 4, "living_street": 4, "unclassified": 4,
       "pedestrian": 5, "footway": 6, "cycleway": 6, "steps": 6, "path": 7, "track": 7, "bridleway": 7, "service": 8}

def to_xy(c): return np.column_stack([(c[:, 0] - W) * MX, (c[:, 1] - S) * MY])
def quant(xy): return np.clip(np.round(np.asarray(xy) / UNIT), 0, 65535).astype(np.uint16)

def foot_ok(cls, rules):
    """May a pedestrian use it? One-way rules carry a heading and don't apply on foot."""
    denied = False
    for r in rules or []:
        w = r.get("when") or {}
        if w.get("heading") or w.get("vehicle"): continue
        modes, kind = w.get("mode"), r["access_type"]
        if modes and "foot" not in modes: continue
        if w.get("using") or w.get("recognized"): continue
        if kind == "denied":
            if modes: return False
            denied = True
        elif modes: return True
    return not denied

def main(raw, out):
    t0 = time.time()
    t = pq.read_table(f"{raw}/segment.parquet").to_pydict()
    keep, draw = [], []
    for i in range(len(t["id"])):
        if t["subtype"][i] != "road": continue
        c = t["class"][i]
        if c == "motorway":
            if t["subclass"][i] != "link": draw.append(i)
        elif t["subclass"][i] == "parking_aisle": continue
        elif c in CLS and foot_ok(c, t["access_restrictions"][i]): keep.append(i)
    print("walkable segments", len(keep), "freeway", len(draw), f"{time.time()-t0:.0f}s", flush=True)

    ids, names, nameix = {}, [""], {"": 0}
    E_ = []                                            # u, v, length, class, name, coords
    geoms = shapely.from_wkb([t["geometry"][i] for i in keep])
    co, ix = shapely.get_coordinates(geoms, return_index=True)
    xy = to_xy(co); starts = np.searchsorted(ix, np.arange(len(keep) + 1))
    for k, i in enumerate(keep):
        p = xy[starts[k]:starts[k + 1]]
        d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]); L = d[-1]
        if L == 0: continue
        nm = (t["names"][i] or {}).get("primary") or ""
        if nm not in nameix: nameix[nm] = len(names); names.append(nm)
        cs = sorted((c["at"], c["connector_id"]) for c in t["connectors"][i])
        for (a, ca), (b, cb) in zip(cs, cs[1:]):
            if b <= a: continue
            da, db = a * L, b * L
            j0, j1 = np.searchsorted(d, da, "right"), np.searchsorted(d, db, "left")
            pa = [np.interp(da, d, p[:, 0]), np.interp(da, d, p[:, 1])]
            pb = [np.interp(db, d, p[:, 0]), np.interp(db, d, p[:, 1])]
            pts = [pa, *p[j0:j1].tolist(), pb]
            u, v = ids.setdefault(ca, len(ids)), ids.setdefault(cb, len(ids))
            E_.append([u, v, db - da, CLS[t["class"][i]], nameix[nm], pts])
    print("raw graph", len(ids), "nodes", len(E_), "edges", f"{time.time()-t0:.0f}s", flush=True)

    # largest connected piece only, so nothing gets stranded on an isolated path
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    uv = np.array([[e[0], e[1]] for e in E_])
    lab = connected_components(coo_matrix((np.ones(len(uv)), uv.T), shape=(len(ids),) * 2), directed=False)[1]
    big = np.bincount(lab[uv[:, 0]]).argmax()
    E_ = [e for e in E_ if lab[e[0]] == big]
    np.savez_compressed(f"{raw}/fullgraph.npz", uv=np.array([[e[0], e[1]] for e in E_]), len=np.array([e[2] for e in E_]),
                        a=np.array([e[5][0] for e in E_]), b=np.array([e[5][-1] for e in E_]))   # for verify.py

    # merge degree-2 nodes when both sides are the same kind of street; drop dead-end driveways and path stubs
    adj = defaultdict(set)
    for k, e in enumerate(E_): adj[e[0]].add(k); adj[e[1]].add(k)
    dead = [False] * len(E_)
    stack = [n for n in adj if len(adj[n]) == 1]
    while stack:
        n = stack.pop()
        if len(adj[n]) != 1: continue
        k = next(iter(adj[n])); e = E_[k]
        if e[3] == 8 and e[2] < 250 or e[3] == 6 and e[2] < 60:
            o = e[1] if e[0] == n else e[0]
            dead[k] = True; adj[n].discard(k); adj[o].discard(k)
            if len(adj[o]) == 1: stack.append(o)
    for n in list(adj):
        if len(adj[n]) != 2: continue
        k1, k2 = adj[n]; a, b = E_[k1], E_[k2]
        if (a[3] != b[3] or a[4] != b[4]) and min(a[3], b[3]) < 5 or a[2] + b[2] > 900: continue
        if a[0] == n: a = [a[1], a[0], *a[2:5], a[5][::-1]]
        if b[1] == n: b = [b[1], b[0], *b[2:5], b[5][::-1]]
        if a[0] == n or b[1] == n or a[0] == b[1]: continue
        E_[k1] = [a[0], b[1], a[2] + b[2], min(a[3], b[3]), a[4] or b[4], a[5] + b[5][1:]]; dead[k2] = True
        adj[n].clear(); adj[b[1]].discard(k2); adj[b[1]].add(k1)
    E_ = [e for k, e in enumerate(E_) if not dead[k] and e[0] != e[1]]
    best = {}                                          # parallel edges: keep the shortest
    for e in E_:
        k = (min(e[0], e[1]), max(e[0], e[1]))
        if k not in best or e[2] < best[k][2]: best[k] = e
    E_ = list(best.values())

    order = {}
    pos = {}
    E_.sort(key=lambda e: (int(e[5][0][1] // 1000), e[5][0][0]))     # neighbours close together in memory
    for e in E_:
        for n, p in ((e[0], e[5][0]), (e[1], e[5][-1])):
            if n not in order: order[n] = len(order); pos[order[n]] = p
    nodes = quant([pos[i] for i in range(len(pos))])
    lines = shapely.simplify(shapely.linestrings(np.concatenate([e[5] for e in E_]), indices=np.repeat(np.arange(len(E_)), [len(e[5]) for e in E_])), 2.5)
    lc, li = shapely.get_coordinates(lines, return_index=True); st = np.searchsorted(li, np.arange(len(E_) + 1))
    inner = [lc[st[k] + 1:st[k + 1] - 1] for k in range(len(E_))]
    used = sorted({e[4] for e in E_ if e[3] <= 7}); ren = {o: i for i, o in enumerate(used)}
    if 0 not in ren: ren = {0: 0, **{o: i + 1 for o, i in ren.items()}}; used = [0] + used
    dl = [shapely.simplify(g, 0.00005) for g in shapely.from_wkb([t["geometry"][i] for i in draw])]
    dc = [quant(to_xy(shapely.get_coordinates(g))) for g in dl]

    sec = {
        "nodes": nodes, "eu": np.array([order[e[0]] for e in E_], np.uint32), "ev": np.array([order[e[1]] for e in E_], np.uint32),
        "elen": np.array([min(65535, max(1, round(e[2] * 10))) for e in E_], np.uint16),
        "ename": np.array([ren.get(e[4], 0) for e in E_], np.uint16),
        "ecount": np.array([min(len(p), 65535) for p in inner], np.uint16),
        "geom": quant(np.concatenate(inner)),
        "fcount": np.array([len(c) for c in dc], np.uint16), "fgeom": np.concatenate(dc),
        "ecls": np.array([e[3] for e in E_], np.uint8),
    }
    np.savez(f"{raw}/graph_nodes.npz", xy=np.array([pos[i] for i in range(len(pos))]),
             eu=sec["eu"], ev=sec["ev"], ecls=sec["ecls"], elen=sec["elen"])
    meta = {"west": W, "south": S, "mx": MX, "my": MY, "unit": UNIT, "width": (E - W) * MX, "height": (N - S) * MY,
            "names": [names[o] for o in used], "sections": {}}
    buf = b""
    for k, a in sec.items():
        buf += b"\0" * (-len(buf) % 4)
        meta["sections"][k] = [a.dtype.name, len(buf), a.size]; buf += a.tobytes()
    open(f"{out}/graph.bin", "wb").write(buf)
    json.dump(meta, open(f"{out}/graph.json", "w"), separators=(",", ":"))
    print("final graph", len(nodes), "nodes", len(E_), "edges", len(sec["geom"]), "shape points", f"{len(buf)/1e6:.1f} MB", f"{time.time()-t0:.0f}s")

if __name__ == "__main__":
    main(*sys.argv[1:3])
