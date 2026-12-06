/**
 * Chunk-streamed Korean street living props:
 *  1. Crosswalk sunshade parasols (횡단보도 그늘막 파라솔) — open on fair spring-autumn days, folded in winter/rain/snow!
 *  2. School-zone yellow pedestrian safety guardrails & bollards (어린이보호구역 노란 안전 펜스)
 *  3. Named school / civic hall / library / hospital entrance plaques (학교·관공서·병원 대형 현판)
 *
 * Built only for the 3x3 chunks around the player (merged per chunk, excluded from mirrors, frozen static,
 * skipped on "낮음" graphics quality, disposed on unload).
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

const MAX_PARASOLS_PER_CHUNK = 5;
const MAX_FENCE_SPANS_PER_CHUNK = 14;
const MAX_PLAQUES_PER_CHUNK = 12;
const PLAQUE_ATLAS_W = 512;
const PLAQUE_ROW_H = 112;
const PLAQUE_OUT_M = 0.14;

const PARASOL_COLORS = [0x047857, 0x1d4ed8, 0x0f766e, 0x1e40af].map((c) => new THREE.Color(c));
const POLE_COLOR = new THREE.Color(0x334155);
const BASE_COLOR = new THREE.Color(0x94a3b8);
const FENCE_YELLOW = new THREE.Color(0xfacc15);
const FENCE_DARK = new THREE.Color(0x1e293b);
const CANOPY_TRIM = new THREE.Color(0xf8fafc);

const PROP_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });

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
      if (parasols.length === 0 && fences.length === 0 && plaques.length === 0) continue;

      const group = new THREE.Group();
      group.name = `living_props_${k}`;
      const disposers: Array<() => void> = [];

      // Static base props: parasol poles/bases + school-zone yellow safety guardrails (1 merged mesh!)
      const baseBuf = new GeoBuffer(true);
      const openBuf = new GeoBuffer(true);
      const foldedBuf = new GeoBuffer(true);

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

      const baseGeo = baseBuf.toGeometry();
      if (baseGeo) {
        group.add(new THREE.Mesh(baseGeo, PROP_MAT));
        disposers.push(() => baseGeo.dispose());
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
