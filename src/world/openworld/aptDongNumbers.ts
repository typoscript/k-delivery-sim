/**
 * Korean apartment dong number wall signage (아파트 대형 동 번호 도색): tall residential towers (> 16m) get bold
 * dong numbers ("101", "703", "1004"...) and a complex-consistent colour stripe painted high on up to two outer
 * walls right below the roof. Follows the StoreSigns pattern: only the 3x3 chunks around the player are built,
 * one canvas atlas and one mesh per chunk, excluded from mirrors and disposed on unload.
 */
import * as THREE from 'three';
import type { OsmDeliverySpot } from '../../data/suwonTypes';
import type { ChunkData } from './OpenWorldTypes';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';
import { hash01, signedArea } from './geoBuffer';

/** Outward offset from the apartment wall (m) to avoid z-fighting */
export const DONG_OUT_M = 0.09;
const MAX_SIGNS = 32;
const ATLAS_W = 256;
const ROW_H = 160;
/** Minimum height for an apartment tower to receive upper-wall dong signage (matches buildingWallCategory 'apt') */
const APT_MIN_HEIGHT_M = 16;
const APT_MIN_AREA_M2 = 120;
const MIN_WALL_LEN_M = 6.5;

/** Korean apartment brand accent stripe colours (shared per 140m complex grid cell) */
const BRAND_COLORS = ['#1d3557', '#14532d', '#7f1d1d', '#1e40af', '#9a3412', '#134e4a'];

export interface DongSignPlacement {
  /** Numeral label painted on the facade (e.g. "101", "703") */
  label: string;
  /** Midpoint of the host wall (world x, z) */
  x: number;
  z: number;
  /** Outward wall normal heading: nx = sin(h), nz = cos(h) */
  h: number;
  /** Panel width (m) */
  w: number;
  /** Panel bottom & top Y (m) */
  y0: number;
  y1: number;
  /** Complex colour palette index */
  colorIdx: number;
}

export type ResidenceHint = Pick<OsmDeliverySpot, 'name' | 'x' | 'z' | 'residenceKind'>;

/** Extracts a Korean dong number (e.g. "101동" -> "101", "래미안 703동" -> "703", bare "106" -> "106") */
export function extractDongNumber(name: string): string | null {
  if (!name) return null;
  const dong = name.match(/(\d{1,4})\s*동/);
  if (dong) return dong[1];
  const bare = name.match(/^\s*(\d{3,4})\s*$/);
  return bare ? bare[1] : null;
}

/**
 * Plans upper-wall dong number signs for all apartment towers in one chunk.
 * Prefers the building's own OSM dong name, then a nearby delivery apartment residence within 28m,
 * falling back to a deterministic 101..116 dong number so every complex looks complete.
 */
export function planChunkDongSigns(
  chunk: ChunkData,
  residences: readonly ResidenceHint[] = []
): DongSignPlacement[] {
  const out: DongSignPlacement[] = [];
  for (const b of chunk.buildings) {
    if (out.length >= MAX_SIGNS) break;
    if (b.kind !== 'residential' || b.height <= APT_MIN_HEIGHT_M || b.area < APT_MIN_AREA_M2 || b.pts.length < 4) {
      continue;
    }

    let label = extractDongNumber(b.name);
    if (!label && residences.length > 0) {
      let bestD = 28;
      for (const r of residences) {
        if (r.residenceKind && r.residenceKind !== 'apartment') continue;
        const d = Math.hypot(r.x - b.cx, r.z - b.cz);
        if (d < bestD) {
          const num = extractDongNumber(r.name);
          if (num) {
            bestD = d;
            label = num;
          }
        }
      }
    }
    if (!label) {
      label = String(101 + Math.floor(hash01(b.cx, b.cz, 71) * 16));
    }

    // Complex-consistent stripe colour (140m grid cell -> neighbouring towers in the same complex match)
    const gx = Math.floor(b.cx / 140);
    const gz = Math.floor(b.cz / 140);
    const colorIdx = Math.floor(hash01(gx * 17.3, gz * 31.7, 83) * BRAND_COLORS.length);

    const pts = signedArea(b.pts) > 0 ? b.pts : [...b.pts].reverse();
    const edges: Array<{ mx: number; mz: number; nx: number; nz: number; len: number }> = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, pz] = pts[i];
      const [qx, qz] = pts[(i + 1) % pts.length];
      const dx = qx - px;
      const dz = qz - pz;
      const len = Math.hypot(dx, dz);
      if (len < MIN_WALL_LEN_M) continue;
      edges.push({ mx: (px + qx) / 2, mz: (pz + qz) / 2, nx: dz / len, nz: -dx / len, len });
    }
    if (edges.length === 0) continue;
    edges.sort((a, bEdge) => bEdge.len - a.len);

    // Pick up to 2 best faces pointing in distinct directions (e.g. opposite or side gable faces)
    const picked = [edges[0]];
    for (let i = 1; i < edges.length && picked.length < 2; i++) {
      const cand = edges[i];
      if (picked.every((p) => p.nx * cand.nx + p.nz * cand.nz < 0.5)) {
        picked.push(cand);
      }
    }

    const y1 = b.height - 0.8;
    const y0 = Math.max(11.5, b.height - 5.0);
    if (y1 - y0 < 2.2) continue;

    for (const e of picked) {
      if (out.length >= MAX_SIGNS) break;
      out.push({
        label,
        x: e.mx,
        z: e.mz,
        h: Math.atan2(e.nx, e.nz),
        w: Math.min(e.len * 0.54, 6.2),
        y0,
        y1,
        colorIdx,
      });
    }
  }
  return out;
}

