"""Draw-only transit shapes for the map: Metro rail lines and stations, and the streets with frequent buses.   python3 transit.py RAW_DIR OUT_DIR

Writes transit.json: rail [letter, colour, text colour, pieces [side, x, y, ...]], stations [name, x, y, letters],
bus [level, line numbers, x, y, ...] with level 1 = every 15 minutes or better, 2 = every 10, 3 = every 5. Coordinates are graph units.
"""
import json, re, sys
from collections import Counter, defaultdict
import duckdb, numpy as np, shapely
from graph import W, S, E, N, to_xy, quant, UNIT
from places import BUS_DAY, BUS_DOW

CELL, HOURS = 25, 12                                   # metres; the 7am to 7pm window that also defines a frequent stop
LEVELS = (4, 6, 12)                                    # buses an hour in one direction
box = shapely.box(0, 0, *to_xy(np.array([[E, N]]))[0])
flat = lambda g, tol: quant(shapely.get_coordinates(shapely.simplify(g, tol))).ravel().tolist()
parts = lambda g: [p for p in shapely.get_parts(shapely.line_merge(g) if g.geom_type == "MultiLineString" else g) if p.geom_type == "LineString" and p.length > 5]

def shapes(db, raw, kind, ids):
    out = defaultdict(list)
    for s, lat, lon in db.sql(f"""select shape_id, trim(shape_pt_lat)::double, trim(shape_pt_lon)::double from read_csv('{raw}/{kind}/shapes.txt', all_varchar=true)
            order by shape_id, shape_pt_sequence::int""").fetchall():
        if s in ids: out[s].append((lon, lat))
    return {s: shapely.LineString(to_xy(np.array(p))) for s, p in out.items()}

def rail(db, raw):
    rows = db.sql(f"""select route_id, regexp_extract(route_long_name, 'Metro (\\w) Line', 1), route_color, route_text_color, shape_id from (
        select route_id, shape_id, count(*) n from read_csv('{raw}/rail/trips.txt', all_varchar=true) where direction_id='0' group by 1, 2
        qualify row_number() over (partition by route_id order by n desc) = 1) join read_csv('{raw}/rail/routes.txt', all_varchar=true) using (route_id) order by 2""").fetchall()
    geo = shapes(db, raw, "rail", {r[4] for r in rows}); line = {r[1]: geo[r[4]] for r in rows}; pieces = defaultdict(list); used = {}
    for a in line:                                     # where two lines share track, both follow the first one's track, side by side
        for b in line:
            if a >= b: continue
            both = shapely.intersection(line[a], line[b].buffer(30))
            both = [p for p in parts(both) if p.length > 800]
            if not both: continue
            g = shapely.unary_union(both); print("shared track", a, b, round(g.length), "m")
            for l, side in ((a, -1), (b, 1)):
                pieces[l] += [(side, p) for p in both]; used[l] = g
    for l, g in line.items():
        rest = parts(g.difference(used[l].buffer(32))) if l in used else [g]
        for p in rest:
            if l in used:                              # close the gap to the shared track
                c = shapely.get_coordinates(p); ends = [shapely.get_coordinates(shapely.shortest_line(shapely.Point(q), used[l]))[1] for q in (c[0], c[-1])]
                if np.hypot(*(ends[0] - c[0])) < 60: c = np.r_[[ends[0]], c]
                if np.hypot(*(ends[1] - c[-1])) < 60: c = np.r_[c, [ends[1]]]
                p = shapely.LineString(c)
            pieces[l].append((0, p))
    lines = [[r[1], "#" + r[2], "#" + r[3], [[side, *flat(q, 4)] for side, p in pieces[r[1]] for q in parts(shapely.intersection(p, box))]] for r in rows]
    st = db.sql(f"""select p.stop_name, p.stop_lat::double, p.stop_lon::double, list_sort(list(distinct regexp_extract(route_long_name, 'Metro (\\w) Line', 1)))
        from read_csv('{raw}/rail/stop_times.txt', all_varchar=true) join read_csv('{raw}/rail/trips.txt', all_varchar=true) using (trip_id)
        join read_csv('{raw}/rail/routes.txt', all_varchar=true) using (route_id) join read_csv('{raw}/rail/stops.txt', all_varchar=true) s using (stop_id)
        join read_csv('{raw}/rail/stops.txt', all_varchar=true) p on p.stop_id = coalesce(s.parent_station, s.stop_id) group by 1, 2, 3 order by 1""").fetchall()
    st = [[re.sub(r"\s+", " ", r[0].replace(" Station", "")).strip(), *quant(to_xy(np.array([[r[2], r[1]]])))[0].tolist(), "".join(r[3])] for r in st if W < r[2] < E and S < r[1] < N]
    return lines, st

