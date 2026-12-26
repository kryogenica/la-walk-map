"use strict";
{
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); for (const k in props) if (k.includes("-")) n.setAttribute(k, props[k]); n.append(...kids.filter(k => k != null)); return n; };

/* Weights: c.w is relative and null means "not set", which counts as 1. People see shares of 100% among the categories that are on,
   so switching one off never changes the stored numbers, and switching it back restores every share. */
const wt = c => c.w ?? 1, OLD = { supermarkets: 9, shops: 8, coffee: 6, gyms: 6, rail: 7, bus: 4, parks: 6, hikes: 3 };  // OLD: the 0 to 10 defaults of earlier saves

/* Starter categories. good = minutes for full points, max = minutes at which points reach zero, k = how many places count. */
const STARTERS = [
  { id: "supermarkets", name: "Supermarkets", unit: "stores", good: 5, max: 20, k: 1 },
  { id: "shops", name: "Busy areas", unit: "areas", good: 3, max: 12, k: 1, kinds: ["major", "busy"], show: true, far: 130 },   // good and max in blocks of `far` metres, from the edge of the shading
  { id: "coffee", name: "Coffee shops", unit: "shops", good: 5, max: 15, k: 3 },
  { id: "gyms", name: "Gyms", unit: "gyms", good: 10, max: 30, k: 1, kinds: ["la-fitness"] },
  { id: "rail", name: "Metro rail entrances", unit: "entrances", good: 6, max: 20, k: 1 },
  { id: "bus", name: "Frequent bus stops", unit: "stops", good: 4, max: 12, k: 1 },
  { id: "parks", name: "Parks", unit: "ways in", good: 5, max: 20, k: 1 },
  { id: "hikes", name: "Trailheads", unit: "trailheads", good: 15, max: 45, k: 1 },
  { id: "parking", name: "Street parking", unit: "spaces", good: 0, max: 0, k: 1, kinds: ["free", "permit"], far: 200 }];  // not a walk: see the parking section
const FIELDS = ["name", "unit", "w", "good", "max", "k", "must", "on", "show", "base", "order", "added", "removed", "kinds", "far"];
/* Kinds a starter list is split into, to tick in the category's own tab; the ids are the first column of its CSV (pipeline/gyms.py, busy.py). */
const KINDS = { parking: [["Count these", [["free", "Free curb spaces"], ["permit", "Permit streets, for when you live there"], ["meter", "Metered spaces"]]]], shops: [["Levels", [["major", "Busiest, like Old Pasadena or Abbot Kinney"], ["busy", "Busy, like Echo Park or Belmont Shore"], ["local", "Smaller strips, and the edges of the busy ones"]]]], gyms: [
  ["Budget", [["planet", "Planet Fitness"], ["crunch", "Crunch Fitness"], ["eos", "EōS Fitness"], ["fitness19", "Fitness 19"], ["chuze", "Chuze Fitness"], ["blink", "Blink Fitness"]]],
  ["Mid-range", [["la-fitness", "LA Fitness"], ["24hour", "24 Hour Fitness"], ["ymca", "YMCA"], ["anytime", "Anytime Fitness"], ["golds", "Gold’s Gym"], ["ufc", "UFC Gym"], ["snap", "Snap Fitness"], ["powerhouse", "Powerhouse"], ["worldgym", "World Gym"], ["curves", "Curves"]]],
  ["Premium", [["equinox", "Equinox"], ["johnreed", "John Reed"], ["clubstudio", "Club Studio"], ["bay", "Bay Club"]]],
  ["Independent", [["independent", "Mom and pop gyms"], ["private", "Private and personal training"], ["studio", "Yoga, pilates and boxing studios"]]],
  ["Class chains", [["orangetheory", "Orangetheory"], ["f45", "F45"], ["barrys", "Barry’s"], ["crossfit", "CrossFit"], ["clubpilates", "Club Pilates"], ["purebarre", "Pure Barre"], ["corepower", "CorePower Yoga"], ["solidcore", "[solidcore]"], ["cycling", "Cycling and rowing"], ["boxing", "Boxing"]]]] };
const kindName = id => Object.values(KINDS).flat().flatMap(g => g[1]).find(k => k[0] === id)?.[1];
const KINDTEXT = { parking: ["Which spaces count", "Estimated legal spaces in the City of LA."], shops: ["How busy", "Streets and centers packed with restaurants, bars and shops. The nearest one at a level you tick is scored."], gyms: ["Which gyms count", "The nearest one you tick is the one scored."] };
const ticked = c => c.base && KINDS[c.id] ? c.kinds : [];
/* Map symbols: a colour and an icon drawn in a 24-unit box. Your own categories take a colour from SPARE and show their first letter. */
const MARKS = {
  supermarkets: ["#6a2fb0", "M4 5h2.5l2 10h9l2-7.5H7.5M10 19h.01M16.5 19h.01"],
  shops: ["#a3155f", "M5.5 9h13l1 11h-15zM9 9V7.5a3 3 0 0 1 6 0V9"],
  coffee: ["#6d4320", "M5 8h11v6.5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 9.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 5V4M12.5 5V4"],
  gyms: ["#0b6670", "M8 12h8M8 7v10M5 9v6M16 7v10M19 9v6"],
  rail: ["#274b9f", "M7.5 5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM6.5 11h11M9 16l-2 3.5M15 16l2 3.5"],
  bus: ["#353a45", "M6 5h12v12H6zM6 11.5h12M8.5 17v2M15.5 17v2"],
  parks: ["#1f6a30", "M12 20v-6M12 4l5.5 10h-11z"],
  hikes: ["#8f3d00", "M3.5 18.5 10 7l3.5 6 2-2.5 5 8z"],
  parking: ["#5c5c1f", "M8.5 20V5h5a4.5 4.5 0 0 1 0 9h-5"]
};
const SPARE = ["#3a3fa8", "#7d1f2e", "#4c5a00", "#5a3a75", "#005d86", "#7a4a00"];
const markOf = c => MARKS[c.id] || [SPARE[[...c.id].reduce((n, x) => n * 31 + x.charCodeAt(0) >>> 0, 7) % SPARE.length], null];
const KM = 1.60934;
let cats = STARTERS.map((c, i) => ({ w: null, must: false, on: true, show: false, base: true, starter: true, order: i, added: [], removed: [], ...c }));
let pins = [], conf = { speed: 4.8, size: 200, palette: "bluered", legend: true, cut: { on: false, at: {} }, home: { on: false, dots: "both", far: 200, minus: true, pts: 100 } };
let meta, G, shapes, transit = null, busyAreas = null, park = null, hoodOf, grid = null, total = null, top1 = 1, areas = [];
let spot = null, colour = "all", editing = null, adding = false, focusLeg = null;
const files = {};                                       // starter places by category id
const cat = id => cats.find(c => c.id === id);
const key = p => p.name + "|" + p.lat + "|" + p.lon;
const places = c => { const gone = new Set(c.removed); return [...(c.base && files[c.id] || []).filter(p => (!p.kind || c.kinds.includes(p.kind)) && !gone.has(key(p))), ...c.added]; };
const tally = c => c.list ? c.id === "shops" ? new Set(c.list.map(p => p.name)).size : c.list.reduce((s, p) => s + (p.count || 1), 0) : 0;
const mins = dm => dm / 10 / (conf.speed * 1000 / 60);
const BLOCK = STARTERS.find(c => c.id === "shops").far, inMin = c => c.id === "shops" ? [c.good, c.max].map(n => n * BLOCK / (conf.speed * 1000 / 60)) : [c.good, c.max];   // where points start to fade and run out, in minutes
const points = (m, c) => { const [g, z] = inMin(c); return m <= g ? 1 : m >= z ? 0 : (z - m) / (z - g); };
const blocks = dm => { const n = Math.round(dm / 10 / BLOCK); return n < 1 ? "under a block" : n === 1 ? "1 block" : n + " blocks"; };
const showMin = m => m < 1 ? "under 1 min" : Math.round(m) + " min";

/* ---------- worker ---------- */
const worker = new Worker("engine.js"), calls = new Map(); let callNo = 0;
worker.onmessage = ({ data: [no, r, err] }) => { const [ok, bad] = calls.get(no); calls.delete(no); err ? bad(Error(err)) : ok(r); };
const ask = (op, ...a) => new Promise((ok, bad) => { calls.set(++callNo, [ok, bad]); worker.postMessage([callNo, op, ...a]); });
let pending = 0;
const busy = (d, text) => { pending += d; $("busy").hidden = !pending; if (text) $("busy").textContent = text; };

const plain = v => JSON.stringify(v, (_, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);

/* ---------- saving: the artifact's database, or this browser if there is none ---------- */
const store = {
  db: null, last: {}, timers: {},
  async open() {
    try { this.db = await Promise.race([window.claude?.use?.("db") ?? null, new Promise(r => setTimeout(r, 10000, null))]); } catch { this.db = null; }
    if (!this.db) { try { const s = JSON.parse(localStorage.getItem("la-walk-map") || "{}"); for (const p in s) this.take(p, s[p]); } catch {} this.ready = true; return; }
    for (const col of ["categories", "spots", "settings"]) await new Promise(done => {
      const t = setTimeout(done, 10000);
      try {
        this.db.collection(col).onSnapshot(s => {
          for (const d of s.docs) this.take(col + "/" + d.id, d.data());
          if (s.metadata?.fromCache !== true) { this.ready = true; const ids = new Set(s.docs.map(d => d.id)); this.dropped(col, ids); }
          clearTimeout(t); done();
        }, () => { clearTimeout(t); done(); this.warn(); });
      } catch { clearTimeout(t); done(); }
    });
  },
  warn() { toast("Couldn’t reach saved data. Changes may not be kept."); },
  take(path, data) {
    const j = plain(data); if (data == null || this.last[path] === j || this.timers[path]) return; this.last[path] = j;
    const [col, id] = path.split("/"), d = JSON.parse(j);
    if (col === "settings") { conf = { ...conf, speed: +d.speed || 4.8, size: [100, 200, 400].includes(+d.size) ? +d.size : 200, palette: palette(d.palette), legend: d.legend !== false, cut: { on: !!d.cut?.on, at: Object.fromEntries(Object.entries(d.cut?.at || {}).filter(([, v]) => isFinite(v))) }, home: { on: !!d.home?.on, dots: ["count", "reports"].includes(d.home?.dots) ? d.home.dots : "both", far: Math.max(10, Math.min(400, +d.home?.far || 200)), minus: d.home?.minus !== false, pts: Math.max(0, Math.min(100, +(d.home?.pts ?? 100) || 0)) } }; }
    if (col === "spots") { pins = pins.filter(p => p.id !== id); if (!d.deleted) pins.push({ id, name: String(d.name), lat: +d.lat, lon: +d.lon }); }
    if (col === "categories") {
      let c = cat(id); if (d.deleted) { cats = cats.filter(x => x !== c); } else {
        if (!c) cats.push(c = { id, must: false, on: true, show: false, base: false, order: 99, added: [], removed: [], w: null, good: 5, max: 20, k: 1, unit: "places", name: id });
        for (const f of FIELDS) if (f in d) c[f] = d[f];
        if (KINDS[id]) {
          const first = STARTERS.find(x => x.id === id); if (!Array.isArray(d.kinds)) {   // saves from when these were LA Fitness alone, and the 20 nearest shops
            c.kinds = first.kinds; if (id === "gyms" && c.name === "LA Fitness") c.name = first.name;
            if (id === "shops") { if (c.name === "Shops and restaurants") c.name = first.name; if (c.good === 4 && c.max === 15) c.max = 20; c.unit = first.unit; c.k = 1; c.show = true; c.removed = []; }
          }
          if (id === "shops" && d.far !== BLOCK) { c.good = first.good; c.max = Math.max(first.good + 1, Math.min(24, Math.round(c.max * 80 / BLOCK))); c.far = BLOCK; c.k = 1; }   // saved when it was in minutes
          if (id === "parking") c.far = Math.max(50, Math.min(400, +c.far || 200));
          const known = KINDS[id].flatMap(g => g[1].map(k => k[0])); c.kinds = c.kinds.filter(k => known.includes(k));
        }
        if (!("w" in d) && "weight" in d) c.w = d.weight === (OLD[id] ?? 5) ? null : d.weight / 6;
        c.w = c.w == null || !(c.w >= 0) ? null : +c.w;
        c.added = (c.added || []).map(p => ({ name: String(p.name), lat: +p.lat, lon: +p.lon })).filter(p => isFinite(p.lat) && isFinite(p.lon));
        cats.sort((a, b) => a.order - b.order);
      }
    }
    if (booted) changedElsewhere();
  },
  dropped(col, ids) { if (col === "spots" && booted) { const n = pins.length; pins = pins.filter(p => ids.has(p.id) || this.timers["spots/" + p.id] || !this.last["spots/" + p.id]); if (pins.length !== n) drawPins(); } },
  put(path, data) {
    clearTimeout(this.timers[path]);
    this.timers[path] = setTimeout(async () => {
      const j = plain(data); delete this.timers[path]; if (this.last[path] === j) return; this.last[path] = j;
      try {
        if (this.db) { const [c, id] = path.split("/"); await this.db.collection(c).doc(id).set(JSON.parse(j)); }
        else { const s = JSON.parse(localStorage.getItem("la-walk-map") || "{}"); s[path] = JSON.parse(j); localStorage.setItem("la-walk-map", JSON.stringify(s)); }
      } catch { delete this.last[path]; this.warn(); }
    }, 700);
  },
  cat(c) { this.put("categories/" + c.id, Object.fromEntries(FIELDS.map(f => [f, c[f]]))); }
};
let booted = false, elsewhere;
const changedElsewhere = () => { clearTimeout(elsewhere); elsewhere = setTimeout(async () => { drawPins(); setInputs(); recolour(); if (grid.size !== conf.size) await layGrid(); await refresh(cats.filter(c => c.sig !== sig(c))); if (!editing) drawCats(); }, 200); };

let toastT;
function toast(text, undo) {
  $("toast").replaceChildren(text, ...(undo ? [el("button", { textContent: "Undo", onclick: () => { undo(); $("toast").hidden = true; } })] : []));
  $("toast").hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $("toast").hidden = true, undo ? 8000 : 5000);
}

