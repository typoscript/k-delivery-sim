#!/usr/bin/env node
// Converts the cached raw Overpass dump (tools/osm/cache/suwon-raw.json) into the unified Suwon
// open-world map used for chunk streaming:
//
//   public/map/suwon/world.json          always-loaded data the game downloads at start (main.ts): meta, road graph
//                                        (nodes/edges/signals), bus stops, legacy district content
//                                        (shops, residences, spawns...), chunk index
//   public/map/suwon/chunks/c_<ix>_<iz>.json   heavy per-200m-chunk geometry: buildings, parks,
//                                        waters, water lines, pedestrian plazas
//
// Usage:  node tools/osm/build-suwon-map.mjs
// Data:   © OpenStreetMap contributors, ODbL 1.0
//
// The conventions reproduce the legacy per-district generator (verified against src/data/*):
//   +Z north, +X west, metres; road widths by highway class; height = building:levels * 3.2;
//   signals at OSM traffic_signals + junctions with >= 3 roads of which >= 2 are major.

import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CHUNK_SIZE_M,
  DISTRICTS_BBOX,
  EXTRA_LANDMARKS,
  LEGACY_DISTRICTS,
  WORK_DISTRICTS,
  M_PER_DEG_LAT,
  SUWON_BBOX,
  WORLD_ORIGIN,
  project,
} from './suwon-config.mjs';
import { generateDeliverySpots, riversideSpots } from './delivery-spots.mjs';
import { crossingPoints, snapCrossings } from './crossings.mjs';
import { placeSigns } from './storeSigns.mjs';
import { fixDualCarriagewayLanes, propagateStreetLanes, relaxOneWays, roadWidthOf } from './roadLanes.mjs';
import { cityMask } from './cityClip.mjs';
import { buildGrounds } from './grounds.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const RAW = join(HERE, 'cache', 'suwon-raw.json');
const OUT_DIR = join(ROOT, 'public', 'map', 'suwon');
const WORLD_JSON = join(OUT_DIR, 'world.json');
const LEGACY_DIR = join(ROOT, 'src', 'data');

// ---------------------------------------------------------------- road classes (legacy-compatible)
const ROAD_CLASSES = {
  trunk: { width: 16, major: true },
  primary: { width: 14.5, major: true },
  secondary: { width: 13, major: true },
  tertiary: { width: 12, major: true },
  trunk_link: { width: 11, major: false },
  primary_link: { width: 11, major: false },
  secondary_link: { width: 10, major: false },
  tertiary_link: { width: 9.5, major: false },
  unclassified: { width: 8.6, major: false },
  residential: { width: 8.6, major: false },
  living_street: { width: 7.2, major: false },
};

const SIMPLIFY_ROAD_M = 1.5; // Douglas-Peucker tolerance for road shape points
const SIMPLIFY_AREA_M = 0.6; // ... for building / park outlines
const MIN_EDGE_M = 3.0; // collapse shorter edges (legacy min edge ~3.4m)
const MIN_BUILDING_AREA = 25;
const BUS_STOP_SPACING_M = 150;
const BUS_STOP_MAX_ROAD_DIST = 22;
const LEVEL_HEIGHT_M = 3.2;

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------- geometry helpers
function perpDist(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.z - a.z);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

/** Douglas-Peucker on an open polyline; returns indices to keep */
function simplifyIdx(pts, tol) {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let best = -1;
    let bestD = tol;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i], pts[s], pts[e]);
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(i);
  return out;
}

function simplifyRing(pts, tol) {
  // drop closing duplicate
  if (pts.length > 2 && pts[0].x === pts.at(-1).x && pts[0].z === pts.at(-1).z) pts = pts.slice(0, -1);
  if (pts.length <= 4) return pts;
  // split ring at the vertex farthest from the first so DP works on two open halves
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].z - pts[0].z);
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = pts.slice(0, far + 1);
  const b = pts.slice(far).concat([pts[0]]);
  const ka = simplifyIdx(a, tol).map((i) => a[i]);
  const kb = simplifyIdx(b, tol).map((i) => b[i]);
  const ring = ka.concat(kb.slice(1, -1));
  return ring.length >= 3 ? ring : pts;
}

function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    s += p.x * q.z - q.x * p.z;
  }
  return s / 2;
}

function polygonCentroid(pts) {
  const a = polygonArea(pts);
  if (Math.abs(a) < 1e-6) {
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, z: pts.reduce((s, p) => s + p.z, 0) / pts.length };
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const f = p.x * q.z - q.x * p.z;
    cx += (p.x + q.x) * f;
    cz += (p.z + q.z) * f;
  }
  return { x: cx / (6 * a), z: cz / (6 * a) };
}

const geomToPts = (geom) => geom.filter(Boolean).map((g) => project(g.lat, g.lon));

