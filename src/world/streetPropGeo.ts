/**
 * Shared low-poly unit geometries, vertex-colour palettes, detail filtering and mesh-part builders
 * for open-world street props (trees, lamps, poles/wires, fences, bollards, hydrants, utility boxes,
 * bins, sign posts & Korean convex traffic mirrors).
 */
import * as THREE from 'three';
import { ColoredPart } from './instancing';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapDetail } from './openworld/ChunkMeshBuilder';

export type StreetPropKind =
  | 'tree'
  | 'pole'
  | 'lamp'
  | 'fence'
  | 'bollard'
  | 'hydrant'
  | 'utility_box'
  | 'bin'
  | 'sign_post'
  | 'mirror'
  | 'planter'
  | 'sidewalk_bench'
  | 'trash_can'
  | 'kickboard'
  | 'aframe'
  | 'bike_rack'
  | 'postbox';

export const STREET_PROP_KINDS: readonly StreetPropKind[] = [
  'tree',
  'pole',
  'lamp',
  'fence',
  'bollard',
  'hydrant',
  'utility_box',
  'bin',
  'sign_post',
  'mirror',
  'planter',
  'sidewalk_bench',
  'trash_can',
  'kickboard',
  'aframe',
  'bike_rack',
  'postbox',
];

export interface StreetPropPlacement {
  kind: StreetPropKind;
  x: number;
  z: number;
  /** Direction of the road the prop stands along (rad) */
  heading: number;
  /** 0..1 variation (tree size / colour, transformer on a pole) */
  v: number;
  /** For poles: the next pole along the same alley (overhead wires go there) */
  next?: { x: number; z: number };
  /** For lamps: unit vector from the pole toward the road (the arm and the light reach over the lane) */
  toRoad?: { x: number; z: number };
}

/** Lamp arm reach over the road and head height */
export const LAMP_ARM_M = 1.4;
export const LAMP_HEAD_Y = 7.1;

const TREE_TRUNK = new THREE.CylinderGeometry(0.12, 0.18, 2.6, 6);
const TREE_CANOPY = new THREE.IcosahedronGeometry(1.6, 0);
const POLE = new THREE.CylinderGeometry(0.13, 0.17, 9, 6);
const ARM = new THREE.BoxGeometry(1.6, 0.12, 0.12);
const TRANSFORMER = new THREE.CylinderGeometry(0.32, 0.32, 0.9, 8);
const WIRE = new THREE.BoxGeometry(0.035, 0.035, 1);

const TRUNK_COLOR = new THREE.Color(0x5b4636);
const CANOPY_COLORS = [0x3f7d3a, 0x4a8b3f, 0x356e35, 0x5b9446].map((c) => new THREE.Color(c));
const POLE_COLOR = new THREE.Color(0x9ca3af);
const LAMP_POLE_COLOR = new THREE.Color(0x4b5563);
const LAMP_POLE = new THREE.CylinderGeometry(0.08, 0.12, LAMP_HEAD_Y + 0.2, 6);
const LAMP_ARM = new THREE.BoxGeometry(0.09, 0.09, LAMP_ARM_M);
const LAMP_HEAD = new THREE.BoxGeometry(0.34, 0.12, 0.62);
const LAMP_POOL = new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2);
const WIRE_COLOR = new THREE.Color(0x1f2937);

// Sidewalk & junction street-life props (shared low-poly unit geometries)
const FENCE_POST = new THREE.BoxGeometry(0.07, 0.88, 0.07);
const FENCE_RAIL = new THREE.BoxGeometry(0.06, 0.06, 2.5);
const BOLLARD_BODY = new THREE.BoxGeometry(0.16, 0.78, 0.16);
const BOLLARD_BAND = new THREE.BoxGeometry(0.17, 0.12, 0.17);
const HYDRANT_BODY = new THREE.BoxGeometry(0.24, 0.68, 0.24);
const HYDRANT_CAP = new THREE.BoxGeometry(0.32, 0.14, 0.16);
const UBOX_BASE = new THREE.BoxGeometry(0.92, 0.18, 0.62);
const UBOX_BODY = new THREE.BoxGeometry(0.84, 1.08, 0.54);
const BIN_BODY = new THREE.BoxGeometry(0.62, 1.05, 0.52);
const BIN_LID = new THREE.BoxGeometry(0.66, 0.16, 0.56);
const SIGN_POLE = new THREE.BoxGeometry(0.07, 2.65, 0.07);
const SIGN_RIM = new THREE.BoxGeometry(0.66, 0.66, 0.05);
const SIGN_FACE = new THREE.BoxGeometry(0.5, 0.5, 0.06);
const MIRROR_POLE = new THREE.BoxGeometry(0.08, 2.75, 0.08);
const MIRROR_HOOD = new THREE.BoxGeometry(0.76, 0.76, 0.14);
const MIRROR_GLASS = new THREE.BoxGeometry(0.6, 0.6, 0.06);