/* ---------- scoring ---------- */
const sig = c => JSON.stringify([c.base, c.kinds, c.far, c.added, c.removed, c.k, conf.size]);
async function refresh(list) {                          // re-measure the categories whose places changed
  for (const c of [...list].sort((a, b) => wt(b) - wt(a))) {
    const s = sig(c); c.sig = s; if (c.id === "parking") { c.pts = null; rescore(); continue; }
    busy(1, "Walking to " + c.name + "…");
    try {
      c.list = places(c);
      const missed = await ask("setPlaces", c.id, c.list.map(p => ({ lat: p.lat, lon: p.lon, count: p.count || 1 })));
      c.missed = missed;
      const d = c.list.length ? await ask("gridDistances", c.id, c.k) : null;
      if (c.sig === s && cats.includes(c)) { c.dist = d; c.dk = c.k; c.pts = null; rescore(); }
    } catch (e) { console.error(e); toast("Couldn’t measure " + c.name + "."); }
    finally { busy(-1); }
  }
  if (spot) inspect(spot.lat, spot.lon, true);
}
function measure(c) {
  if (c.id === "parking") return measurePark(c);
  const N = grid.nx * grid.ny, out = c.pts = new Float32Array(N), K = c.dk, d = c.dist, k = 1 / (conf.speed * 10000 / 60);
  const [g, m] = inMin(c), r = 1 / Math.max(.01, m - g);
  for (let q = 0; q < N; q++) { let s = 0; for (let i = q * K; i < q * K + K; i++) { const t = d[i] * k; if (d[i] === 65535 || t >= m) break; s += t <= g ? 1 : (m - t) * r; } out[q] = s / K; }
}
const live = () => cats.filter(c => c.on && (c.id === "parking" ? park : c.dist) && wt(c) > 0);
let scoreT;
const rescore = () => { cancelAnimationFrame(scoreT); scoreT = requestAnimationFrame(doScore); };
function doScore() {
  if (!grid) return;
  const N = grid.nx * grid.ny, use = live(); total = new Float32Array(N).fill(-2);
  for (const c of use) if (!c.pts) measure(c);
  top1 = 1; const less = minusGrid();
  for (let q = 0; q < N; q++) {
    if (grid.edge[q] < 0) continue;
    let s = 0, w = 0; for (const c of use) { const p = c.pts[q]; if (p < 0) continue; if (c.must && !p) { s = -1; break; } s += p * wt(c); w += wt(c); }   // under 0: no data, so the others share its weight
    total[q] = s < 0 || !w && use.length ? -1 : Math.max(0, 100 * s / (w || 1) - less[q]); if (total[q] > top1) top1 = total[q];
  }
  rank(); paint(); drawAreas(); drawPins(); drawKey(); if (spot) drawSpot();
}
function rank() {
  const by = new Map();
  for (let q = 0; q < total.length; q++) { if (total[q] < 0 || G.ecls[grid.edge[q]] === 7) continue; const h = hoodOf[G.eu[grid.edge[q]]]; if (h === 65535) continue; if (!by.has(h)) by.set(h, []); by.get(h).push(q); }
  const need = 12 * (200 / grid.size) ** 2;
  areas = [];
  for (const [h, qs] of by) if (qs.length >= need) {
    qs.sort((a, b) => total[b] - total[a]); const n = Math.ceil(qs.length / 5); let s = 0, x = 0, y = 0;
    for (let i = 0; i < n; i++) { s += total[qs[i]]; x += qs[i] % grid.nx; y += qs[i] / grid.nx | 0; }
    areas.push({ h, score: s / n, q: qs[0], x: (x / n + .5) * grid.size, y: (y / n + .5) * grid.size });
  }
  areas.sort((a, b) => b.score - a.score); areas.length = Math.min(areas.length, 12);
}
const hoodName = h => h === 65535 || !shapes.hoods[h] ? "Unnamed area" : shapes.hoods[h][0];
const hoodCity = h => { const s = shapes.hoods[h]; return s && s[4] && s[4] !== s[0] ? s[4] : ""; };
const cellLL = q => ({ lat: meta.south + ((q / grid.nx | 0) + .5) * grid.size / meta.my, lon: meta.west + (q % grid.nx + .5) * grid.size / meta.mx });

/* ---------- map ---------- */
const cv = $("cv"), cx = cv.getContext("2d"), heat = document.createElement("canvas"), hx = heat.getContext("2d");
let W = 0, H = 0, dpr = 1, view = null, C = {}, still = null, tiles, nxT, nyT, paths = {};
const TILE = 1500, sx = x => (x - view.x) * view.s + W / 2, sy = y => H / 2 - (y - view.y) * view.s;
const mx = px => (px - W / 2) / view.s + view.x, my = py => (H / 2 - py) / view.s + view.y;
const toM = (lat, lon) => [(lon - meta.west) * meta.mx, (lat - meta.south) * meta.my];
const toLL = (x, y) => ({ lat: meta.south + y / meta.my, lon: meta.west + x / meta.mx });
/* Map colours, five stops from lowest score to highest. Add an entry here and it appears in the legend's menu; the first is the default. */
const RAMPS = {
  bluered: { name: "Blue to red", light: [[49, 84, 165], [116, 173, 209], [255, 243, 186], [244, 109, 67], [178, 10, 38]], dark: [[44, 72, 160], [84, 150, 200], [245, 225, 160], [240, 100, 60], [214, 28, 40]] },
  pink: { name: "Pink", light: [[245, 225, 234], [240, 170, 201], [219, 97, 154], [168, 24, 98], [92, 5, 51]], dark: [[45, 27, 38], [101, 28, 67], [172, 38, 107], [240, 92, 162], [255, 199, 224]] }
};
const palette = id => Object.hasOwn(RAMPS, id) ? id : Object.keys(RAMPS)[0];
const dark = () => getComputedStyle(document.documentElement).colorScheme.trim() === "dark" || (getComputedStyle(document.documentElement).colorScheme.includes(" ") && matchMedia("(prefers-color-scheme:dark)").matches);
function readColours() {
  const probe = el("i"); document.body.append(probe);
  for (const k of ["bg", "ink", "dim", "land", "water", "green", "park", "parkink", "road", "fwy", "hot"]) { probe.style.color = `var(--${k})`; C[k] = getComputedStyle(probe).color; }
  probe.remove(); C.ramp = RAMPS[palette(conf.palette)][dark() ? "dark" : "light"];
}
const shade = v => { const p = Math.max(0, Math.min(.9999, v)) * 4, i = p | 0, f = p - i, a = C.ramp[i], b = C.ramp[i + 1]; return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]; };
/* the cutoff: a score, or minutes when the map is coloured by one category; anything worse takes the lowest colour */
const byPoints = { parking: "parking", shops: "blocks" }, walkTo = () => byPoints[colour] ? null : cat(colour);   // coloured by points, not minutes; the names are where the cutoff is saved
const cutAt = () => { const c = walkTo(); return byPoints[colour] ? conf.cut.at[byPoints[colour]] ?? 50 : c ? Math.min(conf.cut.at[c.id] ?? c.max, Math.round(c.max * 1.5)) : conf.cut.at.all ?? 50; };
function drawCut() {
  const c = walkTo(), top = c ? Math.round(c.max * 1.5) : byPoints[colour] ? 100 : Math.round(top1), at = Math.min(cutAt(), top), r = $("cut"), p = 100 * (c ? top - at : at) / top, on = conf.cut.on;
  r.max = top; r.value = c ? top - at : at; r.className = on ? "" : "off"; r.setAttribute("aria-valuetext", c ? `${at} minutes` : `score ${at}`);
  $("cuton").checked = on; $("cutt").textContent = c ? `Cut off past ${at} min` : `Cut off below ${at}`;
  const rgb = a => `rgb(${a.map(Math.round)})`, stops = C.ramp.map((a, i) => [i * 25, rgb(a)]).filter(([x]) => !on || x > p).map(([x, a]) => `${a} ${x}%`);
  $("ramp").style.background = `linear-gradient(90deg,${on ? [`${rgb(C.ramp[0])} 0 ${p}%`, `${rgb(shade(p / 100))} ${p}%`, ...stops] : stops})`;
}
const setCut = o => { conf.cut = { ...conf.cut, ...o }; store.put("settings/main", { ...conf }); drawCut(); paint(); };
$("cut").oninput = e => { const c = walkTo(), v = +e.target.value; setCut({ on: true, at: { ...conf.cut.at, [byPoints[colour] || colour]: c ? +e.target.max - v : v } }); };
const foldKey = () => { $("keybody").hidden = !conf.legend; $("key").classList.toggle("shut", !conf.legend); $("keyb").setAttribute("aria-expanded", conf.legend); $("keyb").title = conf.legend ? "Hide the legend" : "Show the legend"; };
$("keyb").onclick = () => { conf.legend = !conf.legend; store.put("settings/main", { ...conf }); foldKey(); if (view) draw(); };
$("cuton").onchange = e => setCut({ on: e.target.checked });
function paint() {                                      // colour the squares into a one-pixel-per-square image
  if (!grid || !total) return;
  const { nx, ny } = grid, im = hx.canvas.width === nx && hx.canvas.height === ny ? hx.createImageData(nx, ny) : (heat.width = nx, heat.height = ny, hx.createImageData(nx, ny)), c = cat(colour), lut = [], cut = conf.cut.on ? cutAt() : null;
  for (let i = 0; i <= 255; i++) lut.push(shade(i / 255));
  for (let j = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, q++) {
    let v = -1;
    if (colour === "all") v = total[q] < 0 ? -1 : cut !== null && Math.round(total[q]) < cut ? 0 : total[q] / top1;
    else if (c && byPoints[c.id]) { if (c.id === "parking" ? !park : !c.dist) continue; if (!c.pts) measure(c); const p = c.pts[q]; v = grid.edge[q] < 0 || p < 0 ? -1 : cut !== null && Math.round(100 * p) < cut ? 0 : p; }
    else if (c?.dist) { const d = c.dist[q * c.dk]; v = grid.edge[q] < 0 ? -1 : d === 65535 || cut !== null && Math.round(mins(d)) > cut ? 0 : Math.max(0, 1 - mins(d) / (c.max * 1.5)); }
    if (v < 0) continue;                                 // blank means ruled out, or no street to walk on
    const o = ((ny - 1 - j) * nx + i) * 4, k = lut[Math.min(255, v * 255 | 0)]; im.data[o] = k[0]; im.data[o + 1] = k[1]; im.data[o + 2] = k[2]; im.data[o + 3] = 225;
  }
  hx.putImageData(im, 0, 0); draw();
}
function drawKey() {
  const c = cat(colour);
  $("keyt").textContent = c?.id === "parking" ? "Street parking (blank = no estimate)" : c?.id === "shops" ? `Distance to: ${c.name}` : c ? `Walk to the nearest: ${c.name}` : "Overall score" + (cats.some(x => x.must && x.on && x.dist) ? " (blank = ruled out)" : "");
  $("busk").hidden = !shown("bus"); $("busyk").hidden = !shown("shops"); if (shown("shops")) $("busyk").replaceChildren(...BUSY.map(([k, col], i) => cat("shops").kinds.includes(k) ? el("span", {}, el("i", { style: `background:${col}` }), ["Busiest", "Busy", "Smaller strips"][i]) : ""));
  $("parkk").hidden = !shown("parking"); foldKey();
  $("k0").textContent = c?.id === "parking" ? "hard" : c?.id === "shops" ? `${c.max}+ blocks` : c ? Math.round(c.max * 1.5) + "+ min" : "0"; $("k1").textContent = c?.id === "parking" ? "easy" : c?.id === "shops" ? `within ${c.good}` : c ? "0 min" : Math.round(top1); drawCut();
}
function indexRoads() {
  nxT = Math.ceil(meta.width / TILE) + 1; nyT = Math.ceil(meta.height / TILE) + 1;
  const m = G.eu.length, T = nxT * nyT, at = new Uint32Array(9 * T + 1), id = new Uint32Array(m);
  for (let e = 0; e < m; e++) { const n = G.eu[e] * 2, t = (G.nodes[n + 1] * meta.unit / TILE | 0) * nxT + (G.nodes[n] * meta.unit / TILE | 0); id[e] = (G.ecls[e]) * T + t; at[id[e] + 1]++; }
  for (let i = 0; i < 9 * T; i++) at[i + 1] += at[i];
  const f = at.slice(), list = new Uint32Array(m); for (let e = 0; e < m; e++) list[f[id[e]]++] = e;
  tiles = { at, list, T };
  const poly = rs => { const p = new Path2D(); for (const r of rs) for (const h of r) { p.moveTo(h[0], h[1]); for (let i = 2; i < h.length; i += 2) p.lineTo(h[i], h[i + 1]); p.closePath(); } return p; };
  paths.water = poly(shapes.water); paths.green = poly(shapes.green); paths.shut = poly(shapes.shut); paths.calm = poly(shapes.calm); paths.fwy = new Path2D();
  let k = 0; for (const n of G.fcount) { for (let i = 0; i < n; i++, k++) i ? paths.fwy.lineTo(G.fgeom[2 * k], G.fgeom[2 * k + 1]) : paths.fwy.moveTo(G.fgeom[2 * k], G.fgeom[2 * k + 1]); }
}
function* seen(cls) {
  const pad = 700, a = Math.max(0, (mx(0) - pad) / TILE | 0), b = Math.min(nxT - 1, (mx(W) + pad) / TILE | 0), c = Math.max(0, (my(H) - pad) / TILE | 0), d = Math.min(nyT - 1, (my(0) + pad) / TILE | 0);
  for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) { const t = cls * tiles.T + j * nxT + i; for (let k = tiles.at[t]; k < tiles.at[t + 1]; k++) yield tiles.list[k]; }
}
let raf = 0, idle = 0;
const draw = () => { still = null; if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
function glide() {                                      // while moving, slide the last picture; redraw when it settles
  if (!raf) raf = requestAnimationFrame(() => {
    raf = 0; if (!still) return render();
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = C.land; cx.fillRect(0, 0, cv.width, cv.height);
    const z = view.s / still.v.s; cx.drawImage(still.im, dpr * (W / 2 + (still.v.x - view.x) * view.s - W / 2 * z), dpr * (H / 2 - (still.v.y - view.y) * view.s - H / 2 * z), cv.width * z, cv.height * z);
  });
  clearTimeout(idle); idle = setTimeout(() => { still = null; draw(); }, 110);
}
const hold = () => { if (!still) { const im = document.createElement("canvas"); im.width = cv.width; im.height = cv.height; im.getContext("2d").drawImage(cv, 0, 0); still = { im, v: { ...view } }; } };
function render() {
  if (!view || !tiles) return;
  const s = view.s, U = meta.unit, k = s * U * dpr, world = () => cx.setTransform(k, 0, 0, -k, dpr * sx(0), dpr * sy(0)), flat = () => cx.setTransform(dpr, 0, 0, dpr, 0, 0), px = n => n / (s * U);
  flat(); cx.globalAlpha = 1; cx.fillStyle = C.land; cx.fillRect(0, 0, W, H);
  world(); cx.fillStyle = C.green; cx.fill(paths.calm); cx.fillStyle = C.water; cx.fill(paths.water, "evenodd");
  if (grid && total) { flat(); cx.imageSmoothingEnabled = false; const g = grid.size * s; cx.drawImage(heat, sx(0), sy(grid.ny * grid.size), grid.nx * g, grid.ny * g); }
  world(); cx.fillStyle = C.park; cx.fill(paths.green, "evenodd"); cx.lineCap = cx.lineJoin = "round"; if (s > .1) { cx.strokeStyle = C.parkink; cx.lineWidth = px(1.5); cx.stroke(paths.green); cx.setLineDash([px(5), px(4)]); cx.stroke(paths.shut); cx.setLineDash([]); } cx.strokeStyle = C.road;
  const lines = (cls, w, a, dash) => {
    cx.beginPath(); const { nodes, eu, ev, gstart, geom } = G;
    for (const e of seen(cls)) { cx.moveTo(nodes[2 * eu[e]], nodes[2 * eu[e] + 1]); for (let i = gstart[e]; i < gstart[e + 1]; i++) cx.lineTo(geom[2 * i], geom[2 * i + 1]); cx.lineTo(nodes[2 * ev[e]], nodes[2 * ev[e] + 1]); }
    cx.globalAlpha = a; cx.lineWidth = px(w); cx.setLineDash(dash ? dash.map(px) : []); cx.stroke();
  };
  const z = Math.min(1, s / .5);
  if (s > .28) { lines(8, 1, .45); lines(6, .8, .6, [3, 3]); }
  if (s > .1) { lines(7, 1, .7, [4, 3]); lines(5, 1.4, .8); }
  if (s > .075) lines(4, .5 + 5 * z, s > .2 ? .8 : .5);
  if (s > .035) lines(3, .7 + 7 * z, .8);
  if (s > .02) lines(2, .7 + 9 * z, .85);
  lines(1, .8 + 10 * z, .9); cx.setLineDash([]);
  cx.globalAlpha = .9; cx.strokeStyle = C.fwy; cx.lineWidth = px(1.6 + 8 * z); cx.stroke(paths.fwy); cx.globalAlpha = 1;
  if (home && conf.home.on) drawHome(s, world, flat);
  if (shown("shops")) drawBusy(s, world, px);
  if (shown("parking")) drawPark(s);
  if (shown("bus")) drawBus(s, world, px);
  if (shown("parks")) { world(); cx.strokeStyle = C.parkink; cx.lineWidth = px(2.5); cx.stroke(paths.green); }
  if (shown("rail")) drawRail(s);
  flat(); marks(s); still = null;
}
/* ---------- street homelessness: dots on the map, and points off the score ---------- */
let home = null, haze = document.createElement("canvas"), fieldT;
const SAMPLES = [["Skid Row", 34.0437, -118.2447], ["MacArthur Park", 34.0577, -118.2775], ["Venice boardwalk", 33.9870, -118.4730], ["Hollywood and Highland", 34.1017, -118.3387]], GRAY = "#6b6b6b", BLACK = "#0c0c0c";
const homeN = q => home.people[q] + home.tents[q] + home.vehicles[q];
function readHome(m, buf) {                              // same order as homeless.py writes them
  const n = m.nx * m.ny; let o = 0; const take = (T, k) => { const a = new T(buf, o, k); o += a.byteLength; return a; }, w = k => take(Uint16Array, k), b = k => take(Uint8Array, k), U = meta.unit;
  home = { ...m, people: w(n), tents: w(n), vehicles: w(n), dense: w(n), seen: Float32Array.from(w(2 * m.dots), v => v * U), said: Float32Array.from(w(2 * m.spots), v => v * U), now: b(n), then: b(n), cover: b(n), each: b(m.spots), none: new Path2D() };
  home.kg = Float32Array.from(home.each, n => Math.sqrt(n) / 2);   // a complaint counts half as much as a person seen; 9 days of them, 3 times one day
  const u = m.cell / U, no = q => (home.cover[q] & 5) === 4; for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) { const s = i; while (i < m.nx && no(j * m.nx + i)) i++; if (i > s) home.none.rect(s * u, j * u - 1, (i - s) * u, u + 2); }
}
/* What is felt at a point: every sighting within the user's distance, counting 1 beside it and fading to 0 at that distance, added together.
   The homeless count says how many but only knows the census tract, so it is averaged along the tract's streets; reports are used where they were made.
   1 is the average of the worst 25 squares of the map at that distance (Skid Row). */
