import { MID_BLOCK_CROSSINGS, setMidBlockClock } from './traffic/midBlockSignals';
import { MidBlockLamps } from './traffic/midBlockLamps';
import { signalColor } from '../game/accessibility';
import * as THREE from 'three';
import { VehicleFleetRenderer } from './VehicleFleetRenderer';
import { BusStopPoint, ObstacleBox, clamp, wrapAngle } from '../types';
import { VehicleBody, vehicleObstacle } from './vehicleBodies';
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';
import { AiVehicle, DRIVING_WEATHER, DrivingWeather, OsmAdjEdge, PASS_SHIFT_SPEED } from './traffic/trafficTypes';
import type { WeatherMode } from '../types';
import { applySignalLamps, buildTrafficSignals, checkPlayerRedLight, signalPhaseAt } from './traffic/trafficSignals';
import { computeVehicleWorldPose, recycleVehicle, spawnTrafficVehicles } from './traffic/trafficSpawn';
import { DriveFrame, driveVehicle } from './traffic/vehicleDriving';
export { PASS_WAIT_SEC } from './traffic/trafficTypes';

export type SignalColor = 'green' | 'yellow' | 'red';
export type VehicleDriveState = 'CRUISING' | 'DECELERATING' | 'STOPPED' | 'EMERGENCY_BRAKE';

export interface SignalStateSnapshot {
  ns: SignalColor;
  ew: SignalColor;
  remainingSec: number;
}

export interface TrafficCarSnapshot {
  x: number;
  z: number;
  heading: number;
  color: string;
}

/**
 * General OpenStreetMap Graph Traffic AI System for Suwon Ingye-dong!
 * - Builds 3-color traffic signal poles at all 24 real Suwon signalized intersections
 * - Drives 24 stylized low-poly sedans, Suwon/Gyeonggi taxis, & Suwon City Buses along real OSM edges
 *   with right-hand lane offsets (`right = (-fz, 0, fx)`), smooth junction transitions,
 *   12m forward collision avoidance raycasting, red-light stopping, and bus-stop dwells!
 */
export class TrafficSystem {
  public readonly root = new THREE.Group();
  /** @internal traffic/* */
  readonly vehicles: AiVehicle[] = [];
  /** @internal traffic/* */
  readonly busStops: BusStopPoint[];
  /** @internal traffic/* */
  readonly adj: OsmAdjEdge[][];
  /** @internal traffic/* */
  readonly majorNodeIds: number[] = [];

  /** @internal traffic/* */
  readonly nsRedMat: THREE.MeshStandardMaterial;
  /** @internal traffic/* */
  readonly nsYellowMat: THREE.MeshStandardMaterial;
  /** @internal traffic/* */
  /** Lights of the mid-block signalized crosswalks (unified map) */
  midBlockLamps: MidBlockLamps | null = null;
  readonly nsGreenMat: THREE.MeshStandardMaterial;
  /** @internal traffic/* */
  readonly ewRedMat: THREE.MeshStandardMaterial;
  /** @internal traffic/* */
  readonly ewYellowMat: THREE.MeshStandardMaterial;
  /** @internal traffic/* */
  readonly ewGreenMat: THREE.MeshStandardMaterial;

  public signalState: SignalStateSnapshot = {
    ns: 'green',
    ew: 'red',
    remainingSec: 6.5,
  };

  /** @internal traffic/* */
  prevPlayerX = ACTIVE_MAP_DATA.meta.scooterSpawn.x;
  /** @internal traffic/* */
  prevPlayerZ = ACTIVE_MAP_DATA.meta.scooterSpawn.z;
  /** @internal traffic/* */
  violationCooldown = 0;
  /** @internal traffic/* */
  readonly nearSignals: number[] = [];
  private recycleTimer = 0;

  /** @internal traffic/* */
  readonly frontRay = new THREE.Ray();
  /** @internal traffic/* */
  readonly rayHitPoint = new THREE.Vector3();
  /** @internal traffic/* */
  readonly tmpBox = new THREE.Box3();
  /** @internal traffic/* */
  readonly tmpMin = new THREE.Vector3();
  /** @internal traffic/* */
  readonly tmpMax = new THREE.Vector3();

  /** @internal traffic/* */
  fleet!: VehicleFleetRenderer;