// Rich Korean sidewalk streetscape props (ultra-lean low-poly merged into 1 draw call per chunk)
const TREE_GRATE = new THREE.PlaneGeometry(1.18, 1.18).rotateX(-Math.PI / 2);
const PLANTER_BOX = new THREE.BoxGeometry(1.22, 0.44, 0.6);
const PLANTER_BUSH = new THREE.BoxGeometry(1.06, 0.38, 0.5);
const BENCH_BASE = new THREE.BoxGeometry(1.32, 0.4, 0.38);
const BENCH_SEAT = new THREE.BoxGeometry(1.48, 0.08, 0.46);
const BENCH_BACK = new THREE.BoxGeometry(1.48, 0.3, 0.07);
const TRASH_BODY = new THREE.BoxGeometry(0.72, 0.88, 0.42);
const TRASH_HOOD = new THREE.BoxGeometry(0.76, 0.24, 0.46);
const KICK_DECK = new THREE.BoxGeometry(0.18, 0.08, 0.92);
const KICK_STEM = new THREE.BoxGeometry(0.06, 1.02, 0.06);
const KICK_BAR = new THREE.BoxGeometry(0.46, 0.05, 0.06);
const AFRAME_BOARD = new THREE.BoxGeometry(0.58, 0.94, 0.34);
const AFRAME_FACE = new THREE.BoxGeometry(0.48, 0.74, 0.37);
const RACK_BASE = new THREE.BoxGeometry(1.6, 0.06, 0.44);
const RACK_LOOP = new THREE.BoxGeometry(1.4, 0.62, 0.1);
const POSTBOX_BODY = new THREE.BoxGeometry(0.52, 1.24, 0.42);
const POSTBOX_CAP = new THREE.BoxGeometry(0.58, 0.14, 0.48);

const GRATE_DARK = new THREE.Color(0x374151);
const PLANTER_WOOD = new THREE.Color(0x8d5b34);
const PLANTER_STONE = new THREE.Color(0x9ca3af);
const SHRUB_GREEN = new THREE.Color(0x3f8f42);
const SHRUB_FLOWER = new THREE.Color(0x4d9c48);
const BENCH_WOOD = new THREE.Color(0xa66a38);
const TRASH_DARK = new THREE.Color(0x334155);
const TRASH_BLUE = new THREE.Color(0x2563eb);
const TRASH_GREEN = new THREE.Color(0x16a34a);
const KICK_COLORS = [0x84cc16, 0xfacc15, 0x14b8a6, 0xf97316].map((c) => new THREE.Color(c));
const AFRAME_DARK = new THREE.Color(0x1f2937);
const AFRAME_CREAM = new THREE.Color(0xfef3c7);
const RACK_STEEL = new THREE.Color(0x94a3b8);
const POSTBOX_RED = new THREE.Color(0xdc2626);

const FENCE_COLOR = new THREE.Color(0xe2e8f0);
const BOLLARD_COLOR = new THREE.Color(0x94a3b8);
const BOLLARD_DARK = new THREE.Color(0x334155);
const MIRROR_ORANGE = new THREE.Color(0xf97316);
const MIRROR_CHROME = new THREE.Color(0xdbeafe);
/** Sidewalk deck top height so street furniture stands right on the raised Korean sidewalk */
const SIDEWALK_PROP_Y = 0.16;
const REFLECT_YELLOW = new THREE.Color(0xfacc15);
const HYDRANT_RED = new THREE.Color(0xdc2626);
const UBOX_BASE_COLOR = new THREE.Color(0x94a3b8);
const UBOX_COLOR = new THREE.Color(0x6b8273);
const BIN_GREEN = new THREE.Color(0x4d7c0f);
const BIN_BLUE = new THREE.Color(0x1d4ed8);
const SIGN_RED = new THREE.Color(0xdc2626);
const SIGN_BLUE = new THREE.Color(0x1d4ed8);
const SIGN_WHITE = new THREE.Color(0xf8fafc);

