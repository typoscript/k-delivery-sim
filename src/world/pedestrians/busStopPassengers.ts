/**
 * Waiting commuters at nearby bus stop shelters (버스정류장 대기·승하차 승객 NPC):
 *  - Pool of up to 10 lightweight low-poly commuters around the player (created lazily on first update)
 *  - Stand under/beside nearby bus shelters facing the road, shifting weight gently
 *  - When a Suwon city bus stops at their shelter, commuters walk out to the curb and board the bus,
 *    then freshly arrived passengers step off once the bus pulls away
 *  - Carry umbrellas in rain / snow; hidden while indoors
 */
import * as THREE from 'three';
import type { BusStopPoint, WeatherMode } from '../../types';
import { ColoredPart, mergeColoredParts } from '../instancing';
import { withPrivateRandom } from '../PedestrianFactory';

export interface DwellingBusSample {
  x: number;
  z: number;
  heading: number;
  waitSec: number;
}

const POOL_SIZE = 10;
const ACTIVE_RADIUS_M = 85;
const BUS_BOARD_RADIUS_M = 8.5;
const WALK_SPEED_MPS = 1.45;

const COAT_COLORS = [0x1e293b, 0x334155, 0x1e3a5f, 0x7c2d12, 0x3f6212, 0x6b21a8, 0x475569, 0x92400e];
const PANTS_COLORS = [0x0f172a, 0x1e3a8a, 0x374151, 0x78716c];
const BAG_COLORS = [0x0f172a, 0x78350f, 0x1e3a8a, 0x14532d];
const UMBRELLA_COLORS = [0x1e293b, 0x0ea5e9, 0xdc2626, 0xf8fafc, 0xfacc15];

const COMMUTER_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const UMBRELLA_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide });

function hashIdx(n: number): number {
  let h = (Math.imul(n + 1, 2654435761) ^ 0x5bd1e995) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Builds one compact single-mesh commuter figure (1 draw call) */
function buildCommuterMesh(seed: number): THREE.Mesh {
  const coat = new THREE.Color(COAT_COLORS[seed % COAT_COLORS.length]);
  const pants = new THREE.Color(PANTS_COLORS[(seed >> 1) % PANTS_COLORS.length]);
  const bag = new THREE.Color(BAG_COLORS[(seed >> 2) % BAG_COLORS.length]);
  const skin = new THREE.Color(0xf3c69f);
  const hair = new THREE.Color(0x18181b);
  const shoe = new THREE.Color(0x1f2937);
  const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

  const parts: ColoredPart[] = [
    // Legs & shoes
    { geometry: new THREE.BoxGeometry(0.14, 0.72, 0.16), matrix: at(-0.1, 0.42, 0), color: pants },
    { geometry: new THREE.BoxGeometry(0.14, 0.72, 0.16), matrix: at(0.1, 0.42, 0), color: pants },
    { geometry: new THREE.BoxGeometry(0.14, 0.08, 0.24), matrix: at(-0.1, 0.04, 0.04), color: shoe },
    { geometry: new THREE.BoxGeometry(0.14, 0.08, 0.24), matrix: at(0.1, 0.04, 0.04), color: shoe },
    // Torso & arms
    { geometry: new THREE.BoxGeometry(0.38, 0.56, 0.22), matrix: at(0, 1.06, 0), color: coat },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.12), matrix: at(-0.25, 1.04, 0.02), color: coat },
    { geometry: new THREE.BoxGeometry(0.11, 0.48, 0.12), matrix: at(0.25, 1.04, 0.02), color: coat },
    // Head & hair
    { geometry: new THREE.BoxGeometry(0.22, 0.24, 0.22), matrix: at(0, 1.48, 0), color: skin },
    { geometry: new THREE.BoxGeometry(0.24, 0.1, 0.24), matrix: at(0, 1.6, -0.01), color: hair },
  ];
  if (seed % 2 === 0) {
    // Backpack
    parts.push({ geometry: new THREE.BoxGeometry(0.26, 0.34, 0.14), matrix: at(0, 1.08, -0.17), color: bag });
  } else {
    // Handheld briefcase / shopping bag
    parts.push({ geometry: new THREE.BoxGeometry(0.08, 0.28, 0.32), matrix: at(-0.32, 0.72, 0.04), color: bag });
  }
  const geo = mergeColoredParts(parts);
  for (const p of parts) p.geometry.dispose();
  const mesh = new THREE.Mesh(geo, COMMUTER_MAT);
  mesh.castShadow = true;
  mesh.name = `bus_commuter_${seed}`;
  return mesh;
}

