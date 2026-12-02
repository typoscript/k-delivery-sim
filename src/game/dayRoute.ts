/**
 * The day's route (퇴근 리포트 지도): where the rider went during the working day, sampled every few metres, and
 * where each delivery was dropped. Drawn on the clock-out statement with today's distance and districts.
 * Session only: a reload starts a new trace. Pure logic, unit tested.
 */

/** A new point once the rider moved this far */
export const ROUTE_STEP_M = 15;
/** A jump longer than this (teleport) starts a new line and adds no distance */
export const ROUTE_JUMP_M = 200;
/** Kept points; beyond that every other point is dropped (the shape stays) */
export const ROUTE_MAX_POINTS = 4000;

export interface DayDrop {
  x: number;
  z: number;
  emoji: string;
}

export interface DayRouteSnapshot {
  /** Lines of the route (a teleport starts a new one), each [x0, z0, x1, z1, ...] */
  lines: number[][];
  distanceM: number;
  districts: string[];
}

export class DayRouteRecorder {
  private lines: number[][] = [];
  private distanceM = 0;
  private count = 0;
  private lastX = NaN;
  private lastZ = NaN;
  private readonly districts = new Set<string>();

  constructor(private readonly districtOf: (x: number, z: number) => string) {}

  /** Rider position now (call about once a second) */
  step(x: number, z: number): void {
    const d = Math.hypot(x - this.lastX, z - this.lastZ);
    if (Number.isNaN(d) || d > ROUTE_JUMP_M) {
      this.lines.push([x, z]);
    } else if (d >= ROUTE_STEP_M) {
      this.lines[this.lines.length - 1].push(x, z);
      this.distanceM += d;
    } else {
      return;
    }
    this.lastX = x;
    this.lastZ = z;
    this.count++;
    this.districts.add(this.districtOf(x, z));
    if (this.count > ROUTE_MAX_POINTS) this.thin();
  }

  /** Halves the points (keeps each line's ends) */
  private thin(): void {
    this.count = 0;
    this.lines = this.lines.map((l) => {
      const out: number[] = [];
      const n = l.length / 2;
      for (let i = 0; i < n; i++) if (i % 2 === 0 || i === n - 1) out.push(l[i * 2], l[i * 2 + 1]);
      this.count += out.length / 2;
      return out;
    });
  }

  snapshot(): DayRouteSnapshot {
    return { lines: this.lines.map((l) => [...l]), distanceM: Math.round(this.distanceM), districts: [...this.districts] };
  }

  /** A new working day: an empty trace from wherever the rider is */
  reset(): void {
    this.lines = [];
    this.distanceM = 0;
    this.count = 0;
    this.lastX = NaN;
    this.lastZ = NaN;
    this.districts.clear();
  }
}

/** Box (metres) around the route and the drops, at least `minSize` wide, with a margin */
export function routeBounds(route: DayRouteSnapshot, drops: readonly DayDrop[], minSize = 800, margin = 120) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const add = (x: number, z: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  for (const l of route.lines) for (let i = 0; i < l.length; i += 2) add(l[i], l[i + 1]);
  for (const d of drops) add(d.x, d.z);
  if (minX === Infinity) return null;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const half = Math.max(minSize, maxX - minX + margin * 2, maxZ - minZ + margin * 2) / 2;
  return { minX: cx - half, maxX: cx + half, minZ: cz - half, maxZ: cz + half };
}
