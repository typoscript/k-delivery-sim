import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeColoredParts } from './instancing';
import { withPrivateRandom } from './PedestrianFactory';
import type { CarBodyStyle } from './traffic/trafficTypes';

/**
 * Draws every AI car (sedan, taxi, SUV, Korean 1-ton Porter truck, compact hatchback) and Suwon city bus
 * using InstancedMeshes (one per part type) instead of per-vehicle meshes.
 *
 * Per-vehicle look is kept through body-style groups + per-instance colours:
 *  - body paint (sedans, orange/silver taxis, SUVs, blue/white Porter trucks, pastel compacts)
 *  - brake lights (dim / night / bright braking), headlights (day / night), taxi roof cap,
 *    and left / right blinking amber turn signals (+ bus hazards).
 */

/** Light colours (linear, >1 = glow) */
const BRAKE_DAY = new THREE.Color(0.45, 0.08, 0.08);
const BRAKE_NIGHT = new THREE.Color(1.1, 0.16, 0.16);
const BRAKE_ON = new THREE.Color(2.7, 0.36, 0.36);
const HEAD_DAY = new THREE.Color(1.0, 0.95, 0.62);
const HEAD_NIGHT = new THREE.Color(3.0, 2.8, 1.7);
const TAXI_DAY = new THREE.Color(1.15, 0.85, 0.28);
/** Iconic Korean night crimson-red "빈차" taxi roof LED glow */
const TAXI_NIGHT = new THREE.Color(3.3, 0.42, 0.28);
const SIGNAL_ON = new THREE.Color(2.8, 1.5, 0.18);
const SIGNAL_OFF = new THREE.Color(0.38, 0.2, 0.05);

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Merges same-material parts (already positioned in vehicle space) into one geometry */
function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('VehicleFleetRenderer: merge failed');
  return g;
}

interface PartLayer {
  mesh: THREE.InstancedMesh;
  /** Copies per vehicle (4 wheels...) or 1 per vehicle */
  perVehicle: number;
}

export interface VehicleRenderState {
  x: number;
  z: number;
  heading: number;
  braking: boolean;
  /** Accumulated wheel rotation (rad) */
  wheelSpin: number;
  /** Bus only: hazard lights currently lit */
  hazardOn?: boolean;
  /** Turn signal direction: 1 = left (+X), -1 = right (-X), 0 = off */
  turnSignal?: -1 | 0 | 1;
  /** Shared 3.2Hz blink phase */
  blinkOn?: boolean;
}

export class VehicleFleetRenderer {
  private readonly carShared: Record<'head' | 'brake' | 'cap' | 'wheels' | 'sigL' | 'sigR', PartLayer>;
  private readonly styleBodies: Partial<Record<CarBodyStyle, { body: PartLayer; glass: PartLayer; extra?: PartLayer }>>;
  private readonly carSlot: Array<{ style: CarBodyStyle; slot: number }>;
  private readonly busLayers: Record<'body' | 'stripe' | 'glass' | 'head' | 'brake' | 'sigL' | 'sigR' | 'wheels', PartLayer>;
  private readonly carIsTaxi: boolean[];
  private readonly m = new THREE.Matrix4();
  private readonly base = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly spin = new THREE.Matrix4();
  private readonly zeroScale = new THREE.Matrix4().makeScale(0, 0, 0);
  private isNight = false;

  /** Wheel hub offsets in vehicle space */
  private static readonly CAR_WHEELS: Array<[number, number, number]> = [
    [-0.9, 0.34, 1.28],
    [0.9, 0.34, 1.28],
    [-0.9, 0.34, -1.28],
    [0.9, 0.34, -1.28],
  ];
  private static readonly BUS_WHEELS: Array<[number, number, number]> = [
    [-1.18, 0.42, 2.7],
    [1.18, 0.42, 2.7],
    [-1.18, 0.42, -2.6],
    [1.18, 0.42, -2.6],
  ];

