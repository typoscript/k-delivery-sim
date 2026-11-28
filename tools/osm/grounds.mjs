// Surface parking lots (with stalls and parked cars), sports pitches / school fields and walls / fences
// (cache/suwon-grounds.json from `fetch-suwon.mjs --grounds`) -> chunk `lots`, `pitches`, `walls`.

const STALL_W = 2.5;
const STALL_D = 5;
const AISLE_M = 6;
/** Stall rows come in pairs around an aisle: row (5m) | aisle (6m) | row (5m), then the next pair */
const ROW_PERIOD = STALL_D * 2 + AISLE_M;
const MAX_STALLS_PER_LOT = 120;
/** Share of stalls with a car in them */
const OCCUPANCY = 0.6;
const CAR_COLORS = 8;
/** Walls / fences are cut away this close to a road edge (sidewalk + walkers) ... */
const WALL_ROAD_CLEAR_M = 2.5;
/** ... and around delivery spots / gas stations (entrances, gates, couriers walking in) */
const WALL_SPOT_CLEAR_M = 10;
const WALL_HEIGHT = { wall: 2.0, fence: 1.6, retaining_wall: 1.2 };
const WALL_KIND = { wall: 'w', fence: 'f', retaining_wall: 'r' };

const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Deterministic 0..1 from a position */
export function hash01(x, z, salt) {
  let h = (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi) inside = !inside;
  }
  return inside;
}

function area(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    s += x1 * z2 - x2 * z1;
  }
  return Math.abs(s / 2);
}

/** Axis of the longest ring edge and the ring's extents along it (u) and across it (v) */
export function ringFrame(pts) {
  let best = 0;
  let ux = 1;
  let uz = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    const l = Math.hypot(x2 - x1, z2 - z1);
    if (l > best) {
      best = l;
      ux = (x2 - x1) / l;
      uz = (z2 - z1) / l;
    }
  }
  // v = right of u: forward x up = (-uz, ux)
  const vx = -uz;
  const vz = ux;
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const [x, z] of pts) {
    const u = x * ux + z * uz;
    const v = x * vx + z * vz;
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return { ux, uz, vx, vz, u0, u1, v0, v1 };
}

/** Spatial lookup of building footprints (point inside any building) */
export function buildingIndex(buildings, cell = 50) {
  const grid = new Map();
  for (const b0 of buildings) {
    const b = { pts: b0.ring ?? b0.pts };
    const xs = b.pts.map((p) => p[0]);
    const zs = b.pts.map((p) => p[1]);
    for (let cx = Math.floor(Math.min(...xs) / cell); cx <= Math.floor(Math.max(...xs) / cell); cx++)
      for (let cz = Math.floor(Math.min(...zs) / cell); cz <= Math.floor(Math.max(...zs) / cell); cz++) {
        const k = `${cx},${cz}`;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(b);
      }
  }
  return (x, z) => (grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []).some((b) => pointInPolygon(x, z, b.pts));
}

