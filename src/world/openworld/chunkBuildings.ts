import * as THREE from 'three';
import { OsmBuildingData } from '../../data/suwonTypes';
import { BuildingWallCategory } from '../cityTextures';
import { GeoBuffer, addBox, addFlatPolygon, addWallQuad, hash01, signedArea } from './geoBuffer';

/**
 * Building geometry emitters for one streaming chunk: extruded walls + flat roof, per-building wall tints,
 * far-LOD colours, ground-floor Korean shopfronts & signboards, and rooftop parapets/structures.
 */

/** Average facade colours (base paint blended with the window pattern) for the far LOD */
export const FAR_WALL_COLORS: Record<BuildingWallCategory, THREE.Color> = {
  shop: new THREE.Color(0xd8e1ec).lerp(new THREE.Color(0x1e3a5f), 0.32),
  apt: new THREE.Color(0xe6e2d8).lerp(new THREE.Color(0x334155), 0.3),
  villa: new THREE.Color(0xc89c82).lerp(new THREE.Color(0x263242), 0.28),
  public: new THREE.Color(0xcbd5e1).lerp(new THREE.Color(0x0f2942), 0.3),
};
const FAR_ROOF_COLOR = new THREE.Color(0x64748b);

/** Korean street sign colours (signboards above the shopfronts) */
const SIGN_COLORS = [
  0xdc2626, 0x1d4ed8, 0xfacc15, 0x16a34a, 0xf8fafc, 0x0f172a, 0xea580c, 0x7c3aed, 0x0891b2, 0xbe185d,
].map((c) => new THREE.Color(c));
const SHOPFRONT_UNIT_M = 6.2;
/** Shopfront glass (unlit: reads as a lit interior at night, dark glass by day) */
const SHOPFRONT_GLASS_COLOR = new THREE.Color(0x253447);
const SHOPFRONT_TOP_M = 3.0;
const SIGN_BOTTOM_M = 3.2;
const SIGN_TOP_M = 4.15;
const SIGN_DEPTH_M = 0.22;

/** Per-building paint variation multiplied into the facade texture (subtle: same family of colours) */
const WALL_TINTS: Record<BuildingWallCategory, THREE.Color[]> = {
  shop: [0xffffff, 0xdfe8f5, 0xf3e6d6, 0xd5dde6, 0xf7eaea, 0xe3eedf].map((c) => new THREE.Color(c)),
  apt: [0xffffff, 0xf3e9db, 0xdde5ee, 0xf6efe0, 0xe2dbd0, 0xe9e2f0].map((c) => new THREE.Color(c)),
  villa: [0xffffff, 0xf7e0cf, 0xd8cdc0, 0xf2cbb8, 0xc9c1b6, 0xe6b39c, 0xc4cfdc, 0xe9e3c9].map(
    (c) => new THREE.Color(c)
  ),
  public: [0xffffff, 0xdfe7f0, 0xececec, 0xdde6d8].map((c) => new THREE.Color(c)),
};

/** Rooftop details only on buildings up to this height (villas, shops, low offices) */
const ROOFTOP_MAX_HEIGHT_M = 36;

/** Paint tint of one building (stable: from its position) */
export function wallTintOf(cat: BuildingWallCategory, b: Pick<OsmBuildingData, 'cx' | 'cz'>): THREE.Color {
  const list = WALL_TINTS[cat];
  return list[Math.floor(hash01(b.cx, b.cz, 3) * list.length)];
}

/**
 * Extruded building: outward-facing walls with world-metre UVs (u = perimeter distance, v = height,
 * matching the facade textures' 0.08 repeat) + flat roof.
 */
export function addBuilding(walls: GeoBuffer, roof: GeoBuffer, b: OsmBuildingData, far?: GeoBuffer): void {
  if (b.pts.length < 3) return;
  // Normalise winding so area > 0; then the outward normal of edge (dx, dz) is (dz, -dx)
  const pts = signedArea(b.pts) > 0 ? b.pts : [...b.pts].reverse();
  const h = b.height;
  let u = 0;
  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[i];
    const [qx, qz] = pts[(i + 1) % pts.length];
    const dx = qx - px;
    const dz = qz - pz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const u2 = u + len;
    // (p, pTop, q) and (q, pTop, qTop) wind counter-clockwise when seen from outside
    walls.vertex(px, 0, pz, nx, 0, nz, u, 0);
    walls.vertex(px, h, pz, nx, 0, nz, u, h);
    walls.vertex(qx, 0, qz, nx, 0, nz, u2, 0);
    walls.vertex(qx, 0, qz, nx, 0, nz, u2, 0);
    walls.vertex(px, h, pz, nx, 0, nz, u, h);
    walls.vertex(qx, h, qz, nx, 0, nz, u2, h);
    if (far) {
      far.vertex(px, 0, pz, nx, 0, nz, 0, 0);
      far.vertex(px, h, pz, nx, 0, nz, 0, 0);
      far.vertex(qx, 0, qz, nx, 0, nz, 0, 0);
      far.vertex(qx, 0, qz, nx, 0, nz, 0, 0);
      far.vertex(px, h, pz, nx, 0, nz, 0, 0);
      far.vertex(qx, h, qz, nx, 0, nz, 0, 0);
    }
    u = u2;
  }
  addFlatPolygon(roof, pts, h);
  if (far) {
    const wallColor = far.color.clone();
    far.color.copy(FAR_ROOF_COLOR);
    addFlatPolygon(far, pts, h);
    far.color.copy(wallColor);
  }
}

