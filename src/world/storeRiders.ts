import * as THREE from 'three';
import type { DeliveryLocation, WeatherMode } from '../types';
import {
  PedestrianFactory,
  PedestrianRig,
  setPedestrianDetail,
  setPedestrianWeather,
  withPrivateRandom,
} from './PedestrianFactory';
import { mergeColoredParts, placeMatrix } from './instancing';

const POOL_SIZE = 5;
const ACTIVATE_RADIUS_M = 88;
const BOX_COLORS = [0x2ac1bc, 0x1d4ed8, 0xf97316, 0x0f172a, 0x16a34a];
const SCOOTER_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.18 });

/** Builds a compact 1-draw-call parked Korean delivery scooter with a branded thermal top-box */
function buildParkedDeliveryScooter(boxHex: number): THREE.Mesh {
  const parts = [
    // Main frame + seat
    { geometry: new THREE.BoxGeometry(0.58, 0.52, 1.55), matrix: placeMatrix(0, 0.55, 0), color: 0x334155 },
    { geometry: new THREE.BoxGeometry(0.46, 0.18, 0.72), matrix: placeMatrix(0, 0.86, -0.05), color: 0x111827 },
    // Front leg shield + handlebar
    { geometry: new THREE.BoxGeometry(0.54, 0.65, 0.24), matrix: placeMatrix(0, 0.75, 0.62), color: 0x475569 },
    { geometry: new THREE.BoxGeometry(0.76, 0.08, 0.1), matrix: placeMatrix(0, 1.12, 0.55), color: 0x0f172a },
    // Rear thermal delivery top-box (Baemin cyan / Coupang blue / Yogiyo orange / dark)
    { geometry: new THREE.BoxGeometry(0.52, 0.48, 0.54), matrix: placeMatrix(0, 1.05, -0.58), color: boxHex },
    // Front & rear wheels
    {
      geometry: new THREE.CylinderGeometry(0.24, 0.24, 0.14, 8).rotateZ(Math.PI / 2),
      matrix: placeMatrix(0, 0.24, 0.62),
      color: 0x0f172a,
    },
    {
      geometry: new THREE.CylinderGeometry(0.24, 0.24, 0.14, 8).rotateZ(Math.PI / 2),
      matrix: placeMatrix(0, 0.24, -0.58),
      color: 0x0f172a,
    },
  ];
  const mesh = new THREE.Mesh(mergeColoredParts(parts), SCOOTER_MAT);
  mesh.castShadow = true;
  return mesh;
}

interface RiderSlot {
  group: THREE.Group;
  rig: PedestrianRig;
  scooter: THREE.Mesh;
  shopId: string | null;
  phase: number;
}

/**
 * Fellow Korean delivery riders & parked scooters waiting outside busy pickup restaurants.
 * Built lazily on first outdoor update (0 spawn meshes/verts) and keeps up to 5 pooled slots
 * around shops within 88m (prioritizing active mission pickup shops).
 */
export class StoreRiders {
  public readonly root = new THREE.Group();
  private readonly shops: readonly DeliveryLocation[];
  private readonly slots: RiderSlot[] = [];
  private built = false;
  private weather: WeatherMode = 'clear';
  private refreshTimer = 0;

  constructor(parent: THREE.Group, shops: readonly DeliveryLocation[]) {
    this.shops = shops;
    this.root.name = 'store_fellow_riders';
    parent.add(this.root);
  }

  public get activeCount(): number {
    return this.slots.filter((s) => s.shopId !== null).length;
  }

  public setWeather(mode: WeatherMode): void {
    this.weather = mode;
    for (const s of this.slots) setPedestrianWeather(s.rig, mode);
  }

  private ensurePool(): void {
    if (this.built) return;
    this.built = true;
    withPrivateRandom(() => {
      const factory = new PedestrianFactory();
      const helmetGeo = new THREE.BoxGeometry(0.3, 0.26, 0.32);
      const visorGeo = new THREE.BoxGeometry(0.26, 0.11, 0.06);
      const helmetColors = [0xf8fafc, 0x0f172a, 0x2ac1bc, 0xfacc15, 0x1e3a8a];
      const visorMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.2, metalness: 0.7 });

      for (let i = 0; i < POOL_SIZE; i++) {
        const group = new THREE.Group();
        const rig = factory.createPedestrian(i % 4 === 0 ? 'female' : 'male');
        // Add a delivery helmet on top of the head
        const hMat = new THREE.MeshStandardMaterial({ color: helmetColors[i % helmetColors.length], roughness: 0.35 });
        const helmet = new THREE.Mesh(helmetGeo, hMat);
        helmet.position.set(0, 1.54, 0);
        const visor = new THREE.Mesh(visorGeo, visorMat);
        visor.position.set(0, 1.5, 0.15);
        rig.bodyGroup.add(helmet, visor);

        setPedestrianDetail(rig, true);
        setPedestrianWeather(rig, this.weather);
        rig.root.position.set(0.95, 0, 0.35);

        const scooter = buildParkedDeliveryScooter(BOX_COLORS[i % BOX_COLORS.length]);
        scooter.position.set(-0.45, 0, -0.25);
        scooter.rotation.y = 0.25;

        group.add(rig.root, scooter);
        group.visible = false;
        this.root.add(group);
        this.slots.push({ group, rig, scooter, shopId: null, phase: i * 1.4 });
      }
    });
  }

  private reassign(playerX: number, playerZ: number, priorityShopIds: ReadonlySet<string>): void {
    const nearby: Array<{ shop: DeliveryLocation; dist: number; prio: number }> = [];
    for (let i = 0; i < this.shops.length; i++) {
      const s = this.shops[i];
      const d = Math.hypot(s.x - playerX, s.z - playerZ);
      if (d > ACTIVATE_RADIUS_M) continue;
      // Show fellow riders at active pickup shops + roughly half of other busy shops
      const isPrio = priorityShopIds.has(s.id);
      if (!isPrio && (i * 7 + s.id.length) % 2 !== 0) continue;
      nearby.push({ shop: s, dist: d, prio: isPrio ? 0 : 1 });
    }
    nearby.sort((a, b) => a.prio - b.prio || a.dist - b.dist);
    const chosen = nearby.slice(0, POOL_SIZE);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const pick = chosen[i];
      if (!pick) {
        slot.shopId = null;
        slot.group.visible = false;
        continue;
      }
      slot.shopId = pick.shop.id;
      slot.group.visible = true;
      // Place slightly beside the shop pickup marker so they never block the player's [E] counter zone
      const sideSign = i % 2 === 0 ? 1 : -1;
      slot.group.position.set(pick.shop.x + sideSign * 2.45, 0, pick.shop.z + 1.15);
      slot.group.rotation.y = sideSign > 0 ? -0.6 : 0.6;
    }
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
    priorityShopIds: ReadonlySet<string>,
  ): void {
    this.root.visible = !inCorridor;
    if (inCorridor || this.shops.length === 0) return;
    this.ensurePool();

    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 1.6;
      this.reassign(playerX, playerZ, priorityShopIds);
    }

    // Subtle idle phone-checking / waiting posture
    for (const slot of this.slots) {
      if (!slot.shopId) continue;
      slot.phase += dt * 1.8;
      slot.rig.rightArmPivot.rotation.x = -0.85 + Math.sin(slot.phase) * 0.05;
      slot.rig.leftArmPivot.rotation.x = -0.15;
      slot.rig.bodyGroup.position.y = Math.sin(slot.phase * 0.7) * 0.015;
    }
  }
}
