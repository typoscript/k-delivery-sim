/**
 * Storefront signs with real names (실제 상호 간판): the named OSM shops and services of a chunk get a styled Korean
 * signboard with their real name on the street-facing wall, on the ground-floor sign band. Only the chunks within one
 * chunk of the player get theirs - one canvas atlas (a row per sign) and one mesh per chunk, freed again when the
 * player moves on, so at most 9 extra draw calls. Naturally sun-lit by day, glowing LED signboards at night.
 */
import * as THREE from 'three';
import type { ChunkData, StoreSignData } from './OpenWorldTypes';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';

/** Sign band on the wall (slightly taller than the generated 3.20-4.15 m box so real OSM signs cover it cleanly) */
export const SIGN_Y0 = 3.19;
export const SIGN_Y1 = 4.16;
/** In front of the generated signboard (0.22 m deep) */
export const SIGN_OUT_M = 0.26;
const ROW_PX = 80;
const ATLAS_W = 512;
const MAX_SIGNS = 32;

/** Daytime & nighttime emissive intensities for realistic LED sign glow */
export const SIGN_DAY_EMISSIVE = 0.08;
export const SIGN_NIGHT_EMISSIVE = 0.92;

export interface SignVisualStyle {
  category: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  text: string;
  badgeBg?: string;
  badgeText?: string;
  icon: string;
  sub?: string;
}

const FALLBACK_STYLES: readonly SignVisualStyle[] = [
  { category: 'general', bgTop: '#c81e1e', bgBottom: '#991b1b', accent: '#fde047', text: '#ffffff', icon: '★' },
  { category: 'general', bgTop: '#1d4ed8', bgBottom: '#1e3a8a', accent: '#93c5fd', text: '#ffffff', icon: '◆' },
  { category: 'general', bgTop: '#047857', bgBottom: '#064e3b', accent: '#6ee7b7', text: '#ffffff', icon: '●' },
  { category: 'general', bgTop: '#6d28d9', bgBottom: '#4c1d95', accent: '#ddd6fe', text: '#ffffff', icon: '✦' },
  { category: 'general', bgTop: '#c2410c', bgBottom: '#9a3412', accent: '#fed7aa', text: '#ffffff', icon: '▲' },
  { category: 'general', bgTop: '#0f766e', bgBottom: '#115e59', accent: '#99f6e4', text: '#ffffff', icon: '■' },
  { category: 'general', bgTop: '#be185d', bgBottom: '#831843', accent: '#fbcfe8', text: '#ffffff', icon: '♥' },
  { category: 'general', bgTop: '#1e293b', bgBottom: '#0f172a', accent: '#f59e0b', text: '#f8fafc', icon: '▪' },
];

const hashOf = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};

/**
 * Picks an authentic Korean signboard palette, frame accent, and icon from the OSM business name
 * (major Korean chains & street categories first, deterministic fallback otherwise).
 */
