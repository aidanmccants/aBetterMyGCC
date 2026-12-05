#!/usr/bin/env node
// Builds src/campus-map.js from an OpenStreetMap extract of the Grove City College campus:
// building outlines, walkable paths, and the shortest walking route (and its length) between
// every pair of academic buildings. GCC Wrapped draws the map and uses the distances.
// Node built-ins only. Map data (c) OpenStreetMap contributors, ODbL.
//
//   curl -o campus.osm "https://api.openstreetmap.org/api/0.6/map?bbox=-80.0905,41.1500,-80.0725,41.1625"
//   node scripts/build-campus-map.js campus.osm
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Registrar building code -> OSM building name. The codes are the school's own, from the
// Building list on myGCC's Add/Drop > Advanced Course Search (checked 2026-12-05); room
// strings on a myGCC schedule start with them ("MAIN / HH / 215"). Breen Student Union has
// no registrar code, so it is drawn but is not a place.
const ACADEMIC = {
  HAL: 'Hall of Arts and Letters',  // Staley Hall of Arts & Letters; OSM still has the old name
  STEM: 'STEM Hall',
  SH: 'Rockwell Hall of Science',   // Smith Hall of Science & Technology since 2025 (was RO); OSM still has the old name
  HH: 'Hoyt Hall of Engineering',
  PFAC: 'J. Howard Pew Fine Arts Center',
  CR: 'Crawford Hall',
  HC: 'Harbison Chapel',
  BL: 'Henry Buhl Library',
  TLC: 'Weir C. Ketler Technological Learning Center',
  PLC: 'Physical Learning Center',
  RH: 'Rathburn Hall',
};
// Residence halls a student can pick as home on the walking card. The registrar splits Mary
// Anderson Pew into North, South and West Halls (NO, SO, WE): one building in OSM.
const HOMES = {
  HA: 'Helen Harker Hall',
  HI: 'Hicks Hall',
  HO: 'Hopeman Hall',
  KE: 'Isaac C. Ketler Hall',
  LI: 'Lincoln Hall',
  NO: 'Mary Anderson Pew Hall',
  SO: 'Mary Anderson Pew Hall',
  WE: 'Mary Anderson Pew Hall',
  MP: 'Mary Ethel Pew Hall',
  ME: 'Memorial Hall',
  CH: 'Colonial Hall Apartments',
};
const SHORT = {
  HA: 'Harker Hall', HI: 'Hicks Hall', HO: 'Hopeman Hall', KE: 'Ketler Hall', LI: 'Lincoln Hall',
  NO: 'MAP North Hall', SO: 'MAP South Hall', WE: 'MAP West Hall', MP: 'Mary Ethel Pew Hall', ME: 'Memorial Hall', CH: 'Colonial Hall',
  HAL: 'Staley Hall', STEM: 'STEM Hall', SH: 'Smith Hall', HH: 'Hoyt Hall',
  PFAC: 'Pew Fine Arts Center', CR: 'Crawford Hall', HC: 'Harbison Chapel', BL: 'Buhl Library',
  TLC: 'Technological Learning Center', PLC: 'Physical Learning Center', RH: 'Rathburn Hall',
};
const BOX = { s: 41.1518, n: 41.1586, w: -80.0880, e: -80.0752 }; // what the map shows
const WALK = /^(footway|path|steps|pedestrian|service|residential|unclassified|living_street|tertiary|secondary|primary|track|corridor)$/;
const DRAW = /^(footway|path|steps|pedestrian)$/;  // drawn as paths
const ROAD = /^(service|residential|unclassified|living_street|tertiary|secondary|primary)$/; // drawn as streets

