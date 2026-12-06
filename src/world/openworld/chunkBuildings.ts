import * as THREE from 'three';
import { OsmBuildingData } from '../../data/suwonTypes';
import { BuildingWallCategory } from '../cityTextures';
import { GeoBuffer, addBox, addFlatPolygon, addWallQuad, hash01, signedArea } from './geoBuffer';
import {
  HORIZONTAL_SIGN_COUNT,
  SignUvRect,
  VERTICAL_SIGN_COUNT,
  horizontalSignCapHex,
  horizontalSignUv,
  verticalSignEdgeHex,
  verticalSignUv,
} from './storefrontSignAtlas';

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

/** Korean café / restaurant fabric awning colours */
const AWNING_COLORS = [0x1e3a5f, 0x166534, 0x991b1b, 0x92400e, 0xb45309, 0x334155].map((c) => new THREE.Color(c));
const PLINTH_COLOR = new THREE.Color(0x525a66);
const BRACKET_COLOR = new THREE.Color(0x3f4754);
const SHOPFRONT_UNIT_M = 6.2;
/** Shopfront glass (unlit: reads as a lit interior at night, dark glass by day) */
const SHOPFRONT_GLASS_COLOR = new THREE.Color(0x253447);
const SHOPFRONT_TOP_M = 3.0;
const SIGN_BOTTOM_M = 3.2;
const SIGN_TOP_M = 4.15;
const SIGN_DEPTH_M = 0.22;

type Pt3 = [number, number, number];

/** UV inside the pure-white strip of the storefront atlas so untextured vertex colours render unmodified */
const WHITE_UV = 0.01;
const WHITE_COLOR = new THREE.Color(0xffffff);
const TMP_CAP_COLOR = new THREE.Color();

/** Emits two triangles for quad (a,b,c,d), flipping winding if needed so geometric normal agrees with (nx,ny,nz) */
function emitQuad(buf: GeoBuffer, a: Pt3, b: Pt3, c: Pt3, d: Pt3, nx: number, ny: number, nz: number): void {
  const e1x = b[0] - a[0];
  const e1y = b[1] - a[1];
  const e1z = b[2] - a[2];
  const e2x = c[0] - a[0];
  const e2y = c[1] - a[1];
  const e2z = c[2] - a[2];
  const cx = e1y * e2z - e1z * e2y;
  const cy = e1z * e2x - e1x * e2z;
  const cz = e1x * e2y - e1y * e2x;
  const tris: Pt3[] = cx * nx + cy * ny + cz * nz >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  for (const p of tris) buf.vertex(p[0], p[1], p[2], nx, ny, nz, WHITE_UV, WHITE_UV);
}

/**
 * Emits a textured quad mapped to `rect` with (bl=u0,v0), (br=u1,v0), (tr=u1,v1), (tl=u0,v1).
 * Keeps front-facing winding agreeing with (nx, ny, nz).
 */
function emitTexturedQuad(
  buf: GeoBuffer,
  bl: Pt3,
  br: Pt3,
  tr: Pt3,
  tl: Pt3,
  nx: number,
  ny: number,
  nz: number,
  rect: SignUvRect,
): void {
  const e1x = br[0] - bl[0];
  const e1y = br[1] - bl[1];
  const e1z = br[2] - bl[2];
  const e2x = tr[0] - bl[0];
  const e2y = tr[1] - bl[1];
  const e2z = tr[2] - bl[2];
  const cx = e1y * e2z - e1z * e2y;
  const cy = e1z * e2x - e1x * e2z;
  const cz = e1x * e2y - e1y * e2x;
  const vBL: [Pt3, number, number] = [bl, rect.u0, rect.v0];
  const vBR: [Pt3, number, number] = [br, rect.u1, rect.v0];
  const vTR: [Pt3, number, number] = [tr, rect.u1, rect.v1];
  const vTL: [Pt3, number, number] = [tl, rect.u0, rect.v1];
  const tris = cx * nx + cy * ny + cz * nz >= 0 ? [vBL, vBR, vTR, vBL, vTR, vTL] : [vBL, vTR, vBR, vBL, vTL, vTR];
  for (const [p, u, v] of tris) buf.vertex(p[0], p[1], p[2], nx, ny, nz, u, v);
}