export function classifySignStyle(name: string): SignVisualStyle {
  const n = name.trim();
  const up = n.toUpperCase();

  // Convenience stores (iconic Korean 24H bands)
  if (/GS25|지에스25/i.test(up)) {
    return { category: 'cvs', bgTop: '#0078ff', bgBottom: '#0055c4', accent: '#38bdf8', text: '#ffffff', badgeBg: '#ffffff', badgeText: '#0055c4', icon: '24H' };
  }
  if (/(^|\s)CU(\s|$)|씨유/i.test(up)) {
    return { category: 'cvs', bgTop: '#6c2f96', bgBottom: '#4c1d6e', accent: '#a3e635', text: '#ffffff', badgeBg: '#a3e635', badgeText: '#2e1065', icon: '24H' };
  }
  if (/세븐일레븐|7-?ELEVEN/i.test(up)) {
    return { category: 'cvs', bgTop: '#047857', bgBottom: '#065f46', accent: '#f97316', text: '#ffffff', badgeBg: '#ef4444', badgeText: '#ffffff', icon: '24H' };
  }
  if (/이마트24|미니스톱|편의점|세븐/i.test(n)) {
    return { category: 'cvs', bgTop: '#334155', bgBottom: '#1e293b', accent: '#facc15', text: '#fef08a', badgeBg: '#facc15', badgeText: '#1e293b', icon: '24H' };
  }

  // Pharmacy & Medical (distinctive white/green & clean sky-blue Korean street look)
  if (/약국/.test(n)) {
    return { category: 'pharmacy', bgTop: '#ffffff', bgBottom: '#ecfdf5', accent: '#059669', text: '#065f46', badgeBg: '#059669', badgeText: '#ffffff', icon: '✚' };
  }
  if (/치과|병원|의원|내과|소아과|안과|피부과|이비인후과|정형외과|한의원|동물병원/.test(n)) {
    return { category: 'medical', bgTop: '#f0f9ff', bgBottom: '#e0f2fe', accent: '#0284c7', text: '#0c4a6e', badgeBg: '#0284c7', badgeText: '#ffffff', icon: '✚' };
  }

  // Cafés & Bakeries
  if (/스타벅스|STARBUCKS/i.test(up)) {
    return { category: 'cafe', bgTop: '#006241', bgBottom: '#004830', accent: '#d4e9e2', text: '#ffffff', icon: '☕' };
  }
  if (/메가|컴포즈|빽다방|더벤티|바나프레소/i.test(n)) {
    return { category: 'cafe', bgTop: '#fde047', bgBottom: '#facc15', accent: '#1e293b', text: '#111827', badgeBg: '#1e293b', badgeText: '#fde047', icon: '☕' };
  }
  if (/파리바게|뚜레쥬르|베이커리|빵|제과|도넛|던킨|케이크/.test(n)) {
    return { category: 'bakery', bgTop: '#1e3a5f', bgBottom: '#172554', accent: '#fbbf24', text: '#fef3c7', icon: '🥖' };
  }
  if (/카페|커피|COFFEE|CAFE|이디야|투썸|할리스|공차|설빙|디저트/i.test(up)) {
    return { category: 'cafe', bgTop: '#3e2723', bgBottom: '#261714', accent: '#d7a86e', text: '#fef3c7', icon: '☕' };
  }

  // Chicken, Pizza, Burger & Fast Food
  if (/치킨|통닭|BBQ|BHC|교촌|굽네|네네|처갓집|호식이|푸라닭/i.test(up)) {
    return { category: 'chicken', bgTop: '#dc2626', bgBottom: '#991b1b', accent: '#fde047', text: '#ffffff', icon: '🍗' };
  }
  if (/피자|PIZZA|파스타|버거|맥도날드|롯데리아|맘스터치|서브웨이|KFC/i.test(up)) {
    return { category: 'fastfood', bgTop: '#ea580c', bgBottom: '#b91c1c', accent: '#fef08a', text: '#ffffff', icon: '🍕' };
  }

  // Korean Food, Bunsik, Chinese, Japanese, Mala, Pubs
  if (/떡볶이|김밥|분식|만두|칼국수|국수|냉면|순대|국밥|해장국|설렁탕|감자탕|죽/.test(n)) {
    return { category: 'korean', bgTop: '#b91c1c', bgBottom: '#7f1d1d', accent: '#fdba74', text: '#fffbeb', icon: '🍜' };
  }
  if (/반점|중화|짜장|짬뽕|마라|탕후루|양꼬치|훠궈/.test(n)) {
    return { category: 'chinese', bgTop: '#991b1b', bgBottom: '#5c0f0f', accent: '#facc15', text: '#fef08a', icon: '🥢' };
  }
  if (/갈비|삼겹|한우|정육|구이|고기|족발|보쌈|찜닭|식당|밥상|한식|돈까스|초밥|스시|라멘|포차|호프|주점|맥주/.test(n)) {
    return { category: 'dining', bgTop: '#292524', bgBottom: '#171412', accent: '#f59e0b', text: '#fef3c7', icon: '🍽' };
  }

  // Banks, Post Offices & Civic
  if (/우체국/.test(n)) {
    return { category: 'civic', bgTop: '#dc2626', bgBottom: '#b91c1c', accent: '#ffffff', text: '#ffffff', icon: '📮' };
  }
  if (/은행|농협|신협|새마을금고|국민|신한|우리|하나|기업|수협|우체|보험|증권|법원|구청|주민센터/.test(n)) {
    return { category: 'bank', bgTop: '#1e3a8a', bgBottom: '#172554', accent: '#38bdf8', text: '#ffffff', icon: '🏛' };
  }

  // Marts & Retail
  if (/마트|슈퍼|다이소|올리브영|시장|상회|식자재/.test(n)) {
    return { category: 'mart', bgTop: '#15803d', bgBottom: '#166534', accent: '#facc15', text: '#ffffff', icon: '🛒' };
  }

  // Services: Hair, Real Estate, Laundry, Academy, PC/Karaoke
  if (/헤어|미용|살롱|바버|네일/.test(n)) {
    return { category: 'beauty', bgTop: '#18181b', bgBottom: '#09090b', accent: '#f472b6', text: '#fdf2f8', icon: '✂' };
  }
  if (/공인중개|부동산/.test(n)) {
    return { category: 'realestate', bgTop: '#0f172a', bgBottom: '#020617', accent: '#fbbf24', text: '#fef3c7', icon: '🏠' };
  }
  if (/세탁|크린/.test(n)) {
    return { category: 'laundry', bgTop: '#0284c7', bgBottom: '#0369a1', accent: '#bae6fd', text: '#ffffff', icon: '🫧' };
  }
  if (/학원|태권도|합기도|피아노|미술|영어|수학|독서실|스터디/.test(n)) {
    return { category: 'academy', bgTop: '#312e81', bgBottom: '#1e1b4b', accent: '#fde047', text: '#ffffff', icon: '📚' };
  }
  if (/PC|피씨|노래|코인|당구|볼링|헬스|피트니스|필라테스/i.test(up)) {
    return { category: 'leisure', bgTop: '#3b0764', bgBottom: '#1e1b4b', accent: '#22d3ee', text: '#f0f9ff', icon: '★' };
  }

  return FALLBACK_STYLES[hashOf(n) % FALLBACK_STYLES.length];
}

