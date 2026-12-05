import * as THREE from 'three';
import { seededRandom } from '../seededRandom';

/**
 * Shared procedural city textures & building materials.
 * Used by CityWorld (legacy single-district map) and the open-world chunk mesh builder so both look identical.
 * Facade / night-window textures use world-metre UVs with repeat 0.08 (one tile per 12.5m).
 */

export function createAsphaltTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  // Deep realistic charcoal-slate Korean asphalt base
  ctx.fillStyle = '#292f38';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRandom(0xa5f1);

  // Subtle longitudinal tire-wear polish tracks along lane travel direction (V axis)
  for (const cx of [S * 0.24, S * 0.44, S * 0.66, S * 0.84]) {
    const g = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    g.addColorStop(0, 'rgba(68, 76, 88, 0)');
    g.addColorStop(0.5, 'rgba(68, 76, 88, 0.22)');
    g.addColorStop(1, 'rgba(68, 76, 88, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 28, 0, 56, S);
  }

  // Occasional darker asphalt repair patches (real Korean road patching)
  for (let i = 0; i < 4; i++) {
    const px = rand() * (S - 90);
    const py = rand() * (S - 110);
    const pw = 42 + rand() * 58;
    const ph = 52 + rand() * 72;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(28, 33, 40, 0.42)' : 'rgba(56, 63, 74, 0.26)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(18, 22, 28, 0.48)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  // Fine + medium mineral aggregate stone speckles (salt-and-pepper texture)
  for (let i = 0; i < 9500; i++) {
    const v = 30 + Math.floor(rand() * 38);
    const tint = Math.floor(rand() * 5);
    ctx.fillStyle = `rgb(${v},${v + 2 + (tint >> 1)},${v + 4 + tint})`;
    const sz = rand() < 0.78 ? 2 : 3;
    ctx.fillRect(rand() * S, rand() * S, sz, sz);
  }
  // Occasional bright quartz aggregate flecks
  for (let i = 0; i < 700; i++) {
    const v = 78 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 6},0.55)`;
    ctx.fillRect(rand() * S, rand() * S, 1.5, 1.5);
  }

  // Subtle dark tar-sealed hairline cracks
  ctx.strokeStyle = 'rgba(15, 19, 25, 0.55)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 5; i++) {
    let x = rand() * S;
    let y = rand() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.5) * 44;
      y += 14 + rand() * 28;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 4;
  return tex;
}

/** Matching granular asphalt height/bump map (shared once across all road chunks) */
export function createAsphaltBumpTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  const rand = seededRandom(0xa5f2);
  for (let i = 0; i < 11000; i++) {
    const v = 78 + Math.floor(rand() * 110);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    const sz = rand() < 0.72 ? 2 : 3;
    ctx.fillRect(rand() * S, rand() * S, sz, sz);
  }
  // Dark recessed hairline cracks matching rough surface feel
  ctx.strokeStyle = '#242424';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    let x = rand() * S;
    let y = rand() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rand() - 0.5) * 44;
      y += 14 + rand() * 28;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 4;
  return tex;
}

/** Korean interlocking sidewalk paving bricks (512px warm stone & brick variation + recessed mortar joints) */
export function createSidewalkTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  // Mortar joint base
  ctx.fillStyle = '#6c727c';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRandom(0x51de);
  // Warm realistic Korean sidewalk brick palette (natural granite, warm sandstone, soft taupe-brick)
  const palette = [
    '#b7b4ad',
    '#aba9a4',
    '#c1bab0',
    '#a3a7af',
    '#b5aba0',
    '#babcc2',
    '#aca49a',
    '#c4bfb5',
  ];

  const rows = 16;
  const cols = 8;
  const bw = S / cols;
  const bh = S / rows;

  for (let r = 0; r < rows; r++) {
    const stagger = (r % 2) * (bw * 0.5);
    // Subtle decorative accent course every 8 rows (common on Korean boulevards)
    const accentRow = r === 0 || r === 8;
    for (let col = -1; col <= cols; col++) {
      const x = col * bw + stagger;
      const y = r * bh;
      const base = accentRow
        ? (col & 1) === 0
          ? '#a69487'
          : '#9e8c80'
        : palette[Math.floor(rand() * palette.length)];

      ctx.fillStyle = base;
      ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);

      // Top-left sunlit bevel & bottom-right edge shade per paver brick
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(x + 2, y + 2, bw - 4, 2);
      ctx.fillRect(x + 2, y + 2, 2, bh - 4);
      ctx.fillStyle = 'rgba(30, 41, 59, 0.2)';
      ctx.fillRect(x + 2, y + bh - 4, bw - 4, 2);
      ctx.fillRect(x + bw - 4, y + 2, 2, bh - 4);
    }
  }

  // Fine sandy stone grain across bricks so close-up walking looks natural
  for (let i = 0; i < 4800; i++) {
    const dark = rand() < 0.55;
    ctx.fillStyle = dark ? 'rgba(51, 65, 85, 0.14)' : 'rgba(255, 252, 245, 0.16)';
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(110, 110);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Matching interlocking-brick mortar bump map for Korean sidewalks */
export function createSidewalkBumpTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  // Deep mortar seams
  ctx.fillStyle = '#2c2c2c';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRandom(0x51df);
  const rows = 16;
  const cols = 8;
  const bw = S / cols;
  const bh = S / rows;

  for (let r = 0; r < rows; r++) {
    const stagger = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * bw + stagger;
      const y = r * bh;
      const h = 195 + Math.floor(rand() * 35);
      ctx.fillStyle = `rgb(${h},${h},${h})`;
      ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      ctx.strokeStyle = '#909090';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 2.5, y + 2.5, bw - 5, bh - 5);
    }
  }

  for (let i = 0; i < 3200; i++) {
    const v = 135 + Math.floor(rand() * 80);
    ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(110, 110);
  tex.anisotropy = 4;
  return tex;
}

export function createFacadeTexture(baseHex: string, winHex: string, cols = 4, rows = 6): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  const cw = 512 / cols;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = winHex;
      ctx.fillRect(col * cw + 14, r * rh + 12, cw - 28, rh - 28);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(col * cw + 18, r * rh + 16, (cw - 36) * 0.45, (rh - 36) * 0.4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type FacadePair = { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture };

function wrapFacade(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Korean apartment facade (5 cols x 8 rows): floor slab bands, balcony sliding sashes, safety railings,
 * subtle per-unit curtain/blind variation and side AC louver grilles + matching bump map.
 */
function createAptFacade(): FacadePair {
  const S = 512;
  const cols = 5;
  const rows = 8;
  const cw = S / cols;
  const rh = S / rows;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bctx = b.getContext('2d')!;
  const rand = seededRandom(0xa971);

  ctx.fillStyle = '#e7e3da';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, S, S);

  // Subtle vertical concrete panel seams
  ctx.strokeStyle = 'rgba(100, 116, 139, 0.16)';
  ctx.lineWidth = 2;
  for (let col = 0; col <= cols; col++) {
    const x = col * cw;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, S);
    ctx.stroke();
    bctx.fillStyle = '#f0f0f0';
    bctx.fillRect(x - 3, 0, 6, S);
  }

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Floor slab band + under-slab shadow
    ctx.fillStyle = '#d4cfc4';
    ctx.fillRect(0, y0, S, 7);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.fillRect(0, y0 + 7, S, 3);
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(0, y0, S, 7);

    for (let col = 0; col < cols; col++) {
      const x0 = col * cw;
      const wx = x0 + 9;
      const wy = y0 + 13;
      const ww = cw - 24;
      const wh = rh - 20;

      // Recessed balcony window frame & glass
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      const tone = rand();
      grad.addColorStop(0, tone < 0.35 ? '#263549' : tone < 0.7 ? '#334155' : '#3d4c63');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      bctx.fillStyle = '#404040';
      bctx.fillRect(wx, wy, ww, wh);

      // Subtle interior blind / curtain tint on upper portion of glass
      if (rand() < 0.55) {
        ctx.fillStyle = rand() < 0.5 ? 'rgba(241, 245, 249, 0.18)' : 'rgba(253, 230, 138, 0.14)';
        ctx.fillRect(wx + 2, wy + 2, ww - 4, wh * (0.25 + rand() * 0.3));
      }
      // Sky highlight streak
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(wx + 3, wy + 3, ww * 0.38, wh * 0.35);

      // Sliding sash vertical mullions (3-panel Korean balcony window)
      ctx.fillStyle = '#dbe2ea';
      bctx.fillStyle = '#b4b4b4';
      for (const f of [0.33, 0.67]) {
        ctx.fillRect(wx + ww * f - 1, wy, 2, wh);
        bctx.fillRect(wx + ww * f - 1, wy, 2, wh);
      }

      // Balcony lower railing bar
      ctx.fillStyle = 'rgba(203, 213, 225, 0.62)';
      ctx.fillRect(wx, wy + wh * 0.62, ww, 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(wx, wy + wh * 0.62 + 2, ww, 2);

      // Side AC outdoor-unit louver grille on alternating columns
      if (col % 2 === 1) {
        const lx = wx + ww + 4;
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(lx, wy + 6, 9, wh - 10);
        ctx.fillStyle = '#475569';
        for (let ly = wy + 9; ly < wy + wh - 6; ly += 4) ctx.fillRect(lx + 1, ly, 7, 2);
        bctx.fillStyle = '#707070';
        bctx.fillRect(lx, wy + 6, 9, wh - 10);
      }
    }
  }
  return { map: wrapFacade(c, true), bumpMap: wrapFacade(b, false) };
}

/**
 * Korean low-rise villa / multi-family brick facade (3 cols x 4 rows): running-bond brick mortar courses,
 * PVC window frames with stone sills, security bars and a vertical utility pipe + matching bump map.
 */
function createVillaFacade(): FacadePair {
  const S = 512;
  const cols = 3;
  const rows = 4;
  const cw = S / cols;
  const rh = S / rows;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bctx = b.getContext('2d')!;
  const rand = seededRandom(0xb11a);

  // Mortar background
  ctx.fillStyle = '#a38978';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, S, S);

  // Running-bond brick courses
  const brickH = 16;
  const brickW = 32;
  const brickPalette = ['#c69478', '#bd8b70', '#ce9e82', '#b68369', '#c9977c'];
  for (let by = 0, rowIdx = 0; by < S; by += brickH, rowIdx++) {
    const offset = (rowIdx % 2) * (brickW / 2);
    for (let bx = -brickW; bx < S + brickW; bx += brickW) {
      ctx.fillStyle = brickPalette[Math.floor(rand() * brickPalette.length)];
      ctx.fillRect(bx + offset + 1, by + 1, brickW - 2, brickH - 2);
      bctx.fillStyle = '#d4d4d4';
      bctx.fillRect(bx + offset + 1, by + 1, brickW - 2, brickH - 2);
    }
  }

  // Subtle floor stringcourse band
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    ctx.fillStyle = '#d6cfc7';
    ctx.fillRect(0, y0, S, 8);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.fillRect(0, y0 + 8, S, 3);
    bctx.fillStyle = '#f5f5f5';
    bctx.fillRect(0, y0, S, 8);

    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 24;
      const wy = y0 + 24;
      const ww = cw - 48;
      const wh = rh - 44;

      // Exterior frame + lintel shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Window glass
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#1e2c3d');
      grad.addColorStop(1, '#2d3f54');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      bctx.fillStyle = '#383838';
      bctx.fillRect(wx, wy, ww, wh);

      // Subtle reflection & curtain
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fillRect(wx + 4, wy + 4, ww * 0.42, wh * 0.45);
      if (rand() < 0.5) {
        ctx.fillStyle = 'rgba(254, 243, 199, 0.13)';
        ctx.fillRect(wx + ww * 0.52, wy + 2, ww * 0.45, wh - 4);
      }

      // Centre sash bar + lower half transom
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.72, ww, 2);
      bctx.fillStyle = '#c0c0c0';
      bctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);

      // Stone windowsill ledge
      ctx.fillStyle = '#d4d0c8';
      ctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 7);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.fillRect(wx - 6, wy + wh + 9, ww + 12, 3);
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(wx - 6, wy + wh + 2, ww + 12, 7);
    }
  }

  // Vertical Korean exterior gas/drain pipe near edge
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(6, 0, 5, S);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
  ctx.fillRect(11, 0, 3, S);
  bctx.fillStyle = '#ffffff';
  bctx.fillRect(6, 0, 5, S);

  return { map: wrapFacade(c, true), bumpMap: wrapFacade(b, false) };
}

/**
 * Korean commercial / office curtain-wall facade (4 cols x 5 rows): anodized aluminum mullions,
 * darker spandrel floor bands and sky-tinted reflective glass panels + matching bump map.
 */
function createShopFacade(): FacadePair {
  const S = 512;
  const cols = 4;
  const rows = 5;
  const cw = S / cols;
  const rh = S / rows;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bctx = b.getContext('2d')!;
  const rand = seededRandom(0x5090);

  ctx.fillStyle = '#cfd9e5';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#d8d8d8';
  bctx.fillRect(0, 0, S, S);

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Spandrel aluminum cladding band between floors
    ctx.fillStyle = '#b9c6d6';
    ctx.fillRect(0, y0, S, 18);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, y0 + 17, S, 3);
    bctx.fillStyle = '#efefef';
    bctx.fillRect(0, y0, S, 18);

    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 8;
      const wy = y0 + 22;
      const ww = cw - 16;
      const wh = rh - 26;

      // Reflective curtain-wall glass gradient
      const grad = ctx.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh);
      grad.addColorStop(0, '#2a4d75');
      grad.addColorStop(0.55, '#1b3556');
      grad.addColorStop(1, '#122640');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);
      bctx.fillStyle = '#484848';
      bctx.fillRect(wx, wy, ww, wh);

      // Diagonal glass specular sheen
      ctx.fillStyle = 'rgba(224, 242, 254, 0.18)';
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww * 0.58, wy);
      ctx.lineTo(wx + ww * 0.18, wy + wh);
      ctx.lineTo(wx, wy + wh);
      ctx.closePath();
      ctx.fill();

      // Interior fluorescent ceiling strips on some office bays
      if (rand() < 0.45) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.14)';
        ctx.fillRect(wx + 8, wy + 7, ww - 16, 4);
      }

      // Fine vertical mullion bisecting the glass bay
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
      bctx.fillStyle = '#d0d0d0';
      bctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
    }
  }
  // Strong vertical structural mullions
  ctx.fillStyle = '#94a3b8';
  bctx.fillStyle = '#ffffff';
  for (let col = 0; col <= cols; col++) {
    ctx.fillRect(col * cw - 3, 0, 6, S);
    bctx.fillRect(col * cw - 3, 0, 6, S);
  }
  return { map: wrapFacade(c, true), bumpMap: wrapFacade(b, false) };
}

/**
 * Korean public / school / civic stone-panel facade (4 cols x 6 rows): granite cladding seams
 * and wide institutional ribbon windows + matching bump map.
 */
function createPublicFacade(): FacadePair {
  const S = 512;
  const cols = 4;
  const rows = 6;
  const cw = S / cols;
  const rh = S / rows;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const b = document.createElement('canvas');
  b.width = S;
  b.height = S;
  const bctx = b.getContext('2d')!;
  const rand = seededRandom(0xc1c0);

  ctx.fillStyle = '#cfd7e2';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#d4d4d4';
  bctx.fillRect(0, 0, S, S);

  // Subtle stone cladding block tone variation
  const stoneW = 64;
  const stoneH = 32;
  for (let sy = 0; sy < S; sy += stoneH) {
    for (let sx = 0; sx < S; sx += stoneW) {
      const shade = 200 + Math.floor(rand() * 14);
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
      ctx.fillRect(sx + 1, sy + 1, stoneW - 2, stoneH - 2);
    }
  }
  bctx.strokeStyle = '#909090';
  bctx.lineWidth = 2;
  for (let sy = 0; sy <= S; sy += stoneH) {
    bctx.beginPath();
    bctx.moveTo(0, sy);
    bctx.lineTo(S, sy);
    bctx.stroke();
  }
  for (let sx = 0; sx <= S; sx += stoneW) {
    bctx.beginPath();
    bctx.moveTo(sx, 0);
    bctx.lineTo(sx, S);
    bctx.stroke();
  }

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    for (let col = 0; col < cols; col++) {
      const wx = col * cw + 10;
      const wy = y0 + 18;
      const ww = cw - 20;
      const wh = rh - 30;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.fillRect(wx - 2, wy - 3, ww + 4, wh + 6);
      ctx.fillStyle = '#14304d';
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.2)';
      ctx.fillRect(wx + 3, wy + 3, ww * 0.5, wh * 0.36);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
      bctx.fillStyle = '#404040';
      bctx.fillRect(wx, wy, ww, wh);
    }
  }
  return { map: wrapFacade(c, true), bumpMap: wrapFacade(b, false) };
}

/** Subtle weathered concrete / Korean greenish-grey waterproof urethane rooftop texture */
export function createRoofTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const rand = seededRandom(0x900f);
  ctx.fillStyle = '#5e6b6b';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const v = 86 + Math.floor(rand() * 22);
    ctx.fillStyle = `rgb(${v - 4}, ${v + 4}, ${v + 2})`;
    ctx.fillRect(rand() * S, rand() * S, 3, 3);
  }
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.16)';
  ctx.lineWidth = 2;
  for (let p = 0; p <= S; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, S);
    ctx.moveTo(0, p);
    ctx.lineTo(S, p);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.12, 0.12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPuddleRoughnessTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#adadad';
  ctx.fillRect(0, 0, 256, 256);

  const puddles: Array<[number, number, number, number]> = [
    [56, 64, 42, 26],
    [184, 72, 36, 24],
    [124, 152, 54, 32],
    [48, 206, 38, 22],
    [208, 198, 44, 28],
  ];
  for (const [px, py, radX, radY] of puddles) {
    const grad = ctx.createRadialGradient(px, py, 3, px, py, Math.max(radX, radY));
    grad.addColorStop(0, '#0e0e0e');
    grad.addColorStop(0.6, '#222222');
    grad.addColorStop(1, 'rgba(173,173,173,0)');
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(1, radY / radX);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, radX, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createNightWindowEmissiveTexture(
  cols = 4,
  rows = 6,
  litChance = 0.52,
  palette: string[] = ['#fde68a', '#fef3c7', '#e0f2fe', '#fed7aa', '#f1f5f9']
): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, S, S);

  const cw = S / cols;
  const rh = S / rows;
  let seed = cols * 37 + rows * 91;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      if (rand() < litChance) {
        const x = col * cw + 14;
        const y = r * rh + 12;
        const w = cw - 28;
        const h = rh - 26;
        const colHex = palette[Math.floor(rand() * palette.length)];
        // Warm ceiling-to-floor interior lighting gradient inside each lit Korean room
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, colHex);
        grad.addColorStop(0.75, colHex);
        grad.addColorStop(1, 'rgba(30, 30, 35, 0.35)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);

        // Occasional drawn curtains / window sash silhouette for real apartment depth
        if (rand() < 0.42) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
          const curtainW = w * (0.24 + rand() * 0.24);
          if (rand() < 0.5) ctx.fillRect(x, y, curtainW, h);
          else ctx.fillRect(x + w - curtainW, y, curtainW, h);
        }
        // Subtle window mullion divider
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.fillRect(x + w * 0.5 - 1.5, y, 3, h);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface BuildingMaterialSet {
  shopWallMat: THREE.MeshStandardMaterial;
  aptWallMat: THREE.MeshStandardMaterial;
  villaWallMat: THREE.MeshStandardMaterial;
  publicWallMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
}

/** Facade wall materials per building category + shared flat roof material */
export function createBuildingMaterials(): BuildingMaterialSet {
  const shop = createShopFacade();
  const apt = createAptFacade();
  const villa = createVillaFacade();
  const pub = createPublicFacade();

  const shopWallMat = new THREE.MeshStandardMaterial({
    map: shop.map,
    bumpMap: shop.bumpMap,
    bumpScale: 0.14,
    emissiveMap: createNightWindowEmissiveTexture(4, 5, 0.68, ['#fef08a', '#bae6fd', '#fbcfe8', '#fed7aa']),
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.36,
    metalness: 0.28,
  });
  const aptWallMat = new THREE.MeshStandardMaterial({
    map: apt.map,
    bumpMap: apt.bumpMap,
    bumpScale: 0.18,
    // Realistic Korean apartment night mix: cool-white fluorescent living rooms + warm yellow bedrooms
    emissiveMap: createNightWindowEmissiveTexture(5, 8, 0.48, ['#f1f5f9', '#e0f2fe', '#fde68a', '#fef3c7', '#fed7aa']),
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.72,
  });
  const villaWallMat = new THREE.MeshStandardMaterial({
    map: villa.map,
    bumpMap: villa.bumpMap,
    bumpScale: 0.22,
    emissiveMap: createNightWindowEmissiveTexture(3, 4, 0.56, ['#fde68a', '#fed7aa', '#f1f5f9', '#e0f2fe', '#fef9c3']),
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.84,
  });
  const publicWallMat = new THREE.MeshStandardMaterial({
    map: pub.map,
    bumpMap: pub.bumpMap,
    bumpScale: 0.16,
    emissiveMap: createNightWindowEmissiveTexture(4, 6, 0.42, ['#bae6fd', '#e0f2fe', '#fef3c7']),
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.42,
    metalness: 0.22,
  });
  const roofMat = new THREE.MeshStandardMaterial({ map: createRoofTexture(), roughness: 0.88 });
  return { shopWallMat, aptWallMat, villaWallMat, publicWallMat, roofMat };
}

export type BuildingWallCategory = 'shop' | 'apt' | 'villa' | 'public';

/** Same category rule CityWorld uses: residential <= 16m is a low-rise villa, taller is an apartment */
export function buildingWallCategory(kind: 'shop' | 'residential' | 'public', height: number): BuildingWallCategory {
  if (kind === 'shop') return 'shop';
  if (kind === 'residential') return height <= 16 ? 'villa' : 'apt';
  return 'public';
}

export function createSignTexture(title: string, bg: string, fg = '#ffffff'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 116);
  ctx.fillStyle = fg;
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createManholeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3b424c';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 3;
  for (const r of [46, 30, 14]) {
    ctx.beginPath();
    ctx.arc(64, 64, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSpeedBumpTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#facc15';
  for (let x = -64; x < 320; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.lineTo(x + 18, 64);
    ctx.lineTo(x + 36, 0);
    ctx.lineTo(x + 18, 0);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createLampPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 224, 150, 0.42)');
  grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.16)');
  grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