function field() {
  const far = conf.home.far; if (home.far === far) return home; const { nx, ny, cell, dense, said, kg } = home, N = nx * ny, count = new Float32Array(N), f = new Float32Array(N), R = Math.ceil(far / cell);
  const rnd = i => { const v = Math.sin(i * 12.9898) * 43758.5453; return v - Math.floor(v) - .5; };
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {   // average pull between two squares this far apart
    let k = 0; const M = far < cell * 1.5 ? 4000 : 300; for (let t = 0; t < M; t++) k += Math.max(0, 1 - Math.hypot(i + rnd(t * 4 + 1) - rnd(t * 4 + 2), j + rnd(t * 4 + 3) - rnd(t * 4 + 4)) * cell / far); k /= M * 100; if (!k) continue;
    for (let y = Math.max(0, -j); y < Math.min(ny, ny - j); y++) for (let q = y * nx + Math.max(0, -i), z = y * nx + Math.min(nx, nx - i), d = j * nx + i; q < z; q++) if (dense[q]) count[q + d] += dense[q] * k;
  }
  f.set(count); const P = 60, area = Math.PI * far * far / P / cell / cell;
  for (let t = 0; t < P; t++) { const d = Math.sqrt((t + .5) / P), a = t * 2.39996, x = far * d * Math.cos(a), y = far * d * Math.sin(a), w = (1 - d) * area; for (let i = 0; i < kg.length; i++) { const u = (said[2 * i] + x) / cell | 0, v = (said[2 * i + 1] + y) / cell | 0; if (u >= 0 && v >= 0 && u < nx && v < ny) f[v * nx + u] += w * kg[i]; } }
  home.full = Float32Array.from(f).sort().subarray(-25).reduce((s, v) => s + v, 0) / 25; home.far = far; home.count_ = count; home.f = f; return home;
}
/* How much of the weight a share of the worst takes: little for a few sightings, then climbing fast and levelling off.
   Set so that at 200 m Hollywood and Highland (.066) gets 7%, MacArthur Park (.59) 90% and Skid Row (1) 100%. */