def bus(db, raw):
    """Add up every line's weekday buses street by street, then keep each busy street once, however many lines or directions use it."""
    trips = db.sql(f"""with svc as (select service_id from read_csv('{raw}/bus/calendar.txt', all_varchar=true) where {BUS_DOW}='1' and start_date<='{BUS_DAY}' and end_date>='{BUS_DAY}'
          and service_id not in (select service_id from read_csv('{raw}/bus/calendar_dates.txt', all_varchar=true) where date='{BUS_DAY}' and exception_type='2')
          union select service_id from read_csv('{raw}/bus/calendar_dates.txt', all_varchar=true) where date='{BUS_DAY}' and exception_type='1'),
        mid as (select trip_id, median(split_part(departure_time, ':', 1)::int * 60 + split_part(departure_time, ':', 2)::int) t from read_csv('{raw}/bus/stop_times.txt', all_varchar=true) group by 1)
        select shape_id, split_part(route_id, '-', 1), count(*) from read_csv('{raw}/bus/trips.txt', all_varchar=true) join mid using (trip_id)
        where service_id in (from svc) and t >= 420 and t < 1140 group by 1, 2""").fetchall()
    geo = shapes(db, raw, "bus", {r[0] for r in trips}); load, walk = defaultdict(Counter), []
    for s, route, n in trips:                          # sample every line; a sample is a cell plus one of eight headings, so crossing streets stay apart
        p = shapely.get_coordinates(shapely.line_interpolate_point(geo[s], np.arange(0, geo[s].length, CELL / 2)))
        d = np.r_[p[4:], np.repeat(p[-1:], 4, 0)][:len(p)] - np.r_[np.repeat(p[:1], 4, 0), p[:-4]][:len(p)]
        o = np.round(np.arctan2(d[:, 1], d[:, 0]) / (np.pi / 4)).astype(int) % 8
        cells = [tuple(c) for c in np.column_stack([np.floor(p / CELL), o]).astype(int).tolist()]
        for c in set(cells): load[c][route] += n
        walk.append((n, s, p, cells))
    near = [(i, j, k) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1)]
    def rate(c):                                       # the busier direction, allowing for lines drawn a few metres apart
        best = Counter()
        for back in (0, 4):
            t = Counter()
            for i, j, k in near:
                for r, n in load.get((c[0] + i, c[1] + j, (c[2] + k + back) % 8), {}).items(): t[r] = max(t[r], n)
            if sum(t.values()) > sum(best.values()): best = t
        return best
    memo, drawn, out = {}, set(), []
    for n, s, p, cells in sorted(walk, key=lambda t: -t[0]):
        lev, new = [], []
        for c in cells:
            if c not in memo: r = rate(c); h = sum(r.values()) / HOURS; memo[c] = (sum(h >= x for x in LEVELS), r)
            lev.append(memo[c][0]); new.append((c[0], c[1], c[2] % 4) not in drawn)
        k = 20; lev = np.array(lev); new = np.array(new)  # smooth over 500 m, so a stretch keeps one width
        if len(lev) < 2 * k: continue
        lev = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(lev, k, mode="edge"), 2 * k + 1), axis=1).astype(int)
        new = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(new.astype(int), 6, mode="edge"), 13), axis=1) > 0
        lev = np.where(new, lev, 0); cut = np.r_[0, np.flatnonzero(np.diff(lev)) + 1, len(lev)]
        for a, b in zip(cut[:-1], cut[1:]):
            if not lev[a] or (b - a) * CELL / 2 < 120: continue
            t = Counter()
            for c in cells[a:b]:
                for r, m in memo[c][1].items(): t[r] += m
                drawn |= {(c[0] + i, c[1] + j, (c[2] + k) % 4) for i, j, k in near}
            names = [r for r, m in t.most_common(3) if m > .2 * t.most_common(1)[0][1]]
            for q in parts(shapely.intersection(shapely.LineString(p[a:min(b + 1, len(p))]), box)): out.append([int(lev[a]), "/".join(sorted(names, key=lambda r: (len(r), r))), *flat(q, 8)])
    g = np.array([shapely.LineString(np.array(b[2:]).reshape(-1, 2) * UNIT) for b in out])
    for level, least in ((3, 1500), (2, 4000), (1, 1500)):   # depots and layover loops are busy but short: step them down, or drop them
        k = [i for i, b in enumerate(out) if b[0] >= level]; blob = shapely.get_parts(shapely.unary_union(shapely.buffer(g[k], 60)))
        at = shapely.STRtree(blob).query(g[k], predicate="intersects")[1]; size = np.bincount(at, shapely.length(g[k]))
        for i, a in zip(k, at):
            if size[a] < least: out[i][0] = level - 1
    return [b for b in out if b[0]]

if __name__ == "__main__":
    raw, out = sys.argv[1:3]; db = duckdb.connect(); L, st = rail(db, raw); B = bus(db, raw)
    km = Counter()
    for b in B: q = np.array(b[2:]).reshape(-1, 2) * UNIT; km[b[0]] += np.hypot(*np.diff(q, axis=0).T).sum() / 1000
    json.dump({"rail": L, "stations": st, "bus": B}, open(f"{out}/transit.json", "w"), separators=(",", ":"))
    print("rail lines", [(l[0], len(l[3])) for l in L], "| stations", len(st), "| bus pieces", len(B), {k: round(v) for k, v in sorted(km.items())}, "km")
