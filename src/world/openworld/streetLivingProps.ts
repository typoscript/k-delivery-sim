/**
 * Chunk-streamed Korean street & park living props:
 *  1. Crosswalk sunshade parasols (횡단보도 그늘막 파라솔) — open on fair spring-autumn days, folded in winter/rain/snow!
 *  2. School-zone yellow pedestrian safety guardrails & bollards (어린이보호구역 노란 안전 펜스)
 *  3. Named school / civic hall / library / hospital entrance plaques (학교·관공서·병원 대형 현판)
 *  4. Park pavilions (정자), wooden park benches, and pathway bollard lamps (공원 정자·벤치·볼라드등)
 *  5. Sidewalk / alley Korean utilities: KEPCO green transformer boxes (한전 배전함), clothing donation bins (의류수거함),
 *     and street beverage vending machines (음료 자판기)
 *
 * Built only for the 3x3 chunks around the player (merged per chunk into the single static prop mesh -> 0 extra draw calls,
 * excluded from mirrors, frozen static, skipped on "낮음" graphics quality, disposed on unload).
 */
import * as THREE from 'three';
import type { OsmBuildingData, OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import type { SeasonId } from '../../game/seasons';
import type { WeatherMode } from '../../types';
import { chunkCoordOf, chunkKey } from './ChunkGrid';
import type { ChunkData, ChunkGridSpec } from './OpenWorldTypes';
import { SCHOOL_ZONE_M } from './chunkRoads';
import { GeoBuffer, addBox, hash01, signedArea } from './geoBuffer';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';

export const SCHOOL_NAME_RE = /초등학교|유치원|어린이집/;
export const CIVIC_BUILDING_RE =
  /초등학교|중학교|고등학교|대학교|유치원|어린이집|구청|시청|주민센터|행정복지센터|도서관|병원|보건소|경찰서|소방서|우체국|법원|박물관|미술관|체육관|역$/;

export interface ParasolPlacement {
  x: number;
  z: number;
  colorIdx: number;
}

export interface FenceSpanPlacement {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface CivicPlaquePlacement {
  name: string;
  category: 'school' | 'medical' | 'civic';
  x: number;
  z: number;
  /** Outward wall normal */
  nx: number;
  nz: number;
  w: number;
  y0: number;
  y1: number;
}

export interface ParkPropPlacement {
  kind: 'pavilion' | 'bench' | 'bollard_lamp';
  x: number;
  z: number;
  heading: number;
}

export interface AlleyUtilityPlacement {
  kind: 'kepco_box' | 'clothing_bin' | 'vending_machine';
  x: number;
  z: number;
  /** Facing direction (local +Z faces the street/pedestrian) */
  heading: number;
  variant: number;
}

export interface AviationBeaconPlacement {
  x: number;
  y: number;
  z: number;
}

/** High-rise buildings at or above this height receive red rooftop aviation warning beacons at night */
export const AVIATION_BEACON_MIN_HEIGHT_M = 25;

const MAX_PARASOLS_PER_CHUNK = 5;
const MAX_FENCE_SPANS_PER_CHUNK = 14;
const MAX_PLAQUES_PER_CHUNK = 12;
const MAX_PARK_PROPS_PER_CHUNK = 12;
const MAX_UTILITIES_PER_CHUNK = 8;
const MAX_BEACON_BUILDINGS_PER_CHUNK = 18;
const PLAQUE_ATLAS_W = 512;
const PLAQUE_ROW_H = 112;
const PLAQUE_OUT_M = 0.14;

const PARASOL_COLORS = [0x047857, 0x1d4ed8, 0x0f766e, 0x1e40af].map((c) => new THREE.Color(c));
const POLE_COLOR = new THREE.Color(0x334155);
const BASE_COLOR = new THREE.Color(0x94a3b8);
const FENCE_YELLOW = new THREE.Color(0xfacc15);
const FENCE_DARK = new THREE.Color(0x1e293b);
const CANOPY_TRIM = new THREE.Color(0xf8fafc);

// Park & alley living prop colours (merged into baseBuf — 0 extra draw calls)
const WOOD_WARM = new THREE.Color(0x9a5b2c);
const WOOD_DARK = new THREE.Color(0x5c361a);
const WOOD_LIGHT = new THREE.Color(0xc48a52);
const ROOF_SLATE = new THREE.Color(0x334155);
const ROOF_CAP = new THREE.Color(0x475569);
const IRON_DARK = new THREE.Color(0x1f2937);
const LAMP_GLOW = new THREE.Color(0xfef08a);
const KEPCO_GREEN = new THREE.Color(0x3a6b52);
const KEPCO_DARK = new THREE.Color(0x284d3a);
const KEPCO_WARN = new THREE.Color(0xfacc15);
const CONCRETE_BASE = new THREE.Color(0xb0b8c2);
const CLOTHING_GREEN = new THREE.Color(0x15803d);
const CLOTHING_ROOF = new THREE.Color(0x166534);
const VENDING_RED = new THREE.Color(0xdc2626);
const VENDING_BLUE = new THREE.Color(0x1d4ed8);
const VENDING_DISPLAY = new THREE.Color(0xf1f5f9);
const WHITE_LABEL = new THREE.Color(0xf8fafc);

const PROP_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });

// Shared night-reactive materials for park bollard lamps & high-rise aviation warning beacons (O(1) update!)
const BOLLARD_GLOW_MAT = new THREE.MeshLambertMaterial({
  color: 0xe2e8f0,
  emissive: 0xffc857,
  emissiveIntensity: 0,
});
const AVIATION_BEACON_MAT = new THREE.MeshBasicMaterial({
  color: 0xff2424,
  toneMapped: false,
  visible: false,
});

let bollardHaloMat: THREE.MeshBasicMaterial | null = null;
let lastLivingNightness = 0;

function getBollardHaloMaterial(): THREE.MeshBasicMaterial {
  if (bollardHaloMat) return bollardHaloMat;
  let tex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      grad.addColorStop(0, 'rgba(255, 226, 140, 0.95)');
      grad.addColorStop(0.55, 'rgba(255, 200, 96, 0.35)');
      grad.addColorStop(1, 'rgba(255, 190, 80, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  bollardHaloMat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffd27d,
    transparent: true,
    opacity: 0.32 * lastLivingNightness,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    visible: lastLivingNightness >= 0.15,
  });
  return bollardHaloMat;
}

