import * as THREE from 'three';
import { GeoBuffer, addFlatPolygon, addRibbon, addWallQuad, hash01 } from './geoBuffer';

/**
 * Road markings, lane dividers, one-way arrows, curbs, bridge concrete railings and painted road text
 * (버스전용 / 천천히 / 어린이보호구역) for one streaming chunk.
 */

export const ROAD_Y_MAJOR = 0.042;
export const ROAD_Y_MINOR = 0.032;
export const ROAD_UV_SCALE = 0.1; // asphalt tile per 10m

/** Road paint / curb colours (vertex colours of the merged road-markings mesh) */
export const CENTRE_LINE_COLOR = new THREE.Color(0xfacc15);
const WHITE_LINE_COLOR = new THREE.Color(0xe5e7eb);
const CURB_TOP_COLOR = new THREE.Color(0xd6dce4);
const CURB_FACE_COLOR = new THREE.Color(0x9ca5b2);
const GUTTER_SHADOW_COLOR = new THREE.Color(0x1f252e);
const BUS_LANE_COLOR = new THREE.Color(0x2563eb);
const TACTILE_STRIP_COLOR = new THREE.Color(0xeab308);
const STORM_DRAIN_COLOR = new THREE.Color(0x334155);
const SCHOOL_RED_PAVING_COLOR = new THREE.Color(0x8c2d2d);
/** Roads this wide get a bus-only lane (blue line) on each side */
export const BUS_LANE_MIN_WIDTH = 14.5; // the trunk roads of the map (14.5 m wide, ~36 km)

/** Rows of the road text atlas (top to bottom) */
export const ROAD_TEXT_ROWS = ['버스전용', '천천히', '어린이보호구역'] as const;
export type RoadTextWord = (typeof ROAD_TEXT_ROWS)[number];
/** Painted text size: across the lane x along the road (stretched, like real road lettering) */
const ROAD_TEXT_W = 2.6;
const ROAD_TEXT_L = 5.2;

/** One-way arrows: one per this many metres of road (at least one on a segment long enough) */
const ONE_WAY_ARROW_SPACING_M = 40;

/** Curb: 0.25 m wide granite stone, 0.175 m high; raised sidewalk deck at 0.16 m matches pedestrian shoes */
export const CURB_W = 0.25;
export const CURB_TOP = 0.175;
export const SIDEWALK_DECK_Y = 0.16;
export const SIDEWALK_APRON_W = 2.6;
const SIDEWALK_PIECE_M = 4.0;

const BRIDGE_RAIL_COLOR = new THREE.Color(0xa8a29e);
const BRIDGE_RAIL_H = 1.05;
const BRIDGE_RAIL_T = 0.28;
const BRIDGE_RAIL_PIECE_M = 2;

/** Roads this close to a school / kindergarten / daycare are a children's protection zone (어린이보호구역 words, 30 km/h) */
export const SCHOOL_ZONE_M = 90;
/** 버스전용 is painted every this many metres along a bus lane */
const BUS_TEXT_SPACING_M = 70;

/**
 * One painted word on the road, readable by a driver heading (fx, fz): the atlas row's left edge on the driver's
 * left, its top far ahead.
 */
export function addRoadText(
  buf: GeoBuffer,
  word: RoadTextWord,
  cx: number,
  cz: number,
  fx: number,
  fz: number,
  y: number
): void {
  const row = ROAD_TEXT_ROWS.indexOf(word);
  const v0 = 1 - (row + 1) / ROAD_TEXT_ROWS.length;
  const v1 = 1 - row / ROAD_TEXT_ROWS.length;
  // right = forward x up = (-fz, 0, fx)
  const rx = -fz * (ROAD_TEXT_W / 2);
  const rz = fx * (ROAD_TEXT_W / 2);
  const lx = fx * (ROAD_TEXT_L / 2);
  const lz = fz * (ROAD_TEXT_L / 2);
  const bl: [number, number, number, number] = [cx - lx - rx, cz - lz - rz, 0, v0];
  const br: [number, number, number, number] = [cx - lx + rx, cz - lz + rz, 1, v0];
  const tl: [number, number, number, number] = [cx + lx - rx, cz + lz - rz, 0, v1];
  const tr: [number, number, number, number] = [cx + lx + rx, cz + lz + rz, 1, v1];
  for (const [x, z, u, v] of [bl, br, tl, br, tr, tl]) buf.vertex(x, y, z, 0, 1, 0, u, v);
}

