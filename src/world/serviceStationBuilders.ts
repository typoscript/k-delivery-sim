/**
 * Detailed low-poly Korean roadside service station builders:
 *  1. Branded Korean Self-Service Gas Station (SK / GS Caltex / S-OIL / HD Hyundai Oilbank / K-Oil)
 *     with LED price totem pole, dual dispenser island, hoses/nozzles, under-canopy LED strips & office.
 *  2. Lightning Motorcycle Repair Center (번개 오토바이 센터) with open shutter bay, lift, tool cabinet,
 *     spare tire rack, compressor, oil drums & safety apron.
 *  3. K-24 Convenience Store (K-24 편의점) with sliding glass door frame, interior shelves/coolers,
 *     3-colour neon fascia, A-frame 24H/ATM banner, recycling bin & outdoor parasol table + chairs.
 *
 * Every station merges all opaque parts into ONE vertex-coloured BufferGeometry and all glowing LED parts
 * into ONE emissive mesh so draw calls stay ultra-low (3–4 per station) despite rich architectural detail!
 */
import * as THREE from 'three';
import { mergeColoredParts } from './instancing';
import { excludeFromMirrors, freezeStatic } from './renderLayers';

export interface GasBrandStyle {
  id: string;
  shortLabel: string;
  fasciaHex: number;
  accentHex: number;
  pumpHex: number;
  pillarHex: number;
  signBg: string;
  signFg: string;
  gasolinePrice: number;
  dieselPrice: number;
}

/** Picks authentic Korean gas-station brand colours & LED prices from the OSM station name */
export function classifyGasBrand(name: string): GasBrandStyle {
  const n = name.trim();
  const up = n.toUpperCase();
  if (/SK|에스케이/i.test(up)) {
    return {
      id: 'sk',
      shortLabel: 'SK에너지',
      fasciaHex: 0xdc2626,
      accentHex: 0xf97316,
      pumpHex: 0xdc2626,
      pillarHex: 0xf8fafc,
      signBg: '#dc2626',
      signFg: '#ffffff',
      gasolinePrice: 1689,
      dieselPrice: 1549,
    };
  }
  if (/GS|칼텍스|지에스/i.test(up)) {
    return {
      id: 'gs',
      shortLabel: 'GS칼텍스',
      fasciaHex: 0x008f7a,
      accentHex: 0x2dd4bf,
      pumpHex: 0x008f7a,
      pillarHex: 0xf1f5f9,
      signBg: '#047857',
      signFg: '#ecfdf5',
      gasolinePrice: 1685,
      dieselPrice: 1545,
    };
  }
  if (/S-?OIL|에쓰오일|에스오일/i.test(up)) {
    return {
      id: 'soil',
      shortLabel: 'S-OIL',
      fasciaHex: 0xfacc15,
      accentHex: 0x15803d,
      pumpHex: 0xeab308,
      pillarHex: 0x15803d,
      signBg: '#facc15',
      signFg: '#14532d',
      gasolinePrice: 1675,
      dieselPrice: 1535,
    };
  }
  if (/현대|오일뱅크|HD|OILBANK/i.test(up)) {
    return {
      id: 'hyundai',
      shortLabel: 'HD오일뱅크',
      fasciaHex: 0x005bac,
      accentHex: 0x38bdf8,
      pumpHex: 0x0284c7,
      pillarHex: 0xf8fafc,
      signBg: '#1d4ed8',
      signFg: '#ffffff',
      gasolinePrice: 1679,
      dieselPrice: 1539,
    };
  }
  if (/알뜰/.test(n)) {
    return {
      id: 'altteul',
      shortLabel: '알뜰주유소',
      fasciaHex: 0x2563eb,
      accentHex: 0xf97316,
      pumpHex: 0x2563eb,
      pillarHex: 0xf8fafc,
      signBg: '#1d4ed8',
      signFg: '#fef08a',
      gasolinePrice: 1635,
      dieselPrice: 1495,
    };
  }
  return {
    id: 'koil',
    shortLabel: 'K-오일',
    fasciaHex: 0x0f172a,
    accentHex: 0xfacc15,
    pumpHex: 0xdc2626,
    pillarHex: 0xe2e8f0,
    signBg: '#eab308',
    signFg: '#0f172a',
    gasolinePrice: 1665,
    dieselPrice: 1525,
  };
}

