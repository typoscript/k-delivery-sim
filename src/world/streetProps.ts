/**
 * Street props of the open world, built only around the player: roadside trees (가로수) along major roads and utility
 * poles with overhead wires along the alleys. Placements are computed once from the road graph (data only) and
 * bucketed per streaming chunk; each chunk's props become ONE vertex-coloured mesh (one draw call) that the
 * ProximityCuller builds when the player comes within a chunk and disposes again when they leave.
 * Deterministic: positions come from the road graph, variations from a position hash (same street every visit).
 */
import * as THREE from 'three';
import { mergeColoredParts } from './instancing';
import { excludeFromMirrors, freezeStatic } from './renderLayers';
import { applySnowCover } from './snowCover';
import { applySeasonFoliage } from './seasonFoliage';
import { ProximityCuller } from './openworld/ProximityCuller';
import { ChunkGridSpec } from './openworld/OpenWorldTypes';
import { chunkCoordOf, chunkKey } from './openworld/ChunkGrid';
import type { OsmGraphEdge, OsmGraphNode } from '../data/suwonTypes';
import type { MapDetail } from './openworld/ChunkMeshBuilder';
import {
  LAMP_ARM_M,
  LAMP_HEAD_Y,
  STREET_PROP_KINDS,
  type StreetPropKind,
  type StreetPropPlacement,
  lampHeadGeometry,
  lampPoolGeometry,
  streetPropParts,
  streetPropsForDetail,
} from './streetPropGeo';

export {
  LAMP_ARM_M,
  LAMP_HEAD_Y,
  type StreetPropKind,
  type StreetPropPlacement,
  lampHeadGeometry,
  lampPoolGeometry,
  streetPropParts,
  streetPropsForDetail,
};