/** Pure helper: rhythmic aviation red beacon brightness (0 when day, 0.25..1.0 pulsing at dusk/night) */
export function aviationBeaconPulse(nightness: number, elapsedTime: number): number {
  const k = Math.max(0, Math.min(1, nightness));
  if (k < 0.15) return 0;
  const wave = 0.5 + 0.5 * Math.sin(elapsedTime * 2.4);
  return k * (0.28 + 0.72 * wave * wave);
}

/** Plans red rooftop aviation obstacle warning beacons on tall apartment & office towers (>= 25m) */
export function planChunkAviationBeacons(chunk: ChunkData): AviationBeaconPlacement[] {
  const out: AviationBeaconPlacement[] = [];
  let buildingsCount = 0;
  for (const b of chunk.buildings) {
    if (buildingsCount >= MAX_BEACON_BUILDINGS_PER_CHUNK) break;
    if (b.height < AVIATION_BEACON_MIN_HEIGHT_M || b.pts.length < 3) continue;
    buildingsCount++;
    const y = b.height + 0.46;
    const span = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ);
    if (span >= 18) {
      // Place beacons at two opposite roof corners (furthest from centroid and opposite vertex)
      let bestIdx = 0;
      let bestDist = -1;
      for (let i = 0; i < b.pts.length; i++) {
        const d = Math.hypot(b.pts[i][0] - b.cx, b.pts[i][1] - b.cz);
        if (d > bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const p0 = b.pts[bestIdx];
      let oppIdx = bestIdx;
      let oppDist = -1;
      for (let i = 0; i < b.pts.length; i++) {
        const d = Math.hypot(b.pts[i][0] - p0[0], b.pts[i][1] - p0[1]);
        if (d > oppDist) {
          oppDist = d;
          oppIdx = i;
        }
      }
      const p1 = b.pts[oppIdx];
      // Inset slightly (0.45m) inside roof parapet edge
      for (const [px, pz] of [p0, p1]) {
        const dx = b.cx - px;
        const dz = b.cz - pz;
        const dl = Math.hypot(dx, dz) || 1;
        out.push({ x: px + (dx / dl) * 0.45, y, z: pz + (dz / dl) * 0.45 });
      }
    } else {
      out.push({ x: b.cx, y, z: b.cz });
    }
  }
  return out;
}

/** True when municipal crosswalk sunshade parasols should be spread open (fair spring/summer/autumn weather) */
export function shouldOpenCrosswalkParasol(weather: WeatherMode, season: SeasonId | null): boolean {
  if (season === 'winter') return false;
  return weather === 'clear' || weather === 'cloudy';
}

function insideAnyBuilding(x: number, z: number, buildings: readonly OsmBuildingData[], pad = 0.8): boolean {
  for (const b of buildings) {
    if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) {
      return true;
    }
  }
  return false;
}

/** Plans municipal crosswalk sunshade parasols beside signalized intersections in one chunk */
export function planChunkParasols(
  chunk: ChunkData,
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  curbOffset?: (x: number, z: number) => number,
): ParasolPlacement[] {
  const out: ParasolPlacement[] = [];
  const seenNodes = new Set<number>();

  for (const e of edges) {
    if (out.length >= MAX_PARASOLS_PER_CHUNK) break;
    if (e.bridge || e.tunnel || e.width < 8) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 16) continue;
    const fx = dx / len;
    const fz = dz / len;
    const rx = -fz;
    const rz = fx;

    for (const [node, dirSign] of [
      [a, 1],
      [b, -1],
    ] as const) {
      if (out.length >= MAX_PARASOLS_PER_CHUNK) break;
      if (!node.isSignal || seenNodes.has(node.id)) continue;
      seenNodes.add(node.id);
      if (out.some((p) => Math.hypot(p.x - node.x, p.z - node.z) < 42)) continue;

      const along = Math.min(len * 0.42, e.width * 0.55 + 4.8);
      const lat = e.width / 2 + 1.95;
      // Try right corner then left corner beside the crosswalk
      for (const side of [1, -1]) {
        const px = node.x + fx * dirSign * along + rx * side * lat;
        const pz = node.z + fz * dirSign * along + rz * side * lat;
        if (curbOffset && curbOffset(px, pz) < 0.85) continue;
        if (insideAnyBuilding(px, pz, chunk.buildings, 1.3)) continue;
        out.push({
          x: px,
          z: pz,
          colorIdx: Math.floor(hash01(px, pz, 91) * PARASOL_COLORS.length),
        });
        break;
      }
    }
  }
  return out;
}

/** Plans yellow pedestrian safety guardrail spans along curbs within SCHOOL_ZONE_M of schools/daycares */
export function planChunkSchoolFences(
  chunk: ChunkData,
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  curbOffset?: (x: number, z: number) => number,
): FenceSpanPlacement[] {
  const schools = chunk.buildings.filter((b) => SCHOOL_NAME_RE.test(b.name));
  if (schools.length === 0) return [];
  const out: FenceSpanPlacement[] = [];

  for (const e of edges) {
    if (out.length >= MAX_FENCE_SPANS_PER_CHUNK) break;
    if (e.bridge || e.tunnel || e.width < 6.5) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) continue;
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    if (!schools.some((s) => Math.hypot(s.cx - midX, s.cz - midZ) <= SCHOOL_ZONE_M)) continue;

    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const trim = 8.5;
    if (len < trim * 2 + 6) continue;
    const fx = dx / len;
    const fz = dz / len;
    const rx = -fz;
    const rz = fx;
    const spanLen = Math.min(20, len - trim * 2);
    const s0 = (len - spanLen) / 2;
    const s1 = s0 + spanLen;
    const lat = e.width / 2 + 0.55;

    for (const side of [1, -1]) {
      if (out.length >= MAX_FENCE_SPANS_PER_CHUNK) break;
      const ax = a.x + fx * s0 + rx * side * lat;
      const az = a.z + fz * s0 + rz * side * lat;
      const bx = a.x + fx * s1 + rx * side * lat;
      const bz = a.z + fz * s1 + rz * side * lat;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if (curbOffset && (curbOffset(ax, az) < 0.25 || curbOffset(mx, mz) < 0.25 || curbOffset(bx, bz) < 0.25)) {
        continue;
      }
      if (insideAnyBuilding(mx, mz, chunk.buildings, 0.5)) continue;
      out.push({ ax, az, bx, bz });
    }
  }
  return out;
}