interface Part {
  geometry: THREE.BufferGeometry;
  color: number;
}

const IDENTITY = new THREE.Matrix4();
const SHARED_OPAQUE_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.56,
  metalness: 0.22,
});
const SHARED_LED_MAT = new THREE.MeshBasicMaterial({
  vertexColors: true,
  color: new THREE.Color(0.78, 0.8, 0.84),
});

let stationPoolMat: THREE.MeshBasicMaterial | null = null;
let lastStationNightness = 0;

function getStationPoolMaterial(): THREE.MeshBasicMaterial {
  if (stationPoolMat) return stationPoolMat;
  let tex: THREE.CanvasTexture | null = null;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(64, 64, 8, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255, 248, 224, 0.95)');
      grad.addColorStop(0.55, 'rgba(255, 240, 200, 0.45)');
      grad.addColorStop(1, 'rgba(255, 232, 180, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  stationPoolMat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xfff0c8,
    transparent: true,
    opacity: 0.28 * lastStationNightness,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    visible: lastStationNightness >= 0.08,
  });
  return stationPoolMat;
}

/** Auto-lights gas station canopy LEDs, repair bay & CVS forecourt wash from dusk to night (O(1) shared materials) */
export function setServiceStationNightness(nightness: number): void {
  const k = Math.max(0, Math.min(1, nightness));
  lastStationNightness = k;
  SHARED_LED_MAT.color.setScalar(0.78 + 0.52 * k);
  if (stationPoolMat) {
    stationPoolMat.visible = k >= 0.08;
    stationPoolMat.opacity = 0.28 * k;
  }
}

/** Exposes current night-pool state for testing */
export function isServiceStationNightLit(): boolean {
  return lastStationNightness >= 0.08;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function cyl(rt: number, rb: number, h: number, segs: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rt, rb, h, segs).translate(x, y, z);
}

function mergeParts(parts: readonly Part[]): THREE.BufferGeometry {
  return mergeColoredParts(parts.map((p) => ({ geometry: p.geometry, matrix: IDENTITY, color: p.color })));
}

function createPriceTotemTexture(brand: GasBrandStyle): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 384;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#090d16';
    g.fillRect(0, 0, 192, 384);
    // Brand header bar
    g.fillStyle = brand.signBg;
    g.fillRect(6, 6, 180, 74);
    g.fillStyle = brand.signFg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 28px sans-serif';
    g.fillText(brand.shortLabel, 96, 34, 168);
    g.font = '800 16px sans-serif';
    g.fillText('SELF 셀프주유소', 96, 64, 168);

    // Glowing LED price rows (휘발유 / 경유 / 고급유)
    const rows = [
      { label: '휘발유', price: brand.gasolinePrice, badge: '#eab308', led: '#fde047' },
      { label: '경유', price: brand.dieselPrice, badge: '#16a34a', led: '#4ade80' },
      { label: '고급유', price: brand.gasolinePrice + 230, badge: '#dc2626', led: '#fb923c' },
    ];
    rows.forEach((r, idx) => {
      const y = 104 + idx * 84;
      g.fillStyle = '#111827';
      g.fillRect(10, y, 172, 72);
      g.fillStyle = r.badge;
      g.fillRect(14, y + 6, 66, 22);
      g.fillStyle = '#ffffff';
      g.font = '900 14px sans-serif';
      g.fillText(r.label, 47, y + 18);
      g.fillStyle = r.led;
      g.font = '900 34px monospace';
      g.textAlign = 'right';
      g.fillText(r.price.toLocaleString(), 174, y + 50);
      g.textAlign = 'center';
    });

    // Bottom 24H open badge
    g.fillStyle = '#1e293b';
    g.fillRect(10, 356, 172, 22);
    g.fillStyle = '#38bdf8';
    g.font = '900 13px sans-serif';
    g.fillText('24시간 · 카드/셀프', 96, 367);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCvsBannerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#064e3b';
    g.fillRect(0, 0, 160, 256);
    g.strokeStyle = '#34d399';
    g.lineWidth = 8;
    g.strokeRect(6, 6, 148, 244);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fef08a';
    g.font = '900 30px sans-serif';
    g.fillText('24H', 80, 44);
    g.fillStyle = '#ffffff';
    g.font = '900 22px sans-serif';
    g.fillText('⚡ 에너지음료', 80, 102, 136);
    g.fillText('☕ 아이스커피', 80, 144, 136);
    g.fillText('🔋 보조배터리', 80, 186, 136);
    g.fillStyle = '#38bdf8';
    g.font = '900 18px sans-serif';
    g.fillText('ATM · 택배', 80, 226);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface BuiltStationProp {
  object: THREE.Group;
  dispose: () => void;
}