  constructor(scene: THREE.Scene, busStops: BusStopPoint[]) {
    this.busStops = busStops;
    scene.add(this.root);

    const nodes = ACTIVE_MAP_DATA.nodes;
    this.adj = Array.from({ length: nodes.length }, () => []);
    for (const e of ACTIVE_MAP_DATA.edges) {
      const lanes = e.lanes ?? 0;
      this.adj[e.a].push({
        to: e.b,
        dist: e.dist,
        width: e.width,
        isMajor: e.isMajor,
        lanes,
      });
      // one-way streets are driven a -> b only
      if (!e.oneway) this.adj[e.b].push({
        to: e.a,
        dist: e.dist,
        width: e.width,
        isMajor: e.isMajor,
        lanes,
      });
    }
    for (const n of nodes) {
      if (this.adj[n.id].some((ed) => ed.isMajor)) {
        this.majorNodeIds.push(n.id);
      }
    }

    this.nsRedMat = new THREE.MeshStandardMaterial({
      color: 0x3b0a0a,
      emissive: 0xef4444,
      emissiveIntensity: 0,
    });
    this.nsYellowMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c0a,
      emissive: 0xfacc15,
      emissiveIntensity: 0,
    });
    this.nsGreenMat = new THREE.MeshStandardMaterial({
      color: 0x0a3b20,
      emissive: 0x22c55e,
      emissiveIntensity: 2.5,
    });

    this.ewRedMat = new THREE.MeshStandardMaterial({
      color: 0x3b0a0a,
      emissive: 0xef4444,
      emissiveIntensity: 2.5,
    });
    this.ewYellowMat = new THREE.MeshStandardMaterial({
      color: 0x3b2c0a,
      emissive: 0xfacc15,
      emissiveIntensity: 0,
    });
    this.ewGreenMat = new THREE.MeshStandardMaterial({
      color: 0x0a3b20,
      emissive: 0x22c55e,
      emissiveIntensity: 0,
    });

    buildTrafficSignals(this);
    if (MID_BLOCK_CROSSINGS.length > 0) this.midBlockLamps = new MidBlockLamps(this.root);
    this.setSignalColorSafe(false);
    spawnTrafficVehicles(this);
  }

  public getCarSnapshots(): TrafficCarSnapshot[] {
    return this.vehicles.map((v) => ({
      x: v.x,
      z: v.z,
      heading: v.heading,
      color: v.colorHex,
    }));
  }

  /** Exact heading-aligned body rectangles (cars 4.3 x 1.92m, buses 8.7 x 2.5m) for scooter / player collision */
  public getCarObstacleBoxes(): ObstacleBox[] {
    return this.vehicles.map((v) => vehicleObstacle(v));
  }

  /** Live vehicle bodies (position, heading, size, speed) for pedestrians and push-out (do not mutate) */
  public getCarBodies(): readonly VehicleBody[] {
    return this.vehicles;
  }

  /** Large vehicles (city buses & 1-ton Porter trucks) for roadside Doppler pass-by sound */
  public getHeavyVehicles(): Array<{ id: number; x: number; z: number; heading: number; speed: number }> {
    const out: Array<{ id: number; x: number; z: number; heading: number; speed: number }> = [];
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.isBus || v.bodyStyle === 'porter') {
        out.push({ id: i, x: v.x, z: v.z, heading: v.heading, speed: v.speed });
      }
    }
    return out;
  }

  /** City buses currently stopped at a bus stop (drives commuter boarding animation) */
  public getDwellingBuses(): Array<{ x: number; z: number; heading: number; waitSec: number }> {
    const out: Array<{ x: number; z: number; heading: number; waitSec: number }> = [];
    for (const v of this.vehicles) {
      if (v.isBus && v.busStopWaitTimer > 0) {
        out.push({ x: v.x, z: v.z, heading: v.heading, waitSec: v.busStopWaitTimer });
      }
    }
    return out;
  }

  /** Driving behaviour of the weather (see DRIVING_WEATHER) */
  public drivingWeather: DrivingWeather = DRIVING_WEATHER.dry;
  private weatherRain = 0;

  /** Rain / snow: cars cruise slower and keep more distance */
  public setWeather(mode: WeatherMode): void {
    this.drivingWeather = DRIVING_WEATHER[mode === 'rain' || mode === 'snow' ? mode : 'dry'];
    this.weatherRain = mode === 'rain' ? 0.85 : mode === 'snow' ? 0.45 : 0;
  }

  public step(
    dt: number,
    elapsedTime: number,
    isNight: boolean,
    playerX: number,
    playerZ: number,
    playerSpeedMps: number,
    isRiding: boolean,
    onRedLightViolation: () => void,
    onVehicleCollision: (carX: number, carZ: number) => void,
    onAiCarHorn?: () => void,
    pedestrians?: ReadonlyArray<{
      x: number;
      z: number;
      fsm: string;
      resumeFsm?: string;
    }>,
    /** Scooter standing on its own (player on foot): cars must stop for it instead of driving through */
    parkedScooter?: { x: number; z: number } | null,
    /** Fired when a taxi / 1-ton Porter abruptly stops at the curb with hazard lights ahead of the rider */
    onCurbStopWarning?: (label: string) => void,
  ): void {
    const clampedDt = Math.min(dt, 0.05);

    // 1. Signal phase (shared by every road user) and the player's red-light check
    this.signalState = signalPhaseAt(elapsedTime);
    setMidBlockClock(elapsedTime);
    this.midBlockLamps?.update();
    const { ns, ew } = this.signalState;
    applySignalLamps(this, ns, ew);
    checkPlayerRedLight(this, clampedDt, playerX, playerZ, playerSpeedMps, isRiding, ns, ew, onRedLightViolation);

    this.fleet.setNight(isNight, this.weatherRain);

    // 3. Step all 24 AI vehicles along the real Suwon OSM road graph
    const blinkOn = Math.floor(elapsedTime * 3.2) % 2 === 0;
    this.recycleTimer += clampedDt;

    const frame: DriveFrame = {
      clampedDt,
      blinkOn,
      ns,
      ew,
      playerX,
      playerZ,
      playerSpeedMps,
      isRiding,
      onVehicleCollision,
      onAiCarHorn,
      onCurbStopWarning,
      pedestrians,
      parkedScooter,
    };
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.hornCooldown > 0) v.hornCooldown = Math.max(0, v.hornCooldown - clampedDt);
      if (v.busStopCooldown > 0) v.busStopCooldown = Math.max(0, v.busStopCooldown - clampedDt);
      if (v.curbStopCooldown > 0) v.curbStopCooldown = Math.max(0, v.curbStopCooldown - clampedDt);

      // Recycle vehicles that wandered far from player back onto nearby Suwon major roads
      if (this.recycleTimer > 2.5) recycleVehicle(this, v, playerX, playerZ);
      driveVehicle(this, v, i, frame);

      const pose = computeVehicleWorldPose(v.fromNode, v.toNode, v.progress, v.edgeDist, v.edgeWidth, v.edgeLanes, v.lanePref);
      // Pull out to / back in from the passing offset (left of travel = (cos h, -sin h))
      v.passOffset += clamp(v.passTarget - v.passOffset, -PASS_SHIFT_SPEED * clampedDt, PASS_SHIFT_SPEED * clampedDt);
      v.x = pose.x + v.blendX + Math.cos(pose.heading) * v.passOffset;
      v.z = pose.z + v.blendZ - Math.sin(pose.heading) * v.passOffset;
      const dHead = wrapAngle(pose.heading - v.heading);
      v.heading = wrapAngle(v.heading + dHead * Math.min(1, clampedDt * 8));

      v.wheelSpin += (v.speed * clampedDt) / 0.34;
      // Turn signal: blink left (+1) / right (-1) when approaching a >25 deg turn or pulling left around a scooter
      v.turnSignal = 0;
      if (v.passTarget > 0.3) {
        v.turnSignal = 1;
      } else if (v.nextEdge && v.edgeDist - v.progress < 32) {
        const na = ACTIVE_MAP_DATA.nodes[v.fromNode];
        const nb = ACTIVE_MAP_DATA.nodes[v.toNode];
        const nc = ACTIVE_MAP_DATA.nodes[v.nextEdge.to];
        const fl = Math.hypot(nb.x - na.x, nb.z - na.z) || 1;
        const nl = Math.hypot(nc.x - nb.x, nc.z - nb.z) || 1;
        const fx = (nb.x - na.x) / fl;
        const fz = (nb.z - na.z) / fl;
        const nx = (nc.x - nb.x) / nl;
        const nz = (nc.z - nb.z) / nl;
        // Three.js +Z forward, +X left -> fz*nx - fx*nz > 0 means left turn
        const cross = fz * nx - fx * nz;
        if (cross > 0.42) v.turnSignal = 1;
        else if (cross < -0.42) v.turnSignal = -1;
      }
      const renderState = {
        x: v.x,
        z: v.z,
        heading: v.heading,
        braking: v.braking,
        wheelSpin: v.wheelSpin,
        hazardOn: v.hazardOn,
        turnSignal: v.turnSignal,
        blinkOn,
      };
      if (v.isBus) this.fleet.setBus(v.renderIndex, renderState);
      else this.fleet.setCar(v.renderIndex, renderState);
    }
    this.fleet.commit();

    if (this.recycleTimer > 2.5) this.recycleTimer = 0;
  }

  /** Signal lamp colours: the usual ones or the red-green safe palette (설정 색약 친화 색) */
  public setSignalColorSafe(on: boolean): void {
    for (const [mat, c] of [
      [this.nsRedMat, 'red'],
      [this.ewRedMat, 'red'],
      [this.nsYellowMat, 'yellow'],
      [this.ewYellowMat, 'yellow'],
      [this.nsGreenMat, 'green'],
      [this.ewGreenMat, 'green'],
    ] as const) {
      mat.emissive.setHex(signalColor(c, on));
    }
    this.midBlockLamps?.setColorSafe(on, { red: signalColor('red', on), yellow: signalColor('yellow', on), green: signalColor('green', on) });
  }
}
