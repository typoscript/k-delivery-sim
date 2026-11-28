/**
 * Surface parking lots (asphalt, stall lines, parked cars), sports pitches / school fields (surface + court lines)
 * and walls / fences of a chunk (OSM, see tools/osm/grounds.mjs). Everything goes into buffers the chunk already
 * draws (lot asphalt with the roads, the rest with the vertex-coloured road paint), so no draw call is added.
 * Parked cars and walls are colliders.
 */
import * as THREE from 'three';
import type { ObstacleBox } from '../../types';
import { GeoBuffer, addFlatPolygon, addQuad, addRibbon } from './ChunkMeshBuilder';
import type { ChunkData, WallData } from './OpenWorldTypes';

const LOT_Y = 0.022;
const PAINT_Y = 0.03;
const ROAD_UV_SCALE = 0.1;
const LINE_COLOR = new THREE.Color(0xe5e7eb);
const PITCH_COLORS = {
  field: new THREE.Color(0xc4a57a), // school 운동장: packed dirt
  tennis: new THREE.Color(0x3d7a55),
  court: new THREE.Color(0x3f6f8f),
} as const;
export const PARKED_CAR_COLORS = [0xf1f5f9, 0x9ca3af, 0x1f2937, 0x4b5563, 0x1e3a8a, 0xb91c1c, 0xd6c7a1, 0xe2e8f0].map(
  (c) => new THREE.Color(c),
);
const CAR_GLASS = new THREE.Color(0x27313f);
const CAR_UNDER = new THREE.Color(0x111827);
const WALL_STYLE: Record<WallData['k'], { color: THREE.Color; thick: number }> = {
  w: { color: new THREE.Color(0xb5aea4), thick: 0.25 },
  f: { color: new THREE.Color(0x56705e), thick: 0.08 },
  r: { color: new THREE.Color(0x8f8676), thick: 0.5 },
};
/** Parked car body (m) and its collider */
export const PARKED_CAR_L = 4.3;
export const PARKED_CAR_W = 1.8;
const STALL_W = 2.5;
const STALL_D = 5;

/** Rectangle corners around (cx, cz): `l` along heading h (forward = (sin h, cos h)), `w` across */
function rect(cx: number, cz: number, h: number, l: number, w: number): Array<[number, number]> {
  const fx = Math.sin(h) * (l / 2);
  const fz = Math.cos(h) * (l / 2);
  const rx = -Math.cos(h) * (w / 2);
  const rz = Math.sin(h) * (w / 2);
  return [
    [cx - fx - rx, cz - fz - rz],
    [cx + fx - rx, cz + fz - rz],
    [cx + fx + rx, cz + fz + rz],
    [cx - fx + rx, cz - fz + rz],
  ];
}

function boxObstacle(pts: Array<[number, number]>): ObstacleBox {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts };
}

