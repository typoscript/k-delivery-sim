import * as THREE from 'three';
import { GeoBuffer, addFlatPolygon, addRibbon, addWallQuad } from './geoBuffer';

/**
 * Raised 3D Korean sidewalk aprons, sloped crosswalk curb-cut ramps, school-zone anti-skid
 * red paving and bridge concrete parapets for one streaming chunk.
 */

/** Curb: 0.25 m wide granite stone, 0.175 m high; raised sidewalk deck at 0.16 m matches pedestrian shoes */
export const CURB_W = 0.25;
export const CURB_TOP = 0.175;
export const SIDEWALK_DECK_Y = 0.16;
export const SIDEWALK_APRON_W = 2.6;
const SIDEWALK_PIECE_M = 4.0;

const SCHOOL_RED_PAVING_COLOR = new THREE.Color(0x8c2d2d);
const BRIDGE_RAIL_COLOR = new THREE.Color(0xa8a29e);
const BRIDGE_RAIL_H = 1.05;
const BRIDGE_RAIL_T = 0.28;
const BRIDGE_RAIL_PIECE_M = 2;

/**
 * Raised textured Korean sidewalk apron (`SIDEWALK_DECK_Y = 0.16m`) extending outward from the granite curb
 * in 4m segments, skipping any segment that overlaps a crossing road (`blocked`), plus clean outer edge bevels
 * and sloped crosswalk curb-cut ramps at both ends. All triangles strictly CCW with matching outward normals.
 */
export function addRaisedSidewalk(
  buf: GeoBuffer,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  trimA: number,
  trimB: number,
  blocked: (x: number, z: number) => boolean,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const usable = len - trimA - trimB;
  if (usable < 3.5 || width < 6.5) return 0;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  const hw = width / 2;
  const pieces = Math.max(1, Math.round(usable / SIDEWALK_PIECE_M));
  const step = usable / pieces;
  const rampL = Math.min(1.1, step * 0.35);
  let built = 0;

  const pt = (t: number, off: number): [number, number] => [ax + fx * t + rx * off, az + fz * t + rz * off];
  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
  ) => {
    // Compute outward geometric normal from (p1-p0) x (p2-p0) so winding & stored normal always match CCW
    const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const v = (p: [number, number, number]) => buf.vertex(p[0], p[1], p[2], nx, ny, nz, p[0], p[2]);
    v(p0); v(p1); v(p2);
    v(p0); v(p2); v(p3);
  };

  for (const side of [-1, 1]) {
    const inner = side * (hw + CURB_W);
    const roadEdge = side * hw;
    const outer = side * (hw + CURB_W + SIDEWALK_APRON_W);
    const skirt = side * (hw + CURB_W + SIDEWALK_APRON_W + 0.16);
    const testOff = side * (hw + CURB_W + SIDEWALK_APRON_W * 0.48);

    const open: boolean[] = [];
    for (let i = 0; i < pieces; i++) {
      const tMid = trimA + (i + 0.5) * step;
      const [mx, mz] = pt(tMid, testOff);
      open.push(!blocked(mx, mz));
    }

    for (let i = 0; i < pieces; i++) {
      if (!open[i]) continue;
      const t0 = trimA + i * step;
      const t1 = t0 + step;
      const [r0x, r0z] = pt(t0, roadEdge);
      const [r1x, r1z] = pt(t1, roadEdge);
      const [i0x, i0z] = pt(t0, inner);
      const [i1x, i1z] = pt(t1, inner);
      const [o0x, o0z] = pt(t0, outer);
      const [o1x, o1z] = pt(t1, outer);
      const [s0x, s0z] = pt(t0, skirt);
      const [s1x, s1z] = pt(t1, skirt);

      // Top raised sidewalk surface + road-facing vertical step (always outward CCW normals!)
      if (side > 0) {
        pushQuad([r0x, 0.02, r0z], [r0x, SIDEWALK_DECK_Y, r0z], [r1x, SIDEWALK_DECK_Y, r1z], [r1x, 0.02, r1z]);
        pushQuad([r0x, SIDEWALK_DECK_Y, r0z], [o0x, SIDEWALK_DECK_Y, o0z], [o1x, SIDEWALK_DECK_Y, o1z], [r1x, SIDEWALK_DECK_Y, r1z]);
        pushQuad([o0x, SIDEWALK_DECK_Y, o0z], [s0x, 0, s0z], [s1x, 0, s1z], [o1x, SIDEWALK_DECK_Y, o1z]);
      } else {
        pushQuad([r1x, 0.02, r1z], [r1x, SIDEWALK_DECK_Y, r1z], [r0x, SIDEWALK_DECK_Y, r0z], [r0x, 0.02, r0z]);
        pushQuad([r0x, SIDEWALK_DECK_Y, r0z], [r1x, SIDEWALK_DECK_Y, r1z], [o1x, SIDEWALK_DECK_Y, o1z], [o0x, SIDEWALK_DECK_Y, o0z]);
        pushQuad([o0x, SIDEWALK_DECK_Y, o0z], [o1x, SIDEWALK_DECK_Y, o1z], [s1x, 0, s1z], [s0x, 0, s0z]);
      }

      // Sloped crosswalk curb-cut ramp at the start of a continuous sidewalk run
      if (i === 0 || !open[i - 1]) {
        const tr = t0 - rampL;
        const [rix, riz] = pt(tr, roadEdge);
        const [rox, roz] = pt(tr, outer);
        if (side > 0) {
          pushQuad([rix, 0.03, riz], [rox, 0.03, roz], [o0x, SIDEWALK_DECK_Y, o0z], [r0x, SIDEWALK_DECK_Y, r0z]);
        } else {
          pushQuad([rix, 0.03, riz], [r0x, SIDEWALK_DECK_Y, r0z], [o0x, SIDEWALK_DECK_Y, o0z], [rox, 0.03, roz]);
        }
      }
      // Sloped crosswalk curb-cut ramp at the end of a continuous sidewalk run
      if (i === pieces - 1 || !open[i + 1]) {
        const tr = t1 + rampL;
        const [rix, riz] = pt(tr, roadEdge);
        const [rox, roz] = pt(tr, outer);
        if (side > 0) {
          pushQuad([r1x, SIDEWALK_DECK_Y, r1z], [o1x, SIDEWALK_DECK_Y, o1z], [rox, 0.03, roz], [rix, 0.03, riz]);
        } else {
          pushQuad([r1x, SIDEWALK_DECK_Y, r1z], [rix, 0.03, riz], [rox, 0.03, roz], [o1x, SIDEWALK_DECK_Y, o1z]);
        }
      }
      void i0x; void i0z; void i1x; void i1z;
      built++;
    }
  }
  return built;
}