const curve = s => { s = Math.min(1, s); return s * s / (s * s + .065) * 1.065; };
function minusAt(x, y) {                                 // points off at an exact spot
  if (!home || !conf.home.minus) return 0; const { far, count_: c, full, nx, ny, cell, said, kg } = field(), u = x / cell - .5, v = y / cell - .5, i = Math.floor(u), j = Math.floor(v), g = u - i, h = v - j, at = (a, b) => a < 0 || b < 0 || a >= nx || b >= ny ? 0 : c[b * nx + a];
  let s = (at(i, j) * (1 - g) + at(i + 1, j) * g) * (1 - h) + (at(i, j + 1) * (1 - g) + at(i + 1, j + 1) * g) * h;
  for (let k = 0; k < kg.length; k++) { const d = Math.hypot(said[2 * k] - x, said[2 * k + 1] - y); if (d < far) s += (1 - d / far) * kg[k]; }
  return conf.home.pts * curve(s / full);
}
function minusGrid() {                                   // points off for every grid square: its average
  const out = new Float32Array(grid.nx * grid.ny); if (!home || !conf.home.minus || !conf.home.pts) return out; const { f, full, nx, ny, cell } = field(), k = grid.size / cell, m = conf.home.pts / k / k;
  for (let q = 0; q < f.length; q++) { const i = q % nx / k | 0, j = (q / nx | 0) / k | 0; if (i < grid.nx && j < grid.ny) out[j * grid.nx + i] += curve(f[q] / full) * m; }
  return out;
}
const off = n => n < .05 ? "0" : "−" + (n < 9.95 ? n.toFixed(1).replace(".0", "") : Math.round(n)), farText = m => `${m} m (${m > 380 ? "¼ mile" : `${Math.round(m * 3.281 / 10) * 10} ft`})`;
const noData = () => { const n = Math.round(7 * dpr), t = document.createElement("canvas"), x = t.getContext("2d"); t.width = t.height = n; x.strokeStyle = "#555"; x.globalAlpha = .55; x.lineWidth = .8 * dpr; x.beginPath(); for (const o of [-n, 0, n]) { x.moveTo(o - n, 2 * n); x.lineTo(o + 2 * n, -n); } x.stroke(); return t; };
function drawHome(s, world, flat) {
  const { dots, far } = conf.home, sets = [dots !== "reports" && [home.seen, null], dots !== "count" && [home.said, home.each]].filter(Boolean);
  if (dots !== "reports") { cx.save(); world(); cx.clip(home.none); cx.setTransform(1, 0, 0, 1, Math.round(dpr * sx(0)), Math.round(dpr * sy(0))); cx.fillStyle = cx.createPattern(noData(), "repeat"); cx.fillRect(-dpr * sx(0) - 1, -dpr * sy(0) - 1, W * dpr + 2, H * dpr + 2); cx.restore(); }
  // each sighting's reach, drawn small and scaled up; overlaps darken into one zone
  const z = Math.min(1, 14 / (far * s)), r = far * s * z, w = haze.width = Math.ceil(W * z) + 2, h = haze.height = Math.ceil(H * z) + 2, zx = haze.getContext("2d");
  if (r > 1.5) {
    const n = Math.ceil(2 * r) + 2, tile = document.createElement("canvas"), tx = tile.getContext("2d"); tile.width = tile.height = n; const g = tx.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, r); g.addColorStop(0, "rgba(12,12,12,.34)"); g.addColorStop(1, "rgba(12,12,12,.03)"); tx.fillStyle = g; tx.beginPath(); tx.arc(n / 2, n / 2, r, 0, 7); tx.fill();
    for (const [p, e] of sets) { zx.globalAlpha = e ? 1 : .35; for (let i = 0; i < p.length; i += 2) { const x = sx(p[i]) * z, y = sy(p[i + 1]) * z; if (x > -r && y > -r && x < w + r && y < h + r) zx.drawImage(tile, x - n / 2, y - n / 2); } }
    flat(); cx.globalAlpha = .6; cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high"; cx.drawImage(haze, 0, 0, w / z, h / z); cx.globalAlpha = 1;
  }
  flat(); const base = Math.max(.8, Math.min(4, .45 + s * 14));
  if (base <= 1.6) {                                     // far out: small see-through dots that turn black where there are many
    cx.fillStyle = BLACK; for (const [p, e] of sets) { cx.globalAlpha = e ? .4 : .3; const d = base * .8; for (let i = 0; i < p.length; i += 2) cx.fillRect(sx(p[i]) - d, sy(p[i + 1]) - d, 2 * d, 2 * d); } cx.globalAlpha = 1; return;
  }
  for (const [p, e] of sets) for (const rim of [1, 0]) {
    cx.fillStyle = rim ? "#d8d8d8" : e ? BLACK : GRAY; cx.beginPath();
    for (let i = 0; i < p.length; i += 2) { const x = sx(p[i]), y = sy(p[i + 1]); if (x < -9 || y < -9 || x > W + 9 || y > H + 9) continue; const d = base * (e ? Math.min(2.4, .85 + .15 * e[i / 2] ** .7) : .8) + rim; cx.moveTo(x + d, y); cx.arc(x, y, d, 0, 7); }
    cx.fill();
  }
}
const day = s => new Date(s + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), some = (n, one, many) => `${n || "no"} ${n === 1 ? one : many}`;
function homeAt(lat, lon) {                              // [what was counted, what was reported] near a point, in words
  if (!home) return []; const [x, y] = toM(lat, lon), i = Math.floor(x / home.cell), j = Math.floor(y / home.cell), q = j * home.nx + i; if (i < 0 || j < 0 || i >= home.nx || j >= home.ny) return [];
  const c = home.cover[q], n = home.now[q], t = home.then[q], y0 = home.before.slice(0, 4), far = conf.home.far; let k = 0, best = 1e9; for (let a = 0; a < home.each.length; a++) { const d = Math.hypot(home.said[2 * a] - x, home.said[2 * a + 1] - y); if (d < far) k++; if (d < best) best = d; }
  return [homeN(q) || c & 1 ? `Counted within ¼ mile in ${home.count}: about ${some(home.people[q], "person", "people")} outdoors, ${some(home.tents[q], "tent or makeshift shelter", "tents or makeshift shelters")}, ${some(home.vehicles[q], "vehicle that looked lived in", "vehicles that looked lived in")}.` : "Not covered by the homeless count. Long Beach, Glendale and Pasadena run their own.",
    n || c & 2 ? `Encampments reported within ¼ mile on ${n} of the ${home.days} days to ${day(home.to)}, ${n === t ? "the same as" : n > t ? `up from ${t} in` : `down from ${t} in`} the same weeks of ${y0}. ${k ? `${some(k, "place", "places")} reported within your ${far} m` : `None within your ${far} m`}${best < 2000 ? `; the nearest is ${Math.max(10, Math.round(best / 10) * 10)} m away` : ""}.` : "Encampment reports only cover the City of LA."];
}
function drawHomeKey() {
  $("home2").hidden = !home; const { on: o, minus: m, pts, far, dots } = conf.home, on = !!(home && o); $("homk").hidden = !on; $("homeon").checked = o; $("homeby").value = dots; $("homeby").hidden = !on; $("homefar").value = far; $("homefarv").textContent = `Keep my distance: ${farText(far)}`;
  $("homeminus").checked = m; $("homepts").value = pts; $("homepts").disabled = !m; $("homeptsv").textContent = m ? `Weight: up to ${pts} points off` : "Weight: not in the score"; if (!home) return;
  $("homeeg").textContent = m ? `${SAMPLES.map(([n, la, lo]) => `${n} ${off(minusAt(...toM(la, lo)))}`).join(", ")}. The weight is multiplied by how many sightings are within your distance and how close they are, compared with the worst blocks in LA. A few sightings take little; many take nearly all of it.` : "";
  $("homenote").textContent = !on ? "Click any spot to read what was seen and reported near it." : [dots !== "reports" && `Gray: one dot for each person, tent or lived-in vehicle in the ${home.count} count. The count only gives the census tract, so dots are scattered along its streets.`, dots !== "count" && `Black: a place reported to the City of LA’s 311 line in the ${home.days} days to ${day(home.to)}, bigger when reported on more days.`].filter(Boolean).join(" ");
  if (on) $("homk").replaceChildren(...[dots !== "reports" && [GRAY, 7, `One seen, ${home.count}`], dots !== "count" && [BLACK, 9, `Reported, last ${home.days} days`]].filter(Boolean).map(([c, d, t]) => el("span", {}, el("i", { style: `background:${c};width:${d}px;height:${d}px` }), t)), el("span", {}, el("i", { className: "reach" }), `Within ${far} m, darker where they add up`), dots !== "reports" ? el("span", {}, el("i", { className: "none" }), "Not counted here") : "");
}
const setHome = o => { conf.home = { ...conf.home, ...o }; store.put("settings/main", { ...conf }); clearTimeout(fieldT); fieldT = setTimeout(() => { drawHomeKey(); if (!("on" in o || "dots" in o)) { rescore(); drawSpot(); } }, "far" in o ? 60 : 0); draw(); };
$("homeminus").onchange = e => setHome({ minus: e.target.checked }); $("homepts").oninput = e => { $("homeptsv").textContent = `Weight: up to ${e.target.value} points off`; setHome({ pts: +e.target.value }); }; $("homefar").oninput = e => { $("homefarv").textContent = `Keep my distance: ${farText(+e.target.value)}`; setHome({ far: +e.target.value }); };
$("homeon").onchange = e => setHome({ on: e.target.checked }); $("homeby").onchange = e => setHome({ dots: e.target.value });
/* ---------- showing where places are ---------- */
const shown = id => { const c = cat(id); return !!((id === "shops" ? busyAreas : id === "parking" ? park : transit || id === "parks") && c && c.base && (c.show || editing === c || colour === id && id !== "parking")); };
/* Street parking: legal spaces within the distance the user would walk from the car, against the cars of the people and visitors there. pipeline/parking.py makes the counts. */
function readPark(m, buf) {
  const R = new Uint32Array(buf, 0, 2 * m.runs), n = m.n, N = m.nx * m.ny; let o = 8 * m.runs; const cars = new Uint16Array(buf, o, n); o += 2 * n;
  const all = T => { const g = new T(N), a = T === Float32Array ? cars : new Uint8Array(buf, o, n); if (T !== Float32Array) o += n; for (let r = 0, k = 0; r < m.runs; r++) { g.set(a.subarray(k, k + R[2 * r + 1]), R[2 * r]); k += R[2 * r + 1]; } return g; };
  park = { ...m, cars: all(Float32Array).map(v => v / 10), free: all(Uint8Array), permit: all(Uint8Array), meter: all(Uint8Array), shops: all(Uint8Array), days: all(Uint8Array) };
  park.sum = Object.fromEntries(["free", "permit", "meter"].map(k => [k, park[k].reduce((a, b) => a + b, 0)])); park.marks = [["permit", "#8a2be2"], ["meter", "#00798c"]].map(([k, col]) => { const at = []; park[k].forEach((v, q) => v && at.push(q)); return [col, at]; });
}
const ease = (spaces, cars) => spaces <= 0 ? 0 : Math.max(0, Math.min(1, Math.log(5 * spaces / cars) / Math.log(6)));   // 0 at 2 spaces for every 10 cars, 1 at 12
const rows = far => { const r = Math.floor(far / park.cell), out = []; for (let d = -r; d <= r; d++) out.push([d, Math.floor(Math.sqrt(far * far / park.cell ** 2 - d * d))]); return out; };
function measurePark(c) {
  const { nx, ny, cell, visit, days } = park, N = grid.nx * grid.ny, out = c.pts = new Float32Array(N).fill(-1), w = nx + 1, U = new Float64Array(w * ny), D = new Float64Array(w * ny), [f, p, m] = ["free", "permit", "meter"].map(k => c.kinds.includes(k) ? 1 : 0), disc = rows(c.far);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = j * nx + i, t = j * w + i; U[t + 1] = U[t] + f * park.free[q] + p * park.permit[q] + m * park.meter[q]; D[t + 1] = D[t] + park.cars[q] + visit * park.shops[q]; }
  for (let q = 0; q < N; q++) {
    if (grid.edge[q] < 0) continue; const i = (q % grid.nx + .5) * grid.size / cell | 0, j = ((q / grid.nx | 0) + .5) * grid.size / cell | 0; if (i >= nx || j >= ny || !(days[j * nx + i] & 128)) continue;
    let u = 0, d = 10; for (const [dy, h] of disc) { const y = j + dy; if (y < 0 || y >= ny) continue; const a = y * w + Math.max(0, i - h), b = y * w + Math.min(nx, i + h + 1); u += U[b] - U[a]; d += D[b] - D[a]; }
    out[q] = ease(u, d);
  }
  return out;
}
function parkAt(x, y) {                                 // the same at one point, with what it is made of; null where there is no estimate
  const c = cat("parking"); if (!park || !c) return null; const { nx, ny, cell, visit } = park, i = x / cell | 0, j = y / cell | 0; if (x < 0 || y < 0 || i >= nx || j >= ny || !(park.days[j * nx + i] & 128)) return null;
  const s = { free: 0, permit: 0, meter: 0, shops: 0, cars: 0 }, day = [0, 0, 0, 0, 0]; let any = 0;
  for (const [dy, h] of rows(c.far)) for (let k = Math.max(0, i - h); k <= Math.min(nx - 1, i + h); k++) { const b = j + dy; if (b < 0 || b >= ny) continue; const q = b * nx + k; for (const n in s) s[n] += park[n][q]; if (Math.max(Math.abs(dy), Math.abs(k - i)) <= 2 && park.days[q] & 31) { any++; for (let d = 0; d < 5; d++) if (park.days[q] >> d & 1) day[d]++; } }
  s.use = c.kinds.reduce((n, k) => n + s[k], 0); s.p = ease(s.use, 10 + s.cars + visit * s.shops); s.days = ["Mon", "Tue", "Wed", "Thu", "Fri"].filter((_, d) => any && day[d] >= any / 4); return s;
}
const hard = p => p >= .75 ? "easy" : p >= .45 ? "fair" : p >= .2 ? "hard" : "very hard";
const about10 = n => n < 20 ? Math.round(n) : (Math.round(n / 10) * 10).toLocaleString();
function parkText(k, c) {
  if (!k) return "No estimate here. It covers the City of LA where curbs are mapped.";
  const also = ["permit", "meter"].filter(n => k[n] >= 1).map(n => `${about10(k[n])} ${n === "meter" ? "metered" : "on permit streets"}${c.kinds.includes(n) ? "" : " (not counted)"}`);
  return `About ${about10(k.use)} legal spaces within ${c.far} m, for ${about10(k.cars)} residents’ cars${k.shops ? ` and ${k.shops} ${k.shops === 1 ? "shop or restaurant" : "shops and restaurants"}` : ""}.${also.length ? ` Nearby: ${also.join(", ")}.` : ""}${k.days.length ? ` Street cleaning tickets are written on ${k.days.join(", ")}.` : ""}`;
}
function drawPark(s) {                                  // permit streets and meters, as the 50 m squares they are counted in
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); const r = Math.max(1.5, park.cell * s * .8); cx.globalAlpha = .75;
  for (const [col, at] of park.marks) { cx.fillStyle = col; for (const q of at) { const x = sx((q % park.nx + .5) * park.cell), y = sy(((q / park.nx | 0) + .5) * park.cell); if (x > -r && y > -r && x < W + r && y < H + r) cx.fillRect(x - r / 2, y - r / 2, r, r); } } cx.globalAlpha = 1;
}
/* Busy areas are shaded, not dotted: each level is the ring between its outline and the next one's */
const BUSY = [["major", "#ff9d00", .62], ["busy", "#ffc531", .6], ["local", "#ffe08a", .55]];
function inBusy(lat, lon) {                               // standing inside the shading of a level that counts
  const c = cat("shops"); if (!busyAreas || !c?.base || c.removed.length) return false; const [x, y] = toM(lat, lon);
  return BUSY.some(([k]) => c.kinds.includes(k) && hx.isPointInPath(paths.busy[k].line, x / meta.unit, y / meta.unit, "evenodd"));
}
function drawBusy(s, world, px) {
  const c = cat("shops"); world();
  for (const [k, col, a] of BUSY) if (c.kinds.includes(k)) { cx.fillStyle = col; cx.globalAlpha = a; cx.fill(paths.busy[k].ring, "evenodd"); }
  cx.globalAlpha = 1; cx.strokeStyle = "#7a4300"; cx.lineWidth = px(s < .03 ? 1 : 1.8); for (const [k] of BUSY) if (c.kinds.includes(k)) cx.stroke(paths.busy[k].line);
}
const spots = new WeakMap(), where = c => { let a = spots.get(c.list); if (!a) { a = new Float32Array(c.list.length * 2); c.list.forEach((p, i) => { [a[2 * i], a[2 * i + 1]] = toM(p.lat, p.lon); }); spots.set(c.list, a); } return a; };
function drawBus(s, world, px) {                        // streets, not stops: thicker where buses come more often
  world(); const near = s > .03;
  for (const pass of [0, 1]) for (const l of near ? [1, 2, 3] : [2, 3]) {
    cx.strokeStyle = pass ? C.ink : C.bg; cx.lineWidth = px([1.2, 2.2, 4.5][l - 1] * (near ? 1.25 + 2 * s : 1) + (pass ? 0 : 2)); cx.globalAlpha = pass ? 1 : .7; cx.stroke(paths.bus[l]);
  }
  cx.globalAlpha = 1;
}
function side(p, off) {                                 // a rail piece in screen pixels, moved sideways so lines sharing track sit next to each other
  const q = []; for (let i = 1; i < p.length; i += 2) q.push([sx(p[i] * meta.unit), sy(p[i + 1] * meta.unit)]); if (!p[0] || !off) return q;
  return q.map(([x, y], i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [x - (b[1] - a[1]) / n * off * p[0], y + (b[0] - a[0]) / n * off * p[0]]; });
}
function drawRail(s) {
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); const w = s < .02 ? 3 : s < .08 ? 4 : 6 + 4 * Math.min(1, s); cx.lineCap = cx.lineJoin = "round";
  for (const pass of [0, 1]) for (const [, col, , ps] of transit.rail) for (const p of ps) { cx.beginPath(); for (const [x, y] of side(p, w / 2)) cx.lineTo(x, y); cx.strokeStyle = pass ? col : "#fff"; cx.lineWidth = pass ? w : w + 3; cx.stroke(); }
  if (s > .012) for (const [, x, y, l] of transit.stations) { cx.beginPath(); cx.arc(sx(x * meta.unit), sy(y * meta.unit), (s < .03 ? 2.5 : 4.5) + (l.length > 1 ? 1.5 : 0), 0, 7); cx.fillStyle = "#fff"; cx.fill(); cx.strokeStyle = "#1d171b"; cx.lineWidth = s < .03 ? 1.2 : 2; cx.stroke(); }
}
function badge(c, x, y, r) {
  const [col, icon] = markOf(c); cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = col; cx.fill(); cx.strokeStyle = "#fff"; cx.lineWidth = r > 6 ? 2 : 1; cx.stroke(); if (r < 9) return;
  if (!icon) { cx.fillStyle = "#fff"; cx.font = "800 12px Overpass,Arial"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText((c.name.trim()[0] || "?").toUpperCase(), x, y + 1); return; }
  const k = r * 1.35 / 24; cx.save(); cx.translate(x - 12 * k, y - 12 * k); cx.scale(k, k); cx.lineCap = cx.lineJoin = "round"; cx.lineWidth = 2.4; cx.stroke(icons[c.id] ||= new Path2D(icon)); cx.restore();
}
const icons = {};
function drawPlaces(s, fits) {                          // dots when there are many in view, symbols when there are few, names up close
  const names = [];
  for (const c of cats) {
    if (!c.list?.length || !(c.show || editing === c || colour === c.id)) continue;
    const at = where(c), own = c.added.length, line = shown(c.id) && (c.id === "shops" || s < ({ bus: .2, rail: .1, parks: .05 }[c.id] || 0)), hit = [];
    for (let i = 0, n = c.list.length; i < n; i++) { if (line && i < n - own) continue; const x = sx(at[2 * i]), y = sy(at[2 * i + 1]); if (x > -12 && y > -12 && x < W + 12 && y < H + 12) hit.push(i, x, y); }
    const n = hit.length / 3, r = n > 6000 ? .7 : n > 2000 ? 1.8 : n > 500 ? 3 : n > 140 ? 4.5 : 10;
    if (r < 2) { if (r > 1) { cx.fillStyle = "#fff"; for (let i = 0; i < hit.length; i += 3) cx.fillRect(hit[i + 1] - r - .6, hit[i + 2] - r - .6, 2 * r + 1.2, 2 * r + 1.2); } cx.fillStyle = r > 1 || !dark() ? markOf(c)[0] : "#ffd0e6"; for (let i = 0; i < hit.length; i += 3) cx.fillRect(hit[i + 1] - r, hit[i + 2] - r, 2 * r, 2 * r); continue; }
    for (let i = 0; i < hit.length; i += 3) badge(c, hit[i + 1], hit[i + 2], r);
    if (c.id === "bus" ? s > .5 : s > .25 || n < 25 && s > .05) for (let i = 0; i < hit.length; i += 3) names.push([c.list[hit[i]].name.replace(/ \(line .*/, ""), hit[i + 1], hit[i + 2] - r - 9]);
  }
  if (shown("rail")) {
    if (s > .035) for (const [n, x, y, l] of transit.stations) label(n, sx(x * meta.unit), sy(y * meta.unit) - 16, l.length > 1 ? 14 : 13, fits);
    for (const [letter, col, ink, ps] of transit.rail) {  // a lettered bullet on each stretch in view
      const got = []; for (const p of ps) { const q = side(p, 3); for (let i = 1; i < q.length; i++) { const x = (q[i][0] + q[i - 1][0]) / 2, y = (q[i][1] + q[i - 1][1]) / 2; if (x < 14 || y < 14 || x > W - 14 || y > H - 14 || got.some(g => Math.hypot(g[0] - x, g[1] - y) < 330) || !fits(x, y, 24, 24)) continue; got.push([x, y]); cx.beginPath(); cx.arc(x, y, 10, 0, 7); cx.fillStyle = col; cx.fill(); cx.strokeStyle = "#fff"; cx.lineWidth = 2; cx.stroke(); cx.fillStyle = ink; cx.font = "800 13px Overpass,Arial"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(letter, x, y + 1); } }
    }
  }
  if (shown("bus") && s > .05) {
    const got = new Map(); cx.font = "700 12px Overpass,Arial";
    for (const b of transit.bus) { if (b[0] < 2 && s < .1) continue; for (let i = 4; i < b.length; i += 2) { const x = (sx(b[i] * meta.unit) + sx(b[i - 2] * meta.unit)) / 2, y = (sy(b[i + 1] * meta.unit) + sy(b[i - 1] * meta.unit)) / 2; if (x < 20 || y < 20 || x > W - 20 || y > H - 20) continue; const g = got.get(b[1]) || []; if (g.some(p => Math.hypot(p[0] - x, p[1] - y) < 360)) continue; const t = b[1].replace(/\//g, " · "); cx.font = "700 12px Overpass,Arial"; const w = cx.measureText(t).width + 10; if (!fits(x, y, w + 8, 24)) continue; g.push([x, y]); got.set(b[1], g); cx.fillStyle = C.ink; cx.beginPath(); cx.roundRect(x - w / 2, y - 9, w, 18, 4); cx.fill(); cx.fillStyle = C.bg; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(t, x, y + 1); } }
  }
  if (shown("shops")) { const c = cat("shops"), have = new Set(c.list?.map(p => p.name)); for (const [n, k, x, y] of busyAreas.areas) if (s > [.03, .07, .13][k] && c.kinds.includes(BUSY[k][0]) && have.has(n)) label(n.split(",")[0], sx(x * meta.unit), sy(y * meta.unit), 13, fits); }
  for (const [t, x, y] of names) label(t, x, y, 13, fits);
}
const label = (t, x, y, size, fits) => { if (x < 0 || y < 0 || x > W || y > H) return; cx.font = `600 ${size}px Overpass,Arial`; if (fits(x, y, cx.measureText(t).width + 4, size + 3)) halo(t, x, y, size, 600); };
function nearest(px, py) {                              // the shown place or station under the pointer
  let best = 11, name = "";
  const look = (x, y, n) => { const d = Math.hypot(sx(x) - px, sy(y) - py); if (d < best) { best = d; name = n(); } };
  if (view.s > .012 && shown("rail")) for (const [n, x, y, l] of transit.stations) look(x * meta.unit, y * meta.unit, () => `${n} (${[...l].join(", ")} line${l.length > 1 ? "s" : ""})`);
  if (view.s > .05) for (const c of cats) { if (!c.list?.length || !(c.show || editing === c || colour === c.id) || shown("bus") && c.id === "bus" && view.s < .2) continue; const a = where(c); for (let i = 0; i < c.list.length; i++) look(a[2 * i], a[2 * i + 1], () => c.list[i].name); }
  return name;
}
function halo(t, x, y, size, weight = 700, col = C.ink) { cx.font = `${weight} ${size}px Overpass,Arial,sans-serif`; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.lineWidth = 3.5; cx.lineJoin = "round"; cx.strokeStyle = C.bg; cx.globalAlpha = .85; cx.strokeText(t, x, y); cx.globalAlpha = 1; cx.fillStyle = col; cx.fillText(t, x, y); }
function dot(x, y, r, fill = C.ink) { cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = fill; cx.fill(); cx.lineWidth = 1.5; cx.strokeStyle = C.bg; cx.stroke(); }
function marks(s) {
  const ends = new Set(), taken = [], fits = (x, y, w, h) => { const b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2]; if (taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) return false; taken.push(b); return true; };
  const kw = $("key").offsetWidth + 30, kh = $("key").offsetHeight + 24;
  for (const [x, y, w, h] of [[W - 34, 80, 68, 160], [140, 34, 290, 60], [kw / 2, H - kh / 2, kw, kh]]) taken.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
  if (spot?.res) {
    const legs = cats.filter(c => c.on && spot.res[c.id]?.path);
    for (const pass of [0, 1]) for (const c of legs) {
      const p = spot.res[c.id].path, hot = focusLeg === c.id; if (focusLeg && !hot && pass) continue;
      cx.beginPath(); for (let i = 0; i < p.length; i += 2) cx.lineTo(sx(p[i] * meta.unit), sy(p[i + 1] * meta.unit));
      cx.globalAlpha = focusLeg && !hot ? .3 : 1; cx.lineWidth = pass ? 3 : 6.5; cx.strokeStyle = pass ? C.ink : C.bg; cx.stroke(); cx.globalAlpha = 1;
    }
    for (const c of legs) { if (focusLeg && focusLeg !== c.id) continue; const p = spot.res[c.id].path, n = p.length, x = sx(p[n - 2] * meta.unit), y = sy(p[n - 1] * meta.unit); dot(x, y, 5); const near = c.list[spot.res[c.id].list[0].i].name.replace(/ \(.*/, ""), t = near.length > 32 ? near.slice(0, 31) + "…" : near; ends.add(near); cx.font = "700 14px Overpass,Arial"; const w = cx.measureText(t).width; if (s > .06 && fits(x, y - 16, w + 6, 18)) halo(t, x, y - 16, 14); }
  }
  const best = !spot && colour === "all" && !editing && s < .12 ? areas.slice(0, 8).map((a, i) => [i + 1, sx(a.x), sy(a.y)]).filter(([, x, y]) => fits(x, y, 26, 26)) : [];
  drawPlaces(s, fits);
  for (const p of pins) { const [a, b] = toM(p.lat, p.lon), x = sx(a), y = sy(b); dot(x, y, 7, C.hot); cx.font = "700 14px Overpass,Arial"; if (fits(x, y - 18, cx.measureText(p.name).width + 6, 18)) halo(p.name, x, y - 18, 14); }
  if (spot) { const [a, b] = toM(spot.lat, spot.lon), x = sx(a), y = sy(b); dot(x, y, 9, C.hot); dot(x, y, 3.5, C.bg); taken.push([x - 12, y - 12, x + 12, y + 12]); }
  for (const [i, x, y] of best) { dot(x, y, 12); cx.fillStyle = C.bg; cx.font = "800 14px Overpass,Arial"; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(i, x, y + 1); }
  const lim = s < .022 ? 0 : s < .035 ? 1 : 3, size = s < .03 ? 13 : 15;
  for (const r of [0, 1, 2, 3]) if (r <= lim) for (const [n, rk, ux, uy] of shapes.hoods) { if (rk !== r) continue; const x = sx(ux * meta.unit), y = sy(uy * meta.unit); if (x < 0 || y < 0 || x > W || y > H) continue; cx.font = `700 ${size}px Overpass,Arial`; if (fits(x, y, cx.measureText(n).width + 14, size + 10)) halo(n, x, y, size, r ? 600 : 800); }
  if (s > .05) for (const [n, ux, uy, ha] of shapes.parks) { const x = sx(ux * meta.unit), y = sy(uy * meta.unit); if (ends.has(n) || x < 0 || y < 0 || x > W || y > H || Math.sqrt(ha * 1e4) * s < 22) continue; cx.font = "600 13px Overpass,Arial"; if (fits(x, y, cx.measureText(n).width + 6, 18)) halo(n, x, y, 13, 600, C.parkink); }
  if (s > .12) {
    const near = new Map();
    for (const cls of s > .45 ? [1, 2, 3, 5, 4, 7] : s > .2 ? [1, 2, 3] : [1, 2]) for (const e of seen(cls)) {
      const n = meta.names[G.ename[e]]; if (!n) continue;
      const u = 2 * G.eu[e], v = 2 * G.ev[e], x0 = sx(G.nodes[u] * meta.unit), y0 = sy(G.nodes[u + 1] * meta.unit), x1 = sx(G.nodes[v] * meta.unit), y1 = sy(G.nodes[v + 1] * meta.unit), x = (x0 + x1) / 2, y = (y0 + y1) / 2;
      if (x < 40 || y < 20 || x > W - 40 || y > H - 20 || Math.hypot(x1 - x0, y1 - y0) < 26) continue;
      const got = near.get(n) || []; if (got.some(p => Math.hypot(p[0] - x, p[1] - y) < 420)) continue;
      let a = Math.atan2(y1 - y0, x1 - x0); if (a > 1.58) a -= Math.PI; if (a < -1.56) a += Math.PI;
      cx.font = "600 13px Overpass,Arial"; const w = cx.measureText(n).width; if (!fits(x, y, Math.abs(Math.cos(a)) * w + 16, Math.abs(Math.sin(a)) * w + 16)) continue;
      got.push([x, y]); near.set(n, got); cx.save(); cx.translate(x, y); cx.rotate(a); halo(n, 0, 1, 13, 600, C.dim); cx.restore();
    }
  }
}
const fit = () => { view = { x: meta.width * .47, y: meta.height * .5, s: Math.min(W / meta.width, H / meta.height) * 1.02 }; };
const flyTo = (x, y, s) => { view = { x, y, s: Math.max(view.s, s) }; draw(); };
function zoomAt(px, py, f) { const s = Math.max(Math.min(W / meta.width, H / meta.height) * .8, Math.min(4, view.s * f)), x = mx(px), y = my(py); hold(); view = { s, x: x - (px - W / 2) / s, y: y + (py - H / 2) / s }; glide(); }
const ro = new ResizeObserver(() => { const r = $("map").getBoundingClientRect(); if (!r.width || !r.height) return; W = r.width; H = r.height; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; if (view) { still = null; render(); } }); ro.observe($("map"));

const fingers = new Map(); let moved = 0;
const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener("pointerdown", e => { if (!view) return; cv.setPointerCapture(e.pointerId); fingers.set(e.pointerId, at(e)); if (fingers.size === 1) moved = 0; $("tip").style.display = "none"; });
cv.addEventListener("pointermove", e => {
  if (!view) return; const p = at(e), q = fingers.get(e.pointerId);
  if (!q) { if (e.pointerType === "mouse") hover(p); return; }
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) { const a = Math.hypot(q[0] - other[0], q[1] - other[1]), b = Math.hypot(p[0] - other[0], p[1] - other[1]); moved = 99; if (a > 5) zoomAt(other[0], other[1], b / a); }
  else { moved += Math.hypot(p[0] - q[0], p[1] - q[1]); if (moved > 5) { hold(); view = { ...view, x: view.x - (p[0] - q[0]) / view.s, y: view.y + (p[1] - q[1]) / view.s }; glide(); } }
  fingers.set(e.pointerId, p);
});
const lift = e => { const was = fingers.delete(e.pointerId); if (was && e.type === "pointerup" && moved <= 5 && !fingers.size && grid) { const [x, y] = at(e); pickAt(mx(x), my(y)); } };
cv.addEventListener("pointerup", lift); cv.addEventListener("pointercancel", lift); cv.addEventListener("pointerleave", () => $("tip").style.display = "none");
cv.addEventListener("wheel", e => { if (!view) return; e.preventDefault(); const [x, y] = at(e); zoomAt(x, y, Math.exp(-Math.max(-80, Math.min(80, e.deltaY * (e.deltaMode ? 20 : 1))) * (e.ctrlKey ? .012 : .0035))); }, { passive: false });
cv.addEventListener("keydown", e => {
  if (!view) return; const d = 80 / view.s, m = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }[e.key];
  if (m) { e.preventDefault(); hold(); view = { ...view, x: view.x + m[0], y: view.y + m[1] }; glide(); } else if (e.key === "+" || e.key === "=") zoomAt(W / 2, H / 2, 1.5); else if (e.key === "-") zoomAt(W / 2, H / 2, 1 / 1.5); else if (e.key === "Enter") pickAt(view.x, view.y);
});
$("zin").onclick = () => view && zoomAt(W / 2, H / 2, 1.7); $("zout").onclick = () => view && zoomAt(W / 2, H / 2, 1 / 1.7); $("zall").onclick = () => { if (view) { fit(); draw(); } };
function homeTip(x, y) {
  if (!home || !conf.home.on) return []; const q = Math.floor(y / home.cell) * home.nx + Math.floor(x / home.cell), n = homeN(q), c = home.cover[q];
  return [el("br"), [n || c & 1 ? `${n} seen` : "", home.now[q] || c & 2 ? `reported on ${home.now[q]} days` : ""].filter(Boolean).join(", ") + (n || c & 3 ? " within ¼ mile" : "No homelessness data here")];
}
function hover([px, py]) {
  const t = $("tip"); if (!grid || !total) return;
  const i = Math.floor(mx(px) / grid.size), j = Math.floor(my(py) / grid.size), q = j * grid.nx + i;
  if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny || grid.edge[q] < 0) { t.style.display = "none"; return; }
  const c = cat(colour), pk = c?.id === "parking" ? (c.pts?.[q] ?? -1) : null, d = c?.dist?.[q * c.dk], name = hoodName(hoodOf[G.eu[grid.edge[q]]]);
  const here = nearest(px, py); t.replaceChildren(...(here ? [el("b", { textContent: here }), el("br")] : []), el("b", { textContent: pk !== null ? pk < 0 ? "No parking estimate" : `Street parking ${hard(pk)}` : c ? d === undefined || d === 65535 ? "Over an hour" : c.id === "shops" ? `Busy area: ${blocks(d)}` : showMin(mins(d)) : total[q] < 0 ? "Ruled out" : "Score " + Math.round(total[q]) }), el("br"), name, ...homeTip(mx(px), my(py)));
  t.style.display = "block"; t.style.left = Math.min(px + 14, W - t.offsetWidth - 6) + "px"; t.style.top = Math.min(py + 14, H - t.offsetHeight - 6) + "px";
}
function pickAt(x, y) {
  const p = toLL(x, y);
  if (adding && editing) { const c = editing; addPlaces(c, [{ name: `${c.name} pin ${c.added.length + 1}`, lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5) }]); return; }
  inspect(p.lat, p.lon);
}