/**
 * Ground-floor shops of Korean street buildings: on walls facing a road (every wall of OSM shop buildings that
 * face one), ~6m units of glass shopfront with a coloured signboard above each, separated by small pillars.
 */
export function addStorefronts(
  glass: GeoBuffer,
  sign: GeoBuffer,
  b: OsmBuildingData,
  curbOffset: (x: number, z: number) => number
): number {
  if (b.pts.length < 3 || b.height < SIGN_TOP_M + 1.5) return 0;
  // apartment towers rarely have street shops; big public buildings (schools, stations, halls) never do, small ones
  // (OSM amenity / office: restaurants, clinics, offices) usually do
  if (b.kind === 'residential' && b.height > 26) return 0;
  if (b.kind === 'public' && (b.height > 20 || b.area > 1200)) return 0;
  const pts = signedArea(b.pts) > 0 ? b.pts : [...b.pts].reverse();
  let units = 0;
  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[i];
    const [qx, qz] = pts[(i + 1) % pts.length];
    const dx = qx - px;
    const dz = qz - pz;
    const len = Math.hypot(dx, dz);
    if (len < 3.5) continue;
    const nx = dz / len;
    const nz = -dx / len;
    // street-facing: the sidewalk in front of the wall reaches a road within a few metres
    const mx = (px + qx) / 2;
    const mz = (pz + qz) / 2;
    const near = curbOffset(mx + nx * 1.5, mz + nz * 1.5);
    if (!(near < 7) || !(curbOffset(mx + nx * 4, mz + nz * 4) < near + 0.5)) continue;
    const n = Math.max(1, Math.round(len / SHOPFRONT_UNIT_M));
    const ux = dx / len;
    const uz = dz / len;
    const step = len / n;
    for (let k = 0; k < n; k++) {
      const s0 = k * step + 0.35;
      const s1 = (k + 1) * step - 0.35;
      if (s1 - s0 < 2) continue;
      const ax = px + ux * s0;
      const az = pz + uz * s0;
      const bx = px + ux * s1;
      const bz = pz + uz * s1;
      if (glass.col) glass.color.copy(SHOPFRONT_GLASS_COLOR);
      addWallQuad(glass, ax, az, bx, bz, nx, nz, 0.25, SHOPFRONT_TOP_M, 0.05);
      sign.color.copy(SIGN_COLORS[Math.floor(hash01(ax, az, 7) * SIGN_COLORS.length)]);
      // signboard: front face + top and bottom edges
      addWallQuad(sign, ax, az, bx, bz, nx, nz, SIGN_BOTTOM_M, SIGN_TOP_M, SIGN_DEPTH_M);
      const ox = nx * SIGN_DEPTH_M;
      const oz = nz * SIGN_DEPTH_M;
      for (const [y, ny] of [
        [SIGN_TOP_M, 1],
        [SIGN_BOTTOM_M, -1],
      ] as const) {
        const tri = [
          [ax, az],
          [ax + ox, az + oz],
          [bx, bz],
          [bx, bz],
          [ax + ox, az + oz],
          [bx + ox, bz + oz],
        ];
        // (a, a+o, b) winds downward: flip it for the top face so both caps face outward
        if (ny > 0) tri.reverse();
        for (const [x, z] of tri) sign.vertex(x, y, z, 0, ny, 0, 0, 0);
      }
      units++;
    }
  }
  return units;
}

/**
 * Rooftop detail of one building in the roof material: a low parapet along the roof edge and, on roofs big enough,
 * a water tank, air-conditioner units and the stair housing (stable per building).
 */
export function addRooftop(roof: GeoBuffer, b: OsmBuildingData, structures = true): void {
  // roofs of towers are out of sight from the street: keep their budget for the streets
  if (b.pts.length < 3 || b.height > ROOFTOP_MAX_HEIGHT_M) return;
  const pts = signedArea(b.pts) > 0 ? b.pts : [...b.pts].reverse();
  const h = b.height;
  // parapet: the wall line raised 0.9m (outer face only - seen from the street)
  for (let i = 0; i < pts.length; i++) {
    const [px, pz] = pts[i];
    const [qx, qz] = pts[(i + 1) % pts.length];
    const dx = qx - px;
    const dz = qz - pz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    addWallQuad(roof, px, pz, qx, qz, dz / len, -dx / len, h, h + 0.9, 0);
  }
  // roof structures only where they fit well inside the footprint
  if (!structures || b.area < 100 || Math.min(b.w, b.d) < 8) return;
  const r = (salt: number) => hash01(b.cx, b.cz, salt);
  const off = (salt: number, extent: number) => (r(salt) - 0.5) * extent * 0.35;
  // stair housing, and on low buildings a water tank
  addBox(roof, b.cx + off(11, b.w), h, b.cz + off(12, b.d), 3.2, 2.6, 2.6);
  if (h <= 20) addBox(roof, b.cx + off(13, b.w), h, b.cz + off(14, b.d), 2.0, 1.7, 2.0);
  // a row of air-conditioner outdoor units (one box)
  const units = 1 + Math.floor(r(15) * 3);
  addBox(roof, b.cx + off(16, b.w), h, b.cz + off(17, b.d), units * 1.1, 0.7, 0.55);
}
