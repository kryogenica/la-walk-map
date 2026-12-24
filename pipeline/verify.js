// node verify.js DATA_DIR SAMPLE_OUT.json : times the engine, checks it against itself, writes samples for verify.py
const fs = require("fs"), { Engine } = require("../web/engine.js"), dir = process.argv[2];
const t = (n, f) => { const a = performance.now(), r = f(); console.log(n.padEnd(28), (performance.now() - a | 0) + " ms"); return r; };
const b = fs.readFileSync(dir + "/graph.bin"), buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const eng = t("load", () => new Engine(JSON.parse(fs.readFileSync(dir + "/graph.json")), buf));
const csv = f => fs.readFileSync(`${dir}/sets/${f}.csv`, "utf8").trim().split("\n").slice(1).map(l => { const p = l.split(","), n = p.length; return { kind: f === "gyms" && p[0], name: p.slice(0, n - 3).join(","), lat: +p[n - 3], lon: +p[n - 2], count: +p[n - 1] }; }).filter(p => !p.kind || p.kind === "la-fitness");
const grid = t("grid 200 m", () => eng.setGrid(200)), K = { supermarkets: 1, coffee: 3, gyms: 1, rail: 1, bus: 1, parks: 1, hikes: 1, shops: 20 }, D = {};
console.log("squares with a street", grid.edge.filter(e => e >= 0).length, "of", grid.edge.length);
for (const k in K) { const p = csv(k); const miss = eng.setPlaces(k, p); if (miss) console.log(k, "off the network:", miss); D[k] = t(k + " k=" + K[k], () => eng.gridDistances(k, K[k])); }
const m = eng.meta, out = []; let worst = 0, n = 0;
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
while (n < 150) {
  const q = rnd() * grid.edge.length | 0; if (grid.edge[q] < 0) continue; n++;
  const i = q % grid.nx, j = q / grid.nx | 0, lat = m.south + (j + .5) * 200 / m.my, lon = m.west + (i + .5) * 200 / m.mx;
  const s = eng.spot(lat, lon, Object.entries(K).map(([id, k]) => ({ id, k })));
  for (const k in K) { const last = []; for (const x of s[k].list) for (let z = 0; z < x.n; z++) last.push(x.d);
    for (let z = 0; z < K[k]; z++) { const g = D[k][q * K[k] + z], h = last[z] ?? 65535; if (g < 49000 && h < 49000) worst = Math.max(worst, Math.abs(g - h)); } }
  const g = s.gyms.list[0]; let len = 0; const p = s.gyms.path; if (p) for (let z = 2; z < p.length; z += 2) len += Math.hypot(p[z] - p[z - 2], p[z + 1] - p[z - 1]) * m.unit;
  out.push({ lat, lon, gym: g ? g.d / 10 : null, line: len, market: s.supermarkets.list[0]?.d / 10 });
}
console.log("grid vs single-spot search, worst disagreement:", worst / 10, "m over", n, "squares x 8 datasets");
const pl = out.filter(o => o.gym); console.log("drawn route length vs reported, median ratio", pl.map(o => o.line / o.gym).sort()[pl.length >> 1].toFixed(3));
// routing alone: junction to junction, so both networks start and end at exactly the same points
const nodeLL = i => ({ lat: m.south + eng.g.nodes[2 * i + 1] * m.unit / m.my, lon: m.west + eng.g.nodes[2 * i] * m.unit / m.mx, count: 1, name: "" });
const pick = k => Array.from({ length: k }, () => nodeLL(rnd() * eng.n | 0));
const goals = pick(60), from = pick(400); eng.setPlaces("goals", goals);
const pairs = from.map(p => ({ ...p, d: eng.spot(p.lat, p.lon, [{ id: "goals", k: 1 }]).goals.list[0]?.d / 10 }));
t("spot", () => eng.spot(34.0466, -118.3090, [{ id: "gyms", k: 3 }]));
fs.writeFileSync(process.argv[3], JSON.stringify({ out, goals, pairs })); console.log("peak MB", process.memoryUsage.rss() / 1e6 | 0);