/** 1. Detailed Korean Self-Service Gas Station (branded canopy, dual pumps, price totem, office) */
export function buildDetailedGasStation(
  x: number,
  z: number,
  heading: number,
  signTitle: string,
  stationName: string,
  createSignTex: (title: string, bg: string, fg?: string) => THREE.CanvasTexture,
): BuiltStationProp {
  const brand = classifyGasBrand(stationName);
  const group = new THREE.Group();
  group.name = 'gas_station';
  group.position.set(x, 0, z);
  group.rotation.y = heading;

  const opaque: Part[] = [
    // Concrete refueling forecourt apron + yellow/black refueling bay safety border
    { geometry: box(6.8, 0.06, 5.2, 0, 0.03, 0.7), color: 0xcbd5e1 },
    { geometry: box(6.2, 0.07, 0.18, 0, 0.035, 3.1), color: 0xfacc15 },
    { geometry: box(0.18, 0.07, 4.4, -3.0, 0.035, 0.9), color: 0xfacc15 },
    { geometry: box(0.18, 0.07, 4.4, 3.0, 0.035, 0.9), color: 0xfacc15 },
    // Entry chevron arrow painted on concrete
    { geometry: box(0.9, 0.075, 0.24, 0, 0.036, 2.35), color: 0x0f172a },
    { geometry: box(0.55, 0.075, 0.55, 0, 0.036, 2.02), color: 0xfacc15 },

    // Multi-layered branded canopy roof (white soffit + thick brand fascia + accent stripe)
    { geometry: box(7.1, 0.14, 5.1, 0, 3.74, 0.45), color: 0xf8fafc },
    { geometry: box(7.3, 0.56, 5.3, 0, 4.08, 0.45), color: brand.fasciaHex },
    { geometry: box(7.36, 0.14, 5.36, 0, 3.82, 0.45), color: brand.accentHex },
    { geometry: box(7.15, 0.12, 5.15, 0, 4.4, 0.45), color: 0x475569 },

    // 2 Cladded heavy canopy pillars with dark protective bumper bases & red fire-extinguisher cabinet
    ...([-2.95, 2.95] as const).flatMap((px) => [
      { geometry: box(0.54, 0.75, 0.54, px, 0.4, -0.65), color: 0x1e293b },
      { geometry: box(0.42, 3.0, 0.42, px, 2.25, -0.65), color: brand.pillarHex },
      { geometry: box(0.46, 0.22, 0.46, px, 3.45, -0.65), color: brand.accentHex },
    ]),
    { geometry: box(0.28, 0.58, 0.22, 2.95, 1.15, -0.34), color: 0xdc2626 },

    // Raised concrete pump island + yellow/black steel crash hoops at both ends
    { geometry: box(3.3, 0.16, 0.96, 0, 0.11, -0.65), color: 0x94a3b8 },
    { geometry: box(3.34, 0.06, 0.98, 0, 0.19, -0.65), color: 0xfacc15 },
    ...([-1.72, 1.72] as const).flatMap((bx) => [
      { geometry: cyl(0.05, 0.05, 0.85, 6, bx, 0.46, -0.92), color: 0xfacc15 },
      { geometry: cyl(0.05, 0.05, 0.85, 6, bx, 0.46, -0.38), color: 0xfacc15 },
      { geometry: box(0.1, 0.09, 0.64, bx, 0.86, -0.65), color: 0x1e293b },
    ]),

    // Dual sculpted self-service fuel dispensers (left & right pumps with arches, nozzles, hoses & glove box!)
    ...([-0.92, 0.92] as const).flatMap((px) => [
      { geometry: box(0.86, 0.72, 0.58, px, 0.55, -0.65), color: 0x1e293b }, // pump lower body
      { geometry: box(0.88, 0.14, 0.62, px, 0.94, -0.65), color: brand.accentHex },
      { geometry: box(0.84, 0.92, 0.52, px, 1.44, -0.65), color: 0xf8fafc }, // upper display housing
      { geometry: box(0.92, 0.2, 0.62, px, 1.98, -0.65), color: brand.pumpHex }, // branded pump crown
      { geometry: box(0.1, 1.05, 0.56, px - 0.42, 1.42, -0.65), color: brand.pumpHex }, // side pillars
      { geometry: box(0.1, 1.05, 0.56, px + 0.42, 1.42, -0.65), color: brand.pumpHex },
      // Yellow gasoline & green diesel nozzle holsters + black rubber hose loop
      { geometry: box(0.12, 0.22, 0.12, px - 0.24, 1.24, -0.34), color: 0xfacc15 },
      { geometry: box(0.12, 0.22, 0.12, px + 0.24, 1.24, -0.34), color: 0x16a34a },
      { geometry: box(0.06, 0.72, 0.06, px + 0.48, 1.38, -0.52), color: 0x0f172a },
      { geometry: box(0.16, 0.06, 0.06, px + 0.42, 1.72, -0.52), color: 0x0f172a },
    ]),
    // Disposable gloves & paper-towel stand between the two pumps
    { geometry: box(0.36, 0.98, 0.32, 0, 0.68, -0.65), color: 0x0284c7 },
    { geometry: box(0.28, 0.18, 0.26, 0, 1.24, -0.65), color: 0xf8fafc },

    // Rear station cashier office booth (panoramic window frame + door + AC unit)
    { geometry: box(4.8, 2.75, 1.35, 0, 1.4, -2.55), color: 0xe2e8f0 },
    { geometry: box(4.92, 0.28, 1.48, 0, 2.86, -2.55), color: brand.fasciaHex },
    { geometry: box(1.05, 2.1, 0.08, -1.45, 1.08, -1.86), color: 0x334155 }, // office door frame
    { geometry: box(2.35, 1.32, 0.08, 0.75, 1.56, -1.86), color: 0x1e293b }, // office window frame

    // Price totem monolith structure on front-left sidewalk corner
    { geometry: box(1.12, 0.28, 0.42, -3.55, 0.14, 2.05), color: 0x334155 },
    { geometry: box(1.02, 3.65, 0.26, -3.55, 2.08, 2.05), color: 0x0f172a },
    { geometry: box(1.06, 0.14, 0.3, -3.55, 3.94, 2.05), color: brand.accentHex },

    // Two bright orange safety traffic cones at the bay edge
    { geometry: cyl(0.06, 0.18, 0.56, 6, 3.15, 0.32, 2.75), color: 0xf97316 },
    { geometry: cyl(0.11, 0.14, 0.14, 6, 3.15, 0.36, 2.75), color: 0xf8fafc },
  ];

  // Emissive LED parts (merged into 1 unlit mesh): canopy ceiling lights, pump LCDs, warm office window!
  const leds: Part[] = [
    { geometry: box(1.8, 0.05, 0.42, -1.5, 3.66, 0.9), color: 0xfffbeb },
    { geometry: box(1.8, 0.05, 0.42, 1.5, 3.66, 0.9), color: 0xfffbeb },
    { geometry: box(1.8, 0.05, 0.42, -1.5, 3.66, -0.45), color: 0xfffbeb },
    { geometry: box(1.8, 0.05, 0.42, 1.5, 3.66, -0.45), color: 0xfffbeb },
    // Pump digital LCD price/liter displays (front + back)
    { geometry: box(0.56, 0.26, 0.04, -0.92, 1.62, -0.38), color: 0x38bdf8 },
    { geometry: box(0.56, 0.26, 0.04, 0.92, 1.62, -0.38), color: 0x38bdf8 },
    { geometry: box(0.56, 0.26, 0.04, -0.92, 1.62, -0.92), color: 0x38bdf8 },
    { geometry: box(0.56, 0.26, 0.04, 0.92, 1.62, -0.92), color: 0x38bdf8 },
    // Warm lit cashier office interior glass
    { geometry: box(2.16, 1.14, 0.04, 0.75, 1.56, -1.83), color: 0xfef3c7 },
    { geometry: box(0.84, 1.88, 0.04, -1.45, 1.1, -1.83), color: 0xe0f2fe },
  ];

  const opaqueGeo = mergeParts(opaque);
  const ledGeo = mergeParts(leds);
  const signTex = createSignTex(signTitle, brand.signBg, brand.signFg);
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signGeo = new THREE.PlaneGeometry(6.4, 0.68);
  const signFront = new THREE.Mesh(signGeo, signMat);
  signFront.position.set(0, 4.14, 3.12);

  const totemTex = createPriceTotemTexture(brand);
  const totemMat = new THREE.MeshBasicMaterial({ map: totemTex });
  const totemGeo = new THREE.PlaneGeometry(0.94, 3.45);
  const totemFront = new THREE.Mesh(totemGeo, totemMat);
  totemFront.position.set(-3.55, 2.08, 2.19);
  const totemBack = new THREE.Mesh(totemGeo, totemMat);
  totemBack.rotation.y = Math.PI;
  totemBack.position.set(-3.55, 2.08, 1.91);

  const poolGeo = new THREE.PlaneGeometry(7.6, 6.0);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMesh = new THREE.Mesh(poolGeo, getStationPoolMaterial());
  poolMesh.position.set(0, 0.085, 0.4);

  group.add(
    new THREE.Mesh(opaqueGeo, SHARED_OPAQUE_MAT),
    new THREE.Mesh(ledGeo, SHARED_LED_MAT),
    signFront,
    totemFront,
    totemBack,
    poolMesh,
  );
  excludeFromMirrors(group);
  freezeStatic(group);

  return {
    object: group,
    dispose: () => {
      opaqueGeo.dispose();
      ledGeo.dispose();
      signGeo.dispose();
      signMat.dispose();
      signTex.dispose();
      totemGeo.dispose();
      totemMat.dispose();
      totemTex.dispose();
      poolGeo.dispose();
    },
  };
}

