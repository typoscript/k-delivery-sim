/**
 * Chunk-streamed Korean street name signs (파란 도로명 표지판), school-zone 30 signs (어린이보호구역 30),
 * and one-way / do-not-enter signs (일방통행 · 진입금지) built directly from the real Suwon OSM road graph.
 *
 * Follows the StoreSigns / AptDongSigns pattern: only the 3x3 chunks around the player are built, with all poles
 * merged into 1 geometry and all sign faces merged into 1 atlas mesh per chunk (<= 2 draw calls per nearby chunk),
 * excluded from mirrors, frozen static, and disposed on unload.
 */
import * as THREE from 'three';
import type { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import { chunkCoordOf, chunkKey } from './ChunkGrid';
import type { ChunkData, ChunkGridSpec } from './OpenWorldTypes';
import { SCHOOL_ZONE_M } from './chunkRoads';
import { GeoBuffer, addBox } from './geoBuffer';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';

export type TrafficSignKind = 'street_name' | 'school_zone' | 'oneway' | 'no_entry';

export interface StreetTrafficSignPlacement {
  kind: TrafficSignKind;
  /** Label shown on the plate (road name for 'street_name') */
  label: string;
  /** Pole base position on the sidewalk (world x, z) */
  x: number;
  z: number;
  /** Outward face normal unit vector (pointing toward approaching drivers) */
  nx: number;
  nz: number;
  /** Plate width (m) */
  w: number;
  /** Plate bottom & top Y (m) */
  y0: number;
  y1: number;
}

const MAX_SIGNS_PER_CHUNK = 24;
const ATLAS_W = 256;
const ROW_H = 112;
const SIGN_THICKNESS = 0.04;
const SCHOOL_NAME_RE = /초등학교|유치원|어린이집/;

const POLE_MAT = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.45 });

/** Pure geometric planner for one chunk's street name, school zone 30, and one-way / no-entry signs */
export function planChunkTrafficSigns(
  chunk: ChunkData,
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  curbOffset?: (x: number, z: number) => number,
): StreetTrafficSignPlacement[] {
  const out: StreetTrafficSignPlacement[] = [];
  const schools = chunk.buildings
    .filter((b) => SCHOOL_NAME_RE.test(b.name))
    .map((b) => ({ x: b.cx, z: b.cz }));

  const tooClose = (x: number, z: number, minD: number, kind?: TrafficSignKind, label?: string) =>
    out.some((s) => {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < 4.5) return true; // never stack two poles on top of each other
      if (kind && s.kind === kind && d < minD) {
        if (!label || s.label === label) return true;
      }
      return false;
    });

  const isOffRoad = (x: number, z: number) => !curbOffset || curbOffset(x, z) >= 0.45;

  const tryPlaceOnApproach = (
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    edgeWidth: number,
    distFromTo: number,
    kind: TrafficSignKind,
    label: string,
    minGap: number,
    dims: { w: number; y0: number; y1: number },
  ): void => {
    if (out.length >= MAX_SIGNS_PER_CHUNK) return;
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    const len = Math.hypot(dx, dz);
    if (len < distFromTo + 4) return;
    const fx = dx / len;
    const fz = dz / len;
    // Right-hand side of travel direction f = (fx, fz): forward x up = (-fz, fx)
    const rx = -fz;
    const rz = fx;
    const along = len - distFromTo;
    const lat = edgeWidth / 2 + 1.05;
    const px = fromX + fx * along + rx * lat;
    const pz = fromZ + fz * along + rz * lat;
    if (!isOffRoad(px, pz)) return;
    if (tooClose(px, pz, minGap, kind, kind === 'street_name' ? label : undefined)) return;
    out.push({
      kind,
      label,
      x: px,
      z: pz,
      // Face back toward approaching drivers (-f)
      nx: -fx,
      nz: -fz,
      w: dims.w,
      y0: dims.y0,
      y1: dims.y1,
    });
  };

  // 1. Blue Korean Street Name Signs (도로명 표지판) near signalized / major junctions
  for (const e of edges) {
    if (out.length >= MAX_SIGNS_PER_CHUNK) break;
    const name = e.name?.trim();
    if (!name || e.bridge || e.tunnel) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) continue;
    const label = name.slice(0, 10);
    const dims = { w: Math.min(1.65, Math.max(1.05, label.length * 0.19 + 0.35)), y0: 2.7, y1: 3.16 };
    if (b.isSignal || e.isMajor) {
      tryPlaceOnApproach(a.x, a.z, b.x, b.z, e.width, 10.5, 'street_name', label, 75, dims);
    }
    if (!e.oneway && (a.isSignal || e.isMajor)) {
      tryPlaceOnApproach(b.x, b.z, a.x, a.z, e.width, 10.5, 'street_name', label, 75, dims);
    }
  }

  // 2. School Zone 30 Signs (어린이보호구역 30) on roads within SCHOOL_ZONE_M of schools/kindergartens
  if (schools.length > 0) {
    for (const e of edges) {
      if (out.length >= MAX_SIGNS_PER_CHUNK) break;
      if (e.bridge || e.tunnel) continue;
      const a = nodes[e.a];
      const b = nodes[e.b];
      if (!a || !b) continue;
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      if (!schools.some((s) => Math.hypot(s.x - midX, s.z - midZ) <= SCHOOL_ZONE_M)) continue;
      const dims = { w: 0.78, y0: 2.25, y1: 3.22 };
      tryPlaceOnApproach(a.x, a.z, b.x, b.z, e.width, 8.5, 'school_zone', '30', 38, dims);
      if (!e.oneway) {
        tryPlaceOnApproach(b.x, b.z, a.x, a.z, e.width, 8.5, 'school_zone', '30', 38, dims);
      }
    }
  }

  // 3. One-way (일방통행) & Do-Not-Enter (진입금지) signs on one-way side streets
  for (const e of edges) {
    if (out.length >= MAX_SIGNS_PER_CHUNK) break;
    if (!e.oneway || e.bridge || e.tunnel || e.width > 11.5) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 16) continue;
    const dims = { w: 0.66, y0: 2.32, y1: 3.06 };
    // Entrance (a -> b): blue one-way arrow facing drivers entering from a
    tryPlaceOnApproach(a.x, a.z, b.x, b.z, e.width, len - 5.5, 'oneway', '일방통행', 36, dims);
    // Exit (b -> a): red do-not-enter facing drivers who might turn in the wrong way from b
    tryPlaceOnApproach(b.x, b.z, a.x, a.z, e.width, len - 5.5, 'no_entry', '진입금지', 36, dims);
  }

  return out;
}