/** Classifies a named civic / school / medical building into its Korean plaque theme */
export function classifyCivicBuilding(name: string): 'school' | 'medical' | 'civic' | null {
  if (!name || !CIVIC_BUILDING_RE.test(name)) return null;
  if (/초등학교|중학교|고등학교|대학교|유치원|어린이집/.test(name)) return 'school';
  if (/병원|보건소/.test(name)) return 'medical';
  return 'civic';
}

/** Plans entrance plaques for named schools, civic halls, libraries, and hospitals in one chunk */
export function planChunkCivicPlaques(
  chunk: ChunkData,
  curbOffset?: (x: number, z: number) => number,
): CivicPlaquePlacement[] {
  const out: CivicPlaquePlacement[] = [];
  for (const b of chunk.buildings) {
    if (out.length >= MAX_PLAQUES_PER_CHUNK) break;
    const cleanName = b.name?.trim();
    if (!cleanName || b.height < 5 || b.pts.length < 3) continue;
    const category = classifyCivicBuilding(cleanName);
    if (!category) continue;

    const pts = signedArea(b.pts) > 0 ? b.pts : [...b.pts].reverse();
    let best: { mx: number; mz: number; nx: number; nz: number; len: number; score: number } | null = null;
    for (let i = 0; i < pts.length; i++) {
      const [px, pz] = pts[i];
      const [qx, qz] = pts[(i + 1) % pts.length];
      const dx = qx - px;
      const dz = qz - pz;
      const len = Math.hypot(dx, dz);
      if (len < 4.5) continue;
      const nx = dz / len;
      const nz = -dx / len;
      const mx = (px + qx) / 2;
      const mz = (pz + qz) / 2;
      const roadDist = curbOffset ? curbOffset(mx + nx * 2.5, mz + nz * 2.5) : 50 - len;
      const score = roadDist - Math.min(len, 24) * 0.25;
      if (!best || score < best.score) best = { mx, mz, nx, nz, len, score };
    }
    if (!best) continue;

    const w = Math.min(7.2, Math.max(3.2, best.len * 0.44));
    const y0 = Math.min(b.height - 1.5, 4.15);
    const y1 = Math.min(b.height - 0.35, y0 + 1.15);
    if (y1 - y0 < 0.7) continue;

    out.push({
      name: cleanName.slice(0, 14),
      category,
      x: best.mx,
      z: best.mz,
      nx: best.nx,
      nz: best.nz,
      w,
      y0,
      y1,
    });
  }
  return out;
}

/** Standard ray-casting point-in-polygon test in XZ plane */
function pointInPolygon(x: number, z: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function insideAnyWater(x: number, z: number, chunk: ChunkData): boolean {
  for (const w of chunk.waters) {
    if (w.pts.length >= 3 && pointInPolygon(x, z, w.pts)) return true;
  }
  return false;
}

/** Plans Korean park pavilions (정자), wooden benches, and pathway bollard lamps inside chunk park polygons */
export function planChunkParkProps(
  chunk: ChunkData,
  curbOffset?: (x: number, z: number) => number,
): ParkPropPlacement[] {
  if (chunk.parks.length === 0) return [];
  const out: ParkPropPlacement[] = [];

  for (const park of chunk.parks) {
    if (out.length >= MAX_PARK_PROPS_PER_CHUNK) break;
    if (park.pts.length < 3) continue;
    const area = Math.abs(signedArea(park.pts));
    if (area < 120) continue;

    let sumX = 0;
    let sumZ = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [px, pz] of park.pts) {
      sumX += px;
      sumZ += pz;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    const cx = sumX / park.pts.length;
    const cz = sumZ / park.pts.length;
    const span = Math.min(maxX - minX, maxZ - minZ);
    if (span < 10) continue;

    const isClear = (x: number, z: number, minGap: number, bldgPad: number): boolean => {
      if (!pointInPolygon(x, z, park.pts)) return false;
      if (insideAnyBuilding(x, z, chunk.buildings, bldgPad)) return false;
      if (insideAnyWater(x, z, chunk)) return false;
      if (curbOffset && curbOffset(x, z) < 1.8) return false;
      return !out.some((p) => Math.hypot(p.x - x, p.z - z) < minGap);
    };

    // Large parks get a traditional wooden park pavilion (정자) near the center
    if (area >= 480 && out.length < MAX_PARK_PROPS_PER_CHUNK) {
      const h = hash01(cx, cz, 31) * Math.PI * 2;
      if (isClear(cx, cz, 8, 3.0)) {
        out.push({ kind: 'pavilion', x: cx, z: cz, heading: h });
      }
    }

    // Ring of wooden benches & low pathway bollard lamps inside the park
    const radius = Math.min(span * 0.34, 18);
    const count = area >= 1200 ? 6 : area >= 400 ? 4 : 2;
    const baseAngle = hash01(cx, cz, 57) * Math.PI * 2;
    for (let i = 0; i < count && out.length < MAX_PARK_PROPS_PER_CHUNK; i++) {
      const ang = baseAngle + (i / count) * Math.PI * 2;
      const r = radius * (0.65 + 0.3 * hash01(cx + i * 7, cz - i * 5, 73));
      const px = cx + Math.cos(ang) * r;
      const pz = cz + Math.sin(ang) * r;
      const kind: ParkPropPlacement['kind'] = i % 2 === 0 ? 'bench' : 'bollard_lamp';
      if (!isClear(px, pz, 5.2, 1.8)) continue;
      // Benches face inward toward the park center
      const heading = Math.atan2(cx - px, cz - pz);
      out.push({ kind, x: px, z: pz, heading });
    }
  }
  return out;
}

/** Plans Korean sidewalk/alley utility props: KEPCO green electrical boxes, clothing donation bins & vending machines */
export function planChunkAlleyUtilities(
  chunk: ChunkData,
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  curbOffset?: (x: number, z: number) => number,
): AlleyUtilityPlacement[] {
  const out: AlleyUtilityPlacement[] = [];

  for (const e of edges) {
    if (out.length >= MAX_UTILITIES_PER_CHUNK) break;
    if (e.bridge || e.tunnel || e.width < 5) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 22) continue;

    const fx = dx / len;
    const fz = dz / len;
    const rx = -fz;
    const rz = fx;
    const lat = e.width / 2 + 1.2;

    // Sample 1 deterministic curbside point per edge (avoiding intersection corners)
    const t = 0.28 + hash01(a.x + b.x, a.z + b.z, 113) * 0.44;
    const side = hash01(a.x, b.z, 127) > 0.5 ? 1 : -1;
    const px = a.x + dx * t + rx * side * lat;
    const pz = a.z + dz * t + rz * side * lat;

    if (curbOffset && curbOffset(px, pz) < 0.45) continue;
    if (insideAnyBuilding(px, pz, chunk.buildings, 0.85)) continue;
    if (insideAnyWater(px, pz, chunk)) continue;
    if (out.some((u) => Math.hypot(u.x - px, u.z - pz) < 20)) continue;

    // Front (+Z) faces the street
    const heading = Math.atan2(-side * rx, -side * rz);
    const pick = hash01(px, pz, 149);
    let kind: AlleyUtilityPlacement['kind'];
    if (e.width >= 10) {
      kind = pick < 0.55 ? 'kepco_box' : pick < 0.85 ? 'vending_machine' : 'clothing_bin';
    } else {
      kind = pick < 0.42 ? 'clothing_bin' : pick < 0.78 ? 'kepco_box' : 'vending_machine';
    }
    out.push({
      kind,
      x: px,
      z: pz,
      heading,
      variant: Math.floor(hash01(px, pz, 163) * 4),
    });
  }
  return out;
}