/**
 * Offsets (m, right of the centre line) of the dashed white lane dividers of a road: a two-way road splits each half
 * into its lanes (OSM `lanes` / 2 a direction, or two a direction from 12 m / three from 16 m when untagged) and
 * keeps the yellow centre line; a one-way street splits its whole width into its lanes.
 */
export function laneDividerOffsets(width: number, lanes: number, oneway: boolean): number[] {
  const hw = width / 2;
  const out: number[] = [];
  if (oneway) {
    const n = lanes > 0 ? lanes : Math.max(1, Math.round((width - 1.4) / 3.2));
    for (let k = 1; k < n; k++) out.push(-hw + (width * k) / n);
    return out;
  }
  const perSide = lanes > 0 ? Math.max(1, Math.floor(lanes / 2)) : width >= 16 ? 3 : width >= 12 ? 2 : 1;
  for (const side of [-1, 1]) for (let k = 1; k < perSide; k++) out.push((side * hw * k) / perSide);
  return out;
}

/**
 * White arrows painted on a one-way street (driven a -> b), trimmed back from both junctions: a 3 m shaft and a
 * chevron head pointing toward b, in each lane.
 */
export function addOneWayArrows(
  white: GeoBuffer,
  a: { x: number; z: number },
  b: { x: number; z: number },
  width: number,
  lanes: number,
  y: number,
  trimA: number,
  trimB: number
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const usable = len - trimA - trimB;
  if (usable < 12) return;
  const fx = dx / len;
  const fz = dz / len;
  // right = forward x up = (-fz, 0, fx)
  const rx = -fz;
  const rz = fx;
  const at = (t: number, off: number): [number, number] => [a.x + fx * t + rx * off, a.z + fz * t + rz * off];
  const n = lanes > 0 ? lanes : Math.max(1, Math.round((width - 1.4) / 3.2));
  const laneW = width / n;
  const count = Math.max(1, Math.floor(usable / ONE_WAY_ARROW_SPACING_M));
  if (white.col) white.color.copy(WHITE_LINE_COLOR);
  const py = y + 0.013;
  for (let i = 0; i < count; i++) {
    const t = trimA + ((i + 0.5) * usable) / count;
    for (let k = 0; k < n; k++) {
      const off = -width / 2 + laneW * (k + 0.5);
      addRibbon(white, [at(t - 1.8, off), at(t + 0.6, off)], 0.32, py, 0);
      // head: two strokes from the tip back to either side
      addRibbon(white, [at(t + 1.6, off), at(t + 0.4, off - 0.75)], 0.3, py, 0);
      addRibbon(white, [at(t + 1.6, off), at(t + 0.4, off + 0.75)], 0.3, py, 0);
    }
  }
}

/**
 * Lane markings and curbs of one major road segment, trimmed back from both junctions (discs / crosswalks):
 * solid white edge lines, white dashed lane dividers on roads wide enough for two lanes a direction, and a raised
 * curb (top + road-facing side) along both edges.
 */