/** Upright box over a ground rectangle (top + four sides) in the buffer's current colour */
function addPrism(buf: GeoBuffer, base: Array<[number, number]>, y0: number, y1: number): void {
  addQuad(buf, base.map(([x, z]) => [x, y1, z] as const), [0, 1, 0]);
  for (let i = 0; i < 4; i++) {
    const [ax, az] = base[i];
    const [bx, bz] = base[(i + 1) % 4];
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // outward normal: the side's normal pointing away from the box centre
    const mx = (base[0][0] + base[2][0]) / 2;
    const mz = (base[0][1] + base[2][1]) / 2;
    let nx = (bz - az) / len;
    let nz = -(bx - ax) / len;
    if (nx * ((ax + bx) / 2 - mx) + nz * ((az + bz) / 2 - mz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    addQuad(
      buf,
      [
        [ax, y0, az],
        [bx, y0, bz],
        [bx, y1, bz],
        [ax, y1, az],
      ],
      [nx, 0, nz],
    );
  }
}

/** A parked car facing h: dark underbody, painted body, glass cabin with a painted roof */
export function addParkedCar(buf: GeoBuffer, x: number, z: number, h: number, color: THREE.Color): void {
  buf.color.copy(CAR_UNDER);
  addPrism(buf, rect(x, z, h, PARKED_CAR_L - 0.2, PARKED_CAR_W - 0.1), 0.12, 0.34);
  buf.color.copy(color);
  addPrism(buf, rect(x, z, h, PARKED_CAR_L, PARKED_CAR_W), 0.34, 0.92);
  const bx = x - Math.sin(h) * 0.25;
  const bz = z - Math.cos(h) * 0.25;
  buf.color.copy(CAR_GLASS);
  addPrism(buf, rect(bx, bz, h, 2.3, PARKED_CAR_W - 0.2), 0.92, 1.36);
  buf.color.copy(color);
  addPrism(buf, rect(bx, bz, h, 2.1, PARKED_CAR_W - 0.3), 1.36, 1.44);
}

function addStallLines(paint: GeoBuffer, x: number, z: number, h: number): void {
  // the stall's two sides and its back line (open toward the aisle the car faces)
  const c = rect(x, z, h, STALL_D, STALL_W);
  addRibbon(paint, [c[0], c[1]], 0.1, PAINT_Y, 0);
  addRibbon(paint, [c[3], c[2]], 0.1, PAINT_Y, 0);
  addRibbon(paint, [c[0], c[3]], 0.1, PAINT_Y, 0);
}

function addPitchLines(paint: GeoBuffer, r: [number, number, number, number, number], kind: 'field' | 'tennis' | 'court'): void {
  const [cx, cz, h, l, w] = r;
  const inset = Math.min(1.5, Math.min(l, w) * 0.08);
  const o = rect(cx, cz, h, l - inset * 2, w - inset * 2);
  for (let i = 0; i < 4; i++) addRibbon(paint, [o[i], o[(i + 1) % 4]], 0.12, PAINT_Y, 0);
  // half-way line across the long side
  const ax = -Math.cos(h) * (w / 2 - inset);
  const az = Math.sin(h) * (w / 2 - inset);
  addRibbon(paint, [[cx - ax, cz - az], [cx + ax, cz + az]], 0.12, PAINT_Y, 0);
  if (kind === 'field' || kind === 'court') {
    const rad = Math.min(kind === 'field' ? 9.15 : 1.8, w * 0.18);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * rad, cz + Math.sin(a) * rad]);
    }
    addRibbon(paint, pts, 0.12, PAINT_Y, 0);
  }
}

function addWall(paint: GeoBuffer, wall: WallData, obstacles: ObstacleBox[]): void {
  const style = WALL_STYLE[wall.k];
  paint.color.copy(style.color);
  for (let i = 1; i < wall.pts.length; i++) {
    const [ax, az] = wall.pts[i - 1];
    const [bx, bz] = wall.pts[i];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const base = rect((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), len + style.thick, style.thick);
    addPrism(paint, base, 0, wall.h);
    // collider a little thicker than the wall (thin fences are still solid)
    obstacles.push(boxObstacle(rect((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az), len, Math.max(0.3, style.thick))));
  }
}

/** Lots, pitches and walls of a chunk; `paint` is the vertex-coloured road paint buffer (null: no paint / props) */
export function addChunkGrounds(chunk: ChunkData, road: GeoBuffer, paint: GeoBuffer | null, obstacles: ObstacleBox[]): void {
  for (const lot of chunk.lots ?? []) {
    addFlatPolygon(road, lot.pts, LOT_Y, ROAD_UV_SCALE);
    for (const [x, z, h, car] of lot.stalls) {
      if (paint) {
        paint.color.copy(LINE_COLOR);
        addStallLines(paint, x, z, h);
      }
      // no paint buffer, no cars (never an invisible collider)
      if (car < 0 || !paint) continue;
      addParkedCar(paint, x, z, h, PARKED_CAR_COLORS[car % PARKED_CAR_COLORS.length]);
      obstacles.push(boxObstacle(rect(x, z, h, PARKED_CAR_L, PARKED_CAR_W)));
    }
  }
  if (paint) {
    for (const p of chunk.pitches ?? []) {
      paint.color.copy(PITCH_COLORS[p.k]);
      addFlatPolygon(paint, p.pts, PAINT_Y - 0.004, 0);
      if (p.r) {
        paint.color.copy(LINE_COLOR);
        addPitchLines(paint, p.r, p.k);
      }
    }
  }
  if (paint) for (const w of chunk.walls ?? []) addWall(paint, w, obstacles);
}