/** Trees every 12 m on both sides of major roads, 1.7 m onto the sidewalk */
const TREE_SPACING_M = 12;
const TREE_CURB_OFFSET_M = 1.7;
/** Street lamps every 30 m on major roads, sides alternating, between the trees, at the curb */
const LAMP_SPACING_M = 30;
const LAMP_CURB_OFFSET_M = 0.45;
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
      // Rich Korean boulevard sidewalk streetscape between trees (planters, benches, trash cans, kickboards, A-frames, bike racks, postboxes)
      if (usable >= 18) {
        const lifeStep = 28;
        const count = Math.min(5, Math.floor(usable / lifeStep) + 1);
        for (let k = 0; k < count; k++) {
          const t = trimA + Math.min(usable - 2, (k + 0.5) * (usable / count) + 2.5);
          if (t >= len - trimB) continue;
          const side = (k + (hash01(a.x, b.z, 41) < 0.5 ? 0 : 1)) % 2 === 0 ? 1 : -1;
          const r = hash01(a.x + fx * t, a.z + fz * t, 43 + k);
          // Outer edge (near shopfronts) for A-frames/benches, curb-side for planters/trash/kickboards/racks/postboxes
          const lat = r < 0.2 ? hw + 2.15 : hw + 0.95;
          const px = a.x + fx * t + rx * (side * lat);
          const pz = a.z + fz * t + rz * (side * lat);
          if (curbOffset(px, pz) < 0.45) continue;
          const faceRoad = Math.atan2(-side * rx, -side * rz);
          const alongHeading = side > 0 ? heading : heading + Math.PI;
          if (r < 0.16) out.push({ kind: 'aframe', x: px, z: pz, heading: faceRoad, v: hash01(px, pz, 47) });
          else if (r < 0.38) out.push({ kind: 'planter', x: px, z: pz, heading: alongHeading, v: hash01(px, pz, 53) });
          else if (r < 0.54) out.push({ kind: 'sidewalk_bench', x: px, z: pz, heading: faceRoad, v: 0 });
          else if (r < 0.68) out.push({ kind: 'trash_can', x: px, z: pz, heading: faceRoad, v: hash01(px, pz, 55) });
          else if (r < 0.84) out.push({ kind: 'kickboard', x: px, z: pz, heading: alongHeading + 0.25, v: hash01(px, pz, 59) });
          else if (r < 0.94) out.push({ kind: 'bike_rack', x: px, z: pz, heading: alongHeading, v: 0 });
          else out.push({ kind: 'postbox', x: px, z: pz, heading: faceRoad, v: 0 });
        }
      }
    } else if (!e.isMajor && e.width >= 6.5) {
      // Neighborhood & commercial collector streets (~65% of Suwon roads): real Korean sidewalks with trees, lamps, planters, kickboards, benches, A-frames & corner bollards
      const nTrimA = nodeMaxWidth[e.a] * 0.55 + (a.isSignal ? 10 : 2.5);
      const nTrimB = nodeMaxWidth[e.b] * 0.55 + (b.isSignal ? 10 : 2.5);
      const nUsable = len - nTrimA - nTrimB;
      if (nUsable > 7) {
        // Curbside corner bollard at one end of busy blocks
        const tEnd = nTrimA + 0.9;
        if (tEnd > 2 && tEnd < len - 2) {
          const side = hash01(a.x + tEnd, a.z, 61) < 0.5 ? 1 : -1;
          const bx = a.x + fx * tEnd + rx * (side * (hw + 0.55));
          const bz = a.z + fz * tEnd + rz * (side * (hw + 0.55));
          if (curbOffset(bx, bz) >= 0.35 && hash01(bx, bz, 67) < 0.35) {
            out.push({ kind: 'bollard', x: bx, z: bz, heading, v: side > 0 ? 1 : 0 });
          }
        }
        // Neighborhood sidewalk trees on wider local streets (every ~32m, alternating sides)
        if (e.width >= 9 && nUsable >= 20) {
          const tCount = Math.min(3, Math.floor(nUsable / 32) + 1);
          for (let i = 0; i < tCount; i++) {
            const t = nTrimA + ((i + 0.5) * nUsable) / tCount;
            const side = i % 2 === 0 ? 1 : -1;
            const tx = a.x + fx * t + rx * (side * (hw + 1.55));
            const tz = a.z + fz * t + rz * (side * (hw + 1.55));
            if (curbOffset(tx, tz) >= 0.45 && hash01(tx, tz, 71) < 0.48) {
              out.push({ kind: 'tree', x: tx, z: tz, heading, v: hash01(tx, tz, 73) });
            }
          }
        }
        // Pedestrian streetlamps every ~45m on neighborhood streets
        if (nUsable >= 30) {
          const lCount = Math.min(2, Math.floor(nUsable / 45) + 1);
          for (let j = 0; j < lCount; j++) {
            const t = nTrimA + ((j + 0.4) * nUsable) / lCount;
            const side = j % 2 === 0 ? -1 : 1;
            const lx = a.x + fx * t + rx * (side * (hw + LAMP_CURB_OFFSET_M));
            const lz = a.z + fz * t + rz * (side * (hw + LAMP_CURB_OFFSET_M));
            if (curbOffset(lx, lz) >= 0.3 && hash01(lx, lz, 77) < 0.6) {
              out.push({ kind: 'lamp', x: lx, z: lz, heading, v: 0, toRoad: { x: -side * rx, z: -side * rz } });
            }
          }
        }
        // Sidewalk street-life props along every neighborhood block (planters, A-frame signs, kickboards, trash cans, benches, bins, hydrants)
        const lifeCount = Math.min(3, Math.max(1, Math.floor(nUsable / 26)));
        for (let k = 0; k < lifeCount; k++) {
          const t = nTrimA + ((k + 0.5) * nUsable) / lifeCount;
          const side = (k + (hash01(a.x + b.x, a.z, 79) < 0.5 ? 0 : 1)) % 2 === 0 ? 1 : -1;
          const r = hash01(a.x + fx * t, a.z + fz * t, 83 + k);
          const lat = r < 0.26 ? hw + 1.95 : hw + 0.9;
          const px = a.x + fx * t + rx * (side * lat);
          const pz = a.z + fz * t + rz * (side * lat);
          if (curbOffset(px, pz) < 0.4) continue;
          const faceRoad = Math.atan2(-side * rx, -side * rz);
          const alongHeading = side > 0 ? heading : heading + Math.PI;
          if (r < 0.24) out.push({ kind: 'planter', x: px, z: pz, heading: alongHeading, v: hash01(px, pz, 89) });
          else if (r < 0.44) out.push({ kind: 'aframe', x: px, z: pz, heading: faceRoad, v: hash01(px, pz, 97) });
          else if (r < 0.6) out.push({ kind: 'kickboard', x: px, z: pz, heading: alongHeading + 0.2, v: hash01(px, pz, 101) });
          else if (r < 0.72) out.push({ kind: 'trash_can', x: px, z: pz, heading: faceRoad, v: hash01(px, pz, 107) });
          else if (r < 0.82) out.push({ kind: 'sidewalk_bench', x: px, z: pz, heading: faceRoad, v: 0 });
          else if (r < 0.9) out.push({ kind: 'bin', x: px, z: pz, heading: faceRoad, v: hash01(px, pz, 103) });
          else if (r < 0.96) out.push({ kind: 'hydrant', x: px, z: pz, heading, v: r });
          else out.push({ kind: 'bike_rack', x: px, z: pz, heading: alongHeading, v: 0 });
        }
      }
    } else if (!e.isMajor && e.width < 6.5 && len >= 16) {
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
        // Alley clothing donation / recycling bin or potted planter next to ~45% of utility poles
        const ar = hash01(x, z, 29);
        if (ar < 0.45) {
          const bx = x + fx * 1.15;
          const bz = z + fz * 1.15;
          if (curbOffset(bx, bz) >= 0.35) {
            out.push({ kind: ar < 0.28 ? 'bin' : 'planter', x: bx, z: bz, heading, v: hash01(bx, bz, 31) });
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