function buildUmbrellaMesh(seed: number): THREE.Mesh {
  const canopy = new THREE.ConeGeometry(0.58, 0.26, 8, 1, true);
  const pole = new THREE.CylinderGeometry(0.012, 0.012, 0.56, 4);
  const at = (y: number) => new THREE.Matrix4().makeTranslation(0.06, y, 0.08);
  const geo = mergeColoredParts([
    { geometry: canopy, matrix: at(1.94), color: new THREE.Color(UMBRELLA_COLORS[seed % UMBRELLA_COLORS.length]) },
    { geometry: pole, matrix: at(1.58), color: new THREE.Color(0x334155) },
  ]);
  canopy.dispose();
  pole.dispose();
  const mesh = new THREE.Mesh(geo, UMBRELLA_MAT);
  mesh.visible = false;
  return mesh;
}

type CommuterState = 'waiting' | 'boarding' | 'boarded' | 'alighting';

interface CommuterSlot {
  root: THREE.Group;
  umbrella: THREE.Mesh;
  stopIdx: number;
  homeX: number;
  homeZ: number;
  homeHeading: number;
  x: number;
  z: number;
  state: CommuterState;
  phase: number;
  rainUmbrella: boolean;
}

export class BusStopPassengers {
  public readonly root = new THREE.Group();
  private slots: CommuterSlot[] | null = null;
  private weather: WeatherMode = 'clear';
  private refreshTimer = 0;

  constructor(
    parent: THREE.Object3D,
    private readonly busStops: readonly BusStopPoint[]
  ) {
    this.root.name = 'bus_stop_passengers';
    parent.add(this.root);
  }

  public setWeather(mode: WeatherMode): void {
    this.weather = mode;
    this.syncUmbrellas();
  }

  private ensurePool(): void {
    if (this.slots) return;
    withPrivateRandom(() => {
      this.slots = [];
      for (let i = 0; i < POOL_SIZE; i++) {
        const g = new THREE.Group();
        g.visible = false;
        const body = buildCommuterMesh(i);
        const umbrella = buildUmbrellaMesh(i);
        g.add(body, umbrella);
        this.root.add(g);
        this.slots.push({
          root: g,
          umbrella,
          stopIdx: -1,
          homeX: 0,
          homeZ: 0,
          homeHeading: 0,
          x: 0,
          z: 0,
          state: 'waiting',
          phase: i * 1.1,
          rainUmbrella: hashIdx(i * 7 + 3) < 0.75,
        });
      }
      this.syncUmbrellas();
    });
  }

  private syncUmbrellas(): void {
    if (!this.slots) return;
    const wet = this.weather === 'rain' || this.weather === 'snow';
    for (const s of this.slots) {
      s.umbrella.visible = wet && s.rainUmbrella && s.state !== 'boarded';
    }
  }