/** Emits a Y-rotated box (local +Z faces heading, local +X is right-handed perpendicular) into a vertex-coloured GeoBuffer */
function addRotatedBox(
  buf: GeoBuffer,
  cx: number,
  cz: number,
  heading: number,
  lx: number,
  y0: number,
  lz: number,
  w: number,
  h: number,
  d: number,
): void {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const fx = s;
  const fz = c;
  const rx = c;
  const rz = -s;

  const ox = cx + rx * lx + fx * lz;
  const oz = cz + rz * lx + fz * lz;
  const hw = w / 2;
  const hd = d / 2;
  const y1 = y0 + h;

  const pt = (sx: number, sy: number, sz: number): [number, number, number] => [
    ox + rx * (sx * hw) + fx * (sz * hd),
    sy,
    oz + rz * (sx * hw) + fz * (sz * hd),
  ];

  const quad = (
    a: [number, number, number],
    b: [number, number, number],
    cc: [number, number, number],
    dd: [number, number, number],
    nx: number,
    ny: number,
    nz: number,
  ) => {
    buf.vertex(a[0], a[1], a[2], nx, ny, nz, 0, 0);
    buf.vertex(b[0], b[1], b[2], nx, ny, nz, 0, 0);
    buf.vertex(cc[0], cc[1], cc[2], nx, ny, nz, 0, 0);
    buf.vertex(a[0], a[1], a[2], nx, ny, nz, 0, 0);
    buf.vertex(cc[0], cc[1], cc[2], nx, ny, nz, 0, 0);
    buf.vertex(dd[0], dd[1], dd[2], nx, ny, nz, 0, 0);
  };

  const fbl = pt(-1, y0, 1);
  const fbr = pt(1, y0, 1);
  const ftr = pt(1, y1, 1);
  const ftl = pt(-1, y1, 1);
  const bbl = pt(-1, y0, -1);
  const bbr = pt(1, y0, -1);
  const btr = pt(1, y1, -1);
  const btl = pt(-1, y1, -1);

  // +Z front, -Z back, +X right, -X left, +Y top
  quad(fbl, fbr, ftr, ftl, fx, 0, fz);
  quad(bbr, bbl, btl, btr, -fx, 0, -fz);
  quad(fbr, bbr, btr, ftr, rx, 0, rz);
  quad(bbl, fbl, ftl, btl, -rx, 0, -rz);
  quad(ftl, ftr, btr, btl, 0, 1, 0);
}

