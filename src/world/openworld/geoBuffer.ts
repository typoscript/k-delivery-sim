import * as THREE from 'three';

/**
 * Low-level geometry soup builder and primitive emitters shared across the open-world chunk builders
 * (buildings, roads, streams, grounds).
 */

const DISC_SEGMENTS = 14;

/** Growable non-indexed triangle soup -> BufferGeometry */
export class GeoBuffer {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  /** Per-vertex colours (vertex-coloured meshes & far LOD buffer) */
  readonly col: number[] | null;
  color = new THREE.Color(1, 1, 1);

  constructor(withColor = false) {
    this.col = withColor ? [] : null;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): void {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    if (this.col) this.col.push(this.color.r, this.color.g, this.color.b);
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  toGeometry(): THREE.BufferGeometry | null {
    if (this.pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.col) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

export function signedArea(pts: ReadonlyArray<[number, number]>): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    s += x1 * z2 - x2 * z1;
  }
  return s / 2;
}

/** Deterministic 0..1 from a position (same signs/tints/details every time the chunk is built) */
export function hash01(x: number, z: number, salt: number): number {
  let h = (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296; // ^ yields a signed int: back to 0..1
}

/** Flat horizontal polygon at height y, triangulated, facing up (+Y) */
export function addFlatPolygon(buf: GeoBuffer, pts: ReadonlyArray<[number, number]>, y: number, uvScale = 0): void {
  if (pts.length < 3) return;
  const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  for (const [a, b, c] of tris) {
    let p = [pts[a], pts[b], pts[c]];
    // Up-facing: (b-a) x (c-a) must have +Y; in x/z that is (cz*bx - bz*cx) style -> check and flip
    const cross = (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]) - (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]);
    if (cross < 0) p = [p[0], p[2], p[1]];
    for (const [x, z] of p) buf.vertex(x, y, z, 0, 1, 0, x * uvScale, z * uvScale);
  }
}

/** Quad facing (nx, nz) from p to q between heights y0..y1, pushed `out` metres off the wall */
export function addWallQuad(
  buf: GeoBuffer,
  px: number,
  pz: number,
  qx: number,
  qz: number,
  nx: number,
  nz: number,
  y0: number,
  y1: number,
  out: number
): void {
  const ax = px + nx * out;
  const az = pz + nz * out;
  const bx = qx + nx * out;
  const bz = qz + nz * out;
  buf.vertex(ax, y0, az, nx, 0, nz, 0, 0);
  buf.vertex(ax, y1, az, nx, 0, nz, 0, 1);
  buf.vertex(bx, y0, bz, nx, 0, nz, 1, 0);
  buf.vertex(bx, y0, bz, nx, 0, nz, 1, 0);
  buf.vertex(ax, y1, az, nx, 0, nz, 0, 1);
  buf.vertex(bx, y1, bz, nx, 0, nz, 1, 1);
}

/** Axis-aligned box without a bottom face (rooftop structures) */
export function addBox(buf: GeoBuffer, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number): void {
  const x0 = cx - sx / 2;
  const x1 = cx + sx / 2;
  const z0 = cz - sz / 2;
  const z1 = cz + sz / 2;
  const y1 = y0 + sy;
  // sides (outward normals), wound counter-clockwise from outside
  addWallQuad(buf, x0, z1, x0, z0, -1, 0, y0, y1, 0);
  addWallQuad(buf, x1, z0, x1, z1, 1, 0, y0, y1, 0);
  addWallQuad(buf, x0, z0, x1, z0, 0, -1, y0, y1, 0);
  addWallQuad(buf, x1, z1, x0, z1, 0, 1, y0, y1, 0);
  addFlatPolygon(
    buf,
    [
      [x0, z0],
      [x1, z0],
      [x1, z1],
      [x0, z1],
    ],
    y1
  );
}

/** Flat ribbon along a polyline (roads, rivers, pedestrian streets) */
export function addRibbon(
  buf: GeoBuffer,
  pts: ReadonlyArray<[number, number]>,
  width: number,
  y: number,
  uvScale: number
): void {
  const hw = width / 2;
  let along = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    // right = forward x up = (-fz, 0, fx)
    const rx = (-dz / len) * hw;
    const rz = (dx / len) * hw;
    const a2 = along + len;
    const v0 = along * uvScale;
    const v1 = a2 * uvScale;
    const uL = 0;
    const uR = width * uvScale;
    // left = a - r, right = a + r; up-facing winding
    const quad: Array<[number, number, number, number]> = [
      [ax - rx, az - rz, uL, v0],
      [ax + rx, az + rz, uR, v0],
      [bx - rx, bz - rz, uL, v1],
      [bx - rx, bz - rz, uL, v1],
      [ax + rx, az + rz, uR, v0],
      [bx + rx, bz + rz, uR, v1],
    ];
    for (const [x, z, u, v] of quad) buf.vertex(x, y, z, 0, 1, 0, u, v);
    along = a2;
  }
}

/** One flat-shaded quad facing `n` (the winding is fixed up so the face points that way) */
export function addQuad(
  buf: GeoBuffer,
  q: ReadonlyArray<readonly [number, number, number]>,
  n: readonly [number, number, number]
): void {
  const [a, b, c, d] = q;
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
  const tris = dot >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  for (const p of tris) buf.vertex(p[0], p[1], p[2], n[0], n[1], n[2], 0, 0);
}

/** Flat circular disc at height y (road junction discs) */
export function addDisc(buf: GeoBuffer, cx: number, cz: number, r: number, y: number, uvScale: number): void {
  for (let i = 0; i < DISC_SEGMENTS; i++) {
    const a0 = (i / DISC_SEGMENTS) * Math.PI * 2;
    const a1 = ((i + 1) / DISC_SEGMENTS) * Math.PI * 2;
    const p1x = cx + Math.cos(a0) * r;
    const p1z = cz + Math.sin(a0) * r;
    const p2x = cx + Math.cos(a1) * r;
    const p2z = cz + Math.sin(a1) * r;
    // up-facing: centre, p2, p1 (angles increase from +X toward +Z)
    buf.vertex(cx, y, cz, 0, 1, 0, cx * uvScale, cz * uvScale);
    buf.vertex(p2x, y, p2z, 0, 1, 0, p2x * uvScale, p2z * uvScale);
    buf.vertex(p1x, y, p1z, 0, 1, 0, p1x * uvScale, p1z * uvScale);
  }
}