/** Largest closed outer ring of a way or multipolygon relation */
function outerRing(el) {
  if (el.type === 'way' && el.geometry) return geomToPts(el.geometry);
  if (el.type === 'relation' && el.members) {
    // stitch outer member ways into rings
    const segs = el.members.filter((m) => m.role === 'outer' && m.geometry).map((m) => geomToPts(m.geometry));
    const rings = [];
    while (segs.length) {
      let ring = segs.shift();
      let grew = true;
      while (grew && Math.hypot(ring[0].x - ring.at(-1).x, ring[0].z - ring.at(-1).z) > 0.5) {
        grew = false;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const end = ring.at(-1);
          if (Math.hypot(s[0].x - end.x, s[0].z - end.z) < 0.5) ring = ring.concat(s.slice(1));
          else if (Math.hypot(s.at(-1).x - end.x, s.at(-1).z - end.z) < 0.5) ring = ring.concat(s.slice(0, -1).reverse());
          else continue;
          segs.splice(i, 1);
          grew = true;
          break;
        }
      }
      rings.push(ring);
    }
    rings.sort((p, q) => Math.abs(polygonArea(q)) - Math.abs(polygonArea(p)));
    return rings[0] ?? null;
  }
  return null;
}

/** Deterministic 0..1 hash from an OSM id (stable default heights between runs) */
const hash01 = (n) => {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- buildings
const SHOP_TYPES = new Set(['retail', 'commercial', 'supermarket', 'kiosk', 'mall', 'department_store']);
const PUBLIC_TYPES = new Set([
  'school', 'hospital', 'office', 'public', 'university', 'college', 'kindergarten', 'church', 'civic',
  'government', 'train_station', 'transportation', 'hotel', 'fire_station', 'police', 'library', 'museum',
  'temple', 'sports_hall', 'stadium', 'industrial', 'warehouse', 'parking',
]);

function buildingKind(t) {
  if (SHOP_TYPES.has(t.building) || t.shop) return 'shop';
  if (PUBLIC_TYPES.has(t.building) || t.amenity || t.office || t.tourism) return 'public';
  return 'residential';
}

function buildingHeight(t, area, id) {
  const levels = parseFloat(t['building:levels']);
  if (Number.isFinite(levels) && levels > 0) return Math.min(160, Math.max(4.5, levels * LEVEL_HEIGHT_M));
  const h = hash01(id);
  switch (t.building) {
    case 'apartments':
      // Korean apartment blocks: big footprints are high-rise towers
      return area > 450 ? 45 + Math.round(h * 6) * LEVEL_HEIGHT_M : 12 + Math.round(h * 2) * LEVEL_HEIGHT_M;
    case 'house':
    case 'detached':
      return 6.5;
    case 'roof':
    case 'garage':
    case 'garages':
    case 'shed':
      return 4.5;
    case 'retail':
    case 'commercial':
    case 'office':
      return 12 + Math.round(h * 3) * LEVEL_HEIGHT_M;
    default: {
      // legacy low-rise defaults (7.5 / 9.9 / 12.3 / 14m), bigger footprints lean taller
      const opts = [7.5, 9.9, 12.3, 14];
      const bias = Math.min(1, area / 900);
      return opts[Math.min(3, Math.floor((h * 0.6 + bias * 0.4) * 4))];
    }
  }
}

// ---------------------------------------------------------------- city boundary
const ROAD_MARGIN_M = 300;
const LINE_MARGIN_M = 100;
const AREA_MARGIN_M = 50;

/** Element filter to the city boundary (cache/suwon-boundary.json); keeps everything without the boundary cache */
async function cityClipper() {
  let rel;
  try {
    rel = JSON.parse(await readFile(join(HERE, 'cache', 'suwon-boundary.json'), 'utf8')).elements.find((e) => e.type === 'relation');
  } catch {
    console.warn('no boundary cache (cache/suwon-boundary.json): the map is not clipped to the city');
    return (list) => list;
  }
  const ring = outerRing(rel);
  const a = project(SUWON_BBOX.north, SUWON_BBOX.east);
  const b = project(SUWON_BBOX.south, SUWON_BBOX.west);
  const mask = cityMask(ring, { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) });
  const d0 = project(DISTRICTS_BBOX.north, DISTRICTS_BBOX.east);
  const d1 = project(DISTRICTS_BBOX.south, DISTRICTS_BBOX.west);
  const inDistricts = (p) =>
    p.x >= Math.min(d0.x, d1.x) && p.x <= Math.max(d0.x, d1.x) && p.z >= Math.min(d0.z, d1.z) && p.z <= Math.max(d0.z, d1.z);
  const ptsOf = (el) =>
    el.type === 'node' && el.lat !== undefined
      ? [project(el.lat, el.lon)]
      : el.geometry
        ? geomToPts(el.geometry)
        : el.members
          ? el.members.flatMap((m) => (m.geometry ? geomToPts(m.geometry) : []))
          : [];
  const keep = (el) => {
    const pts = ptsOf(el);
    if (pts.length === 0) return true;
    const t = el.tags ?? {};
    const linear = el.type === 'way' && (t.highway || t.waterway || t.barrier);
    if (linear) {
      const margin = t.highway ? ROAD_MARGIN_M : LINE_MARGIN_M;
      return pts.some((p) => inDistricts(p) || mask.inside(p.x, p.z, margin));
    }
    const c = pts.reduce((s, p) => ({ x: s.x + p.x / pts.length, z: s.z + p.z / pts.length }), { x: 0, z: 0 });
    return inDistricts(c) || mask.inside(c.x, c.z, AREA_MARGIN_M);
  };
  return (list) => {
    const out = list.filter(keep);
    console.log(`city clip: kept ${out.length} / ${list.length} elements`);
    return out;
  };
}

