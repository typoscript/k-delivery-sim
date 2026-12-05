import * as THREE from 'three';
import { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import { STONE_HALF_M, WALKWAY_M, steppingStoneRows } from '../streamPaths';
import { WaterLineData } from './OpenWorldTypes';
import { GeoBuffer, addQuad, addRibbon } from './geoBuffer';

/**
 * Stream banks for one streaming chunk: stone embankments (석축), riverside walkways, stepping-stone crossings
 * and bridge deck shades over the water (all merged into the chunk's vertex-coloured markings mesh).
 */

/** Stone embankment (석축) along a stream: this much wider than the water on each side */
export const EMBANKMENT_M = 1.3;
const EMBANKMENT_COLOR = new THREE.Color(0x8f8676);
const WALKWAY_COLOR = new THREE.Color(0xc9b99a);
const STONE_COLOR = new THREE.Color(0x9ca3af);
const BRIDGE_SHADE_COLOR = new THREE.Color(0x1d3f63);
/** Stepping stones stand this high out of the water */
const STONE_TOP_Y = 0.16;

/** A stepping stone: a low square block (top + four sides) turned along the row direction (ax, az) */
function addSteppingStone(buf: GeoBuffer, cx: number, cz: number, ax: number, az: number): void {
  const h = STONE_HALF_M;
  const fx = -az;
  const fz = ax;
  const corner = (sa: number, sf: number, y: number): [number, number, number] => [
    cx + (ax * sa + fx * sf) * h,
    y,
    cz + (az * sa + fz * sf) * h,
  ];
  const y0 = 0;
  const y1 = STONE_TOP_Y;
  addQuad(buf, [corner(-1, -1, y1), corner(1, -1, y1), corner(1, 1, y1), corner(-1, 1, y1)], [0, 1, 0]);
  addQuad(buf, [corner(1, -1, y0), corner(1, 1, y0), corner(1, 1, y1), corner(1, -1, y1)], [ax, 0, az]);
  addQuad(buf, [corner(-1, -1, y0), corner(-1, 1, y0), corner(-1, 1, y1), corner(-1, -1, y1)], [-ax, 0, -az]);
  addQuad(buf, [corner(-1, 1, y0), corner(1, 1, y0), corner(1, 1, y1), corner(-1, 1, y1)], [fx, 0, fz]);
  addQuad(buf, [corner(-1, -1, y0), corner(1, -1, y0), corner(1, -1, y1), corner(-1, -1, y1)], [-fx, 0, -fz]);
}

/**
 * Where bridges cross the streams of a chunk: for each crossing the stretch of water under the deck (along the
 * stream, the deck width plus 3 m each side, longer for a skewed crossing) - drawn as the bridge's shade on the water.
 */
export function bridgeWaterCrossings(
  waterLines: readonly WaterLineData[],
  bridges: readonly OsmGraphEdge[],
  nodes: readonly OsmGraphNode[]
): Array<{ pts: [[number, number], [number, number]]; width: number }> {
  const out: Array<{ pts: [[number, number], [number, number]]; width: number }> = [];
  for (const wl of waterLines) {
    for (let i = 1; i < wl.pts.length; i++) {
      const [px, pz] = wl.pts[i - 1];
      const [qx, qz] = wl.pts[i];
      const wx = qx - px;
      const wz = qz - pz;
      const wlen = Math.hypot(wx, wz);
      if (wlen < 1e-6) continue;
      for (const e of bridges) {
        const a = nodes[e.a];
        const b = nodes[e.b];
        const bx = b.x - a.x;
        const bz = b.z - a.z;
        const den = wx * bz - wz * bx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((a.x - px) * bz - (a.z - pz) * bx) / den;
        const u = ((a.x - px) * wz - (a.z - pz) * wx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const sin = Math.abs(den) / (wlen * Math.hypot(bx, bz));
        const half = Math.min(30, (e.width / 2 + 3) / Math.max(sin, 0.2));
        const dx = wx / wlen;
        const dz = wz / wlen;
        const cx = px + wx * t;
        const cz = pz + wz * t;
        out.push({
          pts: [
            [cx - dx * half, cz - dz * half],
            [cx + dx * half, cz + dz * half],
          ],
          width: wl.width + 0.3,
        });
      }
    }
  }
  return out;
}

/** Emits stream embankments, riverside walkways, stepping stones and bridge deck shades into `edges` */
export function addChunkStreamBanks(
  edges: GeoBuffer,
  waterLines: readonly WaterLineData[],
  nodes: readonly OsmGraphNode[],
  bridges?: readonly OsmGraphEdge[],
  curbOffset?: (x: number, z: number) => number
): void {
  for (const wl of waterLines) {
    // embankment outermost, then the walkway on both banks, the water ribbon on top in the middle
    edges.color.copy(EMBANKMENT_COLOR);
    addRibbon(edges, wl.pts, wl.width + (WALKWAY_M + EMBANKMENT_M) * 2, 0.005, 0);
    edges.color.copy(WALKWAY_COLOR);
    addRibbon(edges, wl.pts, wl.width + WALKWAY_M * 2, 0.009, 0);
    edges.color.copy(STONE_COLOR);
    for (const row of steppingStoneRows(wl, curbOffset)) {
      for (const [sx, sz] of row.stones) addSteppingStone(edges, sx, sz, row.ax, row.az);
    }
  }
  if (bridges && bridges.length > 0) {
    edges.color.copy(BRIDGE_SHADE_COLOR);
    for (const s of bridgeWaterCrossings(waterLines, bridges, nodes)) {
      addRibbon(edges, s.pts, s.width, 0.026, 0);
    }
  }
}
