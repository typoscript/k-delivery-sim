import * as THREE from 'three';
import { GeoBuffer, addFlatPolygon, addRibbon, addWallQuad, hash01 } from './geoBuffer';
import {
  CURB_TOP,
  CURB_W,
  SIDEWALK_APRON_W,
  SIDEWALK_DECK_Y,
  addBridgeRailings,
  addRaisedSidewalk,
  addSchoolZonePaving,
} from './chunkSidewalks';

export { CURB_TOP, CURB_W, SIDEWALK_APRON_W, SIDEWALK_DECK_Y, addBridgeRailings, addRaisedSidewalk, addSchoolZonePaving };

/**
 * Road markings, lane dividers, one-way arrows, granite curbs and painted road text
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
 * Granite curbstone top cap, gutter shadow & yellow tactile paving strips for neighborhood streets (width >= 6.5m)
 * that already have raised 3D sidewalks but aren't major arterials — merged into roadMarkings (0 extra draw calls).
 */
export function addSecondarySidewalkCurb(
  curb: GeoBuffer,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  y: number,
  trimA: number,
  trimB: number,
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const usable = len - trimA - trimB;
  if (usable < 5 || width < 6.5) return;
  const fx = dx / len;
  const fz = dz / len;
  const rx = -fz;
  const rz = fx;
  const sx = ax + fx * trimA;
  const sz = az + fz * trimA;
  const ex = bx - fx * trimB;
  const ez = bz - fz * trimB;
  const at = (off: number, x: number, z: number): [number, number] => [x + rx * off, z + rz * off];
  const hw = width / 2;

  for (const side of [-1, 1]) {
    const inner = side * hw;
    const outer = side * (hw + CURB_W);
    const [p0x, p0z] = at(inner, sx, sz);
    const [p1x, p1z] = at(inner, ex, ez);
    const [q0x, q0z] = at(outer, sx, sz);
    const [q1x, q1z] = at(outer, ex, ez);

    if (curb.col) curb.color.copy(GUTTER_SHADOW_COLOR);
    addRibbon(curb, [at(side * (hw - 0.12), sx, sz), at(side * (hw - 0.12), ex, ez)], 0.22, y + 0.008, 0);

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
  }

  // Yellow tactile paving strips at ends of raised neighborhood sidewalks
  if (usable >= 8) {
    const stripLen = Math.min(3.4, usable * 0.35);
    if (curb.col) curb.color.copy(TACTILE_STRIP_COLOR);
    for (const side of [-1, 1]) {
      const tOff = side * (hw + CURB_W + 0.34);
      addRibbon(curb, [at(tOff, sx, sz), at(tOff, sx + fx * stripLen, sz + fz * stripLen)], 0.32, SIDEWALK_DECK_Y + 0.009, 0);
      if (usable >= 14) {
        addRibbon(curb, [at(tOff, ex - fx * stripLen, ez - fz * stripLen), at(tOff, ex, ez)], 0.32, SIDEWALK_DECK_Y + 0.009, 0);
      }
    }
  }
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
