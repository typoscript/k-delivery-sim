/**
 * Sculpted low-poly Korean AI vehicle geometries (sedan/taxi, SUV, 1-ton Porter truck, compact, Suwon city bus)
 * for InstancedMesh rendering in VehicleFleetRenderer.
 *
 * Uses side-profile ExtrudeGeometry for sloped windshields/hoods and vertex-coloured merged trim parts
 * (grilles, bumpers, side mirrors, window pillars, Korean white/yellow license plates, roof HVAC, cargo ribs)
 * so visual richness jumps dramatically with near-zero extra draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeColoredParts } from './instancing';

export interface ColoredPart {
  geometry: THREE.BufferGeometry;
  color: number;
}

const IDENTITY = new THREE.Matrix4();

/** Normalises any geometry (indexed or non-indexed) so mergeGeometries never mismatches attributes */
function prep(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out.getAttribute('uv')) out.deleteAttribute('uv');
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  return prep(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
}

export function mergePlain(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts.map(prep), false);
  if (!g) throw new Error('vehicleMeshes: mergePlain failed');
  return g;
}

export function mergeTrim(parts: readonly ColoredPart[]): THREE.BufferGeometry {
  return mergeColoredParts(parts.map((p) => ({ geometry: prep(p.geometry), matrix: IDENTITY, color: p.color })));
}

/**
 * Extrudes a 2D side silhouette [(z, y), ...] symmetrically across X in [-width/2, +width/2].
 * Positive Z is vehicle forward; positive Y is up.
 */