/**
 * Quad corners of a sign (world x, y, z) in drawing order: the left and right ends as seen from the street (facing
 * the wall), bottom then top
 */
export function signCorners(s: StoreSignData): { bl: number[]; br: number[]; tl: number[]; tr: number[] } {
  const nx = Math.sin(s.h);
  const nz = Math.cos(s.h);
  // a viewer facing the wall looks along -n; their right is forward x up = (-fz, fx) with forward = -n: (nz, -nx)
  const rx = nz;
  const rz = -nx;
  const cx = s.x + nx * SIGN_OUT_M;
  const cz = s.z + nz * SIGN_OUT_M;
  const hw = s.w / 2;
  return {
    bl: [cx - rx * hw, SIGN_Y0, cz - rz * hw],
    br: [cx + rx * hw, SIGN_Y0, cz + rz * hw],
    tl: [cx - rx * hw, SIGN_Y1, cz - rz * hw],
    tr: [cx + rx * hw, SIGN_Y1, cz + rz * hw],
  };
}

/** One chunk's signs: the merged quads (UVs into the atlas rows) */
export function signGeometry(signs: readonly StoreSignData[]): THREE.BufferGeometry {
  const list = signs.slice(0, MAX_SIGNS);
  const rows = Math.max(1, list.length);
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  list.forEach((s, i) => {
    const { bl, br, tl, tr } = signCorners(s);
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

function signAtlas(signs: readonly StoreSignData[]): THREE.Texture {
  const list = signs.slice(0, MAX_SIGNS);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ROW_PX * Math.max(1, list.length);
  const g = canvas.getContext('2d')!;
  list.forEach((s, i) => {
    const y = i * ROW_PX;
    const st = classifySignStyle(s.n);

    // Subtle vertical lightbox gradient
    const grad = g.createLinearGradient(0, y, 0, y + ROW_PX);
    grad.addColorStop(0, st.bgTop);
    grad.addColorStop(1, st.bgBottom);
    g.fillStyle = grad;
    g.fillRect(0, y, ATLAS_W, ROW_PX);

    // Outer dark aluminum frame + top/bottom accent stripes
    g.strokeStyle = 'rgba(15,23,42,0.75)';
    g.lineWidth = 4;
    g.strokeRect(2, y + 2, ATLAS_W - 4, ROW_PX - 4);
    g.fillStyle = st.accent;
    g.fillRect(4, y + 4, ATLAS_W - 8, 5);
    g.fillRect(4, y + ROW_PX - 7, ATLAS_W - 8, 3);

    // Left category icon badge (drawn cleanly on signs wide enough)
    let textLeft = 18;
    const showBadge = s.w >= 2.6;
    if (showBadge) {
      const bw = 62;
      const bx = 14;
      const by = y + 15;
      const bh = ROW_PX - 28;
      g.fillStyle = st.badgeBg ?? st.accent;
      g.fillRect(bx, by, bw, bh);
      g.fillStyle = st.badgeText ?? (st.bgBottom === '#ecfdf5' ? '#ffffff' : '#0f172a');
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = st.icon.length > 1 ? '900 22px sans-serif' : '900 32px sans-serif';
      g.fillText(st.icon, bx + bw / 2, by + bh / 2 + 1, bw - 6);
      textLeft = bx + bw + 14;
    }

    // Crisp store name with subtle drop shadow for fast-glance legibility
    const textAreaW = ATLAS_W - textLeft - 16;
    const textCenterX = textLeft + textAreaW / 2;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 44;
    g.font = `900 ${size}px sans-serif`;
    while (size > 20 && g.measureText(s.n).width > textAreaW) {
      size -= 2;
      g.font = `900 ${size}px sans-serif`;
    }
    const isLightBg = st.category === 'pharmacy' || st.category === 'medical' || st.bgTop === '#fde047';
    if (!isLightBg) {
      g.fillStyle = 'rgba(0,0,0,0.42)';
      g.fillText(s.n, textCenterX + 2, y + ROW_PX / 2 + 4, textAreaW);
    }
    g.fillStyle = st.text;
    g.fillText(s.n, textCenterX, y + ROW_PX / 2 + 2, textAreaW);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class StoreSigns {
  public readonly root = new THREE.Group();
  private readonly live = new Map<string, { mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; tex: THREE.Texture }>();
  private lastKey = '';
  private nightness = 0;

  constructor(parent: THREE.Object3D) {
    this.root.name = 'store_signs';
    parent.add(this.root);
  }

  public get count(): number {
    return this.live.size;
  }

  /** Emissive intensity at the current time of day (sun-lit by day, glowing LED signs at night) */
  public get emissiveIntensity(): number {
    return SIGN_DAY_EMISSIVE + (SIGN_NIGHT_EMISSIVE - SIGN_DAY_EMISSIVE) * this.nightness;
  }

  /** Updates day/night LED brightness of all currently visible OSM store signs */
  public setNightness(nightness: number): void {
    const k = Math.max(0, Math.min(1, nightness));
    if (Math.abs(k - this.nightness) < 0.005) return;
    this.nightness = k;
    const em = this.emissiveIntensity;
    for (const v of this.live.values()) {
      v.mat.emissiveIntensity = em;
    }
  }

  /** Signs for the built chunks within one chunk of (ix, iz); rebuilt only when that set changes */
  public update(ix: number, iz: number, version: number, getBuilt: () => readonly ChunkData[]): void {
    const key = `${ix},${iz},${version}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    const built = getBuilt();
    const want = new Map<string, ChunkData>();
    for (const c of built) {
      if (Math.abs(c.ix - ix) <= 1 && Math.abs(c.iz - iz) <= 1 && c.signs && c.signs.length > 0) want.set(`${c.ix},${c.iz}`, c);
    }
    for (const [k, v] of this.live) {
      if (want.has(k)) continue;
      v.mesh.removeFromParent();
      v.mesh.geometry.dispose();
      v.mat.dispose();
      v.tex.dispose();
      this.live.delete(k);
    }
    const em = this.emissiveIntensity;
    for (const [k, c] of want) {
      if (this.live.has(k)) continue;
      const tex = signAtlas(c.signs!);
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: em,
      });
      const mesh = new THREE.Mesh(signGeometry(c.signs!), mat);
      mesh.name = `signs_${k}`;
      excludeFromMirrors(mesh);
      this.root.add(mesh);
      freezeStatic(mesh);
      this.live.set(k, { mesh, mat, tex });
    }
  }
}
