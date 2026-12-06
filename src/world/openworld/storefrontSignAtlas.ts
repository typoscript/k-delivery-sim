/**
 * Shared procedural Korean street signboard atlas (1024x1024) used by chunk storefronts (`ChunkMaterials.storefront`).
 * Packs 16 horizontal 1F-3F Korean shop signs, 8 vertical projecting signs (돌출 세로 간판), and a pure-white strip
 * at UV v = 0..0.031 so untextured vertex-coloured faces (glass, awnings, plinth, caps, brackets) stay unaffected
 * with ZERO extra draw calls per chunk.
 */
import * as THREE from 'three';

export const ATLAS_SIZE = 1024;
export const HORIZONTAL_COLS = 2;
export const HORIZONTAL_ROWS = 8;
export const HORIZONTAL_SIGN_COUNT = HORIZONTAL_COLS * HORIZONTAL_ROWS; // 16
export const HORIZONTAL_AREA_H = 768; // y = 0..768 (96px per row)

export const VERTICAL_SIGN_COUNT = 8;
export const VERTICAL_Y0 = 768;
export const VERTICAL_Y1 = 992; // 224px tall, 128px wide each
// y = 992..1024 (32px strip at UV v = 0..0.03125) is pure #ffffff for untextured UV (0, 0) faces!

export interface SignUvRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

interface HorizontalTileSpec {
  label: string;
  bgTop: string;
  bgBottom: string;
  accent: string;
  text: string;
  badgeBg?: string;
  badgeText?: string;
  icon: string;
  capHex: number;
  lightBg?: boolean;
}

interface VerticalTileSpec {
  chars: readonly string[];
  bgTop: string;
  bgBottom: string;
  accent: string;
  text: string;
  topIcon: string;
  edgeHex: number;
  lightBg?: boolean;
}

export const HORIZONTAL_SIGNS: readonly HorizontalTileSpec[] = [
  { label: '온누리 약국', bgTop: '#ffffff', bgBottom: '#ecfdf5', accent: '#059669', text: '#065f46', badgeBg: '#059669', badgeText: '#ffffff', icon: '✚', capHex: 0x059669, lightBg: true },
  { label: '행복 부동산', bgTop: '#1e3a8a', bgBottom: '#0f172a', accent: '#fbbf24', text: '#fef3c7', icon: '🏠', capHex: 0x1e3a8a },
  { label: '스타일 헤어', bgTop: '#27272a', bgBottom: '#09090b', accent: '#f472b6', text: '#fdf2f8', icon: '✂', capHex: 0x27272a },
  { label: '연세 바른치과', bgTop: '#f0f9ff', bgBottom: '#e0f2fe', accent: '#0284c7', text: '#0c4a6e', badgeBg: '#0284c7', badgeText: '#ffffff', icon: '✚', capHex: 0x0284c7, lightBg: true },
  { label: '김밥 · 떡볶이', bgTop: '#ea580c', bgBottom: '#b91c1c', accent: '#fef08a', text: '#ffffff', icon: '🍜', capHex: 0xc2410c },
  { label: '크린 세탁소', bgTop: '#0284c7', bgBottom: '#0369a1', accent: '#bae6fd', text: '#ffffff', icon: '🫧', capHex: 0x0369a1 },
  { label: '정무 태권도', bgTop: '#1d4ed8', bgBottom: '#1e3a8a', accent: '#ef4444', text: '#ffffff', icon: '🥋', capHex: 0x1d4ed8 },
  { label: '코인 노래방', bgTop: '#581c87', bgBottom: '#2e1065', accent: '#22d3ee', text: '#f0f9ff', icon: '🎤', capHex: 0x581c87 },
  { label: '생맥주 · 호프', bgTop: '#78350f', bgBottom: '#451a03', accent: '#facc15', text: '#fef08a', icon: '🍺', capHex: 0x78350f },
  { label: '24시 PC방', bgTop: '#0f172a', bgBottom: '#020617', accent: '#38bdf8', text: '#e0f2fe', icon: '★', capHex: 0x0f172a },
  { label: '24시 편의마트', bgTop: '#0078ff', bgBottom: '#0055c4', accent: '#a3e635', text: '#ffffff', badgeBg: '#ffffff', badgeText: '#0055c4', icon: '24H', capHex: 0x0055c4 },
  { label: '동네 베이커리', bgTop: '#1e3a5f', bgBottom: '#172554', accent: '#fbbf24', text: '#fef3c7', icon: '🥖', capHex: 0x1e3a5f },
  { label: '한우 정육식당', bgTop: '#991b1b', bgBottom: '#5c0f0f', accent: '#facc15', text: '#fef08a', icon: '🍽', capHex: 0x7f1d1d },
  { label: '로스터리 카페', bgTop: '#14532d', bgBottom: '#052e16', accent: '#d6d3d1', text: '#fefce8', icon: '☕', capHex: 0x14532d },
  { label: '경희 한의원', bgTop: '#115e59', bgBottom: '#042f2e', accent: '#fbbf24', text: '#f0fdfa', icon: '✚', capHex: 0x115e59 },
  { label: '스터디 보습학원', bgTop: '#312e81', bgBottom: '#1e1b4b', accent: '#fde047', text: '#ffffff', icon: '📚', capHex: 0x312e81 },
];

