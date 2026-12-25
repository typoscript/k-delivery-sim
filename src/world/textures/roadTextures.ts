import * as THREE from 'three';
import { seededRandom } from '../../seededRandom';

/** Procedural Korean road asphalt, interlocking sidewalk brick, bump & wet-puddle roughness textures */

/** Anisotropic filtering of large surfaces seen at a shallow angle (three caps it to what the GPU supports) */
export const SURFACE_ANISOTROPY = 8;

export function createAsphaltTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  // Worn charcoal-slate Korean asphalt base (sRGB; about 12% linear reflectance like real aged asphalt)
  ctx.fillStyle = '#5d636c';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRandom(0xa5f1);

  // Subtle longitudinal tire-wear polish tracks along lane travel direction (V axis)
  for (const cx of [S * 0.24, S * 0.44, S * 0.66, S * 0.84]) {
    const g = ctx.createLinearGradient(cx - 28, 0, cx + 28, 0);
    g.addColorStop(0, 'rgba(118, 124, 133, 0)');
    g.addColorStop(0.5, 'rgba(118, 124, 133, 0.22)');
    g.addColorStop(1, 'rgba(118, 124, 133, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - 28, 0, 56, S);
  }

  // Occasional darker asphalt repair patches (real Korean road patching)
  for (let i = 0; i < 4; i++) {
    const px = rand() * (S - 90);
    const py = rand() * (S - 110);
    const pw = 42 + rand() * 58;
    const ph = 52 + rand() * 72;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(78, 84, 92, 0.42)' : 'rgba(108, 114, 123, 0.26)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(62, 69, 78, 0.48)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  // Fine + medium mineral aggregate stone speckles (salt-and-pepper texture)
  for (let i = 0; i < 9500; i++) {
    const v = 79 + Math.floor(rand() * 40);
    const tint = Math.floor(rand() * 5);
    ctx.fillStyle = `rgb(${v},${v + 2 + (tint >> 1)},${v + 4 + tint})`;
    const sz = rand() < 0.78 ? 2 : 3;
    ctx.fillRect(rand() * S, rand() * S, sz, sz);
  }
  // Occasional bright quartz aggregate flecks
  for (let i = 0; i < 700; i++) {
    const v = 126 + Math.floor(rand() * 24);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 6},0.55)`;
    ctx.fillRect(rand() * S, rand() * S, 1.5, 1.5);
  }

  // Subtle dark tar-sealed hairline cracks
  ctx.strokeStyle = 'rgba(56, 64, 73, 0.55)';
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
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = SURFACE_ANISOTROPY;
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
  tex.anisotropy = SURFACE_ANISOTROPY;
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
  tex.anisotropy = SURFACE_ANISOTROPY;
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
  tex.anisotropy = SURFACE_ANISOTROPY;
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