/* ---------- a single spot ---------- */
let spotNo = 0;
async function inspect(lat, lon, quiet) {
  const no = ++spotNo, res = await ask("spot", lat, lon, cats.filter(c => c.on && c.list?.length).map(c => ({ id: c.id, k: c.k })));
  if (no !== spotNo) return;
  if (!res) { if (!quiet) toast("No walkable street within 400 m of there."); return; }
  spot = { lat, lon, res }; if (!quiet) { focusLeg = null; closeEditor(); $("panel").scrollTop = 0; }
  drawSpot(); draw(); if (!quiet && innerWidth < 700) $("spot").scrollIntoView({ block: "nearest" });
}
function scoreSpot(res, at) {
  let s = 0, w = 0, out = false; const legs = [];
  for (const c of cats) {
    if (c.id === "parking") { if (!c.on || !park) continue; const k = parkAt(...toM(at.lat, at.lon)), p = k ? k.p : 0; legs.push({ c, p, park: k, none: !k }); if (k && wt(c) > 0) { s += p * wt(c); w += wt(c); if (c.must && !p) out = true; } continue; }
    if (!c.on || !c.list?.length || !res[c.id]) continue;
    const l = res[c.id].list; let p = 0, left = c.k;
    for (const x of l) { const n = Math.min(left, x.n); p += n * points(mins(x.d), c); left -= n; } p /= c.k;
    legs.push({ c, p, near: l[0], last: l.length && !left ? l[l.length - 1] : null }); if (wt(c) > 0) { s += p * wt(c); w += wt(c); if (c.must && !p) out = true; }
  }
  const less = minusAt(...toM(at.lat, at.lon)); return { score: Math.max(0, (w ? 100 * s / w : 0) - less), out, legs, less, W: w };
}
const hoodAt = (lat, lon) => { const [x, y] = toM(lat, lon), q = Math.floor(y / grid.size) * grid.nx + Math.floor(x / grid.size), e = grid.edge[q]; return e >= 0 ? hoodOf[G.eu[e]] : 65535; };
function drawSpot() {
  const box = $("spot"); if (!spot) { box.hidden = true; return; } box.hidden = false;
  const { score, out, legs, less } = scoreSpot(spot.res, spot), h = hoodAt(spot.lat, spot.lon), saved = pins.find(p => p.lat === spot.lat && p.lon === spot.lon), name = saved ? saved.name : hoodName(h);
  box.replaceChildren(
    el("div", { className: "top" }, el("div", { className: "big", textContent: Math.round(score) }), el("div", {}, el("h2", { textContent: name }), el("p", { className: "dim", textContent: out ? "Ruled out: a must-have is too far" : hoodCity(h) || "Score out of 100" })), el("button", { textContent: "×", "aria-label": "Close this spot", onclick: () => { spot = null; focusLeg = null; drawSpot(); draw(); } })),
    el("div", { style: "margin-top:12px" }, ...legs.map(({ c, p, near, last, park: k }) => {
      if (c.id === "parking") return el("button", { className: "leg", title: "Colour the map by street parking", onclick: () => { colour = colour === c.id ? "all" : c.id; $("colour").value = colour; paint(); drawKey(); } }, el("span", { textContent: c.name }), el("span", { textContent: k ? hard(p) : "no data" }), el("small", { style: "grid-column:1/-1;white-space:normal", textContent: parkText(k, c) }), el("span", { className: "bar" }, el("i", { style: `width:${Math.round(p * 100)}%` })));
      const inside = c.id === "shops" && inBusy(spot.lat, spot.lon), b = el("button", { className: "leg", "aria-pressed": String(focusLeg === c.id), title: "Show this walk", onclick: () => { focusLeg = focusLeg === c.id ? null : c.id; if (focusLeg && spot.res[c.id]?.path) frame(spot.res[c.id].path); drawSpot(); draw(); } },
        el("span", { textContent: c.name }), el("span", { textContent: inside ? "you’re in it" : near ? showMin(mins(near.d)) : "over an hour" }),
        el("small", { textContent: near ? c.list[near.i].name : "Nothing in reach" }), el("small", { textContent: c.id === "shops" && near && !inside ? `${blocks(near.d)} to its edge` : c.k > 1 && last ? `${c.k} within ${Math.max(1, Math.ceil(mins(last.d)))} min` : "" }), el("span", { className: "bar" }, el("i", { style: `width:${Math.round(p * 100)}%` })));
      return b;
    })),
    ...(home ? [el("div", { className: "near" }, el("b", {}, "Homelessness nearby", conf.home.minus ? el("span", { textContent: `${off(less)} points` }) : ""), ...homeAt(spot.lat, spot.lon).map(t => el("p", { textContent: t })))] : []),
    saved ? el("p", { className: "dim", style: "margin-top:10px", textContent: "Saved" }) :
      el("form", { className: "row", style: "margin-top:12px", onsubmit: e => { e.preventDefault(); const p = { id: "s" + Date.now().toString(36), name: $("pinname").value.trim() || name, lat: spot.lat, lon: spot.lon }; pins.push(p); store.put("spots/" + p.id, { name: p.name, lat: p.lat, lon: p.lon }); drawPins(); drawSpot(); draw(); } },
        el("input", { type: "text", id: "pinname", maxLength: 60, placeholder: "Name it, e.g. 2-bed on Maple", "aria-label": "Name for this spot" }), el("button", { className: "fix go", textContent: "Save spot" })));
}
function frame(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } const U = meta.unit; view = { x: (a + c) / 2 * U, y: (b + d) / 2 * U, s: Math.min(1, (W - 90) / ((c - a) * U + 100), (H - 220) / ((d - b) * U + 100)) }; }
let pinNo = 0;
async function drawPins() {
  if (!booted) return; const no = ++pinNo, rows = [];
  for (const p of pins) { const r = await ask("spot", p.lat, p.lon, cats.filter(c => c.on && c.list?.length).map(c => ({ id: c.id, k: c.k }))); if (no !== pinNo) return; rows.push([p, r && scoreSpot(r, p)]); }
  rows.sort((a, b) => (b[1]?.score ?? 0) - (a[1]?.score ?? 0));
  $("pins").replaceChildren(...(rows.length ? rows.map(([p, r]) => {
    const worst = r?.legs.filter(l => wt(l.c) > 0 && !l.none).sort((a, b) => (a.p - 1) * wt(a.c) - (b.p - 1) * wt(b.c))[0];
    return el("div", { className: "pin" }, el("button", { onclick: () => { const [x, y] = toM(p.lat, p.lon); flyTo(x, y, .25); inspect(p.lat, p.lon); } }, p.name, el("small", { textContent: r?.out ? "Ruled out by a must-have" : r && r.less > (worst ? 100 * (1 - worst.p) * wt(worst.c) / r.W : 0) && r.less >= 1 ? `Held back most by homelessness (${off(r.less)})` : worst && worst.p < .95 ? `Held back most by ${worst.c.name.toLowerCase().replace("metro", "Metro")}` : "Strong on everything" })), el("strong", { textContent: r ? Math.round(r.score) : "–" }),
      el("button", { className: "text", textContent: "Remove", onclick: () => { pins = pins.filter(q => q !== p); store.put("spots/" + p.id, { deleted: true }); drawPins(); draw(); toast(`Removed ${p.name}.`, () => { pins.push(p); store.put("spots/" + p.id, { name: p.name, lat: p.lat, lon: p.lon }); drawPins(); draw(); }); } }));
  }) : [el("p", { className: "dim", textContent: "Click an address on the map and save it here to compare apartments side by side." })]));
}

