// Clipping the map to the city boundary: a rasterised inside-mask (50m cells, scanline fill) grown by a margin.

const CELL_M = 50;

/**
 * Mask of `ring` ([{x, z}]) over the box; `inside(x, z, marginCells)` is true inside the boundary or within
 * marginCells cells of it (roads keep a margin so the network stays connected along the border).
 */
export function cityMask(ring, box) {
  const cols = Math.ceil((box.maxX - box.minX) / CELL_M) + 1;
  const rows = Math.ceil((box.maxZ - box.minZ) / CELL_M) + 1;
  const mask = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const z = box.minZ + (r + 0.5) * CELL_M;
    const xs = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i];
      const b = ring[j];
      if (a.z > z !== b.z > z) xs.push(a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - box.minX) / CELL_M - 0.5));
      const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - box.minX) / CELL_M - 0.5));
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1;
    }
  }
  // distance (in cells, chessboard) from the inside, for margins
  const dist = new Uint16Array(cols * rows).fill(65535);
  const queue = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) (dist[i] = 0), queue.push(i);
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h];
    const c = i % cols;
    const r = (i / cols) | 0;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const k = rr * cols + cc;
        if (dist[k] > dist[i] + 1) (dist[k] = dist[i] + 1), queue.push(k);
      }
  }
  return {
    inside(x, z, marginM = 0) {
      const c = Math.floor((x - box.minX) / CELL_M);
      const r = Math.floor((z - box.minZ) / CELL_M);
      if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
      return dist[r * cols + c] <= Math.ceil(marginM / CELL_M);
    },
  };
}