/** Korean reddish-brown anti-skid road paving (어린이보호구역 붉은 미끄럼방지 포장) under school-zone lettering */
export function addSchoolZonePaving(
  buf: GeoBuffer,
  a: { x: number; z: number },
  b: { x: number; z: number },
  width: number,
  y: number,
  trimA: number,
  trimB: number,
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len - trimA - trimB < 6 || width < 4.5) return;
  const fx = dx / len;
  const fz = dz / len;
  if (buf.col) buf.color.copy(SCHOOL_RED_PAVING_COLOR);
  addRibbon(
    buf,
    [
      [a.x + fx * trimA, a.z + fz * trimA],
      [b.x - fx * trimB, b.z - fz * trimB],
    ],
    Math.max(3.6, width - 0.6),
    y + 0.008,
    0,
  );
}

/**
 * Concrete parapets along both sides of a bridge segment (outside the curb), in 2 m pieces. The world is drawn at
 * one height, so a piece is left out wherever another road runs through it (`blocked`) - a road passing under the
 * bridge would otherwise hit a wall - and near the junctions like the curbs.
 */
export function addBridgeRailings(
  buf: GeoBuffer,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  trimA: number,
  trimB: number,
  blocked: (x: number, z: number) => boolean,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const usable = len - trimA - trimB;
  if (usable < BRIDGE_RAIL_PIECE_M) return 0;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  if (buf.col) buf.color.copy(BRIDGE_RAIL_COLOR);
  const n = Math.floor(usable / BRIDGE_RAIL_PIECE_M);
  let pieces = 0;
  for (const side of [-1, 1]) {
    const inner = side * (width / 2 + CURB_W + 0.1);
    const outer = inner + side * BRIDGE_RAIL_T;
    for (let i = 0; i < n; i++) {
      const t0 = trimA + i * BRIDGE_RAIL_PIECE_M;
      const t1 = t0 + BRIDGE_RAIL_PIECE_M;
      const mx = ax + (fx * (t0 + t1)) / 2 + rx * inner;
      const mz = az + (fz * (t0 + t1)) / 2 + rz * inner;
      if (blocked(mx, mz)) continue;
      const p = (t: number, off: number): [number, number] => [ax + fx * t + rx * off, az + fz * t + rz * off];
      const [i0x, i0z] = p(t0, inner);
      const [i1x, i1z] = p(t1, inner);
      const [o0x, o0z] = p(t0, outer);
      const [o1x, o1z] = p(t1, outer);
      // road-facing face, outside face, top
      const nx = -side * rx;
      const nz = -side * rz;
      if (side > 0) {
        addWallQuad(buf, i0x, i0z, i1x, i1z, nx, nz, 0, BRIDGE_RAIL_H, 0);
        addWallQuad(buf, o1x, o1z, o0x, o0z, -nx, -nz, 0, BRIDGE_RAIL_H, 0);
      } else {
        addWallQuad(buf, i1x, i1z, i0x, i0z, nx, nz, 0, BRIDGE_RAIL_H, 0);
        addWallQuad(buf, o0x, o0z, o1x, o1z, -nx, -nz, 0, BRIDGE_RAIL_H, 0);
      }
      addFlatPolygon(
        buf,
        [
          [i0x, i0z],
          [i1x, i1z],
          [o1x, o1z],
          [o0x, o0z],
        ],
        BRIDGE_RAIL_H,
      );
      pieces++;
    }
  }
  return pieces;
}