const src = fs.readFileSync(process.argv[2] || 'campus.osm', 'utf8');
const nodes = new Map();
for (const m of src.matchAll(/<node id="(\d+)"[^>]*?lat="([-\d.]+)" lon="([-\d.]+)"/g)) nodes.set(m[1], [+m[2], +m[3]]);
const ways = [];
const tagsOf = (body) => Object.fromEntries([...body.matchAll(/<tag k="([^"]+)" v="([^"]*)"/g)].map((x) => [x[1], x[2].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'")]));
for (const m of src.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
  const refs = [...m[2].matchAll(/<nd ref="(\d+)"/g)].map((x) => x[1]);
  ways.push({ id: m[1], refs, tags: tagsOf(m[2]) });
}
// Buildings mapped as multipolygon relations: use the largest outer ring, with the relation's tags.
const wayById = new Map(ways.map((w) => [w.id, w]));
for (const m of src.matchAll(/<relation id="(\d+)"[^>]*>([\s\S]*?)<\/relation>/g)) {
  const tags = tagsOf(m[2]);
  if (!tags.building) continue;
  const outers = [...m[2].matchAll(/<member type="way" ref="(\d+)" role="outer"/g)].map((x) => wayById.get(x[1])).filter(Boolean);
  if (!outers.length) continue;
  const big = outers.sort((a, b) => b.refs.length - a.refs.length)[0];
  ways.push({ id: `r${m[1]}`, refs: big.refs, tags });
}

// Local projection in meters, north up.
const LAT0 = (BOX.s + BOX.n) / 2; const LON0 = (BOX.w + BOX.e) / 2;
const MX = 111320 * Math.cos((LAT0 * Math.PI) / 180); const MY = 110540;
const proj = ([lat, lon]) => [(lon - LON0) * MX, (LAT0 - lat) * MY];
const W = (BOX.e - BOX.w) * MX; const H = (BOX.n - BOX.s) * MY;
const inBox = ([lat, lon]) => lat >= BOX.s && lat <= BOX.n && lon >= BOX.w && lon <= BOX.e;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Douglas-Peucker, tolerance in meters.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let idx = -1; let max = tol;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = pts[i]; const [x1, y1] = pts[a]; const [x2, y2] = pts[b];
      const L = Math.hypot(x2 - x1, y2 - y1);
      // A closed ring starts and ends on the same point: measure from that point instead.
      const d = L < 1e-9 ? Math.hypot(x - x1, y - y1) : Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) / L;
      if (d > max) { max = d; idx = i; }
    }
    if (idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const r1 = (n) => Math.round(n * 10) / 10;
// Area-weighted centre of a ring (the middle of the building, not the average of its corners).
function centroid(pts) {
  let a = 0; let cx = 0; let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]; const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1; a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-6) return pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
  return [cx / (3 * a), cy / (3 * a)];
}
const flat = (pts) => pts.flatMap(([x, y]) => [r1(x + W / 2), r1(y + H / 2)]); // origin at top-left

// Buildings: every outline touching the box (drawn); academic buildings and halls keyed by code.
const buildings = []; const academic = {};
const NAMED = { ...ACADEMIC, ...HOMES };
const kindOf = (code) => (HOMES[code] ? 'home' : 'class');
for (const w of ways) {
  if (!w.tags.building) continue;
  const ll = w.refs.map((r) => nodes.get(r)).filter(Boolean);
  if (!ll.some(inBox)) continue;
  const full = ll.map(proj);
  const pts = simplify(full, 0.8);
  buildings.push(flat(pts));
  // every code for this building (Mary Anderson Pew has three)
  Object.keys(NAMED).filter((k) => NAMED[k] === w.tags.name && !academic[k])
    .forEach((code) => { academic[code] = { name: SHORT[code], c: centroid(full), ring: full, idx: buildings.length - 1 }; });
}
const missing = Object.keys(NAMED).filter((k) => !academic[k]);
if (missing.length) console.warn('not found in the extract:', missing.join(', '));

// Walking graph from every walkable way.
const adj = new Map(); const pos = new Map();
const link = (a, b) => {
  const d = dist(pos.get(a), pos.get(b));
  if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []);
  adj.get(a).push([b, d]); adj.get(b).push([a, d]);
};
const paths = []; const roads = [];
for (const w of ways) {
  const hw = w.tags.highway;
  if (!hw || !WALK.test(hw) || w.tags.foot === 'no' || w.tags.access === 'private') continue;
  const refs = w.refs.filter((r) => nodes.has(r));
  refs.forEach((r) => pos.set(r, proj(nodes.get(r))));
  for (let i = 1; i < refs.length; i++) link(refs[i - 1], refs[i]);
  const ll = refs.map((r) => nodes.get(r));
  if (!ll.some(inBox)) continue;
  const pts = simplify(ll.map(proj), 0.8);
  if (DRAW.test(hw)) paths.push(flat(pts)); else if (ROAD.test(hw)) roads.push(flat(pts));
}

