/** Traffic signals: the shared 18s phase cycle, the instanced signal gantries and the player's red-light check */
import * as THREE from 'three';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';
import { buildInstanced, placeMatrix, NEARBY_INSTANCES } from '../instancing';

/** Signal gantries farther than this are not drawn (fog hides them anyway) */
const SIGNAL_DRAW_RADIUS_M = 320;
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { getSignalAxis, signalNodesNear } from '../TrafficRules';
import { activeRoadProximity } from '../roadProximity';
import type { SignalColor, SignalStateSnapshot, TrafficSystem } from '../TrafficSystem';
import { CYCLE_DURATION } from './trafficTypes';
import { MID_BLOCK_CROSSINGS, midBlockPhaseNow } from './midBlockSignals';

/** Signal phase at a game time: NS green 7s, yellow 2s, then EW green 7s, yellow 2s (18s cycle) */
export function signalPhaseAt(elapsedTime: number): SignalStateSnapshot {
  const t = elapsedTime % CYCLE_DURATION;
  if (t < 7.0) return { ns: 'green', ew: 'red', remainingSec: 7.0 - t };
  if (t < 9.0) return { ns: 'yellow', ew: 'red', remainingSec: 9.0 - t };
  if (t < 16.0) return { ns: 'red', ew: 'green', remainingSec: 16.0 - t };
  return { ns: 'red', ew: 'yellow', remainingSec: 18.0 - t };
}

/** Lights the shared lamp materials for the current phase */
export function applySignalLamps(host: TrafficSystem, ns: SignalColor, ew: SignalColor): void {
  host.nsRedMat.emissiveIntensity = ns === 'red' ? 2.8 : 0.05;
  host.nsYellowMat.emissiveIntensity = ns === 'yellow' ? 2.8 : 0.05;
  host.nsGreenMat.emissiveIntensity = ns === 'green' ? 2.8 : 0.05;
  host.ewRedMat.emissiveIntensity = ew === 'red' ? 2.8 : 0.05;
  host.ewYellowMat.emissiveIntensity = ew === 'yellow' ? 2.8 : 0.05;
  host.ewGreenMat.emissiveIntensity = ew === 'green' ? 2.8 : 0.05;
}

/** The riding player entering a signalized junction on red (8m from its centre, 5s cooldown) */
export function checkPlayerRedLight(
  host: TrafficSystem,
  clampedDt: number,
  playerX: number,
  playerZ: number,
  playerSpeedMps: number,
  isRiding: boolean,
  ns: SignalColor,
  ew: SignalColor,
  onRedLightViolation: () => void,
): void {
  if (host.violationCooldown > 0) host.violationCooldown = Math.max(0, host.violationCooldown - clampedDt);
  if (isRiding && Math.abs(playerSpeedMps) > 4.5 && host.violationCooldown <= 0) {
    const moveX = playerX - host.prevPlayerX;
    const moveZ = playerZ - host.prevPlayerZ;
    if (Math.hypot(moveX, moveZ) > 0.05) {
      host.nearSignals.length = 0;
      for (const id of signalNodesNear(playerX, playerZ, 8.0, host.nearSignals)) {
        const sn = ACTIVE_MAP_DATA.nodes[id];
        const prevD = Math.hypot(host.prevPlayerX - sn.x, host.prevPlayerZ - sn.z);
        const curD = Math.hypot(playerX - sn.x, playerZ - sn.z);
        if (prevD > 8.0 && curD <= 8.0) {
          const mySig = getSignalAxis(sn.id, moveX, moveZ) === 'ns' ? ns : ew;
          if (mySig === 'red') {
            host.violationCooldown = 5.0;
            onRedLightViolation();
          }
          break;
        }
      }
      // mid-block signalized crosswalks: crossing the stop band on the car red
      if (host.violationCooldown <= 0) {
        for (let i = 0; i < MID_BLOCK_CROSSINGS.length; i++) {
          const c = MID_BLOCK_CROSSINGS[i];
          if (Math.abs(c.x - playerX) > 14 || Math.abs(c.z - playerZ) > 14) continue;
          const ux = Math.sin(c.h);
          const uz = Math.cos(c.h);
          const prevAlong = (host.prevPlayerX - c.x) * ux + (host.prevPlayerZ - c.z) * uz;
          const along = (playerX - c.x) * ux + (playerZ - c.z) * uz;
          const across = Math.abs((playerX - c.x) * -uz + (playerZ - c.z) * ux);
          if (across > c.w / 2 + 1 || Math.sign(prevAlong) === Math.sign(along)) continue;
          if (midBlockPhaseNow(i).car === 'red') {
            host.violationCooldown = 5.0;
            onRedLightViolation();
          }
          break;
        }
      }
    }
  }
  host.prevPlayerX = playerX;
  host.prevPlayerZ = playerZ;
}

export interface SignalCornerPlacement {
  x: number;
  z: number;
  rotY: number;
  isNS: boolean;
}

/**
 * Computes sidewalk-safe corner spots for traffic signal gantries around a signalized intersection:
 * places up to 1 NS-axis and 1 EW-axis pole strictly outside all road edges (`curbOffset >= 0.45m`),
 * with the cantilever arm extending over the oncoming lane. Never plants a pole on asphalt.
 */