/** Emits a Korean park pavilion (정자), wooden park bench, or pathway bollard lamp (glow cap -> bollardGlowBuf) */
function emitParkProp(
  buf: GeoBuffer,
  p: ParkPropPlacement,
  bollardGlowBuf?: GeoBuffer,
  bollardHaloBuf?: GeoBuffer,
): void {
  const { x, z, heading } = p;
  if (p.kind === 'pavilion') {
    // Stone plinth & warm raised timber deck
    buf.color.copy(CONCRETE_BASE);
    addRotatedBox(buf, x, z, heading, 0, 0, 0, 3.6, 0.22, 3.6);
    buf.color.copy(WOOD_WARM);
    addRotatedBox(buf, x, z, heading, 0, 0.22, 0, 3.3, 0.22, 3.3);
    // 4 timber corner columns
    buf.color.copy(WOOD_DARK);
    for (const px of [-1.42, 1.42]) {
      for (const pz of [-1.42, 1.42]) {
        addRotatedBox(buf, x, z, heading, px, 0.44, pz, 0.2, 2.35, 0.2);
      }
    }
    // Perimeter timber benches on 3 sides (open front step)
    buf.color.copy(WOOD_LIGHT);
    addRotatedBox(buf, x, z, heading, 0, 0.44, -1.32, 2.7, 0.36, 0.48);
    addRotatedBox(buf, x, z, heading, -1.32, 0.44, 0, 0.48, 0.36, 2.4);
    addRotatedBox(buf, x, z, heading, 1.32, 0.44, 0, 0.48, 0.36, 2.4);
    // Top eave crossbeams + stepped traditional Korean slate hip roof
    buf.color.copy(WOOD_DARK);
    addRotatedBox(buf, x, z, heading, 0, 2.74, 0, 3.45, 0.16, 3.45);
    buf.color.copy(ROOF_SLATE);
    addRotatedBox(buf, x, z, heading, 0, 2.88, 0, 4.15, 0.24, 4.15);
    buf.color.copy(ROOF_CAP);
    addRotatedBox(buf, x, z, heading, 0, 3.12, 0, 2.95, 0.28, 2.95);
    buf.color.copy(ROOF_SLATE);
    addRotatedBox(buf, x, z, heading, 0, 3.4, 0, 1.65, 0.26, 1.65);
    buf.color.copy(WOOD_WARM);
    addRotatedBox(buf, x, z, heading, 0, 3.66, 0, 0.36, 0.18, 0.36);
    return;
  }

  if (p.kind === 'bench') {
    // Cast-iron legs
    buf.color.copy(IRON_DARK);
    addRotatedBox(buf, x, z, heading, -0.68, 0, 0, 0.08, 0.44, 0.46);
    addRotatedBox(buf, x, z, heading, 0.68, 0, 0, 0.08, 0.44, 0.46);
    // Backrest uprights
    addRotatedBox(buf, x, z, heading, -0.68, 0.44, -0.22, 0.07, 0.44, 0.07);
    addRotatedBox(buf, x, z, heading, 0.68, 0.44, -0.22, 0.07, 0.44, 0.07);
    // Warm cedar seat slats & backrest slats
    buf.color.copy(WOOD_WARM);
    addRotatedBox(buf, x, z, heading, 0, 0.44, 0.02, 1.62, 0.07, 0.46);
    buf.color.copy(WOOD_LIGHT);
    addRotatedBox(buf, x, z, heading, 0, 0.62, -0.2, 1.62, 0.12, 0.06);
    addRotatedBox(buf, x, z, heading, 0, 0.78, -0.2, 1.62, 0.12, 0.06);
    return;
  }

  // Park pathway bollard lamp (공원 볼라드 등): dark post in baseBuf, night-glow lantern + warm ground halo separately!
  buf.color.copy(IRON_DARK);
  addRotatedBox(buf, x, z, heading, 0, 0, 0, 0.24, 0.12, 0.24);
  addRotatedBox(buf, x, z, heading, 0, 0.12, 0, 0.16, 0.62, 0.16);
  if (bollardGlowBuf) {
    addRotatedBox(bollardGlowBuf, x, z, heading, 0, 0.74, 0, 0.16, 0.18, 0.16);
  } else {
    buf.color.copy(LAMP_GLOW);
    addRotatedBox(buf, x, z, heading, 0, 0.74, 0, 0.15, 0.18, 0.15);
  }
  buf.color.copy(IRON_DARK);
  addRotatedBox(buf, x, z, heading, 0, 0.92, 0, 0.22, 0.07, 0.22);

  if (bollardHaloBuf) {
    const r = 1.45;
    const y = 0.06;
    bollardHaloBuf.vertex(x - r, y, z + r, 0, 1, 0, 0, 0);
    bollardHaloBuf.vertex(x + r, y, z + r, 0, 1, 0, 1, 0);
    bollardHaloBuf.vertex(x + r, y, z - r, 0, 1, 0, 1, 1);
    bollardHaloBuf.vertex(x - r, y, z + r, 0, 1, 0, 0, 0);
    bollardHaloBuf.vertex(x + r, y, z - r, 0, 1, 0, 1, 1);
    bollardHaloBuf.vertex(x - r, y, z - r, 0, 1, 0, 0, 1);
  }
}

/** Emits a KEPCO green utility box (한전 배전함), clothing donation bin (의류수거함), or beverage vending machine (자판기) */
function emitAlleyUtility(buf: GeoBuffer, u: AlleyUtilityPlacement): void {
  const { x, z, heading, variant } = u;
  if (u.kind === 'kepco_box') {
    // Concrete base plinth
    buf.color.copy(CONCRETE_BASE);
    addRotatedBox(buf, x, z, heading, 0, 0, 0, 1.32, 0.24, 0.92);
    // Matte green steel transformer cabinet
    buf.color.copy(KEPCO_GREEN);
    addRotatedBox(buf, x, z, heading, 0, 0.24, 0, 1.18, 1.24, 0.78);
    // Overhanging rain cap roof
    buf.color.copy(KEPCO_DARK);
    addRotatedBox(buf, x, z, heading, 0, 1.48, 0, 1.28, 0.12, 0.88);
    // Front door divider & ventilation louver strip
    addRotatedBox(buf, x, z, heading, 0, 0.34, 0.4, 0.05, 1.04, 0.03);
    addRotatedBox(buf, x, z, heading, -0.3, 0.44, 0.4, 0.38, 0.24, 0.03);
    addRotatedBox(buf, x, z, heading, 0.3, 0.44, 0.4, 0.38, 0.24, 0.03);
    // Yellow KEPCO high-voltage warning badge
    buf.color.copy(KEPCO_WARN);
    addRotatedBox(buf, x, z, heading, 0.28, 1.04, 0.4, 0.24, 0.24, 0.03);
    return;
  }

  if (u.kind === 'clothing_bin') {
    // Feet
    buf.color.copy(IRON_DARK);
    addRotatedBox(buf, x, z, heading, -0.34, 0, 0, 0.1, 0.12, 0.62);
    addRotatedBox(buf, x, z, heading, 0.34, 0, 0, 0.1, 0.12, 0.62);
    // Emerald green steel body
    buf.color.copy(CLOTHING_GREEN);
    addRotatedBox(buf, x, z, heading, 0, 0.12, 0, 0.88, 1.36, 0.68);
    // Sloped dark-green rain overhang
    buf.color.copy(CLOTHING_ROOF);
    addRotatedBox(buf, x, z, heading, 0, 1.48, 0.04, 0.96, 0.14, 0.78);
    // Front drop-slot hood + white instruction sign panel
    buf.color.copy(IRON_DARK);
    addRotatedBox(buf, x, z, heading, 0, 1.16, 0.36, 0.62, 0.18, 0.1);
    buf.color.copy(WHITE_LABEL);
    addRotatedBox(buf, x, z, heading, 0, 0.56, 0.35, 0.62, 0.44, 0.03);
    return;
  }

  // Korean street beverage vending machine (자판기)
  const bodyColor = variant % 2 === 0 ? VENDING_RED : VENDING_BLUE;
  buf.color.copy(IRON_DARK);
  addRotatedBox(buf, x, z, heading, 0, 0, 0, 1.08, 0.08, 0.76);
  buf.color.copy(bodyColor);
  addRotatedBox(buf, x, z, heading, 0, 0.08, 0, 1.04, 1.78, 0.72);
  // Bright illuminated beverage display window
  buf.color.copy(VENDING_DISPLAY);
  addRotatedBox(buf, x, z, heading, 0, 0.92, 0.365, 0.86, 0.76, 0.03);
  // Tiny colored drink rows inside display
  buf.color.copy(VENDING_RED);
  addRotatedBox(buf, x, z, heading, 0, 1.44, 0.382, 0.76, 0.12, 0.02);
  buf.color.copy(CLOTHING_GREEN);
  addRotatedBox(buf, x, z, heading, 0, 1.22, 0.382, 0.76, 0.12, 0.02);
  buf.color.copy(VENDING_BLUE);
  addRotatedBox(buf, x, z, heading, 0, 1.0, 0.382, 0.76, 0.12, 0.02);
  // Dark pickup dispensing slot at bottom
  buf.color.copy(IRON_DARK);
  addRotatedBox(buf, x, z, heading, -0.06, 0.24, 0.365, 0.68, 0.28, 0.04);
  // Coin/card reader panel
  buf.color.copy(CONCRETE_BASE);
  addRotatedBox(buf, x, z, heading, 0.34, 0.64, 0.365, 0.18, 0.2, 0.03);
}

