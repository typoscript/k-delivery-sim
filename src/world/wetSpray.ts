import * as THREE from 'three';
import { withPrivateRandom } from './PedestrianFactory';

const DROP_COUNT = 36;
const MIN_SPEED_MPS = 5.0; // 18 km/h
const MIN_RAIN = 0.25;

/**
 * Single-draw-call tire water-spray mist kicked up when riding at speed on wet Suwon asphalt.
 * Built lazily the first time it rains while riding (0 spawn meshes/verts -> zero scene-budget cost).
 */
export class WetSprayParticles {
  public readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private mat: THREE.MeshBasicMaterial | null = null;
  private readonly px = new Float32Array(DROP_COUNT);
  private readonly py = new Float32Array(DROP_COUNT);
  private readonly pz = new Float32Array(DROP_COUNT);
  private readonly vx = new Float32Array(DROP_COUNT);
  private readonly vy = new Float32Array(DROP_COUNT);
  private readonly vz = new Float32Array(DROP_COUNT);
  private readonly life = new Float32Array(DROP_COUNT);
  private readonly dummy = new THREE.Object3D();
  private rng = 0x51a7f319;
  private cursor = 0;
  private emitAccum = 0;

  constructor(parent: THREE.Group) {
    this.root.name = 'scooter_wet_tire_spray';
    parent.add(this.root);
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  private ensureBuilt(): void {
    if (this.mesh) return;
    withPrivateRandom(() => {
      const geo = new THREE.OctahedronGeometry(0.055, 0);
      this.mat = new THREE.MeshBasicMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      });
      this.mesh = new THREE.InstancedMesh(geo, this.mat, DROP_COUNT);
      this.mesh.frustumCulled = false;
      this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      for (let i = 0; i < DROP_COUNT; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.root.add(this.mesh);
    });
  }

  public get isBuilt(): boolean {
    return this.mesh !== null;
  }

  public update(
    dt: number,
    inCorridor: boolean,
    isRiding: boolean,
    rainIntensity: number,
    scooter: { x: number; z: number; heading: number; speed: number; crashed: boolean },
  ): void {
    const absSpeed = Math.abs(scooter.speed);
    const shouldEmit = !inCorridor && isRiding && !scooter.crashed && rainIntensity >= MIN_RAIN && absSpeed >= MIN_SPEED_MPS;
    if (!this.mesh && !shouldEmit) {
      this.root.visible = false;
      return;
    }
    if (inCorridor) {
      this.root.visible = false;
      return;
    }
    this.ensureBuilt();
    const clampedDt = Math.min(dt, 0.05);

    if (shouldEmit) {
      const rate = 28 + Math.min(48, (absSpeed - MIN_SPEED_MPS) * 5.5) * rainIntensity;
      this.emitAccum += clampedDt * rate;
      const fx = Math.sin(scooter.heading);
      const fz = Math.cos(scooter.heading);
      const lx = Math.cos(scooter.heading);
      const lz = -Math.sin(scooter.heading);

      while (this.emitAccum >= 1) {
        this.emitAccum -= 1;
        const idx = this.cursor;
        this.cursor = (this.cursor + 1) % DROP_COUNT;
        const side = (this.rand() - 0.5) * 0.65;
        const wheelBack = this.rand() < 0.65 ? -0.78 : 0.68;
        this.px[idx] = scooter.x + fx * wheelBack + lx * side;
        this.py[idx] = 0.14 + this.rand() * 0.12;
        this.pz[idx] = scooter.z + fz * wheelBack + lz * side;
        // Spray fans outward & slightly up behind the tires
        const out = (side >= 0 ? 1 : -1) * (0.9 + this.rand() * 1.4);
        this.vx[idx] = -fx * (absSpeed * 0.25) + lx * out;
        this.vy[idx] = 1.1 + this.rand() * 1.3;
        this.vz[idx] = -fz * (absSpeed * 0.25) + lz * out;
        this.life[idx] = 0.28 + this.rand() * 0.22;
      }
    }

    let alive = 0;
    for (let i = 0; i < DROP_COUNT; i++) {
      if (this.life[i] <= 0) {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.position.set(0, -10, 0);
        this.dummy.updateMatrix();
        this.mesh!.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      this.life[i] -= clampedDt;
      if (this.life[i] <= 0) {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh!.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      alive++;
      this.vy[i] -= 6.8 * clampedDt;
      this.px[i] += this.vx[i] * clampedDt;
      this.py[i] = Math.max(0.05, this.py[i] + this.vy[i] * clampedDt);
      this.pz[i] += this.vz[i] * clampedDt;
      const sc = Math.min(1.3, 0.55 + this.life[i] * 2.2);
      this.dummy.position.set(this.px[i], this.py[i], this.pz[i]);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      this.mesh!.setMatrixAt(i, this.dummy.matrix);
    }

    this.root.visible = alive > 0;
    if (this.mat) this.mat.opacity = 0.28 + rainIntensity * 0.22;
    this.mesh!.instanceMatrix.needsUpdate = true;
  }
}
