/* Walking-distance engine: runs in a Web Worker on the page, and in Node for tests.
   Distances are whole decimetres along the street network. */
"use strict";
const LIMIT = 50000;                       // nothing beyond 5 km (about an hour's walk) is searched
const TYPES = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };

function readSections(meta, buf) {
  const g = {};
  for (const [k, [type, at, n]] of Object.entries(meta.sections)) g[k] = new TYPES[type](buf, at, n);
  const m = g.ecount.length, start = new Uint32Array(m + 1);
  for (let i = 0; i < m; i++) start[i + 1] = start[i] + g.ecount[i];
  g.gstart = start;
  return g;
}

class Engine {
  constructor(meta, buf) {
    this.meta = meta;
    const g = this.g = readSections(meta, buf), n = this.n = g.nodes.length / 2, m = this.m = g.eu.length;
    const at = this.at = new Uint32Array(n + 1);
    for (let i = 0; i < m; i++) { at[g.eu[i] + 1]++; at[g.ev[i] + 1]++; }
    for (let i = 0; i < n; i++) at[i + 1] += at[i];
    const fill = at.slice(0, n), to = this.to = new Uint32Array(2 * m), via = this.via = new Uint32Array(2 * m), w = this.w = new Uint16Array(2 * m);
    for (let i = 0; i < m; i++) {
      const u = g.eu[i], v = g.ev[i];
      let k = fill[u]++; to[k] = v; via[k] = i; w[k] = g.elen[i];
      k = fill[v]++; to[k] = u; via[k] = i; w[k] = g.elen[i];
    }
    this.binEdges();
    this.sets = new Map();
    this.cells = null;
  }

  /* edge shape as [x0,y0,x1,y1,...] in stored units */
  shape(e) {
    const { nodes, eu, ev, gstart, geom } = this.g, p = [nodes[2 * eu[e]], nodes[2 * eu[e] + 1]];
    for (let i = 2 * gstart[e]; i < 2 * gstart[e + 1]; i++) p.push(geom[i]);
    p.push(nodes[2 * ev[e]], nodes[2 * ev[e] + 1]);
    return p;
  }

  /* 100 m bins listing the edges that pass through each, for fast "nearest street" lookups */
  binEdges() {
    const U = this.meta.unit, B = this.B = 100 / U, nx = this.nx = Math.ceil(this.meta.width / 100) + 1, ny = this.ny = Math.ceil(this.meta.height / 100) + 1;
    const { nodes, eu, ev, gstart, geom } = this.g, count = new Uint32Array(nx * ny + 1);
    const each = f => {
      for (let e = 0; e < this.m; e++) {
        let x = nodes[2 * eu[e]], y = nodes[2 * eu[e] + 1], last = -1;
        const a = gstart[e], b = gstart[e + 1];
        for (let i = a; i <= b; i++) {
          const X = i < b ? geom[2 * i] : nodes[2 * ev[e]], Y = i < b ? geom[2 * i + 1] : nodes[2 * ev[e] + 1];
          const i0 = Math.min(x, X) / B | 0, i1 = Math.min(nx - 1, Math.max(x, X) / B | 0), j0 = Math.min(y, Y) / B | 0, j1 = Math.min(ny - 1, Math.max(y, Y) / B | 0);
          for (let j = j0; j <= j1; j++) for (let c = i0; c <= i1; c++) { const q = j * nx + c; if (q !== last) { f(q, e); last = q; } }
          x = X; y = Y;
        }
      }
    };
    each(q => count[q + 1]++);
    for (let i = 0; i < nx * ny; i++) count[i + 1] += count[i];
    const list = new Uint32Array(count[nx * ny]), fill = count.slice();
    each((q, e) => { list[fill[q]++] = e; });
    this.bin = count; this.binList = list;
  }

