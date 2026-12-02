/**
 * Spatial index of the road graph edges (100m cells): the edges near a point / in a box without scanning the
 * whole city (tens of thousands of edges). Results come back in ascending edge index, the same order as a scan
 * of ACTIVE_MAP_DATA.edges, so callers draw / pick exactly as before.
 */
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';

const CELL_M = 100;
const cellKey = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

let grid: Map<number, number[]> | null = null;
let stamp: Uint32Array | null = null;
let stampNow = 0;

function build(): Map<number, number[]> {
  const g = new Map<number, number[]>();
  const { nodes, edges } = ACTIVE_MAP_DATA;
  for (let i = 0; i < edges.length; i++) {
    const a = nodes[edges[i].a];
    const b = nodes[edges[i].b];
    for (let cx = Math.floor(Math.min(a.x, b.x) / CELL_M); cx <= Math.floor(Math.max(a.x, b.x) / CELL_M); cx++) {
      for (let cz = Math.floor(Math.min(a.z, b.z) / CELL_M); cz <= Math.floor(Math.max(a.z, b.z) / CELL_M); cz++) {
        const k = cellKey(cx, cz);
        const list = g.get(k);
        if (list) list.push(i);
        else g.set(k, [i]);
      }
    }
  }
  stamp = new Uint32Array(edges.length);
  return g;
}

/** Indices of the edges whose cells touch the box (a superset of the edges inside it), ascending */
export function edgeIndicesInBox(minX: number, maxX: number, minZ: number, maxZ: number, out: number[] = []): number[] {
  grid ??= build();
  out.length = 0;
  stampNow = (stampNow + 1) >>> 0;
  if (stampNow === 0) {
    stamp!.fill(0);
    stampNow = 1;
  }
  const s = stamp!;
  const cx0 = Math.floor(minX / CELL_M);
  const cx1 = Math.floor(maxX / CELL_M);
  const cz0 = Math.floor(minZ / CELL_M);
  const cz1 = Math.floor(maxZ / CELL_M);
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const list = grid.get(cellKey(cx, cz));
      if (!list) continue;
      for (const i of list) {
        if (s[i] === stampNow) continue;
        s[i] = stampNow;
        out.push(i);
      }
    }
  }
  return out.sort((p, q) => p - q);
}