export function addRoadEdges(
  white: GeoBuffer | null,
  curb: GeoBuffer | null,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  y: number,
  trimA: number,
  trimB: number,
  /** OSM lane count (0 = untagged) and one-way: lane dividers follow them */
  lanes = 0,
  oneway = false
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len - trimA - trimB < 3) return;
  const fx = dx / len;
  const fz = dz / len;
  // right = forward x up = (-fz, 0, fx)
  const rx = -fz;
  const rz = fx;
  const sx = ax + fx * trimA;
  const sz = az + fz * trimA;
  const ex = bx - fx * trimB;
  const ez = bz - fz * trimB;
  const at = (off: number, x: number, z: number): [number, number] => [x + rx * off, z + rz * off];
  const hw = width / 2;
  if (white) {
    if (white.col) white.color.copy(WHITE_LINE_COLOR);
    for (const side of [-1, 1]) {
      const off = side * (hw - 0.45);
      addRibbon(white, [at(off, sx, sz), at(off, ex, ez)], 0.15, y + 0.012, 0);
    }
    // bus-only lane: a blue line one lane in from each edge (two-way arterials)
    const busLane = width >= BUS_LANE_MIN_WIDTH && !oneway;
    if (busLane) {
      if (white.col) white.color.copy(BUS_LANE_COLOR);
      for (const side of [-1, 1]) {
        const off = side * (hw - 3.3);
        addRibbon(white, [at(off, sx, sz), at(off, ex, ez)], 0.2, y + 0.012, 0);
      }
      if (white.col) white.color.copy(WHITE_LINE_COLOR);
    }
    // dashed white lane dividers (on bus roads the blue line replaces only the outermost lane divider)
    const busOff = hw - 3.3;
    const n = Math.floor((len - trimA - trimB) / 9);
    for (const off of laneDividerOffsets(width, lanes, oneway)) {
      if (busLane && Math.abs(Math.abs(off) - busOff) < 1.2) continue;
      for (let i = 0; i < n; i++) {
        const t0 = trimA + i * 9 + 1.5;
        const t1 = t0 + 3;
        addRibbon(
          white,
          [at(off, ax + fx * t0, az + fz * t0), at(off, ax + fx * t1, az + fz * t1)],
          0.13,
          y + 0.012,
          0
        );
      }
    }
  }
  if (curb) {
    for (const side of [-1, 1]) {
      const inner = side * hw;
      const outer = side * (hw + CURB_W);
      const [p0x, p0z] = at(inner, sx, sz);
      const [p1x, p1z] = at(inner, ex, ez);
      const [q0x, q0z] = at(outer, sx, sz);
      const [q1x, q1z] = at(outer, ex, ez);

      // Subtle dark road-gutter contact shadow strip at the base of the curb (grounding the 14cm step!)
      if (curb.col) curb.color.copy(GUTTER_SHADOW_COLOR);
      const gOff = side * (hw - 0.14);
      addRibbon(curb, [at(gOff, sx, sz), at(gOff, ex, ez)], 0.26, y + 0.009, 0);

      // Bright sunlit granite curbstone top cap
      if (curb.col) curb.color.copy(CURB_TOP_COLOR);
      addFlatPolygon(
        curb,
        [
          [p0x, p0z],
          [p1x, p1z],
          [q1x, q1z],
          [q0x, q0z],
        ],
        CURB_TOP,
      );

      // Road-facing shaded vertical granite step (normal points back toward the road centre: -side * right)
      if (curb.col) curb.color.copy(CURB_FACE_COLOR);
      const nx = -side * rx;
      const nz = -side * rz;
      if (side > 0) addWallQuad(curb, p0x, p0z, p1x, p1z, nx, nz, y, CURB_TOP, 0);
      else addWallQuad(curb, p1x, p1z, p0x, p0z, nx, nz, y, CURB_TOP, 0);
    }

    // Korean yellow tactile sidewalk strips (노란 점자블록) resting right on top of the raised sidewalk deck
    const usable = len - trimA - trimB;
    if (usable >= 8) {
      const stripLen = Math.min(4.2, usable * 0.42);
      if (curb.col) curb.color.copy(TACTILE_STRIP_COLOR);
      for (const side of [-1, 1]) {
        const tOff = side * (hw + CURB_W + 0.36);
        addRibbon(
          curb,
          [at(tOff, sx, sz), at(tOff, sx + fx * stripLen, sz + fz * stripLen)],
          0.34,
          SIDEWALK_DECK_Y + 0.009,
          0,
        );
        if (usable >= 14) {
          addRibbon(
            curb,
            [at(tOff, ex - fx * stripLen, ez - fz * stripLen), at(tOff, ex, ez)],
            0.34,
            SIDEWALK_DECK_Y + 0.009,
            0,
          );
        }
      }
    }

    // Roadside iron rainwater storm-drain grates (철제 빗물받이 배수구) along the gutter every ~34m
    if (usable >= 18) {
      const drains = Math.min(6, Math.floor(usable / 34) + 1);
      if (curb.col) curb.color.copy(STORM_DRAIN_COLOR);
      for (let i = 0; i < drains; i++) {
        const dDist = trimA + ((i + 0.5) * usable) / drains;
        const dx0 = ax + fx * (dDist - 0.43);
        const dz0 = az + fz * (dDist - 0.43);
        const dx1 = ax + fx * (dDist + 0.43);
        const dz1 = az + fz * (dDist + 0.43);
        for (const side of [-1, 1]) {
          const gOff = side * (hw - 0.34);
          addRibbon(curb, [at(gOff, dx0, dz0), at(gOff, dx1, dz1)], 0.4, y + 0.011, 0);
        }
      }
    }
  }
}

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
  blocked: (x: number, z: number) => boolean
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
        BRIDGE_RAIL_H
      );
      pieces++;
    }
  }
  return pieces;
}

