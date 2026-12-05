import * as THREE from 'three';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import type { SignalColor, SignalStateSnapshot } from '../TrafficSystem';
import { getSignalAxis, signalNodesNear } from '../TrafficRules';
import { withPrivateRandom } from '../PedestrianFactory';

const MAX_STRIPS_PER_AXIS = 48;
const LED_ACTIVE_RADIUS_M = 135;
const APPROACH_MAX_M = 48;

const LED_GREEN = new THREE.Color(0x22c55e);
const LED_GREEN_DIM = new THREE.Color(0x14532d);
const LED_YELLOW = new THREE.Color(0xfacc15);
const LED_RED = new THREE.Color(0xef4444);

export interface ApproachingSignal {
  nodeId: number;
  color: SignalColor;
  sec: number;
  distM: number;
}

/**
 * Pure helper: finds the closest signalized intersection directly ahead of the rider (within 48m)
 * and returns its active signal color + remaining seconds along the rider's travel axis.
 */
export function approachingSignalOf(
  x: number,
  z: number,
  heading: number,
  signal: SignalStateSnapshot,
  nodes: ReadonlyArray<{ id: number; x: number; z: number; isSignal: boolean }> = ACTIVE_MAP_DATA.nodes,
): ApproachingSignal | null {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const nearIds = signalNodesNear(x, z, APPROACH_MAX_M);
  let best: ApproachingSignal | null = null;
  for (const id of nearIds) {
    const n = nodes[id];
    if (!n || !n.isSignal) continue;
    const dx = n.x - x;
    const dz = n.z - z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 4 || ahead > APPROACH_MAX_M) continue;
    const lateral = Math.abs(dx * -fz + dz * fx);
    if (lateral > 8.5) continue;
    const distM = Math.hypot(dx, dz);
    if (!best || distM < best.distM) {
      const axis = getSignalAxis(id, fx, fz);
      const color = axis === 'ns' ? signal.ns : signal.ew;
      best = { nodeId: id, color, sec: signal.remainingSec, distM };
    }
  }
  return best;
}

interface LedStrip {
  x: number;
  z: number;
  rotY: number;
  width: number;
  axis: 'ns' | 'ew';
}

/**
 * Korean crosswalk ground-embedded LED signal bars (바닥신호등) at real signalized Suwon intersections.
 * Built lazily on first outdoor update (0 spawn meshes/verts) using just 2 InstancedMesh draw calls
 * (NS axis + EW axis). Blinks green during the last 3 seconds of green, brighter at night & in rain.
 */
export class GroundSignalLeds {
  public readonly root = new THREE.Group();
  private nsMesh: THREE.InstancedMesh | null = null;
  private ewMesh: THREE.InstancedMesh | null = null;
  private nsMat: THREE.MeshBasicMaterial | null = null;
  private ewMat: THREE.MeshBasicMaterial | null = null;
  private strips: LedStrip[] = [];
  private built = false;
  private lastAnchorX = Infinity;
  private lastAnchorZ = Infinity;
  private readonly dummy = new THREE.Object3D();

  constructor(parent: THREE.Group) {
    this.root.name = 'korean_crosswalk_ground_leds';
    parent.add(this.root);
  }

