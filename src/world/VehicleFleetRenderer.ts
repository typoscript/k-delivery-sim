import * as THREE from 'three';
import { withPrivateRandom } from './PedestrianFactory';
import { excludeFromMirrors } from './renderLayers';
import type { CarBodyStyle } from './traffic/trafficTypes';
import {
  box,
  buildBusGeos,
  buildCarWheelGeo,
  buildCompactGeos,
  buildPorterGeos,
  buildSedanGeos,
  buildSuvGeos,
  buildTaxiCapGeo,
  mergePlain,
} from './vehicleMeshes';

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

let cachedHeadlightPoolTex: THREE.CanvasTexture | null = null;

/** Procedural soft dual-beam headlight wash projected onto road asphalt ahead of AI vehicles at night/rain */
function getHeadlightPoolTexture(): THREE.CanvasTexture | null {
  if (cachedHeadlightPoolTex) return cachedHeadlightPoolTex;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.clearRect(0, 0, 128, 128);
    // Two overlapping warm-white headlight lobes fanning forward (top of canvas = far ahead, bottom = bumper)
    for (const cx of [44, 84]) {
      const grad = g.createRadialGradient(cx, 108, 4, cx, 64, 62);
      grad.addColorStop(0, 'rgba(255, 248, 214, 0.92)');
      grad.addColorStop(0.42, 'rgba(255, 244, 198, 0.42)');
      grad.addColorStop(0.8, 'rgba(255, 238, 180, 0.10)');
      grad.addColorStop(1, 'rgba(255, 238, 180, 0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedHeadlightPoolTex = tex;
  return tex;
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
  private readonly busLayers: Record<'body' | 'stripe' | 'glass' | 'trim' | 'head' | 'brake' | 'sigL' | 'sigR' | 'wheels', PartLayer>;
  private readonly headlightPoolLayer: PartLayer;
  private readonly headlightPoolMat: THREE.MeshBasicMaterial;
  private readonly carCount: number;
  private readonly carIsTaxi: boolean[];
  private readonly m = new THREE.Matrix4();
  private readonly base = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly spin = new THREE.Matrix4();
  private readonly zeroScale = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly carPoolOffset = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.068, 6.2),
    new THREE.Quaternion(),
    new THREE.Vector3(3.6, 1, 8.6),
  );
  private readonly busPoolOffset = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.068, 9.1),
    new THREE.Quaternion(),
    new THREE.Vector3(4.3, 1, 10.6),
  );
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
    this.carCount = cars;
    const styles: CarBodyStyle[] = carStyles ? [...carStyles] : carColors.map(() => 'sedan');
    // Assign each car an index within its body-style instanced group
    const styleColors: Record<CarBodyStyle, number[]> = { sedan: [], suv: [], porter: [], compact: [] };
    this.carSlot = styles.map((style, i) => {
      const slot = styleColors[style].length;
      styleColors[style].push(carColors[i]);
      return { style, slot };
    });

    const built = withPrivateRandom(() => {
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

      // --- 4 sculpted Korean car body styles (shared vertex-coloured trim layer for grilles/bumpers/mirrors/plates)
      const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25 });
      const styleBodies: Partial<Record<CarBodyStyle, { body: PartLayer; glass: PartLayer; extra?: PartLayer }>> = {};
      const buildStyleGroup = (
        style: CarBodyStyle,
        colors: readonly number[],
        geos: { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; trim: THREE.BufferGeometry },
        castTrim = false,
      ) => {
        if (colors.length === 0) return;
        const body = layer(geos.body, paintMat(), colors.length, 1, true);
        const glass = layer(geos.glass, glassMat, colors.length);
        const extra = layer(geos.trim, trimMat, colors.length, 1, castTrim);
        colors.forEach((hex, i) => body.mesh.setColorAt(i, new THREE.Color(hex)));
        styleBodies[style] = { body, glass, extra };
      };

      if (styleColors.sedan.length > 0) buildStyleGroup('sedan', styleColors.sedan, buildSedanGeos());
      if (styleColors.suv.length > 0) buildStyleGroup('suv', styleColors.suv, buildSuvGeos());
      if (styleColors.porter.length > 0) buildStyleGroup('porter', styleColors.porter, buildPorterGeos(), true);
      if (styleColors.compact.length > 0) buildStyleGroup('compact', styleColors.compact, buildCompactGeos());

      // --- Shared car lights, sculpted taxi cap, multi-part alloy wheels & turn signals
      const wheelGeo = buildCarWheelGeo();
      const carShared: Record<'head' | 'brake' | 'cap' | 'wheels' | 'sigL' | 'sigR', PartLayer> = {
        head: layer(mergePlain([box(0.42, 0.16, 0.08, -0.64, 0.72, 2.13), box(0.42, 0.16, 0.08, 0.64, 0.72, 2.13)]), lightMat, cars),
        brake: layer(mergePlain([box(0.56, 0.15, 0.08, -0.56, 0.78, -2.13), box(0.56, 0.15, 0.08, 0.56, 0.78, -2.13), box(0.76, 0.06, 0.06, 0, 0.8, -2.12)]), lightMat, cars),
        cap: layer(buildTaxiCapGeo(), lightMat, cars),
        wheels: layer(wheelGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.28 }), cars, 4),
        // Left (+X) & Right (-X) amber turn signals (front + rear)
        sigL: layer(mergePlain([box(0.22, 0.15, 0.09, 0.85, 0.76, -2.14), box(0.2, 0.14, 0.09, 0.85, 0.72, 2.14)]), lightMat, cars),
        sigR: layer(mergePlain([box(0.22, 0.15, 0.09, -0.85, 0.76, -2.14), box(0.2, 0.14, 0.09, -0.85, 0.72, 2.14)]), lightMat, cars),
      };

      // --- Sculpted Suwon city buses (roof HVAC, doors, window pillars, mirror arms, yellow plates)
      const bus = buildBusGeos();
      const busLayers: Record<'body' | 'stripe' | 'glass' | 'trim' | 'head' | 'brake' | 'sigL' | 'sigR' | 'wheels', PartLayer> = {
        body: layer(
          bus.body,
          new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.42, metalness: 0.18 }),
          busCount,
          1,
          true
        ),
        stripe: layer(bus.stripe, new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }), busCount),
        glass: layer(bus.glass, glassMat, busCount),
        trim: layer(bus.trim, trimMat, busCount),
        head: layer(
          mergePlain([
            box(0.52, 0.22, 0.09, -0.78, 0.86, 4.32),
            box(0.52, 0.22, 0.09, 0.78, 0.86, 4.32),
            // Upper-windshield glowing Korean route-number LED header board (0 extra draw calls)
            box(1.42, 0.28, 0.07, 0, 2.6, 4.32),
          ]),
          lightMat,
          busCount,
        ),
        brake: layer(mergePlain([box(0.6, 0.26, 0.09, -0.78, 0.96, -4.32), box(0.6, 0.26, 0.09, 0.78, 0.96, -4.32)]), lightMat, busCount),
        sigL: layer(mergePlain([box(0.24, 0.22, 0.09, 1.08, 0.95, -4.33), box(0.22, 0.2, 0.09, 1.08, 0.85, 4.33)]), lightMat, busCount),
        sigR: layer(mergePlain([box(0.24, 0.22, 0.09, -1.08, 0.95, -4.33), box(0.22, 0.2, 0.09, -1.08, 0.85, 4.33)]), lightMat, busCount),
        wheels: layer(bus.wheel, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.25 }), busCount, 4),
      };

      // Single additive instanced mesh for ALL AI vehicle headlight road pools (night & rain only -> 0 draws in clear daytime!)
      const headlightPoolMat = new THREE.MeshBasicMaterial({
        map: getHeadlightPoolTexture(),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const poolGeo = new THREE.PlaneGeometry(1, 1);
      poolGeo.rotateX(-Math.PI / 2);
      const headlightPoolLayer = layer(poolGeo, headlightPoolMat, Math.max(1, cars + busCount));
      headlightPoolLayer.mesh.visible = false;
      excludeFromMirrors(headlightPoolLayer.mesh);

      return { styleBodies, carShared, busLayers, headlightPoolLayer, headlightPoolMat };
    });
    this.styleBodies = built.styleBodies;
    this.carShared = built.carShared;
    this.busLayers = built.busLayers;
    this.headlightPoolLayer = built.headlightPoolLayer;
    this.headlightPoolMat = built.headlightPoolMat;
  }

  public get drawCalls(): number {
    let styleCount = 0;
    for (const s of Object.values(this.styleBodies)) {
      if (s) styleCount += s.extra ? 3 : 2;
    }
    return Object.keys(this.carShared).length + styleCount + Object.keys(this.busLayers).length + 1;
  }

  public get headlightPoolsVisible(): boolean {
    return this.headlightPoolLayer.mesh.visible;
  }

  public setNight(night: boolean, rainIntensity = 0): void {
    this.isNight = night;
    const rain = Math.max(0, Math.min(1, rainIntensity));
    const show = night || rain >= 0.35;
    this.headlightPoolLayer.mesh.visible = show;
    if (show) {
      this.headlightPoolMat.opacity = night ? 0.34 + rain * 0.16 : 0.18 * rain;
    }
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
    this.m.multiplyMatrices(this.base, this.carPoolOffset);
    this.headlightPoolLayer.mesh.setMatrixAt(index, this.m);
  }

  public setBus(index: number, s: VehicleRenderState): void {
    this.base.makeRotationY(s.heading).setPosition(s.x, 0, s.z);
    const L = this.busLayers;
    this.place(L.body, index);
    this.place(L.stripe, index);
    this.place(L.glass, index);
    this.place(L.trim, index);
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
    this.m.multiplyMatrices(this.base, this.busPoolOffset);
    this.headlightPoolLayer.mesh.setMatrixAt(this.carCount + index, this.m);
  }

  /** Upload this frame's instance matrices / colours */
  public commit(): void {
    const all: PartLayer[] = [...Object.values(this.carShared), ...Object.values(this.busLayers), this.headlightPoolLayer];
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