const clipCache = (clip, json) => ({ ...json, elements: clip(json.elements) });

// ---------------------------------------------------------------- main
async function loadLegacy(file) {
  const t = await readFile(join(LEGACY_DIR, file), 'utf8');
  return JSON.parse(t.slice(t.indexOf('= {') + 2, t.lastIndexOf('}') + 1));
}

async function main() {
  const raw = JSON.parse(await readFile(RAW, 'utf8'));
  // the download box is a rectangle around the city: keep what lies in Suwon (roads with a margin so the network
  // stays connected along the border; everything of the first 4-district map is always kept)
  const clip = await cityClipper();
  const els = clip(raw.elements);
  // Some OSM names pack two businesses into one tag with a long run of spaces
  // ("탑헤어2F                        세바스찬키친(킹크랩)"): collapse whitespace so names fit the UI
  for (const e of els) {
    if (!e.tags) continue;
    for (const k of ['name', 'name:ko', 'brand']) {
      if (typeof e.tags[k] === 'string') e.tags[k] = e.tags[k].replace(/\s+/g, ' ').trim();
    }
  }
  const stats = {};

  // ---------- 1. road graph
  const roadWays = els.filter((e) => e.type === 'way' && ROAD_CLASSES[e.tags?.highway] && e.geometry && e.nodes);
  const osmSignalIds = new Set(els.filter((e) => e.type === 'node' && e.tags?.highway === 'traffic_signals').map((e) => e.id));
  const usage = new Map();
  for (const w of roadWays) for (const nid of w.nodes) usage.set(nid, (usage.get(nid) ?? 0) + 1);

  // graph nodes keyed by OSM node id for junctions; shape points get synthetic keys
  const gNodes = []; // {x,z,osmSignal}
  const keyToIdx = new Map();
  const nodeFor = (key, p, osmSignal) => {
    let i = keyToIdx.get(key);
    if (i === undefined) {
      i = gNodes.length;
      gNodes.push({ x: p.x, z: p.z, osmSignal });
      keyToIdx.set(key, i);
    } else if (osmSignal) gNodes[i].osmSignal = true;
    return i;
  };
  const gEdges = []; // {a,b,highway,name,structure}
  // bridges / underpasses (지하차도) - kept on the graph edges so the game can rail bridges, roof tunnels etc.
  const structureOf = (t) =>
    t.bridge && t.bridge !== 'no' ? 'bridge' : t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage' ? 'tunnel' : null;
  // one-way streets: 1 = along the way, -1 = against it (edges are then stored a -> b in the driving direction)
  const oneWayOf = (t) =>
    t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || (t.junction === 'roundabout' && t.oneway !== 'no')
      ? 1
      : t.oneway === '-1' || t.oneway === 'reverse'
        ? -1
        : 0;
  const lanesOf = (t) => {
    const n = Number.parseInt(t.lanes ?? '', 10);
    if (Number.isFinite(n) && n >= 1 && n <= 10) return n;
    const fwd = Number.parseInt(t['lanes:forward'] ?? '', 10);
    const bwd = Number.parseInt(t['lanes:backward'] ?? '', 10);
    const sum = (Number.isFinite(fwd) && fwd > 0 ? fwd : 0) + (Number.isFinite(bwd) && bwd > 0 ? bwd : 0);
    return sum >= 1 && sum <= 10 ? sum : 0;
  };
  for (const w of roadWays) {
    const pts = geomToPts(w.geometry);
    // split at junction / endpoint / signal nodes, simplify the shape points in between
    let segStart = 0;
    for (let i = 1; i < w.nodes.length; i++) {
      const nid = w.nodes[i];
      const isAnchor = i === w.nodes.length - 1 || (usage.get(nid) ?? 0) > 1 || osmSignalIds.has(nid);
      if (!isAnchor) continue;
      const sub = pts.slice(segStart, i + 1);
      const keep = simplifyIdx(sub, SIMPLIFY_ROAD_M);
      let prev = nodeFor(`o${w.nodes[segStart]}`, sub[0], osmSignalIds.has(w.nodes[segStart]));
      for (let k = 1; k < keep.length; k++) {
        const j = keep[k];
        const isEnd = k === keep.length - 1;
        const cur = isEnd
          ? nodeFor(`o${nid}`, sub[j], osmSignalIds.has(nid))
          : nodeFor(`s${w.id}_${segStart + j}`, sub[j], false);
        gEdges.push({
          a: oneWayOf(w.tags) === -1 ? cur : prev,
          b: oneWayOf(w.tags) === -1 ? prev : cur,
          highway: w.tags.highway,
          name: w.tags.name ?? '',
          structure: structureOf(w.tags),
          oneway: oneWayOf(w.tags) !== 0,
          lanes: lanesOf(w.tags),
        });
        prev = cur;
      }
      segStart = i;
    }
  }
  stats.rawGraph = { nodes: gNodes.length, edges: gEdges.length };

  // collapse edges shorter than MIN_EDGE_M (union-find), keeping signal flags
  const parent = gNodes.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const e of gEdges) {
    const a = find(e.a);
    const b = find(e.b);
    if (a === b) continue;
    if (Math.hypot(gNodes[a].x - gNodes[b].x, gNodes[a].z - gNodes[b].z) < MIN_EDGE_M) {
      parent[b] = a;
      gNodes[a].osmSignal ||= gNodes[b].osmSignal;
    }
  }
  // dedupe edges, drop self loops
  const edgeMap = new Map();
  for (const e of gEdges) {
    const a = find(e.a);
    const b = find(e.b);
    if (a === b) continue;
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    const prev = edgeMap.get(k);
    if (!prev || ROAD_CLASSES[e.highway].width > ROAD_CLASSES[prev.highway].width) edgeMap.set(k, { ...e, a, b });
    // the same stretch mapped once each way (or as both one-way and two-way): drive it both ways
    else if (prev.oneway && (!e.oneway || prev.a !== a)) {
      prev.oneway = false;
      if (!e.oneway && e.lanes > 0) prev.lanes = e.lanes;
      else if (prev.lanes > 0 && prev.lanes <= 4) prev.lanes = Math.min(8, prev.lanes * 2);
    }
  }
  let edges = [...edgeMap.values()];
  stats.oneWay = { tagged: edges.filter((e) => e.oneway).length };

  // keep only the largest connected component so every road is reachable by AI & navigation
  const adj = new Map();
  for (const e of edges) {
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)).push(e.b);
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)).push(e.a);
  }
  const comp = new Map();
  const compSizes = [];
  for (const start of adj.keys()) {
    if (comp.has(start)) continue;
    const id = compSizes.length;
    let size = 0;
    const stack = [start];
    comp.set(start, id);
    while (stack.length) {
      const n = stack.pop();
      size++;
      for (const m of adj.get(n)) if (!comp.has(m)) comp.set(m, id), stack.push(m);
    }
    compSizes.push(size);
  }
  const mainComp = compSizes.indexOf(Math.max(...compSizes));
  const droppedEdges = edges.filter((e) => comp.get(e.a) !== mainComp).length;
  edges = edges.filter((e) => comp.get(e.a) === mainComp);
  stats.components = { count: compSizes.length, mainNodes: compSizes[mainComp], droppedEdges };

  // normalize dual-carriageway over-tagged lanes (6..8 on one half) and fill untagged stretches of the same street
  // BEFORE relaxOneWays scales any relaxed one-way lanes up to two-way totals
  stats.lanes = {
    dualNormalized: fixDualCarriagewayLanes(edges, gNodes),
    propagated: propagateStreetLanes(edges),
  };

  // one-way streets must not trap anyone: every junction has to be reachable from every other driving the legal
  // way. Edges whose one-way rule cuts a junction off (dead-end one-way, a carriageway mapped only half) go two-way.
  stats.oneWay.relaxed = relaxOneWays(edges);
  stats.oneWay.kept = edges.filter((e) => e.oneway).length;

  // reindex nodes compactly
  const remap = new Map();
  const nodes = [];
  for (const e of edges) {
    for (const k of ['a', 'b']) {
      if (!remap.has(e[k])) {
        remap.set(e[k], nodes.length);
        const g = gNodes[e[k]];
        nodes.push({ id: nodes.length, x: r1(g.x), z: r1(g.z), isSignal: false, _osmSignal: g.osmSignal });
      }
    }
  }
  const outEdges = edges.map((e) => {
    const a = remap.get(e.a);
    const b = remap.get(e.b);
    const cls = ROAD_CLASSES[e.highway];
    const lanes = e.lanes;
    return {
      a,
      b,
      dist: r1(Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z)),
      width: roadWidthOf(cls, e.oneway, lanes),
      highway: e.highway,
      name: e.name,
      isMajor: cls.major,
      ...(e.structure ? { [e.structure]: true } : {}),
      ...(e.oneway ? { oneway: true } : {}),
      ...(lanes ? { lanes } : {}),
    };
  });
  stats.structures = {
    bridges: outEdges.filter((e) => e.bridge).length,
    tunnels: outEdges.filter((e) => e.tunnel).length,
  };

  // signals: OSM-tagged + real arterial junctions. The legacy rule (>=3 roads, >=2 major) also caught every
  // side street T-junction along an arterial; over the whole city that gave 1,185 signals (one every ~100m).
  // Require a major road crossing (>=3 major arms) or a 4-way junction on a major road instead.
  const deg = new Array(nodes.length).fill(0);
  const majDeg = new Array(nodes.length).fill(0);
  for (const e of outEdges) {
    deg[e.a]++;
    deg[e.b]++;
    if (e.isMajor) majDeg[e.a]++, majDeg[e.b]++;
  }
  for (const n of nodes) {
    const d = deg[n.id];
    const m = majDeg[n.id];
    n.isSignal = n._osmSignal || (d >= 3 && m >= 3) || (d >= 4 && m >= 2);
    delete n._osmSignal;
  }
  stats.graph = {
    nodes: nodes.length,
    edges: outEdges.length,
    signals: nodes.filter((n) => n.isSignal).length,
    roadKm: r1(outEdges.reduce((s, e) => s + e.dist, 0) / 1000),
  };

  // ---------- 2. area features -> chunks
  const bboxMin = project(SUWON_BBOX.north, SUWON_BBOX.east); // +X is west, so east edge is min x
  const bboxMax = project(SUWON_BBOX.south, SUWON_BBOX.west);
  const minX = Math.min(bboxMin.x, bboxMax.x);
  const maxX = Math.max(bboxMin.x, bboxMax.x);
  const minZ = Math.min(bboxMin.z, bboxMax.z);
  const maxZ = Math.max(bboxMin.z, bboxMax.z);
  const cols = Math.ceil((maxX - minX) / CHUNK_SIZE_M);
  const rows = Math.ceil((maxZ - minZ) / CHUNK_SIZE_M);
  const chunks = new Map();
  const chunkOf = (x, z) => {
    const ix = Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / CHUNK_SIZE_M)));
    const iz = Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / CHUNK_SIZE_M)));
    const key = `${ix}_${iz}`;
    if (!chunks.has(key))
      chunks.set(key, {
        ix,
        iz,
        buildings: [],
        parks: [],
        waters: [],
        waterLines: [],
        pedestrianPlazas: [],
        signs: [],
        lots: [],
        pitches: [],
        walls: [],
      });
    return chunks.get(key);
  };
  const toPts = (ring) => ring.map((p) => [r1(p.x), r1(p.z)]);

  let bCount = 0;
  let bSkipped = 0;
  const allBuildings = []; // kept for generated delivery spots (step 5)
  for (const el of els) {
    const t = el.tags;
    if (!t?.building) continue;
    const ringRaw = outerRing(el);
    if (!ringRaw || ringRaw.length < 3) {
      bSkipped++;
      continue;
    }
    const ring = simplifyRing(ringRaw, SIMPLIFY_AREA_M);
    const area = Math.abs(polygonArea(ring));
    if (area < MIN_BUILDING_AREA) {
      bSkipped++;
      continue;
    }
    const c = polygonCentroid(ring);
    const xs = ring.map((p) => p.x);
    const zs = ring.map((p) => p.z);
    const b = {
      name: t.name ?? '',
      kind: buildingKind(t),
      height: r1(buildingHeight(t, area, el.id)),
      area: Math.round(area),
      cx: r1(c.x),
      cz: r1(c.z),
      w: r1(Math.max(...xs) - Math.min(...xs)),
      d: r1(Math.max(...zs) - Math.min(...zs)),
      minX: r1(Math.min(...xs)),
      maxX: r1(Math.max(...xs)),
      minZ: r1(Math.min(...zs)),
      maxZ: r1(Math.max(...zs)),
      pts: toPts(ring),
    };
    chunkOf(b.cx, b.cz).buildings.push(b);
    allBuildings.push({ id: el.id, type: el.type, tags: t, kind: b.kind, ring: b.pts, area, height: b.height, cx: b.cx, cz: b.cz, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
    bCount++;
  }
  stats.buildings = { kept: bCount, skipped: bSkipped };

  const isPark = (t) =>
    ['park', 'garden', 'playground'].includes(t.leisure) || ['grass', 'recreation_ground', 'village_green'].includes(t.landuse);
  let parkN = 0;
  let waterN = 0;
  let waterLineN = 0;
  let plazaN = 0;
  /** Whole stream polylines (before cutting into chunk pieces) for the riverside delivery spots */
  const streamLinesAll = [];
  for (const el of els) {
    const t = el.tags;
    if (!t || t.building) continue;
    if (isPark(t) || t.natural === 'water') {
      const ringRaw = outerRing(el);
      if (!ringRaw || ringRaw.length < 3) continue;
      const ring = simplifyRing(ringRaw, SIMPLIFY_AREA_M * 2);
      if (Math.abs(polygonArea(ring)) < 40) continue;
      const c = polygonCentroid(ring);
      const target = t.natural === 'water' ? 'waters' : 'parks';
      chunkOf(c.x, c.z)[target].push({ name: t.name ?? '', pts: toPts(ring) });
      target === 'waters' ? waterN++ : parkN++;
    } else if (t.waterway && el.geometry) {
      // rivers/streams are long lines: cut into <= CHUNK_SIZE pieces so each lands in its own chunk
      const pts = geomToPts(el.geometry);
      const keep = simplifyIdx(pts, SIMPLIFY_ROAD_M).map((i) => pts[i]);
      const width = t.waterway === 'river' ? 18 : t.waterway === 'canal' ? 10 : 5;
      streamLinesAll.push({ name: t.name ?? '', width, pts: keep });
      let piece = [keep[0]];
      let len = 0;
      for (let i = 1; i < keep.length; i++) {
        len += Math.hypot(keep[i].x - keep[i - 1].x, keep[i].z - keep[i - 1].z);
        piece.push(keep[i]);
        if (len >= CHUNK_SIZE_M || i === keep.length - 1) {
          const mid = piece[piece.length >> 1];
          chunkOf(mid.x, mid.z).waterLines.push({ name: t.name ?? '', width, pts: toPts(piece) });
          waterLineN++;
          piece = [keep[i]];
          len = 0;
        }
      }
    } else if ((t.highway === 'pedestrian' || t['area:highway'] === 'pedestrian') && el.geometry) {
      const pts = geomToPts(el.geometry);
      const keep = simplifyIdx(pts, SIMPLIFY_ROAD_M).map((i) => pts[i]);
      const mid = keep[keep.length >> 1];
      chunkOf(mid.x, mid.z).pedestrianPlazas.push({ name: t.name ?? '', width: 8, pts: toPts(keep) });
      plazaN++;
    }
  }
  stats.areas = { parks: parkN, waters: waterN, waterLines: waterLineN, plazas: plazaN };

  // ---------- 3. bus stops snapped to the road graph (right-hand lane, shelter on the curb side)
  const busNodes = els.filter((e) => e.type === 'node' && e.tags?.highway === 'bus_stop');
  const nearestEdge = (x, z, majorFirst) => {
    let best = null;
    for (let i = 0; i < outEdges.length; i++) {
      const e = outEdges[i];
      const a = nodes[e.a];
      const b = nodes[e.b];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      let d = Math.hypot(x - px, z - pz);
      if (majorFirst && !e.isMajor) d += 8; // prefer arterials where buses actually run
      if (!best || d < best.d) best = { i, d, px, pz, t };
    }
    return best;
  };
  const busStops = [];
  for (const bn of busNodes) {
    const p = project(bn.lat, bn.lon);
    const hit = nearestEdge(p.x, p.z, true);
    if (!hit || hit.d > BUS_STOP_MAX_ROAD_DIST) continue;
    if (busStops.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < BUS_STOP_SPACING_M)) continue;
    const e = outEdges[hit.i];
    const a = nodes[e.a];
    const b = nodes[e.b];
    let fx = b.x - a.x;
    let fz = b.z - a.z;
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    // right = forward x up = (-fz, 0, fx); serve the travel direction whose right side the stop is on
    let rx = -fz;
    let rz = fx;
    if ((p.x - hit.px) * rx + (p.z - hit.pz) * rz < 0) {
      rx = -rx;
      rz = -rz;
    }
    const lane = Math.max(1.8, Math.min(3.3, e.width * 0.25));
    const sx = hit.px + rx * lane;
    const sz = hit.pz + rz * lane;
    const shx = hit.px + rx * (e.width / 2 + 1.6);
    const shz = hit.pz + rz * (e.width / 2 + 1.6);
    busStops.push({
      name: bn.tags.name ?? '버스정류장',
      x: r1(sx),
      z: r1(sz),
      shelterX: r1(shx),
      shelterZ: r1(shz),
      facingHeading: r3(Math.atan2(sx - shx, sz - shz)),
      edgeIndex: hit.i,
    });
  }
  stats.busStops = busStops.length;

  // ---------- 4. legacy hand-tuned district content moved into world coordinates
  const legacyDistricts = [];
  for (const d of LEGACY_DISTRICTS) {
    const j = await loadLegacy(d.file);
    const off = project(d.originLat, d.originLon);
    const mv = (o) => ({ ...o, x: r1(o.x + off.x), z: r1(o.z + off.z) });
    const mvSpot = (s) => ({ ...s, x: r1(s.x + off.x), z: r1(s.z + off.z), roadX: r1(s.roadX + off.x), roadZ: r1(s.roadZ + off.z) });
    const roadDist = [...j.shops, ...j.residences].map((s) => nearestEdge(s.x + off.x, s.z + off.z, false).d);
    legacyDistricts.push({
      id: d.id,
      name: j.meta.name,
      shortName: j.meta.shortName ?? j.meta.name,
      badgeLabel: j.meta.badgeLabel ?? '',
      origin: { x: r1(off.x), z: r1(off.z), lat: d.originLat, lon: d.originLon },
      halfSize: j.meta.worldLimit,
      station: mv(j.meta.station),
      scooterSpawn: { ...mv(j.meta.scooterSpawn), heading: j.meta.scooterSpawn.heading },
      playerSpawn: { ...mv(j.meta.playerSpawn), heading: j.meta.playerSpawn.heading },
      shops: j.shops.map(mv),
      residences: j.residences.map(mv),
      // What the open world still needs from the hand-tuned district maps (district-local coordinates), so the
      // game does not have to download the full legacy datasets: the station for landmarks, named buildings
      // landmarks are placed against, and building footprints the convenience stores keep clear of
      localStation: j.meta.station,
      namedBuildings: j.buildings.filter((b) => b.name),
      buildingBoxes: j.buildings.map((b) => [r1(b.minX), r1(b.maxX), r1(b.minZ), r1(b.maxZ)]),
      serviceSpots: { gas: mvSpot(j.serviceSpots.gas), repair: mvSpot(j.serviceSpots.repair) },
    });
    stats[`legacy_${d.id}`] = {
      offset: [r1(off.x), r1(off.z)],
      deliverySpots: roadDist.length,
      maxDistToNewRoad: r1(Math.max(...roadDist)),
      medianDistToNewRoad: r1(roadDist.sort((p, q) => p - q)[roadDist.length >> 1]),
    };
  }

  // ---------- 4a. pedestrian crossings (cache/suwon-crossings.json from `fetch-suwon.mjs --crossings`, optional)
  let crossings = [];
  try {
    const cr = clipCache(clip, JSON.parse(await readFile(join(HERE, 'cache', 'suwon-crossings.json'), 'utf8')));
    crossings = snapCrossings(crossingPoints(cr.elements, project), nodes, outEdges);
  } catch {
    console.warn('no crossings cache (node tools/osm/fetch-suwon.mjs --crossings): only signal crosswalks');
  }
  stats.crossings = crossings.length;

  // ---------- 4b. riverside spots: customers on the stream walkways (walk in along the walkway)
  const riverside = riversideSpots(streamLinesAll, nodes, outEdges);
  stats.riverside = riverside.length;

  // ---------- 5. generated delivery spots: OSM food places -> shops, residential buildings -> customers
  const generated = generateDeliverySpots({
    elements: els,
    buildings: allBuildings,
    nodes,
    edges: outEdges,
    busStops,
    legacyDistricts,
    outerRing,
    chunkOf: (x, z) => {
      const ix = Math.max(0, Math.min(cols - 1, Math.floor((x - minX) / CHUNK_SIZE_M)));
      const iz = Math.max(0, Math.min(rows - 1, Math.floor((z - minZ) / CHUNK_SIZE_M)));
      return `${ix}_${iz}`;
    },
    project,
    workDistricts: WORK_DISTRICTS.map((w) => ({ ...w, ...project(w.lat, w.lon) })),
    extraLandmarks: EXTRA_LANDMARKS.map((l) => ({ ...l, ...project(l.lat, l.lon) })),
  });
  stats.generatedSpots = generated.stats;

  // ---------- 5a. storefront signs: the pickup shops' names first, then real names (raw food places + cache/suwon-shops.json from --shops)
  {
    const pois = [];
    const seen = new Set();
    const addNamed = (name, p) => {
      const k = `${name}|${Math.round(p.x / 5)}|${Math.round(p.z / 5)}`;
      if (seen.has(k)) return;
      seen.add(k);
      pois.push({ name, x: p.x, z: p.z });
    };
    const addPoi = (el) => {
      if (el.type !== 'node' || !el.tags?.name || el.lat === undefined) return;
      addNamed(el.tags.name, project(el.lat, el.lon));
    };
    // pickup shops first: every shop a call can come from gets its own name on its building
    for (const sh of generated.shops) if (sh._sign) addNamed(sh.name, sh._sign);
    // second try for each pickup shop: its pickup spot (in front of the building it sits at)
    for (const sh of generated.shops) addNamed(sh.name, { x: sh.x, z: sh.z });
    for (const el of els) if (el.tags?.amenity || el.tags?.shop) addPoi(el);
    try {
      const sh = clipCache(clip, JSON.parse(await readFile(join(HERE, 'cache', 'suwon-shops.json'), 'utf8')));
      for (const el of sh.elements) addPoi(el);
    } catch {
      console.warn('no shops cache (node tools/osm/fetch-suwon.mjs --shops): signs only for the food places');
    }
    const nearestRoad = (x, z) => {
      let best = null;
      let bestD = 60;
      for (const e of outEdges) {
        const a = nodes[e.a];
        const b = nodes[e.b];
        if (Math.min(a.x, b.x) - bestD > x || Math.max(a.x, b.x) + bestD < x) continue;
        if (Math.min(a.z, b.z) - bestD > z || Math.max(a.z, b.z) + bestD < z) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
        const px = a.x + dx * t;
        const pz = a.z + dz * t;
        const d = Math.hypot(px - x, pz - z);
        if (d < bestD) {
          bestD = d;
          best = { x: px, z: pz };
        }
      }
      return best;
    };
    const signs = placeSigns(pois, allBuildings, nearestRoad);
    for (const s of signs) chunkOf(s.x, s.z).signs.push(s);
    stats.signs = { pois: pois.length, placed: signs.length };
  }

  for (const sh of generated.shops) delete sh._sign;


  // ---------- 5b. parking lots, pitches / school fields, walls (cache/suwon-grounds.json from --grounds, optional)
  try {
    const gr = clipCache(clip, JSON.parse(await readFile(join(HERE, 'cache', 'suwon-grounds.json'), 'utf8')));
    const spots = [...generated.shops, ...generated.residences, ...(generated.fuelStations ?? [])];
    const g = buildGrounds({ elements: gr.elements, project, buildings: allBuildings, nodes, edges: outEdges, spots });
    const centroid = (pts) => pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
    for (const l of g.lots) chunkOf(...centroid(l.pts)).lots.push(l);
    for (const p of g.pitches) chunkOf(...centroid(p.pts)).pitches.push(p);
    for (const w of g.walls) chunkOf(...centroid(w.pts)).walls.push(w);
    stats.grounds = g.stats;
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    console.warn('no grounds cache (node tools/osm/fetch-suwon.mjs --grounds): no parking lots / pitches / walls');
  }

  // ---------- 5c. neighbourhood names & rail/subway stations (cache/suwon-places.json from --places, optional)
  let places = [];
  let stations = [];
  const stationLineOf = (t) => {
    const ref = t.ref ?? '';
    const op = t.operator ?? '';
    if (ref.startsWith('D') || op.includes('네오트랜스')) return '신분당';
    if (ref.startsWith('K') || t.station === 'train') return '수인분당';
    if (ref.startsWith('P') || t.station === 'subway' || t.subway === 'yes') return '1';
    return '1';
  };
  try {
    const pl = clipCache(clip, JSON.parse(await readFile(join(HERE, 'cache', 'suwon-places.json'), 'utf8')));
    const seen = new Set();
    const byStation = new Map();
    for (const el of pl.elements) {
      const rawName = (el.tags?.['name:ko'] ?? el.tags?.name ?? '').trim();
      if (!rawName || el.lat === undefined) continue;
      if (el.tags?.railway === 'station') {
        const n = rawName.endsWith('역') ? rawName : `${rawName}역`;
        const p = project(el.lat, el.lon);
        const line = stationLineOf(el.tags);
        const cur = byStation.get(n);
        if (cur) {
          if (!cur.lines.includes(line)) cur.lines.push(line);
        } else {
          byStation.set(n, { n, x: r1(p.x), z: r1(p.z), lines: [line] });
        }
        continue;
      }
      if (!el.tags?.place || seen.has(rawName)) continue;
      seen.add(rawName);
      const p = project(el.lat, el.lon);
      places.push({ n: rawName, x: r1(p.x), z: r1(p.z), k: el.tags.place === 'suburb' ? 's' : 'q' });
    }
    places.sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
    const lineOrder = { '1': 0, '수인분당': 1, '신분당': 2 };
    stations = [...byStation.values()]
      .map((s) => ({ ...s, lines: s.lines.sort((a, b) => (lineOrder[a] ?? 9) - (lineOrder[b] ?? 9)) }))
      .sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    console.warn('no places cache (node tools/osm/fetch-suwon.mjs --places): area names from the districts only');
  }
  stats.places = places.length;
  stats.stations = stations.length;

  // ---------- 6. write
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(join(OUT_DIR, 'chunks'), { recursive: true });
  const chunkIndex = [];
  let chunkBytes = 0;
  let maxChunk = { key: '', buildings: 0, bytes: 0 };
  for (const [key, c] of [...chunks.entries()].sort()) {
    const body = JSON.stringify({
      ix: c.ix,
      iz: c.iz,
      buildings: c.buildings,
      parks: c.parks,
      waters: c.waters,
      waterLines: c.waterLines,
      pedestrianPlazas: c.pedestrianPlazas,
      ...(c.signs.length > 0 ? { signs: c.signs } : {}),
      ...(c.lots.length > 0 ? { lots: c.lots } : {}),
      ...(c.pitches.length > 0 ? { pitches: c.pitches } : {}),
      ...(c.walls.length > 0 ? { walls: c.walls } : {}),
    });
    await writeFile(join(OUT_DIR, 'chunks', `c_${key}.json`), body);
    chunkBytes += body.length;
    chunkIndex.push({ key, ix: c.ix, iz: c.iz, buildings: c.buildings.length, bytes: body.length });
    if (c.buildings.length > maxChunk.buildings) maxChunk = { key, buildings: c.buildings.length, bytes: body.length };
  }
  const world = {
    meta: {
      name: '수원시 통합 오픈월드 (인계동 · 행궁동 · 수원역 · 광교)',
      attribution: '© OpenStreetMap contributors (ODbL 1.0)',
      osmTimestamp: raw.osm3s?.timestamp_osm_base ?? '',
      origin: WORLD_ORIGIN,
      metersPerDegLat: M_PER_DEG_LAT,
      bbox: SUWON_BBOX,
      bounds: { minX: r1(minX), maxX: r1(maxX), minZ: r1(minZ), maxZ: r1(maxZ) },
      chunkSize: CHUNK_SIZE_M,
      chunkGrid: { originX: r1(minX), originZ: r1(minZ), cols, rows },
    },
    nodes,
    edges: outEdges,
    busStops,
    crossings,
    legacyDistricts,
    workDistricts: generated.workDistricts,
    extraLandmarks: generated.extraLandmarks,
    places,
    stations,
    generatedShops: generated.shops,
    generatedResidences: [...generated.residences, ...riverside],
    generatedFuelStations: generated.fuelStations,
    chunks: chunkIndex,
  };
  const worldBody = JSON.stringify(world);
  await mkdir(dirname(WORLD_JSON), { recursive: true });
  await writeFile(WORLD_JSON, worldBody);

  stats.output = {
    worldJsonKB: Math.round(worldBody.length / 1024),
    chunkFiles: chunkIndex.length,
    chunksTotalKB: Math.round(chunkBytes / 1024),
    chunkGrid: `${cols} x ${rows}`,
    heaviestChunk: maxChunk,
  };
  console.log(JSON.stringify(stats, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