  /** Assigns pool slots to bus stops within ACTIVE_RADIUS_M of the player and animates bus boarding/alighting */
  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
    dwellingBuses: readonly DwellingBusSample[]
  ): void {
    if (inCorridor || this.busStops.length === 0) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.ensurePool();
    const slots = this.slots!;

    // Periodically reassign slots to the closest visible bus stops
    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 1.2;
      const nearStops: Array<{ idx: number; d: number }> = [];
      for (let i = 0; i < this.busStops.length; i++) {
        const bs = this.busStops[i];
        const d = Math.hypot(bs.shelterX - playerX, bs.shelterZ - playerZ);
        if (d <= ACTIVE_RADIUS_M) nearStops.push({ idx: i, d });
      }
      nearStops.sort((a, b) => a.d - b.d);

      // Desired (stopIdx, subSlot) assignments — 1 or 2 commuters per stop up to POOL_SIZE
      const targets: Array<{ stopIdx: number; sub: number }> = [];
      for (const ns of nearStops) {
        const count = hashIdx(ns.idx) < 0.55 ? 2 : 1;
        for (let sub = 0; sub < count && targets.length < POOL_SIZE; sub++) {
          targets.push({ stopIdx: ns.idx, sub });
        }
        if (targets.length >= POOL_SIZE) break;
      }

      for (let i = 0; i < POOL_SIZE; i++) {
        const slot = slots[i];
        const t = targets[i];
        if (!t) {
          slot.stopIdx = -1;
          slot.root.visible = false;
          continue;
        }
        if (slot.stopIdx !== t.stopIdx) {
          const bs = this.busStops[t.stopIdx];
          // Stand just in front of the shelter bench, offset slightly along the shelter
          const fx = Math.sin(bs.facingHeading);
          const fz = Math.cos(bs.facingHeading);
          const rx = -fz;
          const rz = fx;
          const lateral = t.sub === 0 ? -0.75 : 0.85;
          slot.stopIdx = t.stopIdx;
          slot.homeX = bs.shelterX + fx * 0.95 + rx * lateral;
          slot.homeZ = bs.shelterZ + fz * 0.95 + rz * lateral;
          slot.homeHeading = bs.facingHeading;
          slot.x = slot.homeX;
          slot.z = slot.homeZ;
          slot.state = 'waiting';
          slot.root.position.set(slot.x, 0, slot.z);
          slot.root.rotation.y = slot.homeHeading;
          slot.root.visible = true;
        }
      }
      this.syncUmbrellas();
    }

    // Animate waiting, boarding into a stopped bus, and alighting after bus departs
    for (const s of slots) {
      if (s.stopIdx < 0) continue;
      const bs = this.busStops[s.stopIdx];
      s.phase += dt * 3.0;
      const bus = dwellingBuses.find((b) => Math.hypot(b.x - bs.x, b.z - bs.z) < BUS_BOARD_RADIUS_M);

      if (bus) {
        if (s.state === 'waiting') s.state = 'boarding';
        if (s.state === 'boarding') {
          const dx = bus.x - s.x;
          const dz = bus.z - s.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.9) {
            s.state = 'boarded';
            s.root.visible = false;
          } else {
            const step = Math.min(d, WALK_SPEED_MPS * dt);
            s.x += (dx / d) * step;
            s.z += (dz / d) * step;
            s.root.position.set(s.x, Math.abs(Math.sin(s.phase * 2.2)) * 0.05, s.z);
            s.root.rotation.y = Math.atan2(dx, dz);
          }
        }
      } else {
        if (s.state === 'boarded' || s.state === 'boarding') {
          // Bus left: new alighting passenger steps from curb back to shelter area
          s.state = 'alighting';
          s.x = bs.x;
          s.z = bs.z;
          s.root.visible = true;
          this.syncUmbrellas();
        }
        if (s.state === 'alighting') {
          const dx = s.homeX - s.x;
          const dz = s.homeZ - s.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.25) {
            s.x = s.homeX;
            s.z = s.homeZ;
            s.state = 'waiting';
            s.root.position.set(s.x, 0, s.z);
            s.root.rotation.y = s.homeHeading;
          } else {
            const step = Math.min(d, WALK_SPEED_MPS * dt);
            s.x += (dx / d) * step;
            s.z += (dz / d) * step;
            s.root.position.set(s.x, Math.abs(Math.sin(s.phase * 2.2)) * 0.05, s.z);
            s.root.rotation.y = Math.atan2(dx, dz);
          }
        } else {
          // Gentle idle sway while waiting for the bus
          s.root.position.set(s.homeX, 0, s.homeZ);
          s.root.rotation.y = s.homeHeading + Math.sin(s.phase * 0.45) * 0.14;
        }
      }
    }
  }

  /** Number of currently visible waiting/boarding/alighting commuters (for tests) */
  public get activeCount(): number {
    return this.slots ? this.slots.filter((s) => s.stopIdx >= 0 && s.root.visible).length : 0;
  }
}