/** Wall quad with pure-white UV so glass & plinth inside the storefront mesh stay untextured */
function addPlainWallQuad(
  buf: GeoBuffer,
  px: number,
  pz: number,
  qx: number,
  qz: number,
  nx: number,
  nz: number,
  y0: number,
  y1: number,
  out: number,
): void {
  const ax = px + nx * out;
  const az = pz + nz * out;
  const bx = qx + nx * out;
  const bz = qz + nz * out;
  buf.vertex(ax, y0, az, nx, 0, nz, WHITE_UV, WHITE_UV);
  buf.vertex(ax, y1, az, nx, 0, nz, WHITE_UV, WHITE_UV);
  buf.vertex(bx, y0, bz, nx, 0, nz, WHITE_UV, WHITE_UV);
  buf.vertex(bx, y0, bz, nx, 0, nz, WHITE_UV, WHITE_UV);
  buf.vertex(ax, y1, az, nx, 0, nz, WHITE_UV, WHITE_UV);
  buf.vertex(bx, y1, bz, nx, 0, nz, WHITE_UV, WHITE_UV);
}

/** Signboard box protruding `depth` m outward along (nx, nz) between (ax, az) and (bx, bz) with Korean sign UV */
function addSignBox(
  buf: GeoBuffer,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nx: number,
  nz: number,
  y0: number,
  y1: number,
  depth: number,
  tileIdx: number,
): void {
  const ox = nx * depth;
  const oz = nz * depth;
  const a0: Pt3 = [ax, y0, az];
  const a1: Pt3 = [ax, y1, az];
  const b0: Pt3 = [bx, y0, bz];
  const b1: Pt3 = [bx, y1, bz];
  const fa0: Pt3 = [ax + ox, y0, az + oz];
  const fa1: Pt3 = [ax + ox, y1, az + oz];
  const fb0: Pt3 = [bx + ox, y0, bz + oz];
  const fb1: Pt3 = [bx + ox, y1, bz + oz];
  // Front face: viewer facing the wall sees `b` on their left (u0) and `a` on their right (u1)
  buf.color.copy(WHITE_COLOR);
  emitTexturedQuad(buf, fb0, fa0, fa1, fb1, nx, 0, nz, horizontalSignUv(tileIdx));
  // Top & bottom caps in matching sign frame colour
  buf.color.copy(TMP_CAP_COLOR.setHex(horizontalSignCapHex(tileIdx)));
  emitQuad(buf, a1, fa1, fb1, b1, 0, 1, 0);
  emitQuad(buf, a0, b0, fb0, fa0, 0, -1, 0);
}

/** Sloped storefront awning projecting over the sidewalk with a front valance lip */
function addAwning(
  buf: GeoBuffer,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  nx: number,
  nz: number
): void {
  const outNear = 0.06;
  const outFar = 0.68;
  const yWall = 3.04;
  const yTip = 2.66;
  const yLip = 2.46;
  const aTop: Pt3 = [ax + nx * outNear, yWall, az + nz * outNear];
  const bTop: Pt3 = [bx + nx * outNear, yWall, bz + nz * outNear];
  const aTip: Pt3 = [ax + nx * outFar, yTip, az + nz * outFar];
  const bTip: Pt3 = [bx + nx * outFar, yTip, bz + nz * outFar];
  const aLip: Pt3 = [ax + nx * outFar, yLip, az + nz * outFar];
  const bLip: Pt3 = [bx + nx * outFar, yLip, bz + nz * outFar];
  // Sloped top canopy (tilted outward & up)
  const ny = outFar - outNear;
  const nh = yWall - yTip;
  const nl = Math.hypot(ny, nh) || 1;
  emitQuad(buf, aTop, aTip, bTip, bTop, (nx * nh) / nl, ny / nl, (nz * nh) / nl);
  // Front valance lip
  emitQuad(buf, aLip, bLip, bTip, aTip, nx, 0, nz);
}

/** Korean projecting vertical sign blade sticking perpendicular out from an upper shop wall */
function addProjectingSign(
  buf: GeoBuffer,
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  nx: number,
  nz: number,
  y0: number,
  y1: number,
  tileIdx: number,
): void {
  const ht = 0.13; // half thickness along wall
  const off0 = 0.18;
  const off1 = 0.94;
  const pt = (along: number, out: number, y: number): Pt3 => [
    cx + ux * along + nx * out,
    y,
    cz + uz * along + nz * out,
  ];
  const rect = verticalSignUv(tileIdx);
  // Two broad vertical faces (readable upright from both directions down the street)
  buf.color.copy(WHITE_COLOR);
  emitTexturedQuad(buf, pt(-ht, off1, y0), pt(-ht, off0, y0), pt(-ht, off0, y1), pt(-ht, off1, y1), -ux, 0, -uz, rect);
  emitTexturedQuad(buf, pt(ht, off0, y0), pt(ht, off1, y0), pt(ht, off1, y1), pt(ht, off0, y1), ux, 0, uz, rect);
  // Outer street-facing edge, top, bottom in matching frame colour
  buf.color.copy(TMP_CAP_COLOR.setHex(verticalSignEdgeHex(tileIdx)));
  emitQuad(buf, pt(-ht, off1, y0), pt(ht, off1, y0), pt(ht, off1, y1), pt(-ht, off1, y1), nx, 0, nz);
  emitQuad(buf, pt(-ht, off0, y1), pt(-ht, off1, y1), pt(ht, off1, y1), pt(ht, off0, y1), 0, 1, 0);
  emitQuad(buf, pt(-ht, off0, y0), pt(ht, off0, y0), pt(ht, off1, y0), pt(-ht, off1, y0), 0, -1, 0);
  // Two subtle steel mounting brackets connecting the sign blade to the wall
  buf.color.copy(BRACKET_COLOR);
  const bt = 0.05;
  for (const by of [y0 + 0.35, y1 - 0.35]) {
    emitQuad(buf, pt(-bt, 0.02, by - bt), pt(-bt, off0, by - bt), pt(-bt, off0, by + bt), pt(-bt, 0.02, by + bt), -ux, 0, -uz);
    emitQuad(buf, pt(bt, off0, by - bt), pt(bt, 0.02, by - bt), pt(bt, 0.02, by + bt), pt(bt, off0, by + bt), ux, 0, uz);
  }
}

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
 * face one), ~6m units of glass shopfront with a stone plinth, coloured signboard above, and (when `rich` is true)
 * sloped awnings, 2nd/3rd-floor commercial sign bands and Korean projecting vertical signs.
 */