/** Quad corners of one dong sign panel, facing outward along (sin(h), cos(h)) */
export function dongSignCorners(s: DongSignPlacement): { bl: number[]; br: number[]; tl: number[]; tr: number[] } {
  const nx = Math.sin(s.h);
  const nz = Math.cos(s.h);
  // Viewer facing the wall looks along -n -> their right is (nz, -nx)
  const rx = nz;
  const rz = -nx;
  const cx = s.x + nx * DONG_OUT_M;
  const cz = s.z + nz * DONG_OUT_M;
  const hw = s.w / 2;
  return {
    bl: [cx - rx * hw, s.y0, cz - rz * hw],
    br: [cx + rx * hw, s.y0, cz + rz * hw],
    tl: [cx - rx * hw, s.y1, cz - rz * hw],
    tr: [cx + rx * hw, s.y1, cz + rz * hw],
  };
}

/** One chunk's dong signs merged into a single front-facing BufferGeometry */
export function dongSignGeometry(signs: readonly DongSignPlacement[]): THREE.BufferGeometry {
  const list = signs.slice(0, MAX_SIGNS);
  const rows = Math.max(1, list.length);
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  list.forEach((s, i) => {
    const { bl, br, tl, tr } = dongSignCorners(s);
    const v1 = 1 - i / rows;
    const v0 = 1 - (i + 1) / rows;
    const n = [Math.sin(s.h), 0, Math.cos(s.h)];
    for (const [p, u, v] of [
      [bl, 0, v0],
      [br, 1, v0],
      [tr, 1, v1],
      [bl, 0, v0],
      [tr, 1, v1],
      [tl, 0, v1],
    ] as Array<[number[], number, number]>) {
      pos.push(p[0], p[1], p[2]);
      uv.push(u, v);
      nor.push(n[0], n[1], n[2]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

function dongAtlas(signs: readonly DongSignPlacement[]): THREE.Texture {
  const list = signs.slice(0, MAX_SIGNS);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ROW_H * Math.max(1, list.length);
  const g = canvas.getContext('2d')!;
  list.forEach((s, i) => {
    const y = i * ROW_H;
    const accent = BRAND_COLORS[s.colorIdx % BRAND_COLORS.length];
    // Painted apartment upper facade panel
    g.fillStyle = '#ece8e0';
    g.fillRect(0, y, ATLAS_W, ROW_H);
    // Korean apartment brand accent stripe + thin companion line
    g.fillStyle = accent;
    g.fillRect(0, y, ATLAS_W, 28);
    g.fillStyle = 'rgba(15, 23, 42, 0.16)';
    g.fillRect(0, y + 32, ATLAS_W, 4);
    // Subtle bottom hairline
    g.fillStyle = accent;
    g.fillRect(0, y + ROW_H - 8, ATLAS_W, 8);
    // Huge crisp dong numeral
    g.fillStyle = accent;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const fontSize = s.label.length >= 4 ? 72 : 84;
    g.font = `900 ${fontSize}px sans-serif`;
    g.fillText(s.label, ATLAS_W / 2, y + 96, ATLAS_W - 24);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class AptDongSigns {
  public readonly root = new THREE.Group();
  private readonly live = new Map<string, { mesh: THREE.Mesh; tex: THREE.Texture }>();
  private lastKey = '';

  constructor(
    parent: THREE.Object3D,
    private readonly residences: readonly ResidenceHint[] = []
  ) {
    this.root.name = 'apt_dong_signs';
    parent.add(this.root);
  }

  public get count(): number {
    return this.live.size;
  }

  /** Dong signs for built chunks within 1 chunk of (ix, iz); rebuilt only when that set changes */
  public update(ix: number, iz: number, version: number, getBuilt: () => readonly ChunkData[]): void {
    const key = `${ix},${iz},${version}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const built = getBuilt();
    const want = new Map<string, DongSignPlacement[]>();
    for (const c of built) {
      if (Math.abs(c.ix - ix) > 1 || Math.abs(c.iz - iz) > 1) continue;
      const signs = planChunkDongSigns(c, this.residences);
      if (signs.length > 0) want.set(`${c.ix},${c.iz}`, signs);
    }
    for (const [k, v] of this.live) {
      if (want.has(k)) continue;
      v.mesh.removeFromParent();
      v.mesh.geometry.dispose();
      (v.mesh.material as THREE.Material).dispose();
      v.tex.dispose();
      this.live.delete(k);
    }
    for (const [k, signs] of want) {
      if (this.live.has(k)) continue;
      const tex = dongAtlas(signs);
      // MeshLambertMaterial darkens naturally at night with the apartment walls
      const mesh = new THREE.Mesh(dongSignGeometry(signs), new THREE.MeshLambertMaterial({ map: tex }));
      mesh.name = `apt_dong_${k}`;
      excludeFromMirrors(mesh);
      this.root.add(mesh);
      freezeStatic(mesh);
      this.live.set(k, { mesh, tex });
    }
  }
}
