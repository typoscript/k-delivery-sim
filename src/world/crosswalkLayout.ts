/**
 * Non-overlapping crosswalk & stop-line layout planner for both signalized intersections and OSM mid-block crossings.
 * Uses exact 2D oriented bounding box (OBB) Separating Axis Theorem checks with a spatial grid so zebra bars and
 * stop lines never overlap at acute-angle splits, dual-carriageway medians, or near mid-block crossings.
 */
import type { OsmGraphEdge, OsmGraphNode } from '../data/suwonTypes';

export interface OsmCrossingInput {
  x: number;
  z: number;
  h: number;
  w: number;
  sig?: boolean;
}

/** Zebra stripe dimensions (metres) */
export const STRIPE_W = 0.65;
export const STRIPE_L = 2.3;
/** Stop line dimensions & offset behind crosswalk centre */
export const STOP_LINE_W = 0.45;
export const STOP_LINE_FROM_CROSSWALK_M = 2.4;

export interface CrosswalkObb {
  x: number;
  z: number;
  /** Unit vector along the road */
  ux: number;
  uz: number;
  /** Half-length along the road */
  hl: number;
  /** Half-width across the road */
  hw: number;
}

export interface PlannedCrosswalk {
  x: number;
  z: number;
  heading: number;
  ux: number;
  uz: number;
  width: number;
  source: 'signal' | 'osm';
  /** Stop-line approach directions: +1 along +u (approach from -u), -1 along -u (approach from +u) */
  stopDirs: Array<1 | -1>;
}

export interface PlannedStopLine {
  x: number;
  z: number;
  heading: number;
  span: number;
}

export interface CrosswalkLayoutResult {
  crosswalks: PlannedCrosswalk[];
  stopLines: PlannedStopLine[];
}

/** Exact 2D Separating Axis Theorem intersection test for two oriented rectangles */
export function obbsOverlap(a: CrosswalkObb, b: CrosswalkObb): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const maxR = a.hl + a.hw + b.hl + b.hw;
  if (dx * dx + dz * dz > maxR * maxR) return false;

  const arx = -a.uz;
  const arz = a.ux;
  const brx = -b.uz;
  const brz = b.ux;

  const axes: ReadonlyArray<readonly [number, number]> = [
    [a.ux, a.uz],
    [arx, arz],
    [b.ux, b.uz],
    [brx, brz],
  ];

  for (const [ax, az] of axes) {
    const dist = Math.abs(dx * ax + dz * az);
    const projA = a.hl * Math.abs(a.ux * ax + a.uz * az) + a.hw * Math.abs(arx * ax + arz * az);
    const projB = b.hl * Math.abs(b.ux * ax + b.uz * az) + b.hw * Math.abs(brx * ax + brz * az);
    if (dist >= projA + projB) return false;
  }
  return true;
}

/** Crosswalk OBB with subtle clearance padding so adjacent zebra stripes never kiss or cross */
export function crosswalkObb(
  x: number,
  z: number,
  ux: number,
  uz: number,
  width: number,
  padL = 0.5,
  padW = 0.35,
): CrosswalkObb {
  return {
    x,
    z,
    ux,
    uz,
    hl: STRIPE_L * 0.5 + padL,
    hw: width * 0.42 + STRIPE_W * 0.5 + padW,
  };
}

const GRID_CELL_M = 32;

class ObbGrid {
  private readonly cells = new Map<string, CrosswalkObb[]>();

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  public add(obb: CrosswalkObb): void {
    const r = Math.hypot(obb.hl, obb.hw);
    const x0 = Math.floor((obb.x - r) / GRID_CELL_M);
    const x1 = Math.floor((obb.x + r) / GRID_CELL_M);
    const z0 = Math.floor((obb.z - r) / GRID_CELL_M);
    const z1 = Math.floor((obb.z + r) / GRID_CELL_M);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = this.key(cx, cz);
        let bucket = this.cells.get(k);
        if (!bucket) this.cells.set(k, (bucket = []));
        bucket.push(obb);
      }
    }
  }

  public overlapsAny(obb: CrosswalkObb): boolean {
    const r = Math.hypot(obb.hl, obb.hw);
    const x0 = Math.floor((obb.x - r) / GRID_CELL_M);
    const x1 = Math.floor((obb.x + r) / GRID_CELL_M);
    const z0 = Math.floor((obb.z - r) / GRID_CELL_M);
    const z1 = Math.floor((obb.z + r) / GRID_CELL_M);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = this.cells.get(this.key(cx, cz));
        if (!bucket) continue;
        for (const other of bucket) {
          if (obbsOverlap(obb, other)) return true;
        }
      }
    }
    return false;
  }
}

interface SignalCandidate {
  sn: OsmGraphNode;
  other: OsmGraphNode;
  edge: OsmGraphEdge;
  ux: number;
  uz: number;
  len: number;
  heading: number;
  baseSetback: number;
}

/**
 * Plans all non-overlapping crosswalks and stop lines for signalized intersections and OSM mid-block crossings.
 * Wider and longer arterial legs take priority; overlapping split-ramp / dual-carriageway candidates slide slightly
 * back along their leg if space permits, or are skipped rather than drawn on top of another crosswalk.
 */