const m4 = (x: number, y: number, z: number, rotY = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
    new THREE.Vector3(sx, sy, sz),
  );

/** The meshes' parts of one set of props (world space) */
export function streetPropParts(props: readonly StreetPropPlacement[]): ColoredPart[] {
  const parts: ColoredPart[] = [];
  for (const p of props) {
    if (p.kind === 'tree') {
      const s = 0.85 + p.v * 0.4;
      // Cast-iron street tree grate / border resting on the sidewalk deck
      parts.push({ geometry: TREE_GRATE, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.025, p.z, p.heading), color: GRATE_DARK });
      parts.push({ geometry: TREE_TRUNK, matrix: m4(p.x, SIDEWALK_PROP_Y + 1.25 * s, p.z, 0, s, s, s), color: TRUNK_COLOR });
      parts.push({
        geometry: TREE_CANOPY,
        matrix: m4(p.x, SIDEWALK_PROP_Y + 3.3 * s, p.z, p.v * 6.28, s, s * 0.9, s),
        color: CANOPY_COLORS[Math.floor(p.v * CANOPY_COLORS.length) % CANOPY_COLORS.length],
      });
    } else if (p.kind === 'lamp') {
      const tr = p.toRoad!;
      const rot = Math.atan2(tr.x, tr.z);
      parts.push({ geometry: LAMP_POLE, matrix: m4(p.x, (LAMP_HEAD_Y + 0.2) / 2, p.z), color: LAMP_POLE_COLOR });
      parts.push({
        geometry: LAMP_ARM,
        matrix: m4(p.x + (tr.x * LAMP_ARM_M) / 2, LAMP_HEAD_Y + 0.15, p.z + (tr.z * LAMP_ARM_M) / 2, rot),
        color: LAMP_POLE_COLOR,
      });
    } else if (p.kind === 'fence') {
      const fx = Math.sin(p.heading);
      const fz = Math.cos(p.heading);
      for (const along of [-1.15, 1.15]) {
        parts.push({ geometry: FENCE_POST, matrix: m4(p.x + fx * along, SIDEWALK_PROP_Y + 0.44, p.z + fz * along, p.heading), color: FENCE_COLOR });
      }
      parts.push({ geometry: FENCE_RAIL, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.82, p.z, p.heading), color: FENCE_COLOR });
      parts.push({ geometry: FENCE_RAIL, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.46, p.z, p.heading), color: FENCE_COLOR });
    } else if (p.kind === 'bollard') {
      parts.push({
        geometry: BOLLARD_BODY,
        matrix: m4(p.x, SIDEWALK_PROP_Y + 0.39, p.z, p.heading),
        color: p.v > 0.5 ? BOLLARD_COLOR : BOLLARD_DARK,
      });
      parts.push({ geometry: BOLLARD_BAND, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.62, p.z, p.heading), color: REFLECT_YELLOW });
    } else if (p.kind === 'hydrant') {
      parts.push({ geometry: HYDRANT_BODY, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.34, p.z, p.heading), color: HYDRANT_RED });
      parts.push({ geometry: HYDRANT_CAP, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.62, p.z, p.heading), color: HYDRANT_RED });
    } else if (p.kind === 'utility_box') {
      parts.push({ geometry: UBOX_BASE, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.09, p.z, p.heading), color: UBOX_BASE_COLOR });
      parts.push({ geometry: UBOX_BODY, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.72, p.z, p.heading), color: UBOX_COLOR });
    } else if (p.kind === 'bin') {
      const col = p.v < 0.6 ? BIN_GREEN : BIN_BLUE;
      parts.push({ geometry: BIN_BODY, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.525, p.z, p.heading), color: col });
      parts.push({ geometry: BIN_LID, matrix: m4(p.x, SIDEWALK_PROP_Y + 1.12, p.z, p.heading), color: BOLLARD_DARK });
    } else if (p.kind === 'sign_post') {
      parts.push({ geometry: SIGN_POLE, matrix: m4(p.x, SIDEWALK_PROP_Y + 1.325, p.z, p.heading), color: POLE_COLOR });
      const rimCol = p.v < 0.35 ? SIGN_BLUE : p.v < 0.75 ? SIGN_RED : REFLECT_YELLOW;
      const faceCol = p.v < 0.35 ? SIGN_BLUE : p.v < 0.75 ? SIGN_WHITE : REFLECT_YELLOW;
      parts.push({ geometry: SIGN_RIM, matrix: m4(p.x, SIDEWALK_PROP_Y + 2.48, p.z, p.heading), color: rimCol });
      parts.push({ geometry: SIGN_FACE, matrix: m4(p.x, SIDEWALK_PROP_Y + 2.48, p.z, p.heading), color: faceCol });
    } else if (p.kind === 'mirror') {
      // Korean orange convex alley traffic mirror (도로 반사경)
      parts.push({ geometry: MIRROR_POLE, matrix: m4(p.x, SIDEWALK_PROP_Y + 1.375, p.z), color: MIRROR_ORANGE });
      parts.push({ geometry: MIRROR_HOOD, matrix: m4(p.x, SIDEWALK_PROP_Y + 2.75, p.z, p.heading), color: MIRROR_ORANGE });
      const mfX = Math.sin(p.heading) * 0.06;
      const mfZ = Math.cos(p.heading) * 0.06;
      parts.push({ geometry: MIRROR_GLASS, matrix: m4(p.x + mfX, SIDEWALK_PROP_Y + 2.75, p.z + mfZ, p.heading), color: MIRROR_CHROME });
    } else if (p.kind === 'planter') {
      // Wooden or stone sidewalk street planter with green bush
      const boxCol = p.v < 0.55 ? PLANTER_WOOD : PLANTER_STONE;
      parts.push({ geometry: PLANTER_BOX, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.22, p.z, p.heading), color: boxCol });
      parts.push({
        geometry: PLANTER_BUSH,
        matrix: m4(p.x, SIDEWALK_PROP_Y + 0.61, p.z, p.heading),
        color: p.v < 0.5 ? SHRUB_GREEN : SHRUB_FLOWER,
      });
    } else if (p.kind === 'sidewalk_bench') {
      // Korean cedar sidewalk bench with dark steel base
      const fx = Math.sin(p.heading);
      const fz = Math.cos(p.heading);
      parts.push({ geometry: BENCH_BASE, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.2, p.z, p.heading), color: BOLLARD_DARK });
      parts.push({ geometry: BENCH_SEAT, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.44, p.z, p.heading), color: BENCH_WOOD });
      parts.push({
        geometry: BENCH_BACK,
        matrix: m4(p.x - fx * 0.2, SIDEWALK_PROP_Y + 0.68, p.z - fz * 0.2, p.heading),
        color: BENCH_WOOD,
      });
    } else if (p.kind === 'trash_can') {
      // Korean sidewalk recycling trash station (가로휴지통)
      parts.push({ geometry: TRASH_BODY, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.44, p.z, p.heading), color: TRASH_DARK });
      parts.push({
        geometry: TRASH_HOOD,
        matrix: m4(p.x, SIDEWALK_PROP_Y + 0.98, p.z, p.heading),
        color: p.v < 0.5 ? TRASH_BLUE : TRASH_GREEN,
      });
    } else if (p.kind === 'kickboard') {
      // Parked Korean shared electric kickboard (공유 킥보드)
      const col = KICK_COLORS[Math.floor(p.v * KICK_COLORS.length) % KICK_COLORS.length];
      const fx = Math.sin(p.heading);
      const fz = Math.cos(p.heading);
      parts.push({ geometry: KICK_DECK, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.1, p.z, p.heading), color: col });
      parts.push({
        geometry: KICK_STEM,
        matrix: m4(p.x + fx * 0.36, SIDEWALK_PROP_Y + 0.61, p.z + fz * 0.36, p.heading),
        color: BOLLARD_DARK,
      });
      parts.push({
        geometry: KICK_BAR,
        matrix: m4(p.x + fx * 0.36, SIDEWALK_PROP_Y + 1.12, p.z + fz * 0.36, p.heading),
        color: col,
      });
    } else if (p.kind === 'aframe') {
      // Shopfront standing A-frame menu signboard (상가 입간판)
      parts.push({ geometry: AFRAME_BOARD, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.47, p.z, p.heading), color: AFRAME_DARK });
      parts.push({
        geometry: AFRAME_FACE,
        matrix: m4(p.x, SIDEWALK_PROP_Y + 0.5, p.z, p.heading),
        color: p.v < 0.5 ? AFRAME_CREAM : SIGN_WHITE,
      });
    } else if (p.kind === 'bike_rack') {
      // Public steel bicycle parking rack (공공 자전거 거치대)
      parts.push({ geometry: RACK_BASE, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.03, p.z, p.heading), color: RACK_STEEL });
      parts.push({ geometry: RACK_LOOP, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.36, p.z, p.heading), color: RACK_STEEL });
    } else if (p.kind === 'postbox') {
      // Classic bright red Korean street postbox (빨간 우체통)
      parts.push({ geometry: POSTBOX_BODY, matrix: m4(p.x, SIDEWALK_PROP_Y + 0.62, p.z, p.heading), color: POSTBOX_RED });
      parts.push({ geometry: POSTBOX_CAP, matrix: m4(p.x, SIDEWALK_PROP_Y + 1.3, p.z, p.heading), color: BOLLARD_DARK });
    } else {
      parts.push({ geometry: POLE, matrix: m4(p.x, 4.5, p.z), color: POLE_COLOR });
      // cross arm across the alley
      parts.push({ geometry: ARM, matrix: m4(p.x, 8.4, p.z, p.heading + Math.PI / 2), color: POLE_COLOR });
      if (p.v < 0.3) parts.push({ geometry: TRANSFORMER, matrix: m4(p.x, 6.6, p.z), color: POLE_COLOR });
      if (p.next) {
        const dx = p.next.x - p.x;
        const dz = p.next.z - p.z;
        const len = Math.hypot(dx, dz);
        const rot = Math.atan2(dx, dz);
        // three wires hanging off the arm, slightly below it
        for (const o of [-0.65, 0, 0.65]) {
          const ox = Math.cos(rot) * o;
          const oz = -Math.sin(rot) * o;
          parts.push({
            geometry: WIRE,
            matrix: m4(p.x + dx / 2 + ox, 8.3 - Math.abs(o) * 0.05, p.z + dz / 2 + oz, rot, 1, 1, len),
            color: WIRE_COLOR,
          });
        }
      }
    }
  }
  return parts;
}