/**
 * Words painted on one road segment: 버스전용 along both bus lanes of very wide major roads; on other roads,
 * 천천히 (or 어린이보호구역 near a school) in the lane approaching each junction, just before the junction area.
 */
export function addRoadWords(
  buf: GeoBuffer,
  a: { x: number; z: number },
  b: { x: number; z: number },
  e: { width: number; isMajor: boolean; oneway?: boolean },
  y: number,
  trimA: number,
  trimB: number,
  schools: ReadonlyArray<readonly [number, number]>
): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const usable = len - trimA - trimB;
  if (usable < ROAD_TEXT_L + 4 || e.width < 5) return;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  const hw = e.width / 2;
  const ty = y + 0.014;
  const at = (t: number, off: number): [number, number] => [a.x + fx * t + rx * off, a.z + fz * t + rz * off];
  if (e.isMajor && e.width >= BUS_LANE_MIN_WIDTH && !e.oneway) {
    // one in the middle of every segment long enough, more every BUS_TEXT_SPACING_M on long ones
    const n = Math.max(1, Math.floor(usable / BUS_TEXT_SPACING_M));
    for (let i = 0; i < n; i++) {
      const t = trimA + ((i + 0.5) * usable) / n;
      // traffic on the +right side drives toward b, on the left side toward a
      const [px, pz] = at(t, hw - 1.65);
      addRoadText(buf, '버스전용', px, pz, fx, fz, ty);
      const [qx, qz] = at(t, -(hw - 1.65));
      addRoadText(buf, '버스전용', qx, qz, -fx, -fz, ty);
    }
    return;
  }
  if (e.isMajor) return;
  const midX = (a.x + b.x) / 2;
  const midZ = (a.z + b.z) / 2;
  const nearSchool = schools.some(([sx, sz]) => Math.hypot(sx - midX, sz - midZ) < SCHOOL_ZONE_M);
  // 천천히 on narrow alleys and on some (stable) residential streets; not on every one of the map's ~5,000
  if (!nearSchool && e.width > 8 && hash01(midX, midZ, 21) >= 0.2) return;
  const word: RoadTextWord = nearSchool ? '어린이보호구역' : '천천히';
  // one-way street: only toward b, in the middle of the road
  const lane = e.oneway ? 0 : hw / 2;
  const back = ROAD_TEXT_L / 2 + 2;
  // approaching b: heading +f, lane on the +right side
  const [px, pz] = at(len - trimB - back, lane);
  addRoadText(buf, word, px, pz, fx, fz, ty);
  if (!e.oneway && usable >= 2 * (ROAD_TEXT_L + 4)) {
    // approaching a: heading -f, lane on the -right side
    const [qx, qz] = at(trimA + back, -lane);
    addRoadText(buf, word, qx, qz, -fx, -fz, ty);
  }
}