  /* nearest point on any walkable street: edge, distance along it from its first end, distance off it (decimetres) */
  snap(x, y, reach) {
    const { nodes, eu, ev, gstart, geom, elen } = this.g, { B, nx, ny, bin, binList } = this, U = this.meta.unit;
    const cx = Math.floor(x / B), cy = Math.floor(y / B), R = Math.ceil(reach / 100);
    let best = (reach / U) ** 2, be = -1, bi = 0, bt = 0;
    for (let r = 0; r <= R; r++) {
      if (be >= 0 && (r - 1) * B > Math.sqrt(best)) break;
      for (let j = Math.max(0, cy - r); j <= Math.min(ny - 1, cy + r); j++) {
        const edgeRow = j === cy - r || j === cy + r;
        for (let i = cx - r; i <= cx + r; i += edgeRow || r === 0 ? 1 : 2 * r) {
          if (i < 0 || i >= nx) continue;
          for (let q = bin[j * nx + i]; q < bin[j * nx + i + 1]; q++) {
            const e = binList[q], a = gstart[e], b = gstart[e + 1];
            let px = nodes[2 * eu[e]], py = nodes[2 * eu[e] + 1];
            for (let k = a; k <= b; k++) {
              const X = k < b ? geom[2 * k] : nodes[2 * ev[e]], Y = k < b ? geom[2 * k + 1] : nodes[2 * ev[e] + 1];
              const dx = X - px, dy = Y - py, L = dx * dx + dy * dy;
              let t = L ? ((x - px) * dx + (y - py) * dy) / L : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
              const d = (px + t * dx - x) ** 2 + (py + t * dy - y) ** 2;
              if (d < best) { best = d; be = e; bi = k - a; bt = t; }
              px = X; py = Y;
            }
          }
        }
      }
    }
    if (be < 0) return null;
    const p = this.shape(be); let along = 0, total = 0;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const L = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]), i = k / 2;
      if (i < bi) along += L; else if (i === bi) along += bt * L;
      total += L;
    }
    return { e: be, t: total ? Math.round(along / total * elen[be]) : 0, off: Math.round(Math.sqrt(best) * U * 10), f: total ? along / total : 0 };
  }

  toUnits(lat, lon) { const m = this.meta; return [(lon - m.west) * m.mx / m.unit, (lat - m.south) * m.my / m.unit]; }

  /* register a dataset: [{name, lat, lon, count}] ; returns how many places are too far from any street */
  setPlaces(id, places) {
    const s = { places, e: new Int32Array(places.length).fill(-1), t: new Uint16Array(places.length), off: new Uint16Array(places.length), byEdge: new Map() };
    let missed = 0;
    places.forEach((p, i) => {
      const [x, y] = this.toUnits(p.lat, p.lon), h = x >= 0 && y >= 0 && x * this.meta.unit <= this.meta.width && y * this.meta.unit <= this.meta.height && this.snap(x, y, 400);
      if (!h) { missed++; return; }
      s.e[i] = h.e; s.t[i] = h.t; s.off[i] = h.off;
      if (s.byEdge.has(h.e)) s.byEdge.get(h.e).push(i); else s.byEdge.set(h.e, [i]);
    });
    this.sets.set(id, s);
    return missed;
  }

  /* Dijkstra from every place at once. Each node keeps its nearest places until they add up to K.
     A bucket per decimetre replaces the priority queue. */
  spread(s, K) {
    const { n, at, to, w } = this, { eu, ev, elen } = this.g;
    if (!this.lab || this.lab.length < n * K) { this.lab = new Uint16Array(n * K); this.who = new Uint16Array(n * K); }
    const lab = this.lab, who = this.who, have = new Uint8Array(n), got = new Uint16Array(n);
    const cnt = Uint16Array.from(s.places, p => Math.min(1000, p.count || 1));
    const head = new Int32Array(LIMIT + 1).fill(-1);
    let cap = 1 << 20, nn = new Uint32Array(cap), ns = new Uint16Array(cap), nx = new Int32Array(cap), used = 0, free = -1;
    const push = (d, v, src) => {
      if (d > LIMIT || got[v] >= K) return;
      for (let i = v * K, z = i + have[v]; i < z; i++) if (who[i] === src) return;
      let q;
      if (free >= 0) { q = free; free = nx[q]; }
      else {
        if (used === cap) { cap *= 2; const a = new Uint32Array(cap), b = new Uint16Array(cap), c = new Int32Array(cap); a.set(nn); b.set(ns); c.set(nx); nn = a; ns = b; nx = c; }
        q = used++;
      }
      nn[q] = v; ns[q] = src; nx[q] = head[d]; head[d] = q;
    };
    for (let i = 0; i < s.places.length; i++) if (s.e[i] >= 0) {
      const e = s.e[i]; push(s.t[i] + s.off[i], eu[e], i); push(elen[e] - s.t[i] + s.off[i], ev[e], i);
    }
    for (let d = 0; d <= LIMIT; d++) {
      while (head[d] >= 0) {
        const q = head[d], v = nn[q], src = ns[q]; head[d] = nx[q]; nx[q] = free; free = q;
        if (got[v] >= K) continue;
        const b = v * K, h = have[v]; let dup = false;
        for (let i = b; i < b + h; i++) if (who[i] === src) { dup = true; break; }
        if (dup) continue;
        lab[b + h] = d; who[b + h] = src; have[v] = h + 1; got[v] += cnt[src];
        for (let k = at[v]; k < at[v + 1]; k++) push(d + Math.max(1, w[k]), to[k], src);
      }
    }
    return { lab, who, have, cnt };
  }

  /* lay the grid: every square is measured from its centre, unless no street comes within 150 m */
  setGrid(size) {
    const { width, height, unit } = this.meta, nx = Math.floor(width / size), ny = Math.floor(height / size), N = nx * ny;
    const c = { size, nx, ny, e: new Int32Array(N).fill(-1), t: new Uint16Array(N), off: new Uint16Array(N) };
    for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
      const h = this.snap((i + .5) * size / unit, (j + .5) * size / unit, 150);
      if (h) { c.e[q] = h.e; c.t[q] = h.t; c.off[q] = h.off; }
    }
    this.cells = c;
    return { size, nx, ny, edge: c.e };
  }

  /* walking distance from every square to its nearest K places, nearest first (65535 = none within an hour) */
  gridDistances(id, K) {
    const s = this.sets.get(id), c = this.cells, N = c.nx * c.ny, { eu, ev, elen } = this.g, out = new Uint16Array(N * K).fill(65535);
    const { lab, who, have, cnt } = this.spread(s, K), D = [], S = [];
    for (let q = 0; q < N; q++) {
      const e = c.e[q]; if (e < 0) continue;
      D.length = S.length = 0;
      const add = (d, src) => {
        const i = S.indexOf(src);
        if (i >= 0) { if (D[i] <= d) return; D.splice(i, 1); S.splice(i, 1); }
        let p = D.length; while (p && D[p - 1] > d) p--;
        D.splice(p, 0, d); S.splice(p, 0, src);
      };
      const u = eu[e], v = ev[e], t = c.t[q], r = elen[e] - t, off = c.off[q];
      for (let i = u * K; i < u * K + have[u]; i++) add(lab[i] + t, who[i]);
      for (let i = v * K; i < v * K + have[v]; i++) add(lab[i] + r, who[i]);
      const here = s.byEdge.get(e); if (here) for (const i of here) add(Math.abs(s.t[i] - t) + s.off[i], i);
      for (let i = 0, k = 0; i < D.length && k < K; i++) for (let z = cnt[S[i]]; z && k < K; z--) out[q * K + k++] = Math.min(65534, D[i] + off);
    }
    return out;
  }

  /* everything reachable from one point, and the walking path to the closest places of each dataset */
  spot(lat, lon, wants) {
    const [x, y] = this.toUnits(lat, lon), h = this.snap(x, y, 400);
    if (!h) return null;
    const { at, to, w, via } = this, { eu, ev, elen } = this.g;
    if (!this.sd) { this.sd = new Uint16Array(this.n); this.sp = new Int32Array(this.n); }
    const dist = this.sd.fill(65535), prev = this.sp, buckets = new Map();
    const push = (d, v, e) => { if (d < dist[v] && d <= LIMIT) { dist[v] = d; prev[v] = e; const b = buckets.get(d); if (b) b.push(v); else buckets.set(d, [v]); } };
    push(h.t, eu[h.e], -1); push(elen[h.e] - h.t, ev[h.e], -1);
    for (let d = 0; d <= LIMIT && buckets.size; d++) {
      const b = buckets.get(d); if (!b) continue;
      for (let i = 0; i < b.length; i++) { const v = b[i]; if (dist[v] === d) for (let k = at[v]; k < at[v + 1]; k++) push(d + Math.max(1, w[k]), to[k], via[k]); }
      buckets.delete(d);
    }
    const out = {};
    for (const { id, k } of wants) {
      const s = this.sets.get(id); if (!s) continue;
      const near = [];
      for (let i = 0; i < s.places.length; i++) {
        const e = s.e[i]; if (e < 0) continue;
        const a = dist[eu[e]] + s.t[i], b = dist[ev[e]] + elen[e] - s.t[i], c = e === h.e ? Math.abs(s.t[i] - h.t) : 1e9, d = Math.min(a, b, c);
        if (d <= LIMIT) near.push([d + s.off[i] + h.off, i, c === d ? 0 : a === d ? 1 : 2]);
      }
      near.sort((p, q) => p[0] - q[0]);
      const list = []; let got = 0;
      for (const [d, i] of near) { if (got >= k) break; const n = s.places[i].count || 1; got += n; list.push({ d, i, n }); }
      out[id] = { list, path: near.length ? this.path(h, s, near[0], x, y) : null };
    }
    return out;
  }

  path(h, s, [, i, end], x, y) {
    const { eu, ev } = this.g, U = s.places[i], goal = this.toUnits(U.lat, U.lon), e = s.e[i], L = this.g.elen;
    const cut = (e, f0, f1) => {                       // part of an edge between two fractions of its length
      let p = this.shape(e); const rev = f0 > f1; if (rev) [f0, f1] = [f1, f0];
      const seg = [0]; for (let k = 2; k < p.length; k += 2) seg.push(seg[seg.length - 1] + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]));
      const T = seg[seg.length - 1] || 1, a = f0 * T, b = f1 * T, at = d => { let k = 1; while (k < seg.length - 1 && seg[k] < d) k++; const q = (d - seg[k - 1]) / (seg[k] - seg[k - 1] || 1); return [p[2 * k - 2] + q * (p[2 * k] - p[2 * k - 2]), p[2 * k - 1] + q * (p[2 * k + 1] - p[2 * k - 1])]; };
      const r = [at(a)]; seg.forEach((d, k) => { if (d > a && d < b) r.push([p[2 * k], p[2 * k + 1]]); }); r.push(at(b));
      return rev ? r.reverse() : r;
    };
    const fs = s.t[i] / (L[e] || 1), fh = h.t / (L[h.e] || 1);
    if (!end) return [[x, y], ...cut(e, fh, fs), goal].flat();
    let v = end === 1 ? eu[e] : ev[e]; const back = [cut(e, end === 1 ? 0 : 1, fs)];
    while (this.sp[v] >= 0) { const q = this.sp[v], u = eu[q] === v ? ev[q] : eu[q]; back.push(cut(q, u === eu[q] ? 0 : 1, u === eu[q] ? 1 : 0)); v = u; }
    back.push(cut(h.e, fh, v === eu[h.e] ? 0 : 1));
    return [[x, y], ...back.reverse().flat(), goal].flat();
  }
}

if (typeof module !== "undefined") module.exports = { Engine, readSections, LIMIT };
else if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  let eng;
  onmessage = ({ data: [no, op, ...a] }) => {
    try {
      let r, move = [];
      if (op === "load") { eng = new Engine(a[0], a[1]); r = true; }
      else { r = eng[op](...a); if (op === "gridDistances") move = [r.buffer]; }
      postMessage([no, r], move);
    } catch (err) { postMessage([no, null, String(err && err.stack || err)]); }
  };
}