export function extrudeProfile(ptsZY: ReadonlyArray<[number, number]>, width: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(ptsZY[0][0], ptsZY[0][1]);
  for (let i = 1; i < ptsZY.length; i++) shape.lineTo(ptsZY[i][0], ptsZY[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -width / 2);
  // Rotate -90 deg around Y: (shapeX, shapeY, extrudeZ) -> (-extrudeZ, shapeY, +shapeX)
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return prep(geo);
}

/** Dark wheel-arch eyebrows on all 4 corners */
function wheelArchParts(halfW: number, wheelY: number, zFront: number, zRear: number): ColoredPart[] {
  const parts: ColoredPart[] = [];
  for (const sx of [-1, 1]) {
    for (const wz of [zFront, zRear]) {
      parts.push({ geometry: box(0.08, 0.14, 0.78, sx * halfW, wheelY + 0.34, wz), color: 0x1e293b });
      parts.push({ geometry: box(0.08, 0.32, 0.12, sx * halfW, wheelY + 0.16, wz + 0.38), color: 0x1e293b });
      parts.push({ geometry: box(0.08, 0.32, 0.12, sx * halfW, wheelY + 0.16, wz - 0.38), color: 0x1e293b });
    }
  }
  return parts;
}

/** Korean license plate (white passenger #f8fafc or yellow commercial #facc15) with thin dark frame */
function licensePlateParts(z: number, y: number, color = 0xf8fafc, w = 0.54, h = 0.13): ColoredPart[] {
  const sign = z >= 0 ? 1 : -1;
  return [
    { geometry: box(w + 0.04, h + 0.03, 0.03, 0, y, z), color: 0x1e293b },
    { geometry: box(w, h, 0.03, 0, y, z + sign * 0.014), color },
  ];
}

/** Left & right side mirrors mounted on stalks */
function sideMirrorParts(halfW: number, y: number, z: number, sizeW = 0.18, sizeH = 0.12): ColoredPart[] {
  const parts: ColoredPart[] = [];
  for (const sx of [-1, 1]) {
    parts.push({ geometry: box(0.12, 0.05, 0.06, sx * (halfW + 0.04), y - 0.02, z), color: 0x1e293b });
    parts.push({ geometry: box(sizeW, sizeH, 0.12, sx * (halfW + sizeW * 0.52), y + 0.02, z - 0.02), color: 0x334155 });
  }
  return parts;
}

export interface VehicleStyleGeos {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
}

/** 1. Sculpted Korean Sedan (Sonata / Avante / K5 / Taxi) */
export function buildSedanGeos(): VehicleStyleGeos {
  const body = extrudeProfile(
    [
      [-2.12, 0.34],
      [2.12, 0.34],
      [2.14, 0.72],
      [1.92, 0.88],
      [1.04, 0.96],
      [0.42, 1.46],
      [-0.86, 1.46],
      [-1.54, 1.0],
      [-2.08, 0.92],
      [-2.14, 0.62],
    ],
    1.86,
  );
  const glass = mergePlain([
    extrudeProfile(
      [
        [-1.44, 0.98],
        [0.94, 0.98],
        [0.42, 1.4],
        [-0.84, 1.4],
      ],
      1.74,
    ),
    box(1.88, 0.38, 1.56, 0, 1.18, -0.22),
  ]);
  const trim = mergeTrim([
    // Front & rear dark bumpers
    { geometry: box(1.9, 0.24, 0.14, 0, 0.42, 2.1), color: 0x1e293b },
    { geometry: box(1.9, 0.24, 0.14, 0, 0.42, -2.1), color: 0x1e293b },
    // Front radiator grille + chrome bar
    { geometry: box(0.96, 0.24, 0.08, 0, 0.68, 2.13), color: 0x0f172a },
    { geometry: box(0.9, 0.04, 0.09, 0, 0.72, 2.15), color: 0xcbd5e1 },
    // B-pillars breaking side glass into front/rear windows + roof shark-fin antenna
    { geometry: box(1.9, 0.4, 0.12, 0, 1.2, -0.18), color: 0x0f172a },
    { geometry: box(0.06, 0.1, 0.18, 0, 1.5, -0.76), color: 0x1e293b },
    // Side mirrors, wheel arches, Korean white license plates & exhaust tip
    ...sideMirrorParts(0.92, 1.0, 0.64),
    ...wheelArchParts(0.92, 0.34, 1.28, -1.28),
    ...licensePlateParts(2.16, 0.48, 0xf8fafc),
    ...licensePlateParts(-2.16, 0.56, 0xf8fafc),
    { geometry: box(0.14, 0.08, 0.16, -0.62, 0.32, -2.14), color: 0x94a3b8 },
  ]);
  return { body, glass, trim };
}

/** 2. Sculpted Korean SUV (Sorento / Tucson / Palisade) */
export function buildSuvGeos(): VehicleStyleGeos {
  const body = extrudeProfile(
    [
      [-2.18, 0.38],
      [2.18, 0.38],
      [2.2, 0.84],
      [2.02, 1.04],
      [1.1, 1.12],
      [0.54, 1.78],
      [-1.78, 1.78],
      [-2.16, 1.12],
      [-2.2, 0.68],
    ],
    1.94,
  );
  const glass = mergePlain([
    extrudeProfile(
      [
        [-2.05, 1.14],
        [1.04, 1.14],
        [0.54, 1.7],
        [-1.72, 1.7],
      ],
      1.82,
    ),
    box(1.96, 0.5, 2.38, 0, 1.42, -0.52),
  ]);
  const trim = mergeTrim([
    // Rugged matte-black SUV bumpers + silver skid plates
    { geometry: box(1.98, 0.28, 0.16, 0, 0.46, 2.16), color: 0x1e293b },
    { geometry: box(1.98, 0.28, 0.16, 0, 0.46, -2.16), color: 0x1e293b },
    { geometry: box(1.12, 0.12, 0.18, 0, 0.38, 2.18), color: 0x94a3b8 },
    { geometry: box(1.12, 0.12, 0.18, 0, 0.38, -2.18), color: 0x94a3b8 },
    // Bold SUV grille + chrome slats
    { geometry: box(1.1, 0.34, 0.08, 0, 0.82, 2.19), color: 0x0f172a },
    { geometry: box(1.02, 0.04, 0.09, 0, 0.88, 2.21), color: 0xe2e8f0 },
    { geometry: box(1.02, 0.04, 0.09, 0, 0.76, 2.21), color: 0xe2e8f0 },
    // Roof rails & rear roof spoiler
    { geometry: box(0.08, 0.08, 2.18, -0.76, 1.84, -0.56), color: 0x475569 },
    { geometry: box(0.08, 0.08, 2.18, 0.76, 1.84, -0.56), color: 0x475569 },
    { geometry: box(1.78, 0.08, 0.22, 0, 1.78, -1.86), color: 0x1e293b },
    // B & C pillars
    { geometry: box(1.98, 0.52, 0.14, 0, 1.44, -0.14), color: 0x0f172a },
    { geometry: box(1.98, 0.52, 0.14, 0, 1.44, -1.16), color: 0x0f172a },
    ...sideMirrorParts(0.96, 1.16, 0.74, 0.2, 0.14),
    ...wheelArchParts(0.96, 0.36, 1.32, -1.32),
    ...licensePlateParts(2.22, 0.56, 0xf8fafc),
    ...licensePlateParts(-2.22, 0.66, 0xf8fafc),
    { geometry: box(0.14, 0.08, 0.16, -0.68, 0.36, -2.2), color: 0x94a3b8 },
    { geometry: box(0.14, 0.08, 0.16, 0.68, 0.36, -2.2), color: 0x94a3b8 },
  ]);
  return { body, glass, trim };
}

/** 3. Korean 1-Ton Porter / Bongo Top-Box Cargo Truck */
export function buildPorterGeos(): VehicleStyleGeos {
  const cab = extrudeProfile(
    [
      [0.54, 0.44],
      [2.1, 0.44],
      [2.12, 1.05],
      [1.82, 1.84],
      [0.58, 1.86],
    ],
    1.76,
  );
  const chassis = box(1.72, 0.26, 2.66, 0, 0.58, -0.82);
  const body = mergePlain([cab, chassis]);

  const glass = mergePlain([
    extrudeProfile(
      [
        [0.72, 1.16],
        [2.05, 1.16],
        [1.82, 1.76],
        [0.72, 1.76],
      ],
      1.68,
    ),
    box(1.78, 0.54, 0.92, 0, 1.46, 1.24),
  ]);

  const trim = mergeTrim([
    // Insulated white top-box cargo container with structural side ribs & Korean teal stripe
    { geometry: box(1.86, 1.54, 2.66, 0, 1.5, -0.82), color: 0xf1f5f9 },
    { geometry: box(1.9, 0.18, 2.68, 0, 1.52, -0.82), color: 0x0ea5e9 },
    { geometry: box(1.89, 0.06, 2.68, 0, 2.24, -0.82), color: 0x94a3b8 },
    { geometry: box(1.89, 0.06, 2.68, 0, 0.78, -0.82), color: 0x94a3b8 },
    // Rear double cargo door seam & lock bars
    { geometry: box(0.04, 1.44, 0.04, 0, 1.5, -2.16), color: 0x475569 },
    { geometry: box(0.04, 1.32, 0.05, -0.18, 1.5, -2.16), color: 0x94a3b8 },
    { geometry: box(0.04, 1.32, 0.05, 0.18, 1.5, -2.16), color: 0x94a3b8 },
    // Rear safety underride bar & red/yellow reflective hazard tape
    { geometry: box(1.78, 0.14, 0.12, 0, 0.52, -2.14), color: 0x1e293b },
    { geometry: box(0.5, 0.09, 0.04, -0.6, 0.54, -2.2), color: 0xef4444 },
    { geometry: box(0.5, 0.09, 0.04, 0.6, 0.54, -2.2), color: 0xef4444 },
    { geometry: box(0.52, 0.09, 0.04, 0, 0.54, -2.2), color: 0xfacc15 },
    // Cab front bumper, dark grille & tall truck mirrors
    { geometry: box(1.82, 0.24, 0.14, 0, 0.52, 2.1), color: 0x1e293b },
    { geometry: box(1.18, 0.26, 0.08, 0, 0.88, 2.13), color: 0x0f172a },
    ...sideMirrorParts(0.88, 1.38, 1.72, 0.16, 0.28),
    ...wheelArchParts(0.88, 0.34, 1.34, -1.26),
    // Commercial yellow Korean plate (영업용 노란 번호판)
    ...licensePlateParts(2.16, 0.58, 0xfacc15),
    ...licensePlateParts(-2.18, 0.66, 0xfacc15),
  ]);
  return { body, glass, trim };
}

/** 4. Korean Compact Box-Car / Hatchback (Kia Ray / Hyundai Casper / Morning) */
export function buildCompactGeos(): VehicleStyleGeos {
  const body = extrudeProfile(
    [
      [-2.04, 0.32],
      [2.04, 0.32],
      [2.06, 0.72],
      [1.82, 0.94],
      [1.22, 1.0],
      [0.72, 1.66],
      [-1.62, 1.66],
      [-2.0, 1.04],
      [-2.06, 0.64],
    ],
    1.68,
  );
  const glass = mergePlain([
    extrudeProfile(
      [
        [-1.88, 1.04],
        [1.14, 1.04],
        [0.68, 1.58],
        [-1.56, 1.58],
      ],
      1.58,
    ),
    box(1.7, 0.5, 2.24, 0, 1.32, -0.36),
  ]);
  const trim = mergeTrim([
    { geometry: box(1.72, 0.22, 0.14, 0, 0.4, 2.04), color: 0x1e293b },
    { geometry: box(1.72, 0.22, 0.14, 0, 0.4, -2.04), color: 0x1e293b },
    { geometry: box(0.88, 0.22, 0.08, 0, 0.66, 2.06), color: 0x0f172a },
    { geometry: box(1.72, 0.52, 0.12, 0, 1.32, -0.22), color: 0x0f172a },
    ...sideMirrorParts(0.84, 1.04, 0.88, 0.16, 0.11),
    ...wheelArchParts(0.84, 0.32, 1.28, -1.28),
    ...licensePlateParts(2.09, 0.46, 0xf8fafc, 0.48, 0.12),
    ...licensePlateParts(-2.09, 0.54, 0xf8fafc, 0.48, 0.12),
  ]);
  return { body, glass, trim };
}

/** 5. Sculpted Suwon City Bus (with roof HVAC, passenger doors, window pillars, mirror arms & yellow plates) */
export function buildBusGeos(): {
  body: THREE.BufferGeometry;
  stripe: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
} {
  const body = extrudeProfile(
    [
      [-4.3, 0.46],
      [4.28, 0.46],
      [4.34, 1.25],
      [4.26, 2.76],
      [4.02, 2.94],
      [-4.16, 2.94],
      [-4.32, 2.78],
    ],
    2.48,
  );
  const stripe = box(2.52, 0.34, 8.58, 0, 1.24, 0);
  const glass = mergePlain([
    box(2.51, 0.98, 7.64, 0, 2.14, 0.05),
    box(2.26, 1.32, 0.1, 0, 1.86, 4.28), // large front panoramic windshield
    box(2.14, 0.72, 0.08, 0, 2.18, -4.3), // rear window
  ]);

  const trimParts: ColoredPart[] = [
    // Roof HVAC air-conditioning unit + dark cooling vents
    { geometry: box(1.78, 0.32, 3.6, 0, 3.08, 0.25), color: 0xe2e8f0 },
    { geometry: box(1.42, 0.08, 1.2, 0, 3.25, 0.95), color: 0x334155 },
    { geometry: box(1.42, 0.08, 1.2, 0, 3.25, -0.45), color: 0x334155 },
    // Front & rear dark heavy bumpers
    { geometry: box(2.52, 0.32, 0.18, 0, 0.56, 4.28), color: 0x1e293b },
    { geometry: box(2.52, 0.32, 0.18, 0, 0.56, -4.28), color: 0x1e293b },
    // Front LED route board dark housing bezel
    { geometry: box(1.56, 0.38, 0.08, 0, 2.6, 4.27), color: 0x0f172a },
    // Side window pillars breaking up the long glass band (every ~1.5m)
    ...[-3.0, -1.5, 0.0, 1.5, 3.0].map((pz) => ({
      geometry: box(2.53, 1.0, 0.14, 0, 2.14, pz),
      color: 0x0f172a,
    })),
    // Right-side (-X) Front & Middle folding passenger door frames
    { geometry: box(0.06, 2.08, 1.12, -1.25, 1.52, 3.15), color: 0x1e293b },
    { geometry: box(0.07, 1.65, 0.92, -1.26, 1.66, 3.15), color: 0x334155 },
    { geometry: box(0.06, 2.08, 1.34, -1.25, 1.52, 0.32), color: 0x1e293b },
    { geometry: box(0.07, 1.65, 1.14, -1.26, 1.66, 0.32), color: 0x334155 },
    // Tall projecting bus side mirror arms
    { geometry: box(0.32, 0.06, 0.24, -1.36, 2.12, 4.18), color: 0x1e293b },
    { geometry: box(0.14, 0.38, 0.12, -1.48, 1.94, 4.3), color: 0x334155 },
    { geometry: box(0.28, 0.06, 0.2, 1.34, 2.12, 4.16), color: 0x1e293b },
    { geometry: box(0.14, 0.38, 0.12, 1.44, 1.94, 4.26), color: 0x334155 },
    // Rear engine ventilation grille & wheel arches
    { geometry: box(1.88, 0.56, 0.06, 0, 1.18, -4.32), color: 0x1e293b },
    ...wheelArchParts(1.24, 0.42, 2.7, -2.6),
    // Commercial yellow Korean bus license plates
    ...licensePlateParts(4.36, 0.62, 0xfacc15, 0.62, 0.16),
    ...licensePlateParts(-4.36, 0.72, 0xfacc15, 0.62, 0.16),
  ];

  const busTire = new THREE.CylinderGeometry(0.42, 0.42, 0.28, 12).rotateZ(Math.PI / 2);
  const busRim = new THREE.CylinderGeometry(0.24, 0.24, 0.3, 10).rotateZ(Math.PI / 2);
  const busHub = new THREE.CylinderGeometry(0.11, 0.11, 0.32, 8).rotateZ(Math.PI / 2);
  const wheel = mergeTrim([
    { geometry: busTire, color: 0x111827 },
    { geometry: busRim, color: 0xcbd5e1 },
    { geometry: busHub, color: 0x475569 },
  ]);

  return { body, stripe, glass, trim: mergeTrim(trimParts), wheel };
}

/** Multi-part sculpted car wheel (rubber tire + alloy rim + center lug cap) */
export function buildCarWheelGeo(): THREE.BufferGeometry {
  const tire = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 12).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.21, 0.21, 0.24, 10).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.08, 0.08, 0.26, 8).rotateZ(Math.PI / 2);
  return mergeTrim([
    { geometry: tire, color: 0x111827 },
    { geometry: rim, color: 0xd1d5db },
    { geometry: hub, color: 0x475569 },
  ]);
}

/** Sculpted Korean taxi roof lantern ("빈차" / "TAXI") */
export function buildTaxiCapGeo(): THREE.BufferGeometry {
  return extrudeProfile(
    [
      [-0.18, 1.46],
      [0.18, 1.46],
      [0.13, 1.68],
      [-0.13, 1.68],
    ],
    0.58,
  );
}