  constructor(
    root: THREE.Object3D,
    carColors: readonly number[],
    carIsTaxi: readonly boolean[],
    busCount: number,
    carStyles?: readonly CarBodyStyle[]
  ) {
    this.carIsTaxi = [...carIsTaxi];
    const cars = carColors.length;
    const styles: CarBodyStyle[] = carStyles ? [...carStyles] : carColors.map(() => 'sedan');
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.55 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const paintMat = () => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.28 });

    const layer = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, perVehicle = 1, cast = false): PartLayer => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count * perVehicle));
      mesh.count = count * perVehicle;
      mesh.castShadow = cast;
      mesh.receiveShadow = cast;
      // Vehicles move every frame: skip per-mesh bounds culling (they are always around the player)
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      root.add(mesh);
      return { mesh, perVehicle };
    };

    // Assign each car an index within its body-style instanced group
    const styleColors: Record<CarBodyStyle, number[]> = { sedan: [], suv: [], porter: [], compact: [] };
    this.carSlot = styles.map((style, i) => {
      const slot = styleColors[style].length;
      styleColors[style].push(carColors[i]);
      return { style, slot };
    });

    // --- 4 Korean car body styles (only instantiate styles actually present in the fleet)
    this.styleBodies = {};
    if (styleColors.sedan.length > 0) {
      const sedanBody = layer(
        merged([box(1.88, 0.68, 4.24, 0, 0.68, 0), box(1.66, 0.58, 2.16, 0, 1.28, -0.14)]),
        paintMat(),
        styleColors.sedan.length,
        1,
        true
      );
      const sedanGlass = layer(box(1.7, 0.44, 1.98, 0, 1.28, -0.14), glassMat, styleColors.sedan.length);
      styleColors.sedan.forEach((hex, i) => sedanBody.mesh.setColorAt(i, new THREE.Color(hex)));
      this.styleBodies.sedan = { body: sedanBody, glass: sedanGlass };
    }
    if (styleColors.suv.length > 0) {
      const suvBody = layer(
        merged([
          box(1.94, 0.78, 4.38, 0, 0.78, 0),
          box(1.78, 0.72, 2.85, 0, 1.48, -0.35),
        ]),
        paintMat(),
        styleColors.suv.length,
        1,
        true
      );
      const suvGlass = layer(box(1.82, 0.52, 2.6, 0, 1.48, -0.35), glassMat, styleColors.suv.length);
      const suvRails = layer(
        merged([box(0.08, 0.08, 2.2, -0.74, 1.88, -0.35), box(0.08, 0.08, 2.2, 0.74, 1.88, -0.35)]),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.5 }),
        styleColors.suv.length
      );
      styleColors.suv.forEach((hex, i) => suvBody.mesh.setColorAt(i, new THREE.Color(hex)));
      this.styleBodies.suv = { body: suvBody, glass: suvGlass, extra: suvRails };
    }
    if (styleColors.porter.length > 0) {
      const porterBody = layer(
        merged([
          box(1.76, 1.42, 1.56, 0, 1.15, 1.32), // forward-control cab
          box(1.78, 0.3, 2.66, 0, 0.65, -0.82), // chassis deck
        ]),
        paintMat(),
        styleColors.porter.length,
        1,
        true
      );
      const porterGlass = layer(box(1.8, 0.58, 0.92, 0, 1.48, 1.62), glassMat, styleColors.porter.length);
      const porterCargo = layer(
        box(1.84, 1.48, 2.62, 0, 1.52, -0.82),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65, metalness: 0.1 }),
        styleColors.porter.length,
        1,
        true
      );
      styleColors.porter.forEach((hex, i) => porterBody.mesh.setColorAt(i, new THREE.Color(hex)));
      this.styleBodies.porter = { body: porterBody, glass: porterGlass, extra: porterCargo };
    }
    if (styleColors.compact.length > 0) {
      const compactBody = layer(
        merged([
          box(1.68, 0.68, 3.48, 0, 0.68, 0),
          box(1.58, 0.72, 2.26, 0, 1.34, -0.22),
        ]),
        paintMat(),
        styleColors.compact.length,
        1,
        true
      );
      const compactGlass = layer(box(1.62, 0.52, 2.02, 0, 1.36, -0.22), glassMat, styleColors.compact.length);
      styleColors.compact.forEach((hex, i) => compactBody.mesh.setColorAt(i, new THREE.Color(hex)));
      this.styleBodies.compact = { body: compactBody, glass: compactGlass };
    }

    // --- Shared car lights, taxi cap, wheels & turn signals
    const tire = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10).rotateZ(Math.PI / 2);
    const rim = new THREE.CylinderGeometry(0.19, 0.19, 0.24, 8).rotateZ(Math.PI / 2);
    const identity = new THREE.Matrix4();
    const wheelGeo = mergeColoredParts([
      { geometry: tire, matrix: identity, color: 0x111827 },
      { geometry: rim, matrix: identity, color: 0xcbd5e1 },
    ]);
    this.carShared = {
      head: layer(merged([box(0.38, 0.16, 0.06, -0.62, 0.72, 2.13), box(0.38, 0.16, 0.06, 0.62, 0.72, 2.13)]), lightMat, cars),
      brake: layer(box(1.32, 0.16, 0.06, 0, 0.76, -2.13), lightMat, cars),
      cap: layer(box(0.56, 0.2, 0.26, 0, 1.66, -0.05), lightMat, cars),
      wheels: layer(wheelGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.25 }), cars, 4),
      // Left (+X) & Right (-X) amber turn signals (front + rear)
      sigL: layer(merged([box(0.22, 0.15, 0.08, 0.84, 0.76, -2.14), box(0.2, 0.14, 0.08, 0.84, 0.72, 2.14)]), lightMat, cars),
      sigR: layer(merged([box(0.22, 0.15, 0.08, -0.84, 0.76, -2.14), box(0.2, 0.14, 0.08, -0.84, 0.72, 2.14)]), lightMat, cars),
    };

    // --- Suwon city buses
    const busTire = new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10).rotateZ(Math.PI / 2).scale(1.2, 1.2, 1.2);
    this.busLayers = {
      body: layer(
        box(2.48, 2.55, 8.6, 0, 1.62, 0),
        new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.42, metalness: 0.18 }),
        busCount,
        1,
        true
      ),
      stripe: layer(box(2.52, 0.34, 8.64, 0, 1.25, 0), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }), busCount),
      glass: layer(box(2.51, 0.95, 7.6, 0, 2.15, 0), glassMat, busCount),
      head: layer(
        merged(
          withPrivateRandom(() => [
            box(1.9, 0.24, 0.08, 0, 0.85, 4.32),
            // Upper-windshield glowing Korean route-number LED header board (0 extra draw calls)
            box(1.42, 0.28, 0.07, 0, 2.6, 4.32),
          ]),
        ),
        lightMat,
        busCount,
      ),
      brake: layer(box(1.8, 0.28, 0.08, 0, 0.95, -4.32), lightMat, busCount),
      sigL: layer(merged([box(0.24, 0.22, 0.09, 1.08, 0.95, -4.33), box(0.22, 0.2, 0.09, 1.08, 0.85, 4.33)]), lightMat, busCount),
      sigR: layer(merged([box(0.24, 0.22, 0.09, -1.08, 0.95, -4.33), box(0.22, 0.2, 0.09, -1.08, 0.85, 4.33)]), lightMat, busCount),
      wheels: layer(busTire, new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 }), busCount, 4),
    };
  }

  public get drawCalls(): number {
    let styleCount = 0;
    for (const s of Object.values(this.styleBodies)) {
      if (s) styleCount += s.extra ? 3 : 2;
    }
    return Object.keys(this.carShared).length + styleCount + Object.keys(this.busLayers).length;
  }

  public setNight(night: boolean): void {
    this.isNight = night;
  }

  private place(layer: PartLayer, vehicle: number): void {
    layer.mesh.setMatrixAt(vehicle * layer.perVehicle, this.base);
  }

  private placeWheels(layer: PartLayer, vehicle: number, hubs: ReadonlyArray<[number, number, number]>, spin: number): void {
    this.spin.makeRotationX(spin);
    hubs.forEach(([x, y, z], w) => {
      this.local.makeTranslation(x, y, z).multiply(this.spin);
      this.m.multiplyMatrices(this.base, this.local);
      layer.mesh.setMatrixAt(vehicle * 4 + w, this.m);
    });
  }

  public setCar(index: number, s: VehicleRenderState): void {
    this.base.makeRotationY(s.heading).setPosition(s.x, 0, s.z);
    const { style, slot } = this.carSlot[index];
    const sb = this.styleBodies[style];
    if (sb) {
      this.place(sb.body, slot);
      this.place(sb.glass, slot);
      if (sb.extra) this.place(sb.extra, slot);
    }

    const L = this.carShared;
    this.place(L.head, index);
    this.place(L.brake, index);
    this.place(L.sigL, index);
    this.place(L.sigR, index);
    if (this.carIsTaxi[index]) this.place(L.cap, index);
    else L.cap.mesh.setMatrixAt(index, this.zeroScale);
    this.placeWheels(L.wheels, index, VehicleFleetRenderer.CAR_WHEELS, s.wheelSpin);

    L.brake.mesh.setColorAt(index, s.braking ? BRAKE_ON : this.isNight ? BRAKE_NIGHT : BRAKE_DAY);
    L.head.mesh.setColorAt(index, this.isNight ? HEAD_NIGHT : HEAD_DAY);
    L.cap.mesh.setColorAt(index, this.isNight ? TAXI_NIGHT : TAXI_DAY);
    const blink = !!s.blinkOn;
    L.sigL.mesh.setColorAt(index, blink && s.turnSignal === 1 ? SIGNAL_ON : SIGNAL_OFF);
    L.sigR.mesh.setColorAt(index, blink && s.turnSignal === -1 ? SIGNAL_ON : SIGNAL_OFF);
  }

  public setBus(index: number, s: VehicleRenderState): void {
    this.base.makeRotationY(s.heading).setPosition(s.x, 0, s.z);
    const L = this.busLayers;
    this.place(L.body, index);
    this.place(L.stripe, index);
    this.place(L.glass, index);
    this.place(L.head, index);
    this.place(L.brake, index);
    this.place(L.sigL, index);
    this.place(L.sigR, index);
    this.placeWheels(L.wheels, index, VehicleFleetRenderer.BUS_WHEELS, s.wheelSpin);
    L.brake.mesh.setColorAt(index, s.braking ? BRAKE_ON : this.isNight ? BRAKE_NIGHT : BRAKE_DAY);
    L.head.mesh.setColorAt(index, this.isNight ? HEAD_NIGHT : HEAD_DAY);
    const leftOn = !!s.hazardOn || (!!s.blinkOn && s.turnSignal === 1);
    const rightOn = !!s.hazardOn || (!!s.blinkOn && s.turnSignal === -1);
    L.sigL.mesh.setColorAt(index, leftOn ? SIGNAL_ON : SIGNAL_OFF);
    L.sigR.mesh.setColorAt(index, rightOn ? SIGNAL_ON : SIGNAL_OFF);
  }

  /** Upload this frame's instance matrices / colours */
  public commit(): void {
    const all: PartLayer[] = [...Object.values(this.carShared), ...Object.values(this.busLayers)];
    for (const s of Object.values(this.styleBodies)) {
      if (!s) continue;
      all.push(s.body, s.glass);
      if (s.extra) all.push(s.extra);
    }
    for (const l of all) {
      l.mesh.instanceMatrix.needsUpdate = true;
      if (l.mesh.instanceColor) l.mesh.instanceColor.needsUpdate = true;
    }
  }
}