export function computeSignalCorners(
  nodes: readonly { id: number; x: number; z: number; isSignal: boolean }[],
  edges: readonly { a: number; b: number; width: number }[],
  curbOffset: (x: number, z: number) => number,
): SignalCornerPlacement[] {
  const incident: Array<Array<{ fx: number; fz: number; width: number }>> = Array.from({ length: nodes.length }, () => []);
  const maxW = new Float32Array(nodes.length);
  for (const e of edges) {
    const na = nodes[e.a];
    const nb = nodes[e.b];
    if (!na || !nb) continue;
    const dx = nb.x - na.x;
    const dz = nb.z - na.z;
    const len = Math.hypot(dx, dz);
    if (len < 2) continue;
    const fx = dx / len;
    const fz = dz / len;
    if (na.isSignal) {
      incident[e.a].push({ fx, fz, width: e.width });
      if (e.width > maxW[e.a]) maxW[e.a] = e.width;
    }
    if (nb.isSignal) {
      incident[e.b].push({ fx: -fx, fz: -fz, width: e.width });
      if (e.width > maxW[e.b]) maxW[e.b] = e.width;
    }
  }

  const out: SignalCornerPlacement[] = [];
  for (const n of nodes) {
    if (!n.isSignal) continue;
    const branches = incident[n.id];
    const doneAxis = { ns: false, ew: false };
    const backBase = Math.max(6.8, maxW[n.id] * 0.58 + 1.2);

    // Prefer wider branches first so the gantry stands beside the primary road approach
    const sorted = [...branches].sort((a, b) => b.width - a.width);
    for (const br of sorted) {
      const axis = getSignalAxis(n.id, br.fx, br.fz);
      if (doneAxis[axis]) continue;
      // Right-hand side when looking outward along branch (fx, fz): right = (-fz, fx)
      const rx = -br.fz;
      const rz = br.fx;
      let placed: SignalCornerPlacement | null = null;

      // Try both sides of the branch, stepping outward onto the sidewalk until clear of EVERY road edge
      for (const side of [1, -1]) {
        for (let step = 0; step < 9; step++) {
          const back = backBase + step * 1.1;
          const off = br.width * 0.5 + 0.85 + step * 0.9;
          const cx = n.x + br.fx * back + rx * side * off;
          const cz = n.z + br.fz * back + rz * side * off;
          if (curbOffset(cx, cz) >= 0.45) {
            // Local arm extends along -Z (z = -1.7..-3.1): point -Z toward the road centerline beside (cx, cz)
            const roadX = n.x + br.fx * back;
            const roadZ = n.z + br.fz * back;
            const toRoadX = roadX - cx;
            const toRoadZ = roadZ - cz;
            // Local -Z in world space is (-sin(rotY), -cos(rotY)) -> rotY = atan2(-toRoadX, -toRoadZ)
            const rotY = Math.atan2(-toRoadX, -toRoadZ);
            placed = { x: cx, z: cz, rotY, isNS: axis === 'ns' };
            break;
          }
        }
        if (placed) break;
      }

      if (placed) {
        doneAxis[axis] = true;
        out.push(placed);
      }
      if (doneAxis.ns && doneAxis.ew) break;
    }
  }
  return out;
}

export function buildTrafficSignals(host: TrafficSystem): void {
  const poleMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.65,
  });
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
  });
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.13, 5.4, 7);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 3.6);
  const boxGeo = new THREE.BoxGeometry(1.5, 0.48, 0.26);
  const lampGeo = new THREE.CircleGeometry(0.14, 10);

  // Every gantry part is ONE InstancedMesh for the whole city: pole, arm, housing and the 3 lamp colours per phase.
  const poleM: THREE.Matrix4[] = [];
  const armM: THREE.Matrix4[] = [];
  const boxM: THREE.Matrix4[] = [];
  const lampM = {
    ns: [[], [], []] as THREE.Matrix4[][],
    ew: [[], [], []] as THREE.Matrix4[][],
  };
  const flip = new THREE.Matrix4().makeRotationY(Math.PI);
  const prox = activeRoadProximity();
  const corners = computeSignalCorners(ACTIVE_MAP_DATA.nodes, ACTIVE_MAP_DATA.edges, (x, z) => prox.curbOffset(x, z));

  for (const { x: cx, z: cz, rotY, isNS } of corners) {
    const base = placeMatrix(cx, 0, cz, rotY);
    poleM.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 2.7, 0)));
    armM.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 5.2, -1.7)));
    boxM.push(base.clone().multiply(new THREE.Matrix4().makeTranslation(0, 5.15, -3.1)));
    const lamps = isNS ? lampM.ns : lampM.ew;
    for (const faceDir of [-1, 1]) {
      const zOff = -3.1 + faceDir * 0.14;
      [-0.46, 0, 0.46].forEach((lx, ci) => {
        const local = new THREE.Matrix4().makeTranslation(lx, 5.15, zOff);
        if (faceDir < 0) local.multiply(flip);
        lamps[ci].push(base.clone().multiply(local));
      });
    }
  }
  const parts: THREE.InstancedMesh[] = [
    buildInstanced(poleGeo, poleMat, poleM),
    buildInstanced(armGeo, poleMat, armM),
    buildInstanced(boxGeo, housingMat, boxM),
    buildInstanced(lampGeo, host.nsRedMat, lampM.ns[0]),
    buildInstanced(lampGeo, host.nsYellowMat, lampM.ns[1]),
    buildInstanced(lampGeo, host.nsGreenMat, lampM.ns[2]),
    buildInstanced(lampGeo, host.ewRedMat, lampM.ew[0]),
    buildInstanced(lampGeo, host.ewYellowMat, lampM.ew[1]),
    buildInstanced(lampGeo, host.ewGreenMat, lampM.ew[2]),
  ];
  parts[0].castShadow = true;
  for (const m of parts) {
    excludeFromMirrors(m);
    host.root.add(m);
    freezeStatic(m);
    // 940 gantries city-wide: draw only those around the player
    NEARBY_INSTANCES.register(m, SIGNAL_DRAW_RADIUS_M);
  }
}
