/**
 * Spatial index of the road graph edges (100m cells): the edges near a point / in a box without scanning the
 * whole city (tens of thousands of edges). Results come back in ascending edge index, the same order as a scan
 * of ACTIVE_MAP_DATA.edges, so callers draw / pick exactly as before.
 */
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';

import { CellIndex } from './cellIndex';

const CELL_M = 100;

let grid: CellIndex | null = null;
let stamp: Uint32Array | null = null;
let stampNow = 0;

function build(): CellIndex {
  const { nodes, edges } = ACTIVE_MAP_DATA;
  stamp = new Uint32Array(edges.length);
  return new CellIndex(
    edges.length,
    (i, out) => {
      const a = nodes[edges[i].a];
      const b = nodes[edges[i].b];
      out[0] = Math.min(a.x, b.x);
      out[1] = Math.max(a.x, b.x);
      out[2] = Math.min(a.z, b.z);
      out[3] = Math.max(a.z, b.z);
    },
    CELL_M,
  );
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
      grid.forEachInCell(cx, cz, (i) => {
        if (s[i] === stampNow) return;
        s[i] = stampNow;
        out.push(i);
      });
    }
  }
  return out.sort((p, q) => p - q);
}
