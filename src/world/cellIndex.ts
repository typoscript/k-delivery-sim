/**
 * Flat spatial index of items with bounding boxes over a dense cell grid (CSR): which items touch each cell, in
 * item order, without a Map of small arrays (the whole city has tens of thousands of road edges).
 */
export class CellIndex {
  readonly cx0: number;
  readonly cz0: number;
  readonly cols: number;
  readonly rows: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;

  /** `bounds(i, out)` writes item i's [minX, maxX, minZ, maxZ] in metres */
  constructor(
    count: number,
    bounds: (i: number, out: number[]) => void,
    readonly cellSize: number,
  ) {
    const ranges = new Int32Array(count * 4);
    const b = [0, 0, 0, 0];
    let minCx = Infinity;
    let minCz = Infinity;
    let maxCx = -Infinity;
    let maxCz = -Infinity;
    for (let i = 0; i < count; i++) {
      bounds(i, b);
      const x0 = Math.floor(b[0] / cellSize);
      const x1 = Math.floor(b[1] / cellSize);
      const z0 = Math.floor(b[2] / cellSize);
      const z1 = Math.floor(b[3] / cellSize);
      ranges[i * 4] = x0;
      ranges[i * 4 + 1] = x1;
      ranges[i * 4 + 2] = z0;
      ranges[i * 4 + 3] = z1;
      minCx = Math.min(minCx, x0);
      maxCx = Math.max(maxCx, x1);
      minCz = Math.min(minCz, z0);
      maxCz = Math.max(maxCz, z1);
    }
    if (count === 0) (minCx = minCz = 0), (maxCx = maxCz = -1);
    this.cx0 = minCx;
    this.cz0 = minCz;
    this.cols = maxCx - minCx + 1;
    this.rows = maxCz - minCz + 1;
    const cells = this.cols * this.rows;
    const start = new Int32Array(cells + 1);
    const each = (i: number, f: (c: number) => void) => {
      for (let cx = ranges[i * 4]; cx <= ranges[i * 4 + 1]; cx++)
        for (let cz = ranges[i * 4 + 2]; cz <= ranges[i * 4 + 3]; cz++) f((cz - minCz) * this.cols + (cx - minCx));
    };
    for (let i = 0; i < count; i++) each(i, (c) => start[c + 1]++);
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const items = new Int32Array(start[cells]);
    const fill = start.slice(0, cells);
    for (let i = 0; i < count; i++) each(i, (c) => (items[fill[c]++] = i));
    this.start = start;
    this.items = items;
  }

  /** Items touching cell (cx, cz) (cell coordinates = floor(metres / cellSize)), in item order */
  forEachInCell(cx: number, cz: number, f: (item: number) => void): void {
    const x = cx - this.cx0;
    const z = cz - this.cz0;
    if (x < 0 || z < 0 || x >= this.cols || z >= this.rows) return;
    const c = z * this.cols + x;
    for (let k = this.start[c]; k < this.start[c + 1]; k++) f(this.items[k]);
  }
}