/** 2. Detailed Motorcycle Repair Center (open shutter garage bay, lift, tool cabinet, tire rack, compressor) */
export function buildDetailedRepairShop(
  x: number,
  z: number,
  heading: number,
  label: string,
  createSignTex: (title: string, bg: string, fg?: string) => THREE.CanvasTexture,
): BuiltStationProp {
  const group = new THREE.Group();
  group.name = 'repair_shop';
  group.position.set(x, 0, z);
  group.rotation.y = heading;

  const opaque: Part[] = [
    // Service bay apron + orange/yellow safety frame
    { geometry: box(6.4, 0.06, 4.6, 0, 0.03, 1.15), color: 0x94a3b8 },
    { geometry: box(5.8, 0.07, 0.22, 0, 0.035, 3.25), color: 0xf97316 },
    { geometry: box(0.22, 0.07, 4.0, -2.8, 0.035, 1.3), color: 0xf97316 },
    { geometry: box(0.22, 0.07, 4.0, 2.8, 0.035, 1.3), color: 0xf97316 },
    { geometry: box(5.2, 0.07, 3.4, 0, 0.032, 1.3), color: 0x475569 },

    // Open-front garage structure (left wall, right wall, rear wall, roof & orange industrial fascia)
    { geometry: box(0.32, 3.6, 2.9, -3.0, 1.82, -1.7), color: 0x334155 },
    { geometry: box(0.32, 3.6, 2.9, 3.0, 1.82, -1.7), color: 0x334155 },
    { geometry: box(6.3, 3.6, 0.28, 0, 1.82, -3.05), color: 0x1e293b },
    { geometry: box(6.35, 0.34, 3.1, 0, 3.62, -1.7), color: 0x1e293b },
    { geometry: box(6.5, 0.28, 3.25, 0, 3.84, -1.65), color: 0xea580c },
    // Front awning overhang shielding the bay entrance
    { geometry: box(6.4, 0.14, 1.25, 0, 3.46, 0.32), color: 0x334155 },
    { geometry: box(6.45, 0.14, 0.16, 0, 3.42, 0.92), color: 0xfacc15 },

    // Half-rolled-up ribbed steel garage shutter above the open doorway (y = 2.6..3.45)
    { geometry: box(5.6, 0.82, 0.14, 0, 3.02, -0.32), color: 0x64748b },
    { geometry: box(5.62, 0.06, 0.16, 0, 2.82, -0.32), color: 0x475569 },
    { geometry: box(5.62, 0.06, 0.16, 0, 3.02, -0.32), color: 0x475569 },
    { geometry: box(5.62, 0.06, 0.16, 0, 3.22, -0.32), color: 0x475569 },
    // Workshop interior floor
    { geometry: box(5.7, 0.08, 2.75, 0, 0.04, -1.65), color: 0x64748b },

    // Inside bay: Red hydraulic motorcycle service lift table
    { geometry: box(0.95, 0.12, 2.15, -0.25, 0.34, -1.55), color: 0xdc2626 },
    { geometry: box(0.72, 0.24, 1.35, -0.25, 0.18, -1.55), color: 0x1e293b },
    { geometry: box(0.92, 0.08, 0.45, -0.25, 0.16, -0.38), color: 0x94a3b8 },

    // Inside bay left: Bright red rolling mechanic tool cabinet + pegboard wall
    { geometry: box(1.15, 1.12, 0.62, -2.15, 0.62, -2.55), color: 0xdc2626 },
    { geometry: box(1.18, 0.08, 0.66, -2.15, 1.2, -2.55), color: 0x0f172a },
    { geometry: box(1.04, 0.05, 0.65, -2.15, 0.94, -2.55), color: 0xe2e8f0 },
    { geometry: box(1.04, 0.05, 0.65, -2.15, 0.68, -2.55), color: 0xe2e8f0 },
    { geometry: box(1.4, 1.0, 0.08, -2.05, 1.95, -2.86), color: 0x475569 },

    // Inside bay right: Spare motorcycle tire rack holding 4 tires!
    { geometry: box(1.45, 1.85, 0.52, 1.95, 0.98, -2.58), color: 0x334155 },
    ...([1.42, 1.76, 2.1, 2.44] as const).map((tx) => ({
      geometry: new THREE.CylinderGeometry(0.28, 0.28, 0.18, 10).rotateZ(Math.PI / 2).translate(tx, 1.35, -2.52),
      color: 0x111827,
    })),

    // Outside bay right: Blue air compressor & 2 colorful engine oil drums
    { geometry: cyl(0.24, 0.24, 0.78, 8, 2.48, 0.45, -0.05), color: 0x0284c7 },
    { geometry: cyl(0.24, 0.24, 0.78, 8, 2.02, 0.45, -0.15), color: 0xfacc15 },
    { geometry: box(0.62, 0.44, 0.36, -2.42, 0.28, -0.05), color: 0x0284c7 },
    { geometry: cyl(0.06, 0.16, 0.52, 6, -2.92, 0.28, 3.05), color: 0xf97316 },
    { geometry: cyl(0.06, 0.16, 0.52, 6, 2.92, 0.28, 3.05), color: 0xf97316 },
  ];

  // Bright workshop interior fluorescent lights + diagnostic screen
  const leds: Part[] = [
    { geometry: box(2.4, 0.08, 0.22, -1.2, 3.38, -1.6), color: 0xf0f9ff },
    { geometry: box(2.4, 0.08, 0.22, 1.2, 3.38, -1.6), color: 0xf0f9ff },
    { geometry: box(0.55, 0.38, 0.04, -2.05, 1.98, -2.8), color: 0x38bdf8 },
  ];

  const opaqueGeo = mergeParts(opaque);
  const ledGeo = mergeParts(leds);
  const signTex = createSignTex(`🔧 ${label} 번개 오토바이 센터 · 정비/튜닝`, '#ea580c', '#ffffff');
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signGeo = new THREE.BoxGeometry(6.2, 0.88, 0.2);
  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.position.set(0, 4.28, -0.15);

  const poolGeo = new THREE.PlaneGeometry(6.2, 4.6);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMesh = new THREE.Mesh(poolGeo, getStationPoolMaterial());
  poolMesh.position.set(0, 0.085, 0.45);

  group.add(
    new THREE.Mesh(opaqueGeo, SHARED_OPAQUE_MAT),
    new THREE.Mesh(ledGeo, SHARED_LED_MAT),
    signMesh,
    poolMesh,
  );
  excludeFromMirrors(group);
  freezeStatic(group);

  return {
    object: group,
    dispose: () => {
      opaqueGeo.dispose();
      ledGeo.dispose();
      signGeo.dispose();
      signMat.dispose();
      signTex.dispose();
      poolGeo.dispose();
    },
  };
}