// Each building joins the walking graph through every walkable point within 30 m of its
// outline (any door), or the nearest one if none is that close. A virtual node per
// building carries those links, so a route can leave by whichever side is shortest.
function segDist(p, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function outlineDist(p, ring) {
  let d = Infinity;
  for (let i = 0; i < ring.length - 1; i++) d = Math.min(d, segDist(p, ring[i], ring[i + 1]));
  return d;
}
function connect(code, b) {
  const v = `@${code}`;
  const near = [];
  let best = null; let bd = Infinity;
  for (const [id, p] of pos) {
    if (!adj.has(id) || id[0] === '@') continue;
    const d = outlineDist(p, b.ring);
    if (d < 30) near.push([id, d]);
    if (d < bd) { bd = d; best = id; }
  }
  if (!near.length && best) near.push([best, bd]);
  adj.set(v, []); pos.set(v, b.c);
  near.forEach(([id, d]) => { adj.get(v).push([id, d]); adj.get(id).push([v, d]); });
  return v;
}
function dijkstra(start, avoid) {
  const D = new Map([[start, 0]]); const prev = new Map(); const done = new Set();
  const heap = [[0, start]];
  while (heap.length) {
    heap.sort((a, b) => a[0] - b[0]);
    const [d, u] = heap.shift();
    if (done.has(u)) continue; done.add(u);
    if (u !== start && u[0] === '@') continue; // never walk through another building's virtual node
    for (const [v, w] of adj.get(u) || []) {
      const nd = d + w;
      if (nd < (D.get(v) ?? Infinity)) { D.set(v, nd); prev.set(v, u); heap.push([nd, v]); }
    }
  }
  return { D, prev };
}
const codes = Object.keys(academic).sort();
codes.forEach((k) => { academic[k].v = connect(k, academic[k]); });
const routes = {};
for (let i = 0; i < codes.length; i++) {
  const A = academic[codes[i]]; const { D, prev } = dijkstra(A.v);
  for (let j = i + 1; j < codes.length; j++) {
    if (kindOf(codes[i]) === 'home' && kindOf(codes[j]) === 'home') continue; // nobody walks hall to hall for class
    const B = academic[codes[j]];
    const m = D.get(B.v);
    if (m == null) { console.warn('no walking route', codes[i], codes[j]); continue; }
    const chain = []; for (let u = B.v; u; u = prev.get(u)) chain.push(pos.get(u));
    chain.reverse(); // starts at A's centre, ends at B's centre
    routes[`${codes[i]}|${codes[j]}`] = { ft: Math.round(m * 3.28084), pts: flat(simplify(chain, 1.2)) };
  }
}

const out = {
  attribution: '© OpenStreetMap contributors (ODbL)',
  size: [r1(W), r1(H)],
  buildings, paths, roads,
  places: Object.fromEntries(codes.map((k) => [k, { name: academic[k].name, kind: kindOf(k), at: flat([academic[k].c]), outline: academic[k].idx }])),
  routes,
};
const file = path.join(__dirname, '..', 'src', 'campus-map.js');
fs.writeFileSync(file, `// Generated by scripts/build-campus-map.js. Do not edit by hand.
// Map data © OpenStreetMap contributors, available under the Open Database License (ODbL).
// Coordinates are meters from the top-left corner of the campus box, north up.
(function (root) {
  'use strict';
  const MAP = ${JSON.stringify(out)};
  root.GCCXCampusMap = MAP;
  if (typeof module !== 'undefined' && module.exports) module.exports = MAP;
})(typeof window !== 'undefined' ? window : globalThis);
`);
console.log(`wrote ${path.relative(process.cwd(), file)}: ${buildings.length} buildings, ${paths.length} paths, ${roads.length} streets, ${Object.keys(routes).length} routes, ${(fs.statSync(file).size / 1024).toFixed(1)} KB`);
console.log(Object.entries(routes).filter(([k]) => /^(HAL|HH|SH|STEM)\|/.test(k)).map(([k, v]) => `${k} ${v.ft} ft`).join('\n'));