/** Metres from (x, z) to the nearest road edge (negative on the road), capped at `cap` */
export function roadClearance(nodes, edges, cell = 60) {
  const grid = new Map();
  edges.forEach((e) => {
    const a = nodes[e.a];
    const b = nodes[e.b];
    for (let cx = Math.floor((Math.min(a.x, b.x) - 30) / cell); cx <= Math.floor((Math.max(a.x, b.x) + 30) / cell); cx++)
      for (let cz = Math.floor((Math.min(a.z, b.z) - 30) / cell); cz <= Math.floor((Math.max(a.z, b.z) + 30) / cell); cz++) {
        const k = `${cx},${cz}`;
        (grid.get(k) ?? grid.set(k, []).get(k)).push(e);
      }
  });
  return (x, z, cap = 30) => {
    let best = cap;
    for (const e of grid.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`) ?? []) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z) - e.width / 2;
      if (d < best) best = d;
    }
    return best;
  };
}

/**
 * Stalls of a parking lot: rows of 2.5 x 5m stalls along the lot's long side, two rows around each 6m aisle; a stall
 * is kept when it lies inside the lot, off the roads and outside buildings. Returns [x, z, heading, car colour or -1].
 */
export function lotStalls(pts, insideBuilding, clearance) {
  const f = ringFrame(pts);
  const out = [];
  for (let base = f.v0 + 0.4; base + STALL_D <= f.v1 && out.length < MAX_STALLS_PER_LOT; base += ROW_PERIOD) {
    for (const [rowV, facing] of [
      [base + STALL_D / 2, 1],
      [base + STALL_D + AISLE_M + STALL_D / 2, -1],
    ]) {
      if (rowV + STALL_D / 2 > f.v1) continue;
      for (let u = f.u0 + 0.6 + STALL_W / 2; u + STALL_W / 2 <= f.u1 && out.length < MAX_STALLS_PER_LOT; u += STALL_W) {
        const x = f.ux * u + f.vx * rowV;
        const z = f.uz * u + f.vz * rowV;
        const corners = [
          [-STALL_W / 2, -STALL_D / 2],
          [STALL_W / 2, -STALL_D / 2],
          [STALL_W / 2, STALL_D / 2],
          [-STALL_W / 2, STALL_D / 2],
        ].map(([du, dv]) => [x + f.ux * du + f.vx * dv, z + f.uz * du + f.vz * dv]);
        if (!corners.every(([cx, cz]) => pointInPolygon(cx, cz, pts))) continue;
        if (insideBuilding(x, z) || clearance(x, z, 5) < 1) continue;
        // the car's nose points toward the aisle (+v for the first row of a pair, -v for the second)
        const heading = Math.atan2(f.vx * facing, f.vz * facing);
        const car = hash01(x, z, 7) < OCCUPANCY ? Math.floor(hash01(x, z, 11) * CAR_COLORS) : -1;
        out.push([r1(x), r1(z), r3(heading), car]);
      }
    }
  }
  return out;
}

/** Surface kind of a pitch: school field / football (dirt), tennis (green hard court), other courts */
export function pitchKind(tags, areaM2) {
  const s = tags.sport ?? '';
  if (tags.leisure === 'track' || /soccer|baseball|athletics/.test(s)) return 'field';
  if (/tennis/.test(s)) return 'tennis';
  if (!s || s === 'multi') return areaM2 > 1200 ? 'field' : 'court';
  return 'court';
}

/** Cuts a wall polyline where it gets near a road edge or a spot; returns the pieces (>= 2m) */
export function wallPieces(line, blocked) {
  // densify to ~1m steps, remembering the original corners
  const dense = [];
  for (let i = 0; i < line.length; i++) {
    if (i > 0) {
      const [ax, az] = line[i - 1];
      const [bx, bz] = line[i];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 1; k < n; k++) dense.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, corner: false });
    }
    dense.push({ x: line[i][0], z: line[i][1], corner: true });
  }
  const pieces = [];
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const keep = run.filter((p, i) => p.corner || i === 0 || i === run.length - 1);
      let len = 0;
      for (let i = 1; i < keep.length; i++) len += Math.hypot(keep[i].x - keep[i - 1].x, keep[i].z - keep[i - 1].z);
      if (len >= 2) pieces.push(keep.map((p) => [r1(p.x), r1(p.z)]));
    }
    run = [];
  };
  for (const p of dense) {
    if (blocked(p.x, p.z)) flush();
    else run.push(p);
  }
  flush();
  return pieces;
}

export function buildGrounds({ elements, project, buildings, nodes, edges, spots }) {
  const insideBuilding = buildingIndex(buildings);
  const clearance = roadClearance(nodes, edges);
  const toPts = (geom) => geom.filter(Boolean).map((g) => {
    const p = project(g.lat, g.lon);
    return [r1(p.x), r1(p.z)];
  });
  const closed = (el) => el.nodes && el.nodes.length >= 4 && el.nodes[0] === el.nodes[el.nodes.length - 1];
  const lots = [];
  const pitches = [];
  const walls = [];
  const stats = { lots: 0, stalls: 0, cars: 0, pitches: 0, walls: 0, wallM: 0 };
  // spot lookup for the wall cut-outs
  const spotGrid = new Map();
  for (const s of spots) {
    const k = `${Math.floor(s.x / 20)},${Math.floor(s.z / 20)}`;
    (spotGrid.get(k) ?? spotGrid.set(k, []).get(k)).push(s);
  }
  const nearSpot = (x, z) => {
    const cx = Math.floor(x / 20);
    const cz = Math.floor(z / 20);
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++)
        for (const s of spotGrid.get(`${cx + dx},${cz + dz}`) ?? [])
          if (Math.hypot(s.x - x, s.z - z) < WALL_SPOT_CLEAR_M) return true;
    return false;
  };
  for (const el of elements) {
    const t = el.tags ?? {};
    if (el.type !== 'way' || !el.geometry) continue;
    if (t.amenity === 'parking') {
      if (/underground|multi-storey|rooftop/.test(t.parking ?? '') || !closed(el)) continue;
      const pts = toPts(el.geometry).slice(0, -1);
      const a = area(pts);
      if (a < 120 || a > 40000) continue;
      const stalls = lotStalls(pts, insideBuilding, clearance);
      lots.push({ pts, stalls });
      stats.lots++;
      stats.stalls += stalls.length;
      stats.cars += stalls.filter((s) => s[3] >= 0).length;
    } else if (t.leisure === 'pitch' || t.leisure === 'track') {
      if (!closed(el)) continue;
      const pts = toPts(el.geometry).slice(0, -1);
      const a = area(pts);
      if (a < 60 || a > 30000) continue;
      const kind = pitchKind(t, a);
      const f = ringFrame(pts);
      const l = f.u1 - f.u0;
      const w = f.v1 - f.v0;
      const um = (f.u0 + f.u1) / 2;
      const vm = (f.v0 + f.v1) / 2;
      const pitch = { pts, k: kind };
      // court lines only on (nearly) rectangular pitches: centre, heading of the long side, length x width
      if (a / (l * w) > 0.8) pitch.r = [r1(f.ux * um + f.vx * vm), r1(f.uz * um + f.vz * vm), r3(Math.atan2(f.ux, f.uz)), r1(l), r1(w)];
      pitches.push(pitch);
      stats.pitches++;
    } else if (WALL_HEIGHT[t.barrier]) {
      const line = toPts(el.geometry);
      const blocked = (x, z) => clearance(x, z, WALL_ROAD_CLEAR_M + 1) < WALL_ROAD_CLEAR_M || nearSpot(x, z);
      for (const piece of wallPieces(line, blocked)) {
        walls.push({ k: WALL_KIND[t.barrier], h: WALL_HEIGHT[t.barrier], pts: piece });
        stats.walls++;
        for (let i = 1; i < piece.length; i++) stats.wallM += Math.hypot(piece[i][0] - piece[i - 1][0], piece[i][1] - piece[i - 1][1]);
      }
    }
  }
  stats.wallM = Math.round(stats.wallM);
  return { lots, pitches, walls, stats };
}
