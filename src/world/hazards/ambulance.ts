import * as THREE from 'three';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { wrapAngle } from '../../types';
import { drivingLaneOffset } from '../roadDirections';
import { withPrivateRandom } from '../PedestrianFactory';

export const AMBULANCE_YIELD_BONUS = 1500;
const RECYCLE_DIST_M = 230;
const SIREN_AUDIBLE_M = 68;
const SIREN_INTERVAL_SEC = 2.4;
const APPROACH_WARN_M = 28;
const YIELD_PASS_RADIUS_M = 22;

export interface AmbulanceEvent {
  sirenVol: number | null;
  approachingWarning: boolean;
  yieldedBonus: number;
}

interface AdjEdge {
  to: number;
  dist: number;
  width: number;
  isMajor: boolean;
}

function createAmbulanceSideTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 96);
  // Iconic Korean 119 red/orange rescue stripe
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 44, 256, 16);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 60, 256, 5);
  ctx.fillStyle = '#dc2626';
  ctx.font = '900 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('119 구급대', 128, 34);
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 18px sans-serif';
  ctx.fillText('SUWON FIRE DEPT', 128, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Korean 119 Emergency Ambulance patrolling major Suwon arterial roads around the rider.
 * Built lazily on first outdoor update (0 meshes at initial spawn -> zero scene-budget cost).
 * Yields a model-rider bonus (+₩1,500) when the player slows down or pulls aside to let it pass.
 */
export class AmbulanceSystem {
  public readonly root = new THREE.Group();
  public x = 0;
  public z = 0;
  public heading = 0;
  public speed = 13.5;

  private built = false;
  private vanGroup: THREE.Group | null = null;
  private redBarMat: THREE.MeshStandardMaterial | null = null;
  private whiteBarMat: THREE.MeshStandardMaterial | null = null;
  private adj: AdjEdge[][] = [];
  private majorNodes: number[] = [];
  private fromNode = 0;
  private toNode = 0;
  private edgeDist = 40;
  private edgeWidth = 14;
  private progress = 0;
  private sirenTimer = 0;
  private warnCooldown = 0;
  private yieldCooldown = 0;
  private yieldArmed = false;
  private rng = 0x119a5b73;

  constructor(parent: THREE.Group) {
    this.root.name = 'suwon_ambulance_119';
    parent.add(this.root);
  }

  private nextRand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }

  private ensureBuilt(nearX: number, nearZ: number): void {
    if (this.built) return;
    this.built = true;
    const nodes = ACTIVE_MAP_DATA.nodes;
    this.adj = Array.from({ length: nodes.length }, () => []);
    const majorSet = new Set<number>();
    for (const e of ACTIVE_MAP_DATA.edges) {
      const na = nodes[e.a];
      const nb = nodes[e.b];
      const dist = Math.hypot(nb.x - na.x, nb.z - na.z);
      if (dist < 4) continue;
      const isMajor = e.width >= 10;
      const dirs: Array<[number, number]> = e.oneway ? [[e.a, e.b]] : [[e.a, e.b], [e.b, e.a]];
      for (const [u, v] of dirs) {
        this.adj[u].push({ to: v, dist, width: e.width, isMajor });
        if (isMajor) majorSet.add(u);
      }
    }
    this.majorNodes = majorSet.size > 0 ? [...majorSet] : nodes.map((n) => n.id);

    withPrivateRandom(() => {
      const g = new THREE.Group();
      const sideTex = createAmbulanceSideTexture();
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.15 });
      const sideMat = sideTex
        ? new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.35 })
        : whiteMat;
      const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.55 });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

      // Boxy Korean Starex / Solati 119 ambulance body
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.05, 1.55, 5.1),
        [sideMat, sideMat, whiteMat, whiteMat, whiteMat, whiteMat],
      );
      box.position.y = 1.12;
      box.castShadow = true;

      const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.32, 5.22), redMat);
      bumper.position.y = 0.42;

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 0.08), glassMat);
      windshield.position.set(0, 1.5, 2.54);

      this.redBarMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xef4444,
        emissiveIntensity: 3.4,
      });
      this.whiteBarMat = new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xf8fafc,
        emissiveIntensity: 0.4,
      });
      const redL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.3), this.redBarMat);
      redL.position.set(-0.48, 2.0, 1.55);
      const midW = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, 0.3), this.whiteBarMat);
      midW.position.set(0, 2.0, 1.55);
      const redR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.3), this.redBarMat);
      redR.position.set(0.48, 2.0, 1.55);

      const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 10);
      wheelGeo.rotateZ(Math.PI / 2);
      for (const [wx, wz] of [
        [-0.98, 1.55],
        [0.98, 1.55],
        [-0.98, -1.55],
        [0.98, -1.55],
      ]) {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, 0.36, wz);
        g.add(w);
      }

      g.add(box, bumper, windshield, redL, midW, redR);
      this.vanGroup = g;
      this.root.add(g);
    });

    this.respawnNear(nearX, nearZ);
  }

  private respawnNear(px: number, pz: number): void {
    const nodes = ACTIVE_MAP_DATA.nodes;
    const candidates: number[] = [];
    for (const id of this.majorNodes) {
      const d = Math.hypot(nodes[id].x - px, nodes[id].z - pz);
      if (d >= 75 && d <= 170) candidates.push(id);
    }
    const pool = candidates.length > 0 ? candidates : this.majorNodes;
    if (pool.length === 0) return;
    const start = pool[Math.floor(this.nextRand() * pool.length)];
    const outs = this.adj[start];
    const usable = outs.filter((e) => e.isMajor);
    const chosen = (usable.length > 0 ? usable : outs)[0];
    if (!chosen) return;
    this.fromNode = start;
    this.toNode = chosen.to;
    this.edgeDist = chosen.dist;
    this.edgeWidth = chosen.width;
    this.progress = Math.min(2, chosen.dist * 0.2);
    this.syncPose(true);
  }

  private syncPose(snap = false): void {
    const na = ACTIVE_MAP_DATA.nodes[this.fromNode];
    const nb = ACTIVE_MAP_DATA.nodes[this.toNode];
    if (!na || !nb) return;
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len;
    const fz = dz / len;
    // Right-hand offset (forward x up = (-fz, 0, fx))
    const off = drivingLaneOffset(this.edgeWidth, false);
    const t = Math.min(1, Math.max(0, this.progress / Math.max(1, this.edgeDist)));
    this.x = na.x + dx * t + -fz * off;
    this.z = na.z + dz * t + fx * off;
    const targetHeading = Math.atan2(fx, fz);
    this.heading = snap ? targetHeading : wrapAngle(this.heading + wrapAngle(targetHeading - this.heading) * 0.25);
    if (this.vanGroup) {
      this.vanGroup.position.set(this.x, 0, this.z);
      this.vanGroup.rotation.y = this.heading;
    }
  }

  /** Steps the 119 ambulance and checks for siren audio & model-rider yield bonus */
  public step(
    dt: number,
    elapsed: number,
    inCorridor: boolean,
    rider: { x: number; z: number; heading: number; speedMps: number; isRiding: boolean },
  ): AmbulanceEvent {
    const out: AmbulanceEvent = { sirenVol: null, approachingWarning: false, yieldedBonus: 0 };
    this.root.visible = !inCorridor;
    if (inCorridor) return out;
    this.ensureBuilt(rider.x, rider.z);
    if (!this.vanGroup) return out;

    const clampedDt = Math.min(dt, 0.05);
    if (this.sirenTimer > 0) this.sirenTimer = Math.max(0, this.sirenTimer - clampedDt);
    if (this.warnCooldown > 0) this.warnCooldown = Math.max(0, this.warnCooldown - clampedDt);
    if (this.yieldCooldown > 0) this.yieldCooldown = Math.max(0, this.yieldCooldown - clampedDt);

    // Flashing red/white strobe lightbar
    const strobe = Math.floor(elapsed * 8.5) % 2 === 0;
    if (this.redBarMat && this.whiteBarMat) {
      this.redBarMat.emissiveIntensity = strobe ? 4.2 : 0.35;
      this.whiteBarMat.emissiveIntensity = strobe ? 0.35 : 3.6;
    }

    // Recycle back onto a major road near the rider when too far away
    const distRider = Math.hypot(rider.x - this.x, rider.z - this.z);
    if (distRider > RECYCLE_DIST_M) {
      this.respawnNear(rider.x, rider.z);
      this.yieldArmed = false;
      return out;
    }

    // Smooth brake only if the rider is directly blocking our front bumper
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const toRiderX = rider.x - this.x;
    const toRiderZ = rider.z - this.z;
    const ahead = toRiderX * fx + toRiderZ * fz;
    const lateral = Math.abs(toRiderX * -fz + toRiderZ * fx);
    const blocked = ahead > 0 && ahead < 8.5 && lateral < 1.8;
    const targetSpeed = blocked ? 1.8 : 13.8;
    this.speed += (targetSpeed - this.speed) * Math.min(1, clampedDt * (blocked ? 9 : 3));

    this.progress += this.speed * clampedDt;
    if (this.progress >= this.edgeDist) {
      const outs = this.adj[this.toNode] ?? [];
      const nonUturn = outs.filter((e) => e.to !== this.fromNode);
      const majorOuts = nonUturn.filter((e) => e.isMajor);
      const choices = majorOuts.length > 0 ? majorOuts : nonUturn.length > 0 ? nonUturn : outs;
      if (choices.length > 0) {
        const next = choices[Math.floor(this.nextRand() * choices.length)];
        this.fromNode = this.toNode;
        this.toNode = next.to;
        this.edgeDist = next.dist;
        this.edgeWidth = next.width;
        this.progress = 0;
      } else {
        this.respawnNear(rider.x, rider.z);
      }
    }
    this.syncPose(false);

    // Distance-attenuated 119 siren
    if (distRider < SIREN_AUDIBLE_M && this.sirenTimer <= 0) {
      this.sirenTimer = SIREN_INTERVAL_SEC;
      out.sirenVol = Math.max(0.2, 1 - distRider / SIREN_AUDIBLE_M);
    }

    // Approach warning & yield-bonus detection when riding
    if (rider.isRiding) {
      const headingAlign = Math.sin(rider.heading) * fx + Math.cos(rider.heading) * fz;
      if (ahead > 2 && ahead < APPROACH_WARN_M && lateral < 5.5 && headingAlign > 0.35) {
        this.yieldArmed = true;
        if (this.warnCooldown <= 0) {
          this.warnCooldown = 14;
          out.approachingWarning = true;
        }
      }
      if (this.yieldArmed && this.yieldCooldown <= 0 && distRider < YIELD_PASS_RADIUS_M) {
        const speedKmh = Math.abs(rider.speedMps) * 3.6;
        const gaveWay = speedKmh <= 18 || lateral >= 2.2;
        if (gaveWay && ahead < 2.5) {
          this.yieldArmed = false;
          this.yieldCooldown = 35;
          out.yieldedBonus = AMBULANCE_YIELD_BONUS;
        }
      }
      if (distRider > APPROACH_WARN_M + 16) this.yieldArmed = false;
    } else {
      this.yieldArmed = false;
    }

    return out;
  }

  /** Exposed for tests to inspect or place the ambulance directly */
  public setPoseForTest(x: number, z: number, heading: number): void {
    this.ensureBuilt(x, z);
    this.x = x;
    this.z = z;
    this.heading = heading;
    if (this.vanGroup) {
      this.vanGroup.position.set(x, 0, z);
      this.vanGroup.rotation.y = heading;
    }
  }
}
