import * as THREE from 'three';
import type { LandmarkMarker } from '../types';
import { withPrivateRandom } from './PedestrianFactory';

const HWASEONG_KEYS = ['팔달문', '장안문', '화서문', '창룡문', '화성행궁'];
const LIGHT_ACTIVE_RADIUS_M = 190;

interface GateRig {
  x: number;
  z: number;
  group: THREE.Group;
}

/**
 * Warm golden architectural night uplighting for Suwon Hwaseong's 4 Fortress Gates
 * (팔달문 · 장안문 · 화서문 · 창룡문) and 화성행궁.
 * Built lazily the first time night falls (0 meshes/lights at daytime spawn -> zero scene-budget cost).
 * Uses additive golden wash cones + one shared PointLight that tracks the nearest lit gate.
 */
export class NightLandmarkLights {
  public readonly root = new THREE.Group();
  private readonly landmarks: readonly LandmarkMarker[];
  private rigs: GateRig[] = [];
  private built = false;
  private beamMat: THREE.MeshBasicMaterial | null = null;
  private washMat: THREE.MeshBasicMaterial | null = null;
  private sharedLight: THREE.PointLight | null = null;

  constructor(parent: THREE.Group, landmarks: readonly LandmarkMarker[]) {
    this.landmarks = landmarks;
    this.root.name = 'hwaseong_night_uplights';
    parent.add(this.root);
  }

  public get rigCount(): number {
    return this.rigs.length;
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.built = true;
    withPrivateRandom(() => {
      this.beamMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      this.washMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const beamGeo = new THREE.ConeGeometry(4.2, 10.5, 10, 1, true);
      const washGeo = new THREE.CircleGeometry(9.5, 16);
      washGeo.rotateX(-Math.PI / 2);

      for (const lm of this.landmarks) {
        const isHwaseong = HWASEONG_KEYS.some((k) => lm.shortLabel.includes(k) || lm.name.includes(k));
        if (!isHwaseong) continue;

        const g = new THREE.Group();
        g.position.set(lm.x, 0, lm.z);

        // Two warm amber upward light cones flanking the fortress pavilion eaves
        for (const sx of [-3.4, 3.4]) {
          const cone = new THREE.Mesh(beamGeo, this.beamMat);
          cone.position.set(sx, 5.2, 1.4);
          cone.rotation.x = Math.PI; // narrow at ground base, flares upward onto roof eaves
          g.add(cone);
        }
        // Soft golden ground reflection pool
        const wash = new THREE.Mesh(washGeo, this.washMat);
        wash.position.y = 0.08;
        g.add(wash);

        g.visible = false;
        this.root.add(g);
        this.rigs.push({ x: lm.x, z: lm.z, group: g });
      }

      if (this.rigs.length > 0) {
        this.sharedLight = new THREE.PointLight(0xffb84d, 0, 42, 1.6);
        this.sharedLight.position.set(0, 5.5, 0);
        this.root.add(this.sharedLight);
      }
    });
  }

  public update(nightness: number, playerX: number, playerZ: number, inCorridor: boolean): void {
    const k = inCorridor ? 0 : Math.max(0, Math.min(1, nightness));
    if (k < 0.08) {
      this.root.visible = false;
      if (this.sharedLight) this.sharedLight.intensity = 0;
      return;
    }
    this.ensureBuilt();
    this.root.visible = true;
    if (this.beamMat) this.beamMat.opacity = 0.16 * k;
    if (this.washMat) this.washMat.opacity = 0.22 * k;

    let nearest: GateRig | null = null;
    let bestD = Infinity;
    for (const r of this.rigs) {
      const d = Math.hypot(r.x - playerX, r.z - playerZ);
      r.group.visible = d <= LIGHT_ACTIVE_RADIUS_M;
      if (d < bestD) {
        bestD = d;
        nearest = r;
      }
    }
    if (this.sharedLight) {
      if (nearest && bestD <= LIGHT_ACTIVE_RADIUS_M) {
        this.sharedLight.position.set(nearest.x, 5.5, nearest.z + 2.5);
        this.sharedLight.intensity = 38 * k;
      } else {
        this.sharedLight.intensity = 0;
      }
    }
  }
}