/** 3. Detailed K-24 Korean Convenience Store (glass door frame, interior shelves/coolers, parasol + chairs, 24H banner) */
export function buildDetailedConvenienceStore(
  x: number,
  z: number,
  heading: number,
  createSignTex: (title: string, bg: string, fg?: string) => THREE.CanvasTexture,
): BuiltStationProp {
  const group = new THREE.Group();
  group.name = 'convenience_store';
  group.position.set(x, 0, z);
  group.rotation.y = heading;

  const opaque: Part[] = [
    // Tiled entry pad with emerald safety border
    { geometry: box(5.8, 0.06, 4.0, 0, 0.03, 1.25), color: 0xe2e8f0 },
    { geometry: box(5.4, 0.07, 0.18, 0, 0.035, 3.1), color: 0x10b981 },

    // Main store shell + granite lower kickplate + overhanging eaves
    { geometry: box(5.8, 3.45, 2.55, 0, 1.75, -1.42), color: 0xf8fafc },
    { geometry: box(5.86, 0.36, 2.6, 0, 0.2, -1.42), color: 0x475569 },
    { geometry: box(6.0, 0.16, 0.85, 0, 3.48, 0.18), color: 0x1e293b },

    // Aluminum storefront window mullions + sliding automatic glass door frame (left side x = -1.35)
    { geometry: box(4.95, 0.09, 0.12, 0, 2.48, -0.11), color: 0x334155 },
    { geometry: box(4.95, 0.09, 0.12, 0, 0.4, -0.11), color: 0x334155 },
    ...([-2.45, -1.85, -0.82, 0.35, 1.45, 2.45] as const).map((mx) => ({
      geometry: box(0.08, 2.15, 0.12, mx, 1.44, -0.11),
      color: 0x334155,
    })),
    // Automatic door sensor bar & green door handle strips
    { geometry: box(1.1, 0.14, 0.16, -1.34, 2.58, -0.08), color: 0x0f172a },
    { geometry: box(0.05, 0.65, 0.06, -1.42, 1.15, -0.05), color: 0x10b981 },
    { geometry: box(0.05, 0.65, 0.06, -1.26, 1.15, -0.05), color: 0x10b981 },

    // Interior shelves & colorful drink fridge rows visible through the showcase glass!
    { geometry: box(1.8, 1.55, 0.14, 1.45, 1.2, -0.18), color: 0x0284c7 }, // blue beverage cooler
    { geometry: box(1.6, 0.12, 0.16, 1.45, 1.65, -0.16), color: 0xfacc15 },
    { geometry: box(1.6, 0.12, 0.16, 1.45, 1.25, -0.16), color: 0xef4444 },
    { geometry: box(1.6, 0.12, 0.16, 1.45, 0.85, -0.16), color: 0x22c55e },

    // Recycling & ice-cup trash bin beside entrance
    { geometry: box(0.68, 0.82, 0.44, 0.48, 0.44, 0.18), color: 0x475569 },
    { geometry: box(0.28, 0.12, 0.38, 0.32, 0.9, 0.18), color: 0x0ea5e9 },
    { geometry: box(0.28, 0.12, 0.38, 0.64, 0.9, 0.18), color: 0x10b981 },

    // Sidewalk A-frame banner stand frame (left front)
    { geometry: box(0.76, 1.26, 0.12, -2.52, 0.66, 0.62), color: 0x1e293b },

    // Outdoor Korean CVS plastic table + 2 chairs + blue/white umbrella parasol!
    { geometry: cyl(0.05, 0.06, 2.35, 8, 2.2, 1.2, 0.95), color: 0x64748b },
    { geometry: cyl(0.64, 0.64, 0.07, 10, 2.2, 0.78, 0.95), color: 0xf8fafc },
    { geometry: new THREE.ConeGeometry(1.22, 0.48, 8).translate(2.2, 2.38, 0.95), color: 0x0284c7 },
    { geometry: cyl(1.22, 1.22, 0.09, 8, 2.2, 2.12, 0.95), color: 0xf8fafc },
    // 2 plastic stools/chairs flanking the parasol table
    ...([1.48, 2.92] as const).flatMap((cx) => [
      { geometry: box(0.42, 0.07, 0.42, cx, 0.46, 0.95), color: 0x38bdf8 },
      { geometry: box(0.38, 0.44, 0.38, cx, 0.22, 0.95), color: 0x0284c7 },
    ]),
  ];

  // Brightly glowing showcase interior & signature 3-colour Korean CVS neon fascia stripes!
  const leds: Part[] = [
    { geometry: box(4.8, 1.98, 0.04, 0, 1.44, -0.15), color: 0xfffbeb },
    { geometry: box(5.92, 0.22, 0.22, 0, 3.4, -0.12), color: 0x10b981 },
    { geometry: box(5.92, 0.14, 0.22, 0, 3.2, -0.12), color: 0x0ea5e9 },
    { geometry: box(5.92, 0.12, 0.22, 0, 3.05, -0.12), color: 0xf97316 },
  ];

  const opaqueGeo = mergeParts(opaque);
  const ledGeo = mergeParts(leds);
  const signTex = createSignTex('🏪 K-24 편의점 · 24시간', '#047857', '#ecfdf5');
  const signMat = new THREE.MeshBasicMaterial({ map: signTex });
  const signGeo = new THREE.BoxGeometry(5.6, 0.85, 0.2);
  const signMesh = new THREE.Mesh(signGeo, signMat);
  signMesh.position.set(0, 3.98, -0.12);

  const bannerTex = createCvsBannerTexture();
  const bannerMat = new THREE.MeshBasicMaterial({ map: bannerTex });
  const bannerGeo = new THREE.PlaneGeometry(0.68, 1.14);
  const bannerMesh = new THREE.Mesh(bannerGeo, bannerMat);
  bannerMesh.position.set(-2.52, 0.66, 0.69);

  const poolGeo = new THREE.PlaneGeometry(6.4, 4.2);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMesh = new THREE.Mesh(poolGeo, getStationPoolMaterial());
  poolMesh.position.set(0, 0.085, 0.85);

  group.add(
    new THREE.Mesh(opaqueGeo, SHARED_OPAQUE_MAT),
    new THREE.Mesh(ledGeo, SHARED_LED_MAT),
    signMesh,
    bannerMesh,
    poolMesh,
  );
  excludeFromMirrors(group);
  freezeStatic(group);

  return {
    object: group,
    dispose: () => {
      opaqueGeo.dispose();
      ledGeo.dispose();
      signGeo.dispose();
      signMat.dispose();
      signTex.dispose();
      bannerGeo.dispose();
      bannerMat.dispose();
      bannerTex.dispose();
      poolGeo.dispose();
    },
  };
}