export const VERTICAL_SIGNS: readonly VerticalTileSpec[] = [
  { chars: ['약', '국'], bgTop: '#ffffff', bgBottom: '#ecfdf5', accent: '#059669', text: '#065f46', topIcon: '✚', edgeHex: 0x059669, lightBg: true },
  { chars: ['치', '과'], bgTop: '#f0f9ff', bgBottom: '#e0f2fe', accent: '#0284c7', text: '#0c4a6e', topIcon: '✚', edgeHex: 0x0284c7, lightBg: true },
  { chars: ['노', '래', '방'], bgTop: '#581c87', bgBottom: '#2e1065', accent: '#f472b6', text: '#fef08a', topIcon: '♪', edgeHex: 0x581c87 },
  { chars: ['P', 'C', '방'], bgTop: '#0f172a', bgBottom: '#020617', accent: '#22d3ee', text: '#38bdf8', topIcon: '★', edgeHex: 0x0f172a },
  { chars: ['당', '구', '장'], bgTop: '#15803d', bgBottom: '#14532d', accent: '#facc15', text: '#ffffff', topIcon: '●', edgeHex: 0x15803d },
  { chars: ['호', '프'], bgTop: '#b45309', bgBottom: '#78350f', accent: '#fde047', text: '#fffbeb', topIcon: '★', edgeHex: 0x92400e },
  { chars: ['헤', '어'], bgTop: '#be185d', bgBottom: '#831843', accent: '#fbcfe8', text: '#ffffff', topIcon: '✂', edgeHex: 0x9d174d },
  { chars: ['학', '원'], bgTop: '#1d4ed8', bgBottom: '#1e3a8a', accent: '#fde047', text: '#ffffff', topIcon: '◆', edgeHex: 0x1d4ed8 },
];

const PAD_UV = 3 / ATLAS_SIZE;

/** UV rectangle of horizontal signboard tile `index` (0..15) in the shared storefront atlas */
export function horizontalSignUv(index: number): SignUvRect {
  const i = ((index % HORIZONTAL_SIGN_COUNT) + HORIZONTAL_SIGN_COUNT) % HORIZONTAL_SIGN_COUNT;
  const col = i % HORIZONTAL_COLS;
  const row = Math.floor(i / HORIZONTAL_COLS);
  const tileW = ATLAS_SIZE / HORIZONTAL_COLS;
  const tileH = HORIZONTAL_AREA_H / HORIZONTAL_ROWS;
  const x0 = col * tileW;
  const x1 = x0 + tileW;
  const yTop = row * tileH;
  const yBot = yTop + tileH;
  return {
    u0: x0 / ATLAS_SIZE + PAD_UV,
    u1: x1 / ATLAS_SIZE - PAD_UV,
    v0: 1 - yBot / ATLAS_SIZE + PAD_UV,
    v1: 1 - yTop / ATLAS_SIZE - PAD_UV,
  };
}

/** UV rectangle of vertical projecting sign tile `index` (0..7) in the shared storefront atlas */
export function verticalSignUv(index: number): SignUvRect {
  const i = ((index % VERTICAL_SIGN_COUNT) + VERTICAL_SIGN_COUNT) % VERTICAL_SIGN_COUNT;
  const tileW = ATLAS_SIZE / VERTICAL_SIGN_COUNT;
  const x0 = i * tileW;
  const x1 = x0 + tileW;
  return {
    u0: x0 / ATLAS_SIZE + PAD_UV,
    u1: x1 / ATLAS_SIZE - PAD_UV,
    v0: 1 - VERTICAL_Y1 / ATLAS_SIZE + PAD_UV,
    v1: 1 - VERTICAL_Y0 / ATLAS_SIZE - PAD_UV,
  };
}

/** Matching side/cap colour hex for a horizontal sign index */
export function horizontalSignCapHex(index: number): number {
  const i = ((index % HORIZONTAL_SIGN_COUNT) + HORIZONTAL_SIGN_COUNT) % HORIZONTAL_SIGN_COUNT;
  return HORIZONTAL_SIGNS[i].capHex;
}

