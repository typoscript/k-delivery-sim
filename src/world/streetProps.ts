/**
 * Street props of the open world, built only around the player: roadside trees (가로수) along major roads and utility
 * poles with overhead wires along the alleys. Placements are computed once from the road graph (data only) and
 * bucketed per streaming chunk; each chunk's props become ONE vertex-coloured mesh (one draw call) that the
 * ProximityCuller builds when the player comes within a chunk and disposes again when they leave.
 * Deterministic: positions come from the road graph, variations from a position hash (same street every visit).
 */
import * as THREE from 'three';
import { ColoredPart, mergeColoredParts } from './instancing';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { excludeFromMirrors, freezeStatic } from './renderLayers';
import { applySnowCover } from './snowCover';
import { applySeasonFoliage } from './seasonFoliage';
import { ProximityCuller } from './openworld/ProximityCuller';
import { ChunkGridSpec } from './openworld/OpenWorldTypes';
import { chunkCoordOf, chunkKey } from './openworld/ChunkGrid';
import type { OsmGraphEdge, OsmGraphNode } from '../data/suwonTypes';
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
  | 'mirror';
const STREET_PROP_KINDS: readonly StreetPropKind[] = [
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

/** Trees every 12 m on both sides of major roads, 1.7 m onto the sidewalk */
const TREE_SPACING_M = 12;
const TREE_CURB_OFFSET_M = 1.7;
/** Street lamps every 30 m on major roads, sides alternating, between the trees, at the curb */
const LAMP_SPACING_M = 30;
const LAMP_CURB_OFFSET_M = 0.45;
/** Lamp arm reach over the road and head height */
export const LAMP_ARM_M = 1.4;
export const LAMP_HEAD_Y = 7.1;
/** Poles every 28 m on one side of alleys, at the edge of the road */
const POLE_SPACING_M = 28;
const POLE_CURB_OFFSET_M = 0.5;

function hash01(x: number, z: number, salt: number): number {
  let h =
    (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663) ^ Math.imul(salt, 83492791)) >>>
    0;
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Where the props go: along every road segment, trimmed back from both junctions, skipping spots that fall on
 * another road (`curbOffset` < 0.3 m: crossings, merges). Pure (data only), unit tested.
 */
export function planStreetProps(
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  nodeMaxWidth: ArrayLike<number>,
  curbOffset: (x: number, z: number) => number,
): StreetPropPlacement[] {
  const out: StreetPropPlacement[] = [];
  for (const e of edges) {
    const a = nodes[e.a];
    const b = nodes[e.b];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const fx = dx / len;
    const fz = dz / len;
    // right = forward x up = (-fz, 0, fx)
    const rx = -fz;
    const rz = fx;
    const heading = Math.atan2(dx, dz);
    const trimA = nodeMaxWidth[e.a] * 0.6 + (a.isSignal ? 12 : 3);
    const trimB = nodeMaxWidth[e.b] * 0.6 + (b.isSignal ? 12 : 3);
    const usable = len - trimA - trimB;
    if (!(usable > 4)) continue;
    const hw = e.width / 2;
    if (e.isMajor && e.width >= 8) {
      const n = Math.ceil(usable / TREE_SPACING_M) + 1;
      for (const side of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const t = trimA + (n === 1 ? usable / 2 : (i * usable) / (n - 1));
          const off = side * (hw + TREE_CURB_OFFSET_M);
          const x = a.x + fx * t + rx * off;
          const z = a.z + fz * t + rz * off;
          if (curbOffset(x, z) < 0.3) continue;
          out.push({ kind: 'tree', x, z, heading, v: hash01(x, z, 1) });
        }
      }
      // lamps: half a tree spacing off the tree rows, alternating sides
      const lamps = Math.floor((usable - TREE_SPACING_M / 2) / LAMP_SPACING_M) + 1;
      for (let j = 0; j < lamps; j++) {
        const t = trimA + TREE_SPACING_M / 2 + j * LAMP_SPACING_M;
        if (t > len - trimB) break;
        const side = j % 2 === 0 ? 1 : -1;
        const off = side * (hw + LAMP_CURB_OFFSET_M);
        const x = a.x + fx * t + rx * off;
        const z = a.z + fz * t + rz * off;
        if (curbOffset(x, z) < 0.2) continue;
        out.push({ kind: 'lamp', x, z, heading, v: 0, toRoad: { x: -side * rx, z: -side * rz } });
      }
      // Pedestrian safety guardrails, corner bollards & traffic sign posts near signalized junctions
      for (const [isSig, tFence, tBollard, tSign] of [
        [a.isSignal, trimA + 1.8, trimA - 0.8, trimA + 4.8],
        [b.isSignal, len - trimB - 1.8, len - trimB + 0.8, len - trimB - 4.8],
      ] as const) {
        if (!isSig) continue;
        for (const side of [-1, 1]) {
          const fxPos = a.x + fx * tFence + rx * (side * (hw + 0.42));
          const fzPos = a.z + fz * tFence + rz * (side * (hw + 0.42));
          if (tFence > trimA && tFence < len - trimB && curbOffset(fxPos, fzPos) >= 0.3) {
            out.push({ kind: 'fence', x: fxPos, z: fzPos, heading, v: 0 });
          }
          // Second continuous guardrail section on widest bus-lane boulevards
          const tFence2 = tFence < len / 2 ? tFence + 2.6 : tFence - 2.6;
          if (e.width >= 14.5 && tFence2 > trimA && tFence2 < len - trimB) {
            const f2x = a.x + fx * tFence2 + rx * (side * (hw + 0.42));
            const f2z = a.z + fz * tFence2 + rz * (side * (hw + 0.42));
            if (curbOffset(f2x, f2z) >= 0.3) {
              out.push({ kind: 'fence', x: f2x, z: f2z, heading, v: 0 });
            }
          }
          const bxPos = a.x + fx * tBollard + rx * (side * (hw + 0.55));
          const bzPos = a.z + fz * tBollard + rz * (side * (hw + 0.55));
          if (tBollard > 2 && tBollard < len - 2 && curbOffset(bxPos, bzPos) >= 0.35) {
            out.push({ kind: 'bollard', x: bxPos, z: bzPos, heading, v: side > 0 ? 1 : 0 });
          }
        }
        // One traffic sign post on the right-hand entry/exit side (speed limit / one-way / school zone)
        if (tSign > trimA && tSign < len - trimB) {
          const side = tSign < len / 2 ? 1 : -1;
          const sx = a.x + fx * tSign + rx * (side * (hw + 0.65));
          const sz = a.z + fz * tSign + rz * (side * (hw + 0.65));
          if (curbOffset(sx, sz) >= 0.35 && hash01(sx, sz, 11) < 0.65) {
            // v encodes sign style: <0.35 blue one-way, <0.75 red speed-50, else yellow caution
            const signStyle = e.oneway ? 0.15 : hash01(sx, sz, 13) < 0.7 ? 0.5 : 0.85;
            out.push({ kind: 'sign_post', x: sx, z: sz, heading: side > 0 ? heading : heading + Math.PI, v: signStyle });
          }
        }
      }
      // Red fire hydrants & KEPCO street utility boxes spaced along major sidewalks
      if (usable >= 22) {
        const midT = trimA + usable * (0.28 + hash01(a.x, a.z, 17) * 0.44);
        const side = hash01(a.x + b.x, a.z + b.z, 19) < 0.5 ? 1 : -1;
        const hx = a.x + fx * midT + rx * (side * (hw + 1.05));
        const hz = a.z + fz * midT + rz * (side * (hw + 1.05));
        if (curbOffset(hx, hz) >= 0.45) {
          const r = hash01(hx, hz, 23);
          if (r < 0.42) out.push({ kind: 'hydrant', x: hx, z: hz, heading, v: r });
          else if (r < 0.82) out.push({ kind: 'utility_box', x: hx, z: hz, heading, v: r });
        }
      }
    } else if (!e.isMajor && e.width < 8 && len >= POLE_SPACING_M) {
      // one side per alley (stable), wires from pole to pole
      const side = hash01(a.x + b.x, a.z + b.z, 2) < 0.5 ? -1 : 1;
      const off = side * (hw + POLE_CURB_OFFSET_M);
      const n = Math.ceil(usable / POLE_SPACING_M) + 1;
      let prev: StreetPropPlacement | null = null;
      for (let i = 0; i < n; i++) {
        const t = trimA + (n === 1 ? usable / 2 : (i * usable) / (n - 1));
        const x = a.x + fx * t + rx * off;
        const z = a.z + fz * t + rz * off;
        if (curbOffset(x, z) < 0.3) {
          prev = null;
          continue;
        }
        const pole: StreetPropPlacement = { kind: 'pole', x, z, heading, v: hash01(x, z, 3) };
        if (prev) prev.next = { x, z };
        out.push(pole);
        // Alley clothing donation / recycling bin next to ~35% of utility poles
        if (hash01(x, z, 29) < 0.35) {
          const bx = x + fx * 1.15;
          const bz = z + fz * 1.15;
          if (curbOffset(bx, bz) >= 0.35) {
            out.push({ kind: 'bin', x: bx, z: bz, heading, v: hash01(bx, bz, 31) });
          }
        }
        prev = pole;
      }
      // Iconic Korean orange convex blind-spot safety mirror (도로 반사경) at ~22% of alley corners
      const mx = a.x + fx * (trimA + 1.2) + rx * (-side * (hw + 0.55));
      const mz = a.z + fz * (trimA + 1.2) + rz * (-side * (hw + 0.55));
      if (curbOffset(mx, mz) >= 0.35 && hash01(mx, mz, 37) < 0.22) {
        out.push({ kind: 'mirror', x: mx, z: mz, heading: heading + (side > 0 ? 0.65 : -0.65), v: 0 });
      }
    }
  }
  return out;
}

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
      parts.push({ geometry: TREE_TRUNK, matrix: m4(p.x, 1.3 * s, p.z, 0, s, s, s), color: TRUNK_COLOR });
      parts.push({
        geometry: TREE_CANOPY,
        matrix: m4(p.x, 3.4 * s, p.z, p.v * 6.28, s, s * 0.9, s),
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
  return props.filter((p) => p.kind !== 'pole' && p.kind !== 'bin' && p.kind !== 'utility_box' && p.kind !== 'hydrant');
}

/** Shared night lighting materials the lamps use (owned by CityWorld) */
export interface StreetLampLighting {
  headMaterial: THREE.Material;
  poolMaterial: THREE.Material;
  /** Group shown only at night (the light pools go here) */
  poolParent: THREE.Object3D;
}

/**
 * Registers each chunk's props with the culler (built within 1 chunk of the player, disposed beyond 2), filtered by
 * the current map detail when built (`culler.rebuildLazy(parent)` after a change). Returns how many props were planned.
 */
export function registerStreetProps(
  culler: ProximityCuller,
  spec: ChunkGridSpec,
  parent: THREE.Object3D,
  props: readonly StreetPropPlacement[],
  lighting?: StreetLampLighting,
  detail: () => MapDetail = () => 'high',
): number {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  applySeasonFoliage(material); // seasonal leaf colours
  applySnowCover(material, 0.85, 0.05); // snow on the tree crowns (their upper half, seen from the street)
  const byChunk = new Map<string, StreetPropPlacement[]>();
  for (const p of props) {
    const c = chunkCoordOf(spec, p.x, p.z);
    const key = chunkKey(c.ix, c.iz);
    const list = byChunk.get(key);
    if (list) list.push(p);
    else byChunk.set(key, [p]);
  }
  for (const list0 of byChunk.values()) {
    const { x, z } = list0[0];
    // kept packed (one number array per chunk) until the chunk is built: the whole city plans ~100k props
    const packed = packStreetProps(list0);
    culler.registerLazy(
      parent,
      x,
      z,
      () => {
        const list = unpackStreetProps(packed);
        const shown = streetPropsForDetail(list, detail());
        if (shown.length === 0) return { object: new THREE.Group(), dispose: () => {} };
        const geometry = mergeColoredParts(streetPropParts(shown));
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'street_props';
        const group = new THREE.Group();
        group.add(mesh);
        const heads = lighting ? lampHeadGeometry(shown) : null;
        if (heads) group.add(new THREE.Mesh(heads, lighting!.headMaterial));
        excludeFromMirrors(group);
        freezeStatic(group);
        return {
          object: group,
          dispose: () => {
            geometry.dispose();
            heads?.dispose();
          },
        };
      },
      1,
      2,
    );
    // light pools live in the night-only group (hidden by day: no draw call)
    if (lighting && list0.some((p) => p.kind === 'lamp')) {
      culler.registerLazy(
        lighting.poolParent,
        x,
        z,
        () => {
          const pools = lampPoolGeometry(streetPropsForDetail(unpackStreetProps(packed), detail()));
          if (!pools) return { object: new THREE.Group(), dispose: () => {} };
          const mesh = new THREE.Mesh(pools, lighting.poolMaterial);
          mesh.name = 'street_lamp_pools';
          excludeFromMirrors(mesh);
          freezeStatic(mesh);
          return { object: mesh, dispose: () => pools.dispose() };
        },
        1,
        2,
      );
    }
  }
  return props.length;
}

const PACK_STRIDE = 9;

/** Props as numbers: kind, x, z, heading, v, next.x, next.z, toRoad.x, toRoad.z (NaN = none) */
export function packStreetProps(list: readonly StreetPropPlacement[]): Float64Array {
  const out = new Float64Array(list.length * PACK_STRIDE);
  list.forEach((p, i) => {
    const o = i * PACK_STRIDE;
    out[o] = STREET_PROP_KINDS.indexOf(p.kind);
    out[o + 1] = p.x;
    out[o + 2] = p.z;
    out[o + 3] = p.heading;
    out[o + 4] = p.v;
    out[o + 5] = p.next ? p.next.x : NaN;
    out[o + 6] = p.next ? p.next.z : NaN;
    out[o + 7] = p.toRoad ? p.toRoad.x : NaN;
    out[o + 8] = p.toRoad ? p.toRoad.z : NaN;
  });
  return out;
}

/** The placements back from packStreetProps (same values and order) */
export function unpackStreetProps(packed: Float64Array): StreetPropPlacement[] {
  const out: StreetPropPlacement[] = [];
  for (let o = 0; o < packed.length; o += PACK_STRIDE) {
    const p: StreetPropPlacement = {
      kind: STREET_PROP_KINDS[packed[o]],
      x: packed[o + 1],
      z: packed[o + 2],
      heading: packed[o + 3],
      v: packed[o + 4],
    };
    if (!Number.isNaN(packed[o + 5])) p.next = { x: packed[o + 5], z: packed[o + 6] };
    if (!Number.isNaN(packed[o + 7])) p.toRoad = { x: packed[o + 7], z: packed[o + 8] };
    out.push(p);
  }
  return out;
}