/** Builds merged front-face sign quad geometry (UV rows into the chunk's sign atlas) */
export function trafficSignFaceGeometry(signs: readonly StreetTrafficSignPlacement[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const rows = Math.max(1, signs.length);

  signs.forEach((s, i) => {
    const v1 = 1 - i / rows;
    const v0 = 1 - (i + 1) / rows;
    // Viewer faces along -n -> viewer's right = (-n) x up = (nz, -nx)
    const rx = s.nz;
    const rz = -s.nx;
    const hw = s.w / 2;
    const cx = s.x + s.nx * (SIGN_THICKNESS + 0.04);
    const cz = s.z + s.nz * (SIGN_THICKNESS + 0.04);
    const bl: [number, number, number] = [cx - rx * hw, s.y0, cz - rz * hw];
    const br: [number, number, number] = [cx + rx * hw, s.y0, cz + rz * hw];
    const tr: [number, number, number] = [cx + rx * hw, s.y1, cz + rz * hw];
    const tl: [number, number, number] = [cx - rx * hw, s.y1, cz - rz * hw];
    for (const [p, u, v] of [
      [bl, 0, v0],
      [br, 1, v0],
      [tr, 1, v1],
      [bl, 0, v0],
      [tr, 1, v1],
      [tl, 0, v1],
    ] as Array<[[number, number, number], number, number]>) {
      pos.push(p[0], p[1], p[2]);
      nor.push(s.nx, 0, s.nz);
      uv.push(u, v);
    }
  });

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** Builds merged steel poles + backing plates for all traffic signs in a chunk */
function trafficSignPoleGeometry(signs: readonly StreetTrafficSignPlacement[]): THREE.BufferGeometry | null {
  const buf = new GeoBuffer();
  for (const s of signs) {
    // Sleek galvanized steel pole
    addBox(buf, s.x, 0, s.z, 0.09, s.y1 - 0.04, 0.09);
    // Subtle dark backing quad behind the sign face (facing away from approaching drivers, -n)
    const rx = s.nz;
    const rz = -s.nx;
    const hw = s.w / 2;
    const bx = s.x + s.nx * 0.02;
    const bz = s.z + s.nz * 0.02;
    const p0: [number, number, number] = [bx + rx * hw, s.y0, bz + rz * hw];
    const p1: [number, number, number] = [bx - rx * hw, s.y0, bz - rz * hw];
    const p2: [number, number, number] = [bx - rx * hw, s.y1, bz - rz * hw];
    const p3: [number, number, number] = [bx + rx * hw, s.y1, bz + rz * hw];
    for (const p of [p0, p1, p2, p0, p2, p3]) {
      buf.vertex(p[0], p[1], p[2], -s.nx, 0, -s.nz, 0, 0);
    }
  }
  return buf.toGeometry();
}

function drawTrafficSignAtlas(signs: readonly StreetTrafficSignPlacement[]): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ROW_H * Math.max(1, signs.length);
  const g = canvas.getContext('2d')!;

  signs.forEach((s, i) => {
    const y = i * ROW_H;
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    if (s.kind === 'street_name') {
      // Authentic Korean royal-blue street name sign (도로명판)
      g.fillStyle = '#004ea2';
      g.fillRect(0, y, ATLAS_W, ROW_H);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 6;
      g.strokeRect(5, y + 5, ATLAS_W - 10, ROW_H - 10);
      // Right arrow + crisp Korean road name
      g.fillStyle = '#ffffff';
      let size = 44;
      g.font = `900 ${size}px sans-serif`;
      const maxW = ATLAS_W - 72;
      while (size > 22 && g.measureText(s.label).width > maxW) {
        size -= 2;
        g.font = `900 ${size}px sans-serif`;
      }
      g.fillText(s.label, (ATLAS_W - 36) / 2 + 8, y + ROW_H / 2 + 1, maxW);
      g.font = '900 42px sans-serif';
      g.fillText('→', ATLAS_W - 30, y + ROW_H / 2 + 1);
    } else if (s.kind === 'school_zone') {
      // Fluorescent Korean School Zone 30 sign (어린이보호구역 30)
      g.fillStyle = '#facc15';
      g.fillRect(0, y, ATLAS_W, ROW_H);
      g.strokeStyle = '#111827';
      g.lineWidth = 6;
      g.strokeRect(4, y + 4, ATLAS_W - 8, ROW_H - 8);
      // Red-ringed speed limit 30 circle on left/center
      const cx = 64;
      const cy = y + ROW_H / 2;
      g.fillStyle = '#dc2626';
      g.beginPath();
      g.arc(cx, cy, 38, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(cx, cy, 28, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111827';
      g.font = '900 34px sans-serif';
      g.fillText('30', cx, cy + 2);
      // Right text block
      g.fillStyle = '#111827';
      g.font = '900 26px sans-serif';
      g.fillText('어린이', 176, y + 36);
      g.fillText('보호구역', 176, y + 66);
      g.fillStyle = '#b91c1c';
      g.font = '900 18px sans-serif';
      g.fillText('천천히', 176, y + 94);
    } else if (s.kind === 'oneway') {
      // Korean blue One-Way sign (일방통행 ↑)
      g.fillStyle = '#0284c7';
      g.fillRect(0, y, ATLAS_W, ROW_H);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 6;
      g.strokeRect(5, y + 5, ATLAS_W - 10, ROW_H - 10);
      g.fillStyle = '#ffffff';
      g.font = '900 52px sans-serif';
      g.fillText('↑', 66, y + ROW_H / 2 + 2);
      g.font = '900 32px sans-serif';
      g.fillText('일방통행', 168, y + ROW_H / 2 + 2, 140);
    } else {
      // Korean Do-Not-Enter sign (진입금지 ⛔)
      g.fillStyle = '#ffffff';
      g.fillRect(0, y, ATLAS_W, ROW_H);
      g.strokeStyle = '#dc2626';
      g.lineWidth = 6;
      g.strokeRect(4, y + 4, ATLAS_W - 8, ROW_H - 8);
      const cx = 64;
      const cy = y + ROW_H / 2;
      g.fillStyle = '#dc2626';
      g.beginPath();
      g.arc(cx, cy, 38, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.fillRect(cx - 24, cy - 8, 48, 16);
      g.fillStyle = '#b91c1c';
      g.font = '900 30px sans-serif';
      g.fillText('진입금지', 174, y + ROW_H / 2 + 2, 136);
    }
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class StreetTrafficSigns {
  public readonly root = new THREE.Group();
  private readonly edgesByChunk = new Map<string, OsmGraphEdge[]>();
  private readonly live = new Map<string, { group: THREE.Group; dispose: () => void }>();
  private lastKey = '';

  constructor(
    parent: THREE.Object3D,
    private readonly nodes: readonly OsmGraphNode[],
    edges: readonly OsmGraphEdge[],
    spec: ChunkGridSpec,
    private readonly curbOffset?: (x: number, z: number) => number,
  ) {
    this.root.name = 'street_traffic_signs';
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
      const edges = this.edgesByChunk.get(k);
      if (!edges || edges.length === 0) continue;
      const signs = planChunkTrafficSigns(c, this.nodes, edges, this.curbOffset);
      if (signs.length === 0) continue;

      const group = new THREE.Group();
      group.name = `traffic_signs_${k}`;
      const faceGeo = trafficSignFaceGeometry(signs);
      const tex = drawTrafficSignAtlas(signs);
      const faceMat = new THREE.MeshLambertMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 0.22,
      });
      const faceMesh = new THREE.Mesh(faceGeo, faceMat);
      group.add(faceMesh);

      const poleGeo = trafficSignPoleGeometry(signs);
      if (poleGeo) {
        group.add(new THREE.Mesh(poleGeo, POLE_MAT));
      }

      excludeFromMirrors(group);
      this.root.add(group);
      freezeStatic(group);
      this.live.set(k, {
        group,
        dispose: () => {
          faceGeo.dispose();
          poleGeo?.dispose();
          faceMat.dispose();
          tex.dispose();
        },
      });
    }
  }
}