/** Matching side/edge colour hex for a vertical projecting sign index */
export function verticalSignEdgeHex(index: number): number {
  const i = ((index % VERTICAL_SIGN_COUNT) + VERTICAL_SIGN_COUNT) % VERTICAL_SIGN_COUNT;
  return VERTICAL_SIGNS[i].edgeHex;
}

/** Generates the shared 1024x1024 Korean street signboard + vertical sign canvas texture */
export function createStorefrontSignAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const g = canvas.getContext('2d');
  if (g) {
    // 1. Pure white fill first so the bottom strip (y = 992..1024, UV v = 0..0.031) is always clean #ffffff
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

    // 2. Horizontal Korean street signs (2 x 8 grid, each 512 x 96)
    const hW = ATLAS_SIZE / HORIZONTAL_COLS;
    const hH = HORIZONTAL_AREA_H / HORIZONTAL_ROWS;
    HORIZONTAL_SIGNS.forEach((st, i) => {
      const x = (i % HORIZONTAL_COLS) * hW;
      const y = Math.floor(i / HORIZONTAL_COLS) * hH;
      const grad = g.createLinearGradient(x, y, x, y + hH);
      grad.addColorStop(0, st.bgTop);
      grad.addColorStop(1, st.bgBottom);
      g.fillStyle = grad;
      g.fillRect(x, y, hW, hH);

      g.strokeStyle = 'rgba(15,23,42,0.8)';
      g.lineWidth = 4;
      g.strokeRect(x + 2, y + 2, hW - 4, hH - 4);
      g.fillStyle = st.accent;
      g.fillRect(x + 5, y + 5, hW - 10, 6);
      g.fillRect(x + 5, y + hH - 9, hW - 10, 4);

      // Left icon pill
      const bw = 66;
      const bx = x + 18;
      const by = y + 18;
      const bh = hH - 34;
      g.fillStyle = st.badgeBg ?? st.accent;
      g.fillRect(bx, by, bw, bh);
      g.fillStyle = st.badgeText ?? '#0f172a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = st.icon.length > 1 ? '900 22px sans-serif' : '900 34px sans-serif';
      g.fillText(st.icon, bx + bw / 2, by + bh / 2 + 1, bw - 6);

      // Bold signboard title
      const tx = bx + bw + (x + hW - 16 - (bx + bw)) / 2;
      const maxTW = hW - bw - 48;
      g.font = '900 44px sans-serif';
      if (!st.lightBg) {
        g.fillStyle = 'rgba(0,0,0,0.42)';
        g.fillText(st.label, tx + 2, y + hH / 2 + 4, maxTW);
      }
      g.fillStyle = st.text;
      g.fillText(st.label, tx, y + hH / 2 + 2, maxTW);
    });

    // 3. Vertical Korean projecting signs (8 columns, each 128 x 224)
    const vW = ATLAS_SIZE / VERTICAL_SIGN_COUNT;
    const vH = VERTICAL_Y1 - VERTICAL_Y0;
    VERTICAL_SIGNS.forEach((vt, i) => {
      const x = i * vW;
      const y = VERTICAL_Y0;
      const grad = g.createLinearGradient(x, y, x + vW, y);
      grad.addColorStop(0, vt.bgTop);
      grad.addColorStop(1, vt.bgBottom);
      g.fillStyle = grad;
      g.fillRect(x, y, vW, vH);

      g.strokeStyle = vt.accent;
      g.lineWidth = 6;
      g.strokeRect(x + 5, y + 5, vW - 10, vH - 10);

      // Top icon badge
      g.fillStyle = vt.accent;
      g.fillRect(x + 12, y + 12, vW - 24, 34);
      g.fillStyle = vt.lightBg ? '#ffffff' : '#0f172a';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 26px sans-serif';
      g.fillText(vt.topIcon, x + vW / 2, y + 30);

      // Vertically stacked Korean characters
      const count = vt.chars.length;
      const bodyTop = y + 54;
      const bodyH = vH - 66;
      const stepY = bodyH / count;
      const fontSize = count <= 2 ? 56 : 44;
      g.font = `900 ${fontSize}px sans-serif`;
      vt.chars.forEach((ch, idx) => {
        const cy = bodyTop + stepY * (idx + 0.5);
        if (!vt.lightBg) {
          g.fillStyle = 'rgba(0,0,0,0.42)';
          g.fillText(ch, x + vW / 2 + 2, cy + 2);
        }
        g.fillStyle = vt.text;
        g.fillText(ch, x + vW / 2, cy);
      });
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