/** Emits an octagonal sunshade umbrella canopy (open) into a vertex-coloured GeoBuffer */
function emitOpenCanopy(buf: GeoBuffer, x: number, z: number, color: THREE.Color): void {
  const segs = 8;
  const r = 1.68;
  const rimY = 2.68;
  const peakY = 3.22;
  const valanceY = 2.46;

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = x + Math.cos(a0) * r;
    const z0 = z + Math.sin(a0) * r;
    const x1 = x + Math.cos(a1) * r;
    const z1 = z + Math.sin(a1) * r;
    const midA = (a0 + a1) / 2;
    const nx = Math.cos(midA);
    const nz = Math.sin(midA);

    // Top sloped triangular wedge (facing up-outward) + underside (visible when standing beneath it!)
    buf.color.copy(color);
    const upLen = Math.hypot(r, peakY - rimY) || 1;
    const unx = (nx * (peakY - rimY)) / upLen;
    const uny = r / upLen;
    const unz = (nz * (peakY - rimY)) / upLen;
    buf.vertex(x0, rimY, z0, unx, uny, unz, 0, 0);
    buf.vertex(x, peakY, z, unx, uny, unz, 0, 0);
    buf.vertex(x1, rimY, z1, unx, uny, unz, 0, 0);

    // Underside face
    buf.vertex(x1, rimY, z1, -unx, -uny, -unz, 0, 0);
    buf.vertex(x, peakY, z, -unx, -uny, -unz, 0, 0);
    buf.vertex(x0, rimY, z0, -unx, -uny, -unz, 0, 0);

    // Crisp white valance trim lip around the outer rim
    buf.color.copy(CANOPY_TRIM);
    buf.vertex(x0, valanceY, z0, nx, 0, nz, 0, 0);
    buf.vertex(x0, rimY, z0, nx, 0, nz, 0, 0);
    buf.vertex(x1, valanceY, z1, nx, 0, nz, 0, 0);
    buf.vertex(x1, valanceY, z1, nx, 0, nz, 0, 0);
    buf.vertex(x0, rimY, z0, nx, 0, nz, 0, 0);
    buf.vertex(x1, rimY, z1, nx, 0, nz, 0, 0);
  }
}

/** Emits a slim folded upright parasol sleeve (winter / rain / snow) */
function emitFoldedCanopy(buf: GeoBuffer, x: number, z: number, color: THREE.Color): void {
  buf.color.copy(color);
  addBox(buf, x, 1.05, z, 0.34, 1.85, 0.34);
  buf.color.copy(CANOPY_TRIM);
  addBox(buf, x, 2.86, z, 0.24, 0.16, 0.24);
}

/** Emits a Korean yellow school-zone safety guardrail + bollards along a curb span */
function emitFenceSpan(buf: GeoBuffer, span: FenceSpanPlacement): void {
  const dx = span.bx - span.ax;
  const dz = span.bz - span.az;
  const len = Math.hypot(dx, dz);
  if (len < 2) return;
  const ux = dx / len;
  const uz = dz / len;
  const nx = -uz;
  const nz = ux;
  const posts = Math.max(2, Math.round(len / 2.4) + 1);

  for (let i = 0; i < posts; i++) {
    const t = i / (posts - 1);
    const px = span.ax + dx * t;
    const pz = span.az + dz * t;
    buf.color.copy(i % 2 === 0 ? FENCE_YELLOW : FENCE_DARK);
    addBox(buf, px, 0, pz, 0.11, 1.02, 0.11);
  }

  // Horizontal yellow top & mid rails connecting the posts (oriented along u = (ux, uz))
  const emitBar = (y0: number, y1: number, ht: number, col: THREE.Color) => {
    buf.color.copy(col);
    const aL: [number, number] = [span.ax - nx * ht, span.az - nz * ht];
    const aR: [number, number] = [span.ax + nx * ht, span.az + nz * ht];
    const bL: [number, number] = [span.bx - nx * ht, span.bz - nz * ht];
    const bR: [number, number] = [span.bx + nx * ht, span.bz + nz * ht];
    // Top face
    buf.vertex(aL[0], y1, aL[1], 0, 1, 0, 0, 0);
    buf.vertex(bL[0], y1, bL[1], 0, 1, 0, 0, 0);
    buf.vertex(bR[0], y1, bR[1], 0, 1, 0, 0, 0);
    buf.vertex(aL[0], y1, aL[1], 0, 1, 0, 0, 0);
    buf.vertex(bR[0], y1, bR[1], 0, 1, 0, 0, 0);
    buf.vertex(aR[0], y1, aR[1], 0, 1, 0, 0, 0);
    // Two long side faces
    for (const [pA, pB, snx, snz] of [
      [aR, bR, nx, nz],
      [bL, aL, -nx, -nz],
    ] as const) {
      buf.vertex(pA[0], y0, pA[1], snx, 0, snz, 0, 0);
      buf.vertex(pB[0], y0, pB[1], snx, 0, snz, 0, 0);
      buf.vertex(pB[0], y1, pB[1], snx, 0, snz, 0, 0);
      buf.vertex(pA[0], y0, pA[1], snx, 0, snz, 0, 0);
      buf.vertex(pB[0], y1, pB[1], snx, 0, snz, 0, 0);
      buf.vertex(pA[0], y1, pA[1], snx, 0, snz, 0, 0);
    }
  };
  emitBar(0.9, 1.0, 0.045, FENCE_YELLOW);
  emitBar(0.48, 0.56, 0.038, FENCE_YELLOW);
}