/* ---------- panel ---------- */
function drawColour() { $("colour").replaceChildren(el("option", { value: "all", textContent: "Overall score" }), ...cats.map(c => el("option", { value: c.id, textContent: c.id === "parking" ? c.name : "Walk to " + c.name }))); if (!cat(colour)) colour = "all"; $("colour").value = colour; }
$("colour").onchange = e => { colour = e.target.value; paint(); drawKey(); };
const which = c => { const k = ticked(c).map(kindName); return !k.length || c.id === "shops" ? "" : k.length < 3 ? ` (${k.join(" and ")})` : ` (${k.length} kinds)`; };
const about = c => { if (c.id === "parking") return c.kinds.length ? `Legal spaces against cars within ${c.far} m, City of LA only${c.must ? ", must-have" : ""}` : "No spaces picked yet. Press Choose."; const n = tally(c); return KINDS[c.id] && !n && c.list ? `No ${c.unit} picked yet. Press Choose.` : `${n.toLocaleString()} ${n === 1 ? c.unit.replace(/s$/, "") : c.unit}${which(c)}, ${c.k > 1 ? c.k + " " : ""}within ${c.good} to ${c.max} ${c.id === "shops" ? "blocks" : "min"}${c.must ? ", must-have" : ""}`; };
/* shares of the score */
function shares() {                                     // percent of the score; for one that is off, what it would take if switched on
  const sum = cats.reduce((s, c) => s + (c.on ? wt(c) : 0), 0), out = new Map();
  for (const c of cats) out.set(c, Math.round(1000 * wt(c) / (sum + (c.on ? 0 : wt(c)) || 1)) / 10);
  return out;
}
const restOf = c => cats.reduce((s, x) => s + (x !== c && x.on ? wt(x) : 0), 0);
function setShare(c, pct) {                             // give one category this share; the others keep their proportions
  const rest = restOf(c); if (rest > 0 && isFinite(pct)) { pct = Math.max(0, Math.min(95, pct)); c.w = rest * pct / (100 - pct); store.cat(c); rescore(); } syncShares();
}
const newWeight = () => { const on = cats.filter(c => c.on); return cats.every(c => c.w == null) || !on.length ? null : on.reduce((s, c) => s + wt(c), 0) / on.length; };
function syncShares() {
  const pct = shares(), bar = $("split"), ids = cats.map(c => c.id).join();
  if (bar.dataset.ids !== ids) { bar.dataset.ids = ids; bar.replaceChildren(...cats.map(c => { const b = el("i", { id: "s-" + c.id }); b.style.background = markOf(c)[0]; b.append(face(c)); return b; })); }
  for (const c of cats) {
    const n = pct.get(c), r = $("w-" + c.id), p = $("p-" + c.id), b = $("s-" + c.id); b.style.flexGrow = c.on ? n : 0; b.className = !c.on || !n ? "none" : n < 8 ? "thin" : ""; b.title = `${c.name} ${n}%`;
    if (r) { r.value = n; p.value = n; r.disabled = p.disabled = !c.on || !restOf(c); }
  }
  $("even").hidden = cats.every(c => c.w == null);
}
$("even").onclick = () => {
  const was = cats.map(c => [c, c.w]), put = () => { cats.forEach(store.cat, store); syncShares(); rescore(); };
  for (const c of cats) c.w = null; put(); toast("Every category now counts equally.", () => { for (const [c, w] of was) c.w = w; put(); });
};
const SVG = "http://www.w3.org/2000/svg";
function eye(c) {                                       // the show-on-map switch, which doubles as the map's legend
  const b = el("button", { className: "eye", id: "show-" + c.id, title: "Show on the map", "aria-label": `Show ${c.name} on the map`, "aria-pressed": String(!!c.show), onclick: () => { c.show = !c.show; store.cat(c); b.setAttribute("aria-pressed", c.show); drawKey(); draw(); } }), i = el("i");
  b.style.setProperty("--mark", markOf(c)[0]); i.append(face(c)); b.append(i); return b;
}
function face(c) {
  const icon = markOf(c)[1]; if (!icon) return (c.name.trim()[0] || "?").toUpperCase();
  { const g = document.createElementNS(SVG, "svg"), p = document.createElementNS(SVG, "path"); g.setAttribute("viewBox", "0 0 24 24"); p.setAttribute("d", icon); g.append(p); return g; }
}
function drawCats() {
  $("cats").replaceChildren(...cats.map(c => {
    return el("div", { className: "cat" + (c.on ? "" : " off") },
      el("input", { type: "checkbox", id: "on-" + c.id, checked: c.on, "aria-label": "Include " + c.name, onchange: e => { c.on = e.target.checked; store.cat(c); drawCats(); rescore(); if (spot) inspect(spot.lat, spot.lon, true); } }),
      el("button", { className: "nm", title: "Colour the map by this", onclick: () => { colour = colour === c.id ? "all" : c.id; $("colour").value = colour; paint(); drawKey(); } }, c.name, el("small", { textContent: c.list ? about(c) : "Loading…" })),
      eye(c),
      el("button", { className: "text edit", textContent: KINDS[c.id] ? "Choose" : "Edit", "aria-label": (KINDS[c.id] ? "Choose which count: " : "Edit ") + c.name, onclick: () => openEditor(c) }),
      el("div", { className: "w" }, el("input", { type: "range", id: "w-" + c.id, min: 0, max: 100, step: .5, "aria-label": c.name + ", share of the score", oninput: e => setShare(c, +e.target.value) }),
        el("label", { className: "pc" }, el("input", { type: "number", id: "p-" + c.id, min: 0, max: 100, step: "any", inputMode: "decimal", "aria-label": c.name + ", percent of the score", onchange: e => e.target.value === "" ? syncShares() : setShare(c, +e.target.value) }), "%")));
  }));
  drawColour(); syncShares();
}
function drawAreas() {
  $("areas").replaceChildren(...(areas.length ? areas.slice(0, 10).map((a, i) => el("button", { className: "area", onclick: () => { const p = cellLL(a.q); flyTo(...toM(p.lat, p.lon), .22); inspect(p.lat, p.lon); } }, el("b", { textContent: i + 1 }), el("span", {}, hoodName(a.h), el("small", { textContent: hoodCity(a.h) })), el("strong", { textContent: Math.round(a.score) }))) : [el("p", { className: "dim", textContent: "Nothing qualifies. Loosen a must-have or turn on a category." })]));
}
$("newcat").onsubmit = e => {
  e.preventDefault(); const name = $("newname").value.trim(); if (!name) { $("newname").focus(); return; } $("newname").value = "";
  const c = { id: "c" + Date.now().toString(36), name, unit: "places", w: newWeight(), good: 5, max: 20, k: 1, must: false, on: true, show: true, base: false, order: Math.max(0, ...cats.map(c => c.order)) + 1, added: [], removed: [], list: [] };
  cats.push(c); store.cat(c); c.sig = sig(c); drawCats(); openEditor(c);
};
const setInputs = () => { $("speed").value = conf.speed; $("speedv").textContent = `${conf.speed.toFixed(1)} km/h (${(conf.speed / KM).toFixed(1)} mph)`; $("size").value = conf.size; $("palette").value = palette(conf.palette); };
$("palette").replaceChildren(...Object.entries(RAMPS).map(([value, r]) => el("option", { value, textContent: r.name })));
$("palette").onchange = e => { conf.palette = e.target.value; store.put("settings/main", { ...conf }); recolour(); };
$("speed").oninput = e => { conf.speed = +e.target.value; setInputs(); store.put("settings/main", { ...conf }); for (const c of cats) c.pts = null; rescore(); };
$("size").onchange = async e => { conf.size = +e.target.value; store.put("settings/main", { ...conf }); await layGrid(); refresh(cats); };
async function layGrid() { busy(1, "Laying out the grid…"); for (const c of cats) { c.dist = null; c.pts = null; } total = null; try { grid = await ask("setGrid", conf.size); } finally { busy(-1); } }