/** Where each lamp's head hangs (end of its arm over the road) and its heading */
function lampHeads(
  props: readonly StreetPropPlacement[],
): Array<{ x: number; z: number; rot: number; tr: { x: number; z: number } }> {
  return props
    .filter((p) => p.kind === 'lamp')
    .map((p) => {
      const tr = p.toRoad!;
      return { x: p.x + tr.x * LAMP_ARM_M, z: p.z + tr.z * LAMP_ARM_M, rot: Math.atan2(tr.x, tr.z), tr };
    });
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (list.length === 0) return null;
  const g = mergeGeometries(list, false)!;
  for (const x of list) x.dispose();
  g.computeBoundingSphere();
  return g;
}

/** Lamp heads of a set of props, merged (drawn with the night-glow lamp material); null without lamps */
export function lampHeadGeometry(props: readonly StreetPropPlacement[]): THREE.BufferGeometry | null {
  return mergeAll(lampHeads(props).map((h) => LAMP_HEAD.clone().applyMatrix4(m4(h.x, LAMP_HEAD_Y, h.z, h.rot))));
}

/** Light pools on the road under the lamps, merged (night-only, additive); null without lamps */
export function lampPoolGeometry(props: readonly StreetPropPlacement[]): THREE.BufferGeometry | null {
  return mergeAll(
    lampHeads(props).map((h) => LAMP_POOL.clone().applyMatrix4(m4(h.x + h.tr.x * 1.5, 0.075, h.z + h.tr.z * 1.5))),
  );
}

/**
 * Which props a graphics map detail builds: 'high' everything, 'medium' (보통) trees, lamps, safety fences,
 * bollards and sign posts without the alley poles / bins / utility boxes, 'low' (낮음) nothing at all
 */
export function streetPropsForDetail(
  props: readonly StreetPropPlacement[],
  detail: MapDetail,
): readonly StreetPropPlacement[] {
  if (detail === 'high') return props;
  if (detail === 'low') return [];
  return props.filter(
    (p) =>
      p.kind !== 'pole' &&
      p.kind !== 'bin' &&
      p.kind !== 'utility_box' &&
      p.kind !== 'hydrant' &&
      p.kind !== 'aframe' &&
      p.kind !== 'bike_rack' &&
      p.kind !== 'postbox',
  );
}