export function addStorefronts(
  glass: GeoBuffer,
  sign: GeoBuffer,
  b: OsmBuildingData,
  curbOffset: (x: number, z: number) => number,
  rich = true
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
    let verticalCount = 0;
    for (let k = 0; k < n; k++) {
      const s0 = k * step + 0.35;
      const s1 = (k + 1) * step - 0.35;
      if (s1 - s0 < 2) continue;
      const ax = px + ux * s0;
      const az = pz + uz * s0;
      const bx = px + ux * s1;
      const bz = pz + uz * s1;
      if (glass.col) glass.color.copy(SHOPFRONT_GLASS_COLOR);
      addPlainWallQuad(glass, ax, az, bx, bz, nx, nz, 0.25, SHOPFRONT_TOP_M, 0.05);

      if (rich) {
        // Subtle granite plinth strip grounding the storefront onto the sidewalk
        sign.color.copy(PLINTH_COLOR);
        addPlainWallQuad(sign, ax, az, bx, bz, nx, nz, 0.0, 0.26, 0.08);
        // Sloped café / shop fabric awning on ~55% of units
        if (hash01(ax, az, 19) < 0.55) {
          sign.color.copy(AWNING_COLORS[Math.floor(hash01(ax, az, 21) * AWNING_COLORS.length)]);
          addAwning(sign, ax, az, bx, bz, nx, nz);
        }
      }

      // Ground-floor signboard box with Korean street sign atlas tile
      const tile1F = Math.floor(hash01(ax, az, 7) * HORIZONTAL_SIGN_COUNT);
      addSignBox(sign, ax, az, bx, bz, nx, nz, SIGN_BOTTOM_M, SIGN_TOP_M, SIGN_DEPTH_M, tile1F);

      // Upper-floor horizontal commercial sign bands (2F / 3F) on multi-storey shop buildings
      if (rich && b.kind === 'shop') {
        if (b.height >= 7.8 && hash01(ax, az, 29) < 0.62) {
          const tile2F = Math.floor(hash01(ax, az, 31) * HORIZONTAL_SIGN_COUNT);
          addSignBox(sign, ax, az, bx, bz, nx, nz, 6.2, 6.95, 0.18, tile2F);
        }
        if (b.height >= 11.2 && hash01(ax, az, 37) < 0.42) {
          const tile3F = Math.floor(hash01(ax, az, 41) * HORIZONTAL_SIGN_COUNT);
          addSignBox(sign, ax, az, bx, bz, nx, nz, 9.4, 10.1, 0.18, tile3F);
        }
      }

      // Korean projecting vertical signs sticking out from 2F~4F commercial facades (max 2 per wall edge)
      if (
        rich &&
        verticalCount < 2 &&
        b.height >= 7.8 &&
        len >= 5.5 &&
        (b.kind === 'shop' || b.kind === 'public' || (b.height >= 9 && hash01(ax, az, 43) < 0.35)) &&
        hash01(ax, az, 47) < 0.52
      ) {
        const vx = px + ux * (s0 + 0.15);
        const vz = pz + uz * (s0 + 0.15);
        const y0 = 4.6;
        const y1 = Math.min(b.height - 0.7, y0 + 2.4 + hash01(vx, vz, 53) * 1.9);
        if (y1 - y0 >= 2.0) {
          const vTile = Math.floor(hash01(vx, vz, 59) * VERTICAL_SIGN_COUNT);
          addProjectingSign(sign, vx, vz, ux, uz, nx, nz, y0, y1, vTile);
          verticalCount++;
        }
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