function buildCivicPlaqueMesh(plaques: readonly CivicPlaquePlacement[]): { mesh: THREE.Mesh; dispose: () => void } {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const rows = Math.max(1, plaques.length);

  plaques.forEach((p, i) => {
    const v1 = 1 - i / rows;
    const v0 = 1 - (i + 1) / rows;
    const rx = p.nz;
    const rz = -p.nx;
    const hw = p.w / 2;
    const cx = p.x + p.nx * PLAQUE_OUT_M;
    const cz = p.z + p.nz * PLAQUE_OUT_M;
    const bl: [number, number, number] = [cx - rx * hw, p.y0, cz - rz * hw];
    const br: [number, number, number] = [cx + rx * hw, p.y0, cz + rz * hw];
    const tr: [number, number, number] = [cx + rx * hw, p.y1, cz + rz * hw];
    const tl: [number, number, number] = [cx - rx * hw, p.y1, cz - rz * hw];
    for (const [pt, u, v] of [
      [bl, 0, v0],
      [br, 1, v0],
      [tr, 1, v1],
      [bl, 0, v0],
      [tr, 1, v1],
      [tl, 0, v1],
    ] as Array<[[number, number, number], number, number]>) {
      pos.push(pt[0], pt[1], pt[2]);
      nor.push(p.nx, 0, p.nz);
      uv.push(u, v);
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();

  const canvas = document.createElement('canvas');
  canvas.width = PLAQUE_ATLAS_W;
  canvas.height = PLAQUE_ROW_H * rows;
  const g = canvas.getContext('2d')!;
  plaques.forEach((p, i) => {
    const y = i * PLAQUE_ROW_H;
    const palette =
      p.category === 'school'
        ? { bg: '#065f46', accent: '#fde047', text: '#ffffff', icon: '🏫' }
        : p.category === 'medical'
          ? { bg: '#0369a1', accent: '#ffffff', text: '#ffffff', icon: '✚' }
          : { bg: '#1e293b', accent: '#fbbf24', text: '#f8fafc', icon: '🏛' };

    g.fillStyle = palette.bg;
    g.fillRect(0, y, PLAQUE_ATLAS_W, PLAQUE_ROW_H);
    g.strokeStyle = palette.accent;
    g.lineWidth = 6;
    g.strokeRect(6, y + 6, PLAQUE_ATLAS_W - 12, PLAQUE_ROW_H - 12);

    g.fillStyle = palette.accent;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 40px sans-serif';
    g.fillText(palette.icon, 56, y + PLAQUE_ROW_H / 2 + 2);

    g.fillStyle = palette.text;
    let size = 44;
    const maxW = PLAQUE_ATLAS_W - 116;
    g.font = `900 ${size}px sans-serif`;
    while (size > 22 && g.measureText(p.name).width > maxW) {
      size -= 2;
      g.font = `900 ${size}px sans-serif`;
    }
    g.fillText(p.name, 96 + maxW / 2, y + PLAQUE_ROW_H / 2 + 2, maxW);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0.2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}

interface LiveLivingChunk {
  group: THREE.Group;
  openCanopy: THREE.Mesh | null;
  foldedCanopy: THREE.Mesh | null;
  dispose: () => void;
}

export class StreetLivingProps {
  public readonly root = new THREE.Group();
  private readonly edgesByChunk = new Map<string, OsmGraphEdge[]>();
  private readonly live = new Map<string, LiveLivingChunk>();
  private lastKey = '';
  private parasolsOpen = true;

  constructor(
    parent: THREE.Object3D,
    private readonly nodes: readonly OsmGraphNode[],
    edges: readonly OsmGraphEdge[],
    spec: ChunkGridSpec,
    private readonly curbOffset?: (x: number, z: number) => number,
  ) {
    this.root.name = 'street_living_props';
    parent.add(this.root);
    for (const e of edges) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      if (!a || !b) continue;
      const c = chunkCoordOf(spec, (a.x + b.x) / 2, (a.z + b.z) / 2);
      const key = chunkKey(c.ix, c.iz);
      let arr = this.edgesByChunk.get(key);
      if (!arr) this.edgesByChunk.set(key, (arr = []));
      arr.push(e);
    }
  }

  public get count(): number {
    return this.live.size;
  }

  public get areParasolsOpen(): boolean {
    return this.parasolsOpen;
  }

  /** Toggles crosswalk parasols open (fair spring-autumn) or folded (winter / rain / snow) */
  public setConditions(weather: WeatherMode, season: SeasonId | null): void {
    const open = shouldOpenCrosswalkParasol(weather, season);
    if (open === this.parasolsOpen) return;
    this.parasolsOpen = open;
    for (const v of this.live.values()) {
      if (v.openCanopy) v.openCanopy.visible = open;
      if (v.foldedCanopy) v.foldedCanopy.visible = !open;
    }
  }

  /** Smoothly lights park bollard lamps and pulses high-rise rooftop red aviation beacons from dusk to night (O(1)) */
  public setNightness(nightness: number, elapsedTime = 0): void {
    const k = Math.max(0, Math.min(1, nightness));
    lastLivingNightness = k;
    BOLLARD_GLOW_MAT.emissiveIntensity = 2.6 * k;
    if (bollardHaloMat) {
      bollardHaloMat.visible = k >= 0.15;
      bollardHaloMat.opacity = 0.34 * k;
    }
    const pulse = aviationBeaconPulse(k, elapsedTime);
    AVIATION_BEACON_MAT.visible = pulse > 0;
    if (pulse > 0) {
      AVIATION_BEACON_MAT.color.setRGB(pulse * 1.4, pulse * 0.12, pulse * 0.1);
    }
  }

  /** True when night-only rooftop aviation beacons are currently active */
  public get areBeaconsLit(): boolean {
    return AVIATION_BEACON_MAT.visible;
  }

  public update(ix: number, iz: number, version: number, getBuilt: () => readonly ChunkData[]): void {
    const key = `${ix},${iz},${version}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const built = getBuilt();
    const want = new Map<string, ChunkData>();
    for (const c of built) {
      if (Math.abs(c.ix - ix) <= 1 && Math.abs(c.iz - iz) <= 1) {
        want.set(chunkKey(c.ix, c.iz), c);
      }
    }

    for (const [k, v] of this.live) {
      if (want.has(k)) continue;
      v.group.removeFromParent();
      v.dispose();
      this.live.delete(k);
    }

    for (const [k, c] of want) {
      if (this.live.has(k)) continue;
      const edges = this.edgesByChunk.get(k) ?? [];
      const parasols = planChunkParasols(c, this.nodes, edges, this.curbOffset);
      const fences = planChunkSchoolFences(c, this.nodes, edges, this.curbOffset);
      const plaques = planChunkCivicPlaques(c, this.curbOffset);
      const parkProps = planChunkParkProps(c, this.curbOffset);
      const utilities = planChunkAlleyUtilities(c, this.nodes, edges, this.curbOffset);
      const beacons = planChunkAviationBeacons(c);
      if (
        parasols.length === 0 &&
        fences.length === 0 &&
        plaques.length === 0 &&
        parkProps.length === 0 &&
        utilities.length === 0 &&
        beacons.length === 0
      ) {
        continue;
      }

      const group = new THREE.Group();
      group.name = `living_props_${k}`;
      const disposers: Array<() => void> = [];

      // Static base props: parasol poles/bases + school-zone guardrails + park props + alley utilities (1 merged mesh!)
      const baseBuf = new GeoBuffer(true);
      const openBuf = new GeoBuffer(true);
      const foldedBuf = new GeoBuffer(true);
      const bollardGlowBuf = new GeoBuffer(false);
      const bollardHaloBuf = new GeoBuffer(false);
      const beaconBuf = new GeoBuffer(false);

      for (const p of parasols) {
        baseBuf.color.copy(BASE_COLOR);
        addBox(baseBuf, p.x, 0, p.z, 0.52, 0.18, 0.52);
        baseBuf.color.copy(POLE_COLOR);
        addBox(baseBuf, p.x, 0.18, p.z, 0.12, 2.8, 0.12);
        const col = PARASOL_COLORS[p.colorIdx % PARASOL_COLORS.length];
        emitOpenCanopy(openBuf, p.x, p.z, col);
        emitFoldedCanopy(foldedBuf, p.x, p.z, col);
      }
      for (const f of fences) {
        emitFenceSpan(baseBuf, f);
      }
      for (const pp of parkProps) {
        emitParkProp(baseBuf, pp, bollardGlowBuf, bollardHaloBuf);
      }
      for (const u of utilities) {
        emitAlleyUtility(baseBuf, u);
      }
      for (const bc of beacons) {
        // Dark rooftop antenna mast in baseBuf + glowing red aviation lantern in beaconBuf (night-only!)
        baseBuf.color.copy(IRON_DARK);
        addBox(baseBuf, bc.x, bc.y - 0.46, bc.z, 0.12, 0.46, 0.12);
        addBox(beaconBuf, bc.x, bc.y, bc.z, 0.36, 0.36, 0.36);
      }

      const baseGeo = baseBuf.toGeometry();
      if (baseGeo) {
        group.add(new THREE.Mesh(baseGeo, PROP_MAT));
        disposers.push(() => baseGeo.dispose());
      }
      const bollardGlowGeo = bollardGlowBuf.toGeometry();
      if (bollardGlowGeo) {
        group.add(new THREE.Mesh(bollardGlowGeo, BOLLARD_GLOW_MAT));
        disposers.push(() => bollardGlowGeo.dispose());
      }
      const bollardHaloGeo = bollardHaloBuf.toGeometry();
      if (bollardHaloGeo) {
        group.add(new THREE.Mesh(bollardHaloGeo, getBollardHaloMaterial()));
        disposers.push(() => bollardHaloGeo.dispose());
      }
      const beaconGeo = beaconBuf.toGeometry();
      if (beaconGeo) {
        group.add(new THREE.Mesh(beaconGeo, AVIATION_BEACON_MAT));
        disposers.push(() => beaconGeo.dispose());
      }

      let openCanopy: THREE.Mesh | null = null;
      let foldedCanopy: THREE.Mesh | null = null;
      const openGeo = openBuf.toGeometry();
      if (openGeo) {
        openCanopy = new THREE.Mesh(openGeo, PROP_MAT);
        openCanopy.visible = this.parasolsOpen;
        group.add(openCanopy);
        disposers.push(() => openGeo.dispose());
      }
      const foldedGeo = foldedBuf.toGeometry();
      if (foldedGeo) {
        foldedCanopy = new THREE.Mesh(foldedGeo, PROP_MAT);
        foldedCanopy.visible = !this.parasolsOpen;
        group.add(foldedCanopy);
        disposers.push(() => foldedGeo.dispose());
      }

      if (plaques.length > 0) {
        const builtPlaque = buildCivicPlaqueMesh(plaques);
        group.add(builtPlaque.mesh);
        disposers.push(builtPlaque.dispose);
      }

      excludeFromMirrors(group);
      this.root.add(group);
      freezeStatic(group);
      this.live.set(k, {
        group,
        openCanopy,
        foldedCanopy,
        dispose: () => {
          for (const d of disposers) d();
        },
      });
    }
  }
}
