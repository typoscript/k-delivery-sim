import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';

/** Road segment as drawn: a ribbon of `width` between two graph nodes (junction discs ≈ the capsule ends) */
export interface RoadSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
}

const CELL = 40;
/** How far beyond a road edge queries still look (sidewalk strip width) */
export const ROADSIDE_REACH_M = 8;

/**
 * Spatial grid over road segments: how far a point is from the nearest road surface edge.
 * Negative = on the road, small positive = right beside it (the sidewalk strip). Built once, O(1)-ish queries.
 * Stored flat (the whole city has ~22k segments): a dense cell grid over the segments' bounds whose cells point
 * into one array of segment indices (CSR), and the segments as number columns.
 */
export class RoadProximityGrid {
  private readonly cx0: number;
  private readonly cz0: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellStart: Int32Array;
  private readonly cellItems: Int32Array;
  private readonly seg: Float64Array;

  constructor(segments: readonly RoadSegment[]) {
    const n = segments.length;
    this.seg = new Float64Array(n * 5);
    const ranges = new Int32Array(n * 4);
    let minCx = Infinity;
    let minCz = Infinity;
    let maxCx = -Infinity;
    let maxCz = -Infinity;
    segments.forEach((s, i) => {
      this.seg.set([s.ax, s.az, s.bx, s.bz, s.width], i * 5);
      const pad = s.width / 2 + ROADSIDE_REACH_M;
      const x0 = Math.floor((Math.min(s.ax, s.bx) - pad) / CELL);
      const x1 = Math.floor((Math.max(s.ax, s.bx) + pad) / CELL);
      const z0 = Math.floor((Math.min(s.az, s.bz) - pad) / CELL);
      const z1 = Math.floor((Math.max(s.az, s.bz) + pad) / CELL);
      ranges.set([x0, x1, z0, z1], i * 4);
      minCx = Math.min(minCx, x0);
      maxCx = Math.max(maxCx, x1);
      minCz = Math.min(minCz, z0);
      maxCz = Math.max(maxCz, z1);
    });
    if (n === 0) (minCx = minCz = 0), (maxCx = maxCz = -1);
    this.cx0 = minCx;
    this.cz0 = minCz;
    this.cols = maxCx - minCx + 1;
    this.rows = maxCz - minCz + 1;
    // pass 1: items per cell; pass 2: fill in segment order (same order as the per-cell lists it replaces)
    const counts = new Int32Array(this.cols * this.rows + 1);
    const forCells = (i: number, f: (cell: number) => void) => {
      const r = i * 4;
      for (let cx = ranges[r]; cx <= ranges[r + 1]; cx++) {
        for (let cz = ranges[r + 2]; cz <= ranges[r + 3]; cz++) f((cz - this.cz0) * this.cols + (cx - this.cx0));
      }
    };
    for (let i = 0; i < n; i++) forCells(i, (c) => counts[c + 1]++);
    for (let c = 0; c < this.cols * this.rows; c++) counts[c + 1] += counts[c];
    this.cellStart = counts;
    this.cellItems = new Int32Array(counts[this.cols * this.rows]);
    const fill = counts.slice(0, this.cols * this.rows);
    for (let i = 0; i < n; i++) forCells(i, (c) => (this.cellItems[fill[c]++] = i));
  }

  /** Metres from (x, z) to the nearest road surface edge (negative inside a road); Infinity when far from roads */
  public curbOffset(x: number, z: number): number {
    const cx = Math.floor(x / CELL) - this.cx0;
    const cz = Math.floor(z / CELL) - this.cz0;
    if (cx < 0 || cz < 0 || cx >= this.cols || cz >= this.rows) return Infinity;
    const c = cz * this.cols + cx;
    const from = this.cellStart[c];
    const to = this.cellStart[c + 1];
    if (from === to) return Infinity;
    const sg = this.seg;
    let best = Infinity;
    for (let k = from; k < to; k++) {
      const o = this.cellItems[k] * 5;
      const ax = sg[o];
      const az = sg[o + 1];
      const dx = sg[o + 2] - ax;
      const dz = sg[o + 3] - az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2)) : 0;
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z) - sg[o + 4] / 2;
      if (d < best) best = d;
    }
    return best;
  }
}

let shared: RoadProximityGrid | null = null;

/** Grid over the active map's road graph (built on first use) */
export function activeRoadProximity(): RoadProximityGrid {
  if (!shared) {
    const nodes = ACTIVE_MAP_DATA.nodes;
    shared = new RoadProximityGrid(
      ACTIVE_MAP_DATA.edges.map((e) => ({ ax: nodes[e.a].x, az: nodes[e.a].z, bx: nodes[e.b].x, bz: nodes[e.b].z, width: e.width }))
    );
  }
  return shared;
}