  public get stripCount(): number {
    return this.strips.length;
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.built = true;

    // Precompute ground LED bar positions along every approach edge into a signalized intersection
    const nodes = ACTIVE_MAP_DATA.nodes;
    const seen = new Set<string>();
    for (const e of ACTIVE_MAP_DATA.edges) {
      const na = nodes[e.a];
      const nb = nodes[e.b];
      if (!na || !nb) continue;
      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const fx = dx / len;
      const fz = dz / len;
      const barWidth = Math.min(4.2, Math.max(2.2, e.width * 0.42));
      const rotY = Math.atan2(fx, fz);

      const addAt = (nodeId: number, dirX: number, dirZ: number) => {
        const n = nodes[nodeId];
        if (!n.isSignal) return;
        const back = Math.min(len * 0.35, Math.max(5.2, e.width * 0.52));
        const px = n.x - dirX * back;
        const pz = n.z - dirZ * back;
        const key = `${Math.round(px * 0.5)},${Math.round(pz * 0.5)}`;
        if (seen.has(key)) return;
        seen.add(key);
        const axis = getSignalAxis(nodeId, dirX, dirZ);
        this.strips.push({ x: px, z: pz, rotY, width: barWidth, axis });
      };

      addAt(e.b, fx, fz);
      if (!e.oneway) addAt(e.a, -fx, -fz);
    }

    withPrivateRandom(() => {
      const geo = new THREE.PlaneGeometry(1, 0.28);
      geo.rotateX(-Math.PI / 2);
      const makeMat = () =>
        new THREE.MeshBasicMaterial({
          color: LED_GREEN.clone(),
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
      this.nsMat = makeMat();
      this.ewMat = makeMat();
      this.nsMesh = new THREE.InstancedMesh(geo, this.nsMat, MAX_STRIPS_PER_AXIS);
      this.ewMesh = new THREE.InstancedMesh(geo, this.ewMat, MAX_STRIPS_PER_AXIS);
      this.nsMesh.frustumCulled = false;
      this.ewMesh.frustumCulled = false;
      this.nsMesh.count = 0;
      this.ewMesh.count = 0;
      this.root.add(this.nsMesh, this.ewMesh);
    });
  }

  private refreshAround(px: number, pz: number): void {
    if (!this.nsMesh || !this.ewMesh) return;
    let nsCount = 0;
    let ewCount = 0;
    const rSq = LED_ACTIVE_RADIUS_M * LED_ACTIVE_RADIUS_M;
    for (const s of this.strips) {
      const dSq = (s.x - px) ** 2 + (s.z - pz) ** 2;
      if (dSq > rSq) continue;
      if (s.axis === 'ns') {
        if (nsCount >= MAX_STRIPS_PER_AXIS) continue;
        this.dummy.position.set(s.x, 0.055, s.z);
        this.dummy.rotation.set(0, s.rotY, 0);
        this.dummy.scale.set(s.width, 1, 1);
        this.dummy.updateMatrix();
        this.nsMesh.setMatrixAt(nsCount++, this.dummy.matrix);
      } else {
        if (ewCount >= MAX_STRIPS_PER_AXIS) continue;
        this.dummy.position.set(s.x, 0.055, s.z);
        this.dummy.rotation.set(0, s.rotY, 0);
        this.dummy.scale.set(s.width, 1, 1);
        this.dummy.updateMatrix();
        this.ewMesh.setMatrixAt(ewCount++, this.dummy.matrix);
      }
    }
    this.nsMesh.count = nsCount;
    this.ewMesh.count = ewCount;
    this.nsMesh.instanceMatrix.needsUpdate = true;
    this.ewMesh.instanceMatrix.needsUpdate = true;
  }

  private applyAxisColor(mat: THREE.MeshBasicMaterial, color: SignalColor, remainingSec: number, elapsed: number, opacity: number): void {
    if (color === 'green') {
      // Korean crosswalk LED blinks green rapidly in the final 3 seconds before yellow
      const blinkDim = remainingSec <= 3.0 && Math.floor(elapsed * 4.5) % 2 === 1;
      mat.color.copy(blinkDim ? LED_GREEN_DIM : LED_GREEN);
    } else if (color === 'yellow') {
      mat.color.copy(LED_YELLOW);
    } else {
      mat.color.copy(LED_RED);
    }
    mat.opacity = opacity;
  }

  public update(
    signal: SignalStateSnapshot,
    elapsed: number,
    nightness: number,
    rainIntensity: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
  ): void {
    this.root.visible = !inCorridor;
    if (inCorridor) return;
    this.ensureBuilt();
    if (!this.nsMat || !this.ewMat) return;

    if (Math.hypot(playerX - this.lastAnchorX, playerZ - this.lastAnchorZ) > 18) {
      this.lastAnchorX = playerX;
      this.lastAnchorZ = playerZ;
      this.refreshAround(playerX, playerZ);
    }

    // Subtle in bright sun, vivid glowing LED bars at dusk/night or on wet asphalt
    const opacity = Math.min(0.95, 0.36 + nightness * 0.45 + rainIntensity * 0.22);
    this.applyAxisColor(this.nsMat, signal.ns, signal.remainingSec, elapsed, opacity);
    this.applyAxisColor(this.ewMat, signal.ew, signal.remainingSec, elapsed, opacity);
  }
}