/* ---------- editing one category ---------- */
let editT; const changed = c => { store.cat(c); c.list = places(c); if (spot) delete spot.res[c.id];   // its numbers point into the old list
  clearTimeout(editT); editT = setTimeout(() => refresh([c]), 250); drawKinds(); drawList(); drawCats(); draw(); };
function addPlaces(c, list) {
  const have = new Set(places(c).map(key)), back = new Set(list.map(key)), before = { added: c.added, removed: c.removed };
  c.removed = c.removed.filter(k => !back.has(k)); const now = new Set(places(c).map(key));
  const fresh = list.filter(p => !now.has(key(p))).map(({ name, lat, lon }) => ({ name, lat, lon }));
  const n = list.filter(p => !have.has(key(p))).length;
  if (!n) { toast(list.length === 1 ? "That one is already in the list." : "Those are already in the list."); return; }
  if (c.added.length + fresh.length > 3000) { toast("A list can hold up to 3,000 places of your own."); return; }
  c.added = [...fresh, ...c.added]; changed(c); toast(n === 1 ? `Added ${list[0].name}.` : `Added ${n.toLocaleString()} places.`, () => { Object.assign(c, before); changed(c); });
}
function closeEditor() { if (!editing) return; editing = null; adding = false; $("editor").hidden = true; $("home").hidden = false; drawCats(); drawKey(); draw(); }
function openEditor(c) {
  editing = c; adding = false; $("home").hidden = true; const box = $("editor"); box.hidden = false; $("panel").scrollTop = 0;
  const slide = (id, text, min, max, get, set) => { const l = el("label", { className: "f", htmlFor: id, textContent: text(get()) }), i = el("input", { type: "range", id, min, max, step: 1, value: get(), oninput: () => { set(+i.value); l.textContent = text(get()); if (id !== "ek") c.pts = null; store.cat(c); if (id === "ek") changed(c); else { rescore(); if (colour !== "all") paint(); } } }); return [l, i]; };
  const near = c.id === "shops", full = v => near ? `Full points up to ${v} ${v === 1 ? "block" : "blocks"} outside` : `Full points within ${v} min`, none = v => `No points beyond ${v} ${near ? "blocks" : "min"}`;
  const good = slide("egood", full, 1, near ? 20 : 45, () => c.good, v => { c.good = v; if (c.max <= v) { c.max = v + 1; max[1].value = c.max; max[0].textContent = none(c.max); } });
  const max = slide("emax", none, 2, near ? 30 : 60, () => c.max, v => { c.max = v; if (c.good >= v) { c.good = v - 1; good[1].value = c.good; good[0].textContent = full(c.good); } });
  box.replaceChildren(
    el("button", { className: "text", textContent: "‹ Back to all categories", onclick: closeEditor }),
    el("input", { type: "text", id: "ename", value: c.name, maxLength: 40, "aria-label": "Category name", style: "font-size:24px;font-weight:800;margin-top:4px", onchange: e => { c.name = e.target.value.trim() || c.name; store.cat(c); drawColour(); drawKey(); } }),
    ...(KINDS[c.id] && (files[c.id] || c.id === "parking") ? [el("section", { id: "kinds" })] : []),
    ...(c.id === "parking" ? [...slide("efar", v => `I’d park up to ${v} m away`, 50, 400, () => c.far, v => { c.far = v; }), el("p", { className: "dim", style: "margin-top:8px", textContent: "Full points at 12 legal spaces for every 10 cars, none at 2. Cars are the ones residents own plus 8 for each shop or restaurant. It is an estimate of how crowded the curb is; it can’t see garages, posted hours or whether a space is free tonight." })] : near ? [...good, ...max, el("p", { className: "dim", style: "margin-top:8px", textContent: `Counted along streets from the edge of the shading: full points inside it and up to the first distance, then fading evenly to none at the second. A block is ${BLOCK} m, about the usual gap between corners near LA’s busy areas.` })] : [...good, ...max, ...slide("ek", v => v === 1 ? "Only the nearest one counts" : `Average over the nearest ${v}, for choice`, 1, 25, () => c.k, v => { c.k = v; })]),
    el("label", { className: "row", style: "margin-top:14px;cursor:pointer;min-height:44px" }, el("input", { type: "checkbox", id: "emust", className: "fix", checked: c.must, onchange: e => { c.must = e.target.checked; store.cat(c); rescore(); } }), el("span", { textContent: c.id === "parking" ? "Must-have: rule out squares with no points" : "Must-have: rule out squares beyond the limit" })),
    ...(c.id === "parking" ? [] : [el("section", {}, el("h2", { textContent: "Add places" }),
      el("label", { className: "f", htmlFor: "find", textContent: "Search 110,000 LA places by name or street" }), el("input", { type: "search", id: "find", placeholder: "e.g. Erewhon, or yoga silver lake", oninput: search, onfocus: loadDirectory }), el("div", { id: "found" }),
      el("label", { className: "f", htmlFor: "paste", textContent: "Or paste a list or Google Maps links" }), el("textarea", { id: "paste", placeholder: "Name, 34.0522, -118.2437\nhttps://www.google.com/maps/place/…" }),
      el("div", { className: "row", style: "margin-top:8px" }, el("button", { textContent: "Add pasted", onclick: () => readPaste($("paste").value) }), el("button", { textContent: "Open CSV", onclick: () => $("csv").click() }), el("button", { id: "clickadd", textContent: "Click on map", "aria-pressed": "false", onclick: () => setAdding(!adding) })),
      el("input", { type: "file", id: "csv", accept: ".csv,.txt,text/csv,text/plain", hidden: true, onchange: async e => { const f = e.target.files[0]; if (f) readPaste(await f.text()); e.target.value = ""; } })),
    el("section", {}, el("header", {}, el("h2", { id: "lcount" })), el("input", { type: "search", id: "filter", placeholder: "Filter this list", "aria-label": "Filter this list", oninput: drawList }), el("div", { className: "row", id: "bulk", style: "margin-top:8px" }), el("div", { className: "list", id: "elist" }))]),
    el("section", {}, el("button", { className: "text", textContent: "Delete this category", onclick: () => { const old = c; cats = cats.filter(x => x !== c); store.put("categories/" + c.id, { deleted: true }); closeEditor(); rescore(); drawCats(); toast(`Deleted ${c.name}.`, () => { cats.push(old); cats.sort((a, b) => a.order - b.order); store.cat(old); drawCats(); rescore(); }); } })));
  drawKinds(); drawList(); drawKey(); draw();
}
let kindT;
function drawKinds() {                                   // which kinds count, from KINDS; a kind's number is what is in the starter list
  const c = editing, box = $("kinds"); if (!c || !box) return; const on = new Set(ticked(c)), many = {}, at = document.activeElement?.id, [head, note] = KINDTEXT[c.id]; if (c.id === "shops") busyAreas?.areas.forEach(a => { const k = KINDS.shops[0][1][a[1]][0]; many[k] = (many[k] || 0) + 1; }); else if (c.id === "parking") Object.assign(many, park?.sum); else for (const p of files[c.id]) many[p.kind] = (many[p.kind] || 0) + 1;
  const set = next => { c.kinds = KINDS[c.id].flatMap(g => g[1].map(k => k[0])).filter(k => next.has(k)); c.base = true; drawKinds(); clearTimeout(kindT); kindT = setTimeout(() => changed(c), 250); };
  box.replaceChildren(el("header", {}, el("h2", { textContent: head })), el("p", { className: "dim", textContent: note }), ...KINDS[c.id].flatMap(([title, list]) => {
    const all = list.every(k => on.has(k[0]));
    return [el("div", { className: "kindhead" }, el("h3", { textContent: title }), el("button", { className: "text", id: "all-" + list[0][0], textContent: all ? "Untick all" : "Tick all", "aria-label": `${all ? "Untick" : "Tick"} all: ${title}`, onclick: () => { const n = new Set(on); for (const [k] of list) all ? n.delete(k) : n.add(k); set(n); } })),
      el("div", { className: "kinds" }, ...list.map(([k, name]) => el("label", { className: title === "Independent" || c.id === "shops" || c.id === "parking" ? "wide" : "" }, el("input", { type: "checkbox", id: "kind-" + k, checked: on.has(k), onchange: e => { const n = new Set(on); e.target.checked ? n.add(k) : n.delete(k); set(n); } }), el("span", { textContent: name }), el("small", { textContent: (many[k] || 0).toLocaleString() }))))];
  }));
  if (at && box.contains($(at))) $(at).focus({ preventScroll: true });
}
function setAdding(on) { adding = on; const b = $("clickadd"); b.className = on ? "go" : ""; b.textContent = on ? "Stop adding" : "Click on map"; b.setAttribute("aria-pressed", on); if (on) toast("Click the map to drop places."); }
const row = (p, sub, label, act) => el("div", {}, el("button", { className: "go2", title: "Show on map", onclick: () => { const [x, y] = toM(p.lat, p.lon); flyTo(x, y, .3); } }, p.name, sub ? el("small", { textContent: sub }) : null), el("button", { className: "text", textContent: label, "aria-label": `${label} ${p.name}`, onclick: act }));
function drawList() {
  const c = editing; if (!c || !$("filter")) return; const f = $("filter").value.trim().toLowerCase(), all = places(c), hit = f ? all.filter(p => p.name.toLowerCase().includes(f)) : all, mine = new Set(c.added);
  const group = c.id === "shops" ? new Map() : null; if (group) for (const p of hit) group.has(p.name) ? group.get(p.name).push(p) : group.set(p.name, [p]);
  const many = group ? group.size : hit.length;
  $("lcount").textContent = `${many.toLocaleString()} ${f ? "matching" : "in this list"}${c.missed && !f ? ` (${c.missed} too far from a street)` : ""}`;
  const swap = (msg, next) => { const was = { base: c.base, added: c.added, removed: c.removed, kinds: c.kinds }; Object.assign(c, next); $("filter").value = ""; changed(c); toast(msg, () => { Object.assign(c, was); changed(c); }); };
  $("bulk").replaceChildren(...(f && hit.length && hit.length < all.length ? [el("button", { textContent: `Keep only these ${many.toLocaleString()}`, disabled: hit.length > 3000, onclick: () => swap(`Kept ${many}.`, { base: false, added: hit.map(({ name, lat, lon }) => ({ name, lat, lon })), removed: [] }) }),
      el("button", { textContent: "Remove these", disabled: hit.length > 3000, onclick: () => swap(`Removed ${many}.`, { added: c.added.filter(p => !hit.includes(p)), removed: [...c.removed, ...hit.filter(p => !mine.has(p)).map(key)] }) })]
    : f ? [] : [all.length ? el("button", { textContent: "Empty the list", onclick: () => swap("List emptied.", { base: false, added: [], removed: [] }) }) : null, c.starter && (!c.base || c.removed.length) ? el("button", { textContent: "Restore starter list", onclick: () => swap("Starter list restored.", { base: true, removed: [] }) }) : null].filter(Boolean)));
  if (group) { const sum = ps => ps.reduce((s, p) => s + (p.count ?? 1), 0), rows = [...group.values()].sort((a, b) => sum(b) - sum(a));
    $("elist").replaceChildren(...rows.slice(0, 80).map(ps => row(ps.reduce((a, b) => (b.count || 1) > (a.count || 1) ? b : a), ps.some(p => p.count) ? `${sum(ps).toLocaleString()} restaurants, bars and shops` : "", "Remove", () => { const own = new Set(ps); swap(`Removed ${ps[0].name}.`, { added: c.added.filter(p => !own.has(p)), removed: [...c.removed, ...ps.filter(p => !mine.has(p)).map(key)] }); })),
      ...(rows.length > 80 ? [el("p", { className: "dim", style: "padding:10px 0", textContent: `${rows.length - 80} more. Filter to find one.` })] : rows.length ? [] : [el("p", { className: "dim", style: "padding:10px 0", textContent: f ? "No match in this list." : "Empty. Tick a level or add places above." })])); return; }
  $("elist").replaceChildren(...hit.slice(0, 80).map(p => row(p, p.count > 1 ? `and ${p.count - 1} more on this block` : "", "Remove", () => { const was = { added: c.added, removed: c.removed }; if (mine.has(p)) c.added = c.added.filter(q => q !== p); else c.removed = [...c.removed, key(p)]; changed(c); toast(`Removed ${p.name}.`, () => { Object.assign(c, was); changed(c); }); })),
    ...(hit.length > 80 ? [el("p", { className: "dim", style: "padding:10px 0", textContent: `${(hit.length - 80).toLocaleString()} more. Filter to find one.` })] : hit.length ? [] : [el("p", { className: "dim", style: "padding:10px 0", textContent: f ? "No match in this list." : "Empty. Search or paste places above." })]));
}
function readCSV(text) {
  const rows = []; let r = [], v = "", q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; } else if (c === '"' && !v) q = true; else if (c === ",") { r.push(v); v = ""; } else if (c === "\n") { r.push(v.replace(/\r$/, "")); rows.push(r); r = []; v = ""; } else v += c; }
  if (v || r.length) { r.push(v); rows.push(r); } return rows;
}
function parsePlaces(text) {
  const out = [], bad = []; let cols = null;
  const inLA = (a, b) => a >= meta.south && a <= meta.south + meta.height / meta.my && b >= meta.west && b <= meta.west + meta.width / meta.mx;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue; let name = "", la, lo;
    const url = line.match(/https?:\/\/\S+/)?.[0];
    if (url) {
      const m = [...url.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)].pop() || url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || url.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+)(?:,|%2C)\+?(-?\d+\.\d+)/i);
      if (m) { la = +m[1]; lo = +m[2]; } const n = url.match(/\/place\/([^/@]+)/); try { name = line.replace(url, "").replace(/[,\s]+$/, "").trim() || (n ? decodeURIComponent(n[1].replace(/\+/g, " ")) : ""); } catch {}
    } else {
      const f = (readCSV(line.includes("\t") ? line.replace(/,/g, " ").replace(/\t/g, ",") : line)[0] || []).map(s => s.trim());
      if (!cols && f.some(s => /^lat/i.test(s))) { cols = { la: f.findIndex(s => /^lat/i.test(s)), lo: f.findIndex(s => /^(lon|lng)/i.test(s)), n: f.findIndex(s => /name|title/i.test(s)) }; continue; }
      if (cols) { la = parseFloat(f[cols.la]); lo = parseFloat(f[cols.lo]); name = f[cols.n] || ""; }
      else { const i = f.findIndex((s, i) => /^-?\d+(\.\d+)?$/.test(s) && /^-?\d+(\.\d+)?$/.test(f[i + 1] || "") && Math.abs(s) <= 90); if (i >= 0) { la = +f[i]; lo = +f[i + 1]; name = f.slice(0, i).join(", ") || f[i + 2] || ""; } }
    }
    if (isFinite(la) && isFinite(lo) && inLA(la, lo)) out.push({ name: (name || "Unnamed place").slice(0, 80), lat: +la.toFixed(5), lon: +lo.toFixed(5) }); else bad.push(line);
  }
  return { out, bad };
}
function readPaste(text) {
  if (!text.trim()) { $("paste").focus(); return; } const { out, bad } = parsePlaces(text);
  if (out.length) addPlaces(editing, out); $("paste").value = bad.join("\n");
  if (bad.length) toast(`${out.length ? `Added ${out.length}. ` : ""}${bad.length === 1 ? "One line has" : bad.length + " lines have"} no coordinates inside the map. Short maps.app.goo.gl links need opening first, then copy the long address.`);
}
let directory = null, dirWait = null;
function loadDirectory() { return dirWait ||= get("data/directory.csv", n => { if (!directory && $("found")) $("found").replaceChildren(el("p", { className: "dim", style: "padding-top:8px", textContent: `Loading places, ${(n / 1e6).toFixed(1)} MB` })); }).then(b => { directory = readCSV(new TextDecoder().decode(b)).slice(1).filter(r => r.length === 5).map(r => ({ name: r[0], lat: +r[2], lon: +r[3], sub: [r[1], r[4]].filter(Boolean).join(", "), t: (r[0] + " " + r[1] + " " + r[4]).toLowerCase() })); search(); }).catch(() => { dirWait = null; if ($("found")) $("found").textContent = "Couldn’t load the place list. Try again."; }); }
let findT; function search() {
  clearTimeout(findT); findT = setTimeout(() => {
    const box = $("found"), i = $("find"); if (!box || !i) return; const q = i.value.trim().toLowerCase(); if (!directory) { loadDirectory(); return; } if (q.length < 2) { box.replaceChildren(); return; }
    const w = q.split(/\s+/), n = q.replace(/[^a-z0-9 ]/g, ""), hit = directory.filter(p => w.every(x => p.t.includes(x))); hit.sort((a, b) => b.name.toLowerCase().replace(/[^a-z0-9 ]/g, "").startsWith(n) - a.name.toLowerCase().replace(/[^a-z0-9 ]/g, "").startsWith(n));
    const named = hit.filter(p => w.every(x => p.name.toLowerCase().includes(x))), all = named.length ? named : hit;
    box.replaceChildren(el("div", { className: "list" }, ...hit.slice(0, 40).map(p => row(p, p.sub, "Add", () => addPlaces(editing, [p]))), ...(hit.length ? [] : [el("p", { className: "dim", style: "padding:10px 0", textContent: "Nothing by that name. Paste its Google Maps link instead." })])), ...(all.length > 1 && all.length <= 500 ? [el("button", { style: "margin-top:8px", textContent: `Add all ${all.length} ${named.length ? "named like this" : "matches"}`, onclick: () => addPlaces(editing, all) })] : []));
  }, 120);
}