export function planCrosswalkLayout(
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  osmCrossings: readonly OsmCrossingInput[] = [],
): CrosswalkLayoutResult {
  const incident = new Map<number, OsmGraphEdge[]>();
  for (const e of edges) {
    for (const id of [e.a, e.b]) {
      const list = incident.get(id);
      if (list) list.push(e);
      else incident.set(id, [e]);
    }
  }

  const candidates: SignalCandidate[] = [];
  for (const sn of nodes) {
    if (!sn.isSignal) continue;
    const inc = incident.get(sn.id) ?? [];
    for (const e of inc) {
      if (e.dist < 16) continue;
      const other = nodes[e.a === sn.id ? e.b : e.a];
      if (!other) continue;
      // On a very short link between two adjacent signal nodes (dual-carriageway median connector < 23m),
      // only keep one leg (avoid putting two crosswalks 2-6m apart on top of each other)
      if (other.isSignal && e.dist < 23 && sn.id > other.id) continue;

      const dx = other.x - sn.x;
      const dz = other.z - sn.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;

      // Clear the widest perpendicular road at this junction so wide-intersection crosswalks don't sit inside the box
      let maxCrossW = e.width;
      for (const oe of inc) {
        if (oe === e) continue;
        const on = nodes[oe.a === sn.id ? oe.b : oe.a];
        if (!on) continue;
        const odx = on.x - sn.x;
        const odz = on.z - sn.z;
        const olen = Math.hypot(odx, odz) || 1;
        const dot = Math.abs((odx / olen) * ux + (odz / olen) * uz);
        if (dot < 0.75) maxCrossW = Math.max(maxCrossW, oe.width);
      }

      const idealSetback = Math.max(7.8, maxCrossW * 0.5 + 1.85);
      const maxSetback = other.isSignal ? Math.min(len * 0.34, 13.5) : Math.min(len * 0.42, 13.5);
      const baseSetback = Math.min(idealSetback, Math.max(7.4, maxSetback));

      candidates.push({
        sn,
        other,
        edge: e,
        ux,
        uz,
        len,
        heading: Math.atan2(dx, dz),
        baseSetback,
      });
    }
  }

  // Prioritize wider major arteries and longer edges so primary crosswalks win over narrow acute slip lanes
  candidates.sort((a, b) => {
    const majorDiff = Number(b.edge.isMajor) - Number(a.edge.isMajor);
    if (majorDiff !== 0) return majorDiff;
    if (Math.abs(b.edge.width - a.edge.width) > 0.25) return b.edge.width - a.edge.width;
    return b.len - a.len;
  });

  const grid = new ObbGrid();
  const crosswalks: PlannedCrosswalk[] = [];

  for (const c of candidates) {
    const maxSlide = c.other.isSignal ? Math.min(c.len * 0.4, 16) : Math.min(c.len * 0.45, 16);
    const offsets = [0, 1.8, 3.6];
    let placed: PlannedCrosswalk | null = null;
    for (const shift of offsets) {
      const dist = c.baseSetback + shift;
      if (shift > 0 && dist > maxSlide) break;
      // Keep well clear of the other end's junction box
      if (c.len - dist < 7.2) continue;

      const cx = c.sn.x + c.ux * dist;
      const cz = c.sn.z + c.uz * dist;
      const obb = crosswalkObb(cx, cz, c.ux, c.uz, c.edge.width);
      if (grid.overlapsAny(obb)) continue;

      grid.add(obb);
      placed = {
        x: cx,
        z: cz,
        heading: c.heading,
        ux: c.ux,
        uz: c.uz,
        width: c.edge.width,
        source: 'signal',
        // Traffic coming INTO sn travels along -u (on its right = -r), stopping behind the crosswalk at +u
        stopDirs: c.edge.width >= 6 ? [-1] : [],
      };
      break;
    }
    if (placed) crosswalks.push(placed);
  }

  // OSM mid-block crossings: accept only when clear of signal crosswalks and earlier OSM crossings
  for (const c of osmCrossings) {
    const ux = Math.sin(c.h);
    const uz = Math.cos(c.h);
    const obb = crosswalkObb(c.x, c.z, ux, uz, c.w);
    if (grid.overlapsAny(obb)) continue;
    grid.add(obb);
    crosswalks.push({
      x: c.x,
      z: c.z,
      heading: c.h,
      ux,
      uz,
      width: c.w,
      source: 'osm',
      stopDirs: c.sig && c.w >= 6 ? [1, -1] : [],
    });
  }

  // Emit stop lines only where they do not collide with any placed crosswalk
  const stopLines: PlannedStopLine[] = [];
  for (const cw of crosswalks) {
    if (cw.stopDirs.length === 0) continue;
    const rx = -cw.uz;
    const rz = cw.ux;
    const span = cw.width / 2 - 0.5;
    if (span < 1.2) continue;
    for (const dir of cw.stopDirs) {
      // Traffic moving along dir * u drives on its right = dir * r and stops behind the crosswalk at -dir * u
      const mid = dir * (0.15 + span / 2);
      const back = -dir * STOP_LINE_FROM_CROSSWALK_M;
      const sx = cw.x + cw.ux * back + rx * mid;
      const sz = cw.z + cw.uz * back + rz * mid;
      const stopObb: CrosswalkObb = {
        x: sx,
        z: sz,
        ux: cw.ux,
        uz: cw.uz,
        hl: STOP_LINE_W * 0.5 + 0.2,
        hw: span * 0.5 + 0.15,
      };
      if (grid.overlapsAny(stopObb)) continue;
      stopLines.push({ x: sx, z: sz, heading: cw.heading, span });
    }
  }

  return { crosswalks, stopLines };
}