/* ---------- start ---------- */
async function get(url, tick) {
  const r = await fetch(url); if (!r.ok) throw Error(url + " " + r.status); if (!r.body) return r.arrayBuffer();
  const parts = []; let n = 0; for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; tick?.(n); }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out.buffer;
}
const json = async u => JSON.parse(new TextDecoder().decode(await get(u)));
async function start(was = {}) {
  readColours(); setInputs(); drawCats();
  try {
    const opened = store.open();
    const [m, buf, sh, hb] = await Promise.all([json("data/graph.json"), get("data/graph.bin", n => { $("bar").value = n / 15.8e6; $("waitt").textContent = `${(n / 1e6).toFixed(1)} of 15.8 MB`; }), json("data/shapes.json"), get("data/hoods.bin")]);
    meta = m; shapes = sh; hoodOf = new Uint16Array(hb); G = readSections(m, buf); indexRoads();
    if (!W) { const r = $("map").getBoundingClientRect(); W = r.width; H = r.height; }
    was.view ? view = was.view : fit(); $("wait").hidden = true; draw(); document.fonts?.load("700 14px Overpass").then(draw, () => {});
    busy(1, "Building the walking network…"); await ask("load", m, buf); await opened; busy(-1); setInputs(); recolour(); drawCats();
    json("data/busy.json").then(b => {
      const poly = rs => { const p = new Path2D(); for (const r of rs) { for (let i = 0; i < r.length; i += 2) i ? p.lineTo(r[i], r[i + 1]) : p.moveTo(r[i], r[i + 1]); p.closePath(); } return p; };
      paths.busy = {}; BUSY.forEach(([k], i) => paths.busy[k] = { line: poly(b.shades[k]), ring: poly([...b.shades[k], ...(i ? b.shades[BUSY[i - 1][0]] : [])]) }); busyAreas = b; drawKey(); draw(); drawKinds();
    }).catch(e => { console.error(e); toast("Couldn’t load the busy areas."); });
    json("data/transit.json").then(t => { transit = t; paths.bus = {}; for (const l of [1, 2, 3]) { const p = paths.bus[l] = new Path2D(); for (const b of t.bus) if (b[0] === l) for (let i = 2; i < b.length; i += 2) i > 2 ? p.lineTo(b[i], b[i + 1]) : p.moveTo(b[i], b[i + 1]); } drawKey(); draw(); }).catch(e => { console.error(e); toast("Couldn’t load the transit lines."); });
    Promise.all([json("data/homeless.json"), get("data/homeless.bin")]).then(([m, b]) => { readHome(m, b); drawHomeKey(); if (booted) { rescore(); drawPins(); } if (spot) drawSpot(); draw(); }).catch(e => { console.error(e); toast("Couldn’t load the homelessness data."); });
    Promise.all([json("data/parking.json"), get("data/parking.bin")]).then(([m, b]) => { readPark(m, b); if (booted) { rescore(); drawPins(); } if (spot) drawSpot(); drawKey(); drawKinds(); draw(); }).catch(e => { console.error(e); toast("Couldn’t load the parking estimate."); });
    await layGrid();
    await Promise.all(cats.filter(c => c.starter && c.id !== "parking").map(async c => { files[c.id] = readCSV(new TextDecoder().decode(await get(`data/sets/${c.id}.csv`))).slice(1).filter(r => r.length === (KINDS[c.id] ? 5 : 4)).map(r => { const kind = KINDS[c.id] && r.shift(); return { name: r[0], lat: +r[1], lon: +r[2], count: +r[3], ...(kind ? { kind } : {}) }; }); }));
    for (const c of cats) c.list = places(c); drawCats(); booted = true;
    if (was.spot) { spot = null; }
    await refresh(cats); if (was.spot) inspect(...was.spot, true); drawCats(); drawPins();
  } catch (e) { console.error(e); $("wait").hidden = false; $("wait").replaceChildren(el("h2", { textContent: "The map didn’t load" }), el("p", { className: "dim", textContent: "Check your connection and reload the page." })); }
}
const recolour = () => { readColours(); drawHomeKey(); drawCut(); paint(); draw(); };
const mo = new MutationObserver(recolour); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); matchMedia("(prefers-color-scheme:dark)").addEventListener("change", recolour);
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ view, spot: spot && [spot.lat, spot.lon] }));
if (hot?.ready) hot.ready(d => start(d || {})); else start(hot?.data ?? {});
window.walkmap = { parkAt: (la, lo) => parkAt(...toM(la, lo)), get state() { return { cats, pins, areas: areas.map(a => [hoodName(a.h), hoodCity(a.h), +a.score.toFixed(1)]), view, total, booted, pending, spot }; }, inspect, parsePlaces, minusAt: (la, lo) => minusAt(...toM(la, lo)), field, get home() { return conf.home; } };
}
