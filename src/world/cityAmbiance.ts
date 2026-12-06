import * as THREE from 'three';
import type { BusStopPoint, DeliveryLocation, LandmarkMarker, WeatherMode } from '../types';
import type { BlackIceField } from './blackIce';
import type { PuddleField } from './puddles';
import type { WorldSky } from './worldSky';
import type { SignalStateSnapshot } from './TrafficSystem';
import { excludeFromMirrors } from './renderLayers';
import { IceSheen } from './iceSheen';
import { BusStopPassengers, DwellingBusSample } from './pedestrians/busStopPassengers';
import { StoreRiders } from './storeRiders';
import { NightLandmarkLights } from './nightLighting';
import { StreetFoodStalls } from './streetStalls';
import { SkyDome } from './skyDome';
import { WetSprayParticles } from './wetSpray';
import { GroundSignalLeds } from './traffic/groundSignalLeds';
import { AmbulanceEvent, AmbulanceSystem } from './hazards/ambulance';

/** Most puddles drawn at once (the nearest ones) */
const PUDDLE_DRAW_MAX = 160;

export interface CityAmbianceHost {
  readonly root: THREE.Group;
  readonly busStops: readonly BusStopPoint[];
  readonly locations: readonly DeliveryLocation[];
  readonly landmarks: readonly LandmarkMarker[];
  readonly blackIce: BlackIceField;
  readonly puddles: PuddleField;
  readonly sky: WorldSky;
  readonly weatherMode: WeatherMode;
}

/**
 * Lazy outdoor ambiance & street-life subsystems attached to CityWorld:
 * ice sheen, bus stop commuters, fellow store riders, Hwaseong night uplighting,
 * evening street food stalls, atmospheric sky dome, wet tire spray, ground LED signals,
 * and the patrolling Korean 119 ambulance.
 *
 * Each subsystem initializes lazily on its first active outdoor frame so city startup
 * and static scene fingerprints stay untouched.
 */
export class CityAmbiance {
  private iceSheen: IceSheen | null = null;
  private busStopPassengers: BusStopPassengers | null = null;
  private storeRiders: StoreRiders | null = null;
  private nightLandmarkLights: NightLandmarkLights | null = null;
  private streetStalls: StreetFoodStalls | null = null;
  private skyDome: SkyDome | null = null;
  private wetSpray: WetSprayParticles | null = null;
  private groundSignalLeds: GroundSignalLeds | null = null;
  private ambulance: AmbulanceSystem | null = null;
  private puddleMesh: THREE.InstancedMesh | null = null;
  private puddleDrawKey = '';

  constructor(private readonly host: CityAmbianceHost) {}

  /** Keeps the bridge-deck sheen in step with today's ice (cheap when nothing changed) */
  public syncIceSheen(): void {
    if (!this.iceSheen && !this.host.blackIce.isActive) return;
    if (!this.iceSheen) this.iceSheen = new IceSheen(this.host.root);
    this.iceSheen.sync(this.host.blackIce);
  }

  /** Syncs weather onto outdoor NPCs (bus stop commuters & fellow store riders umbrellas) */
  public syncPassengerWeather(mode: WeatherMode): void {
    this.busStopPassengers?.setWeather(mode);
    this.storeRiders?.setWeather(mode);
  }

  /** Updates commuters waiting at nearby bus stops (boards when a Suwon city bus stops) */
  public updateBusStopPassengers(
    dt: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
    dwellingBuses: readonly DwellingBusSample[],
  ): void {
    if (!this.busStopPassengers) {
      this.busStopPassengers = new BusStopPassengers(this.host.root, this.host.busStops);
      this.busStopPassengers.setWeather(this.host.weatherMode);
    }
    this.busStopPassengers.update(dt, playerX, playerZ, inCorridor, dwellingBuses);
  }

  /** Updates fellow delivery riders outside nearby pickup restaurants */
  public updateStoreRiders(
    dt: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
    priorityShopIds: ReadonlySet<string>,
  ): void {
    if (!this.storeRiders) {
      this.storeRiders = new StoreRiders(
        this.host.root,
        this.host.locations.filter((l) => l.type === 'shop'),
      );
      this.storeRiders.setWeather(this.host.weatherMode);
    }
    this.storeRiders.update(dt, playerX, playerZ, inCorridor, priorityShopIds);
  }

  /** Updates Hwaseong 4-gate architectural uplighting at dusk/night */
  public updateNightLandmarkLights(playerX: number, playerZ: number, inCorridor: boolean): void {
    if (!this.nightLandmarkLights) {
      this.nightLandmarkLights = new NightLandmarkLights(this.host.root, this.host.landmarks);
    }
    this.nightLandmarkLights.update(this.host.sky.currentNightness, playerX, playerZ, inCorridor);
  }

  /** Updates the sky dome to match current time-of-day, weather, season, and player position */
  public updateSkyDome(elapsed: number, playerX: number, playerZ: number, inCorridor: boolean): void {
    if (!this.skyDome) this.skyDome = new SkyDome(this.host.root);
    this.skyDome.update(
      elapsed,
      this.host.sky.currentNightness,
      this.host.weatherMode,
      this.host.sky.season,
      playerX,
      playerZ,
      inCorridor,
    );
  }

  /** Updates evening/night pojangmacha & bungeoppang stalls along nearby commercial streets */
  public updateStreetStalls(dt: number, playerX: number, playerZ: number, inCorridor: boolean): void {
    if (!this.streetStalls) {
      this.streetStalls = new StreetFoodStalls(
        this.host.root,
        this.host.locations.filter((l) => l.type === 'shop'),
      );
    }
    this.streetStalls.update(dt, this.host.sky.currentNightness, playerX, playerZ, inCorridor);
  }

  /** Updates wet-road tire spray particles behind the scooter */
  public updateWetSpray(
    dt: number,
    inCorridor: boolean,
    isRiding: boolean,
    rainIntensity: number,
    scooter: { x: number; z: number; heading: number; speed: number; crashed: boolean },
  ): void {
    if (!this.wetSpray && (inCorridor || !isRiding || rainIntensity < 0.25)) return;
    if (!this.wetSpray) this.wetSpray = new WetSprayParticles(this.host.root);
    this.wetSpray.update(dt, inCorridor, isRiding, rainIntensity, scooter);
  }

  /** Updates crosswalk ground LED signal bars around the player */
  public updateGroundSignalLeds(
    signal: SignalStateSnapshot,
    elapsed: number,
    rainIntensity: number,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
  ): void {
    if (!this.groundSignalLeds) this.groundSignalLeds = new GroundSignalLeds(this.host.root);
    this.groundSignalLeds.update(
      signal,
      elapsed,
      this.host.sky.currentNightness,
      rainIntensity,
      playerX,
      playerZ,
      inCorridor,
    );
  }

  /** Steps the 119 ambulance (siren audio + model-rider yield bonus) */
  public updateAmbulance(
    dt: number,
    elapsed: number,
    inCorridor: boolean,
    rider: { x: number; z: number; heading: number; speedMps: number; isRiding: boolean },
  ): AmbulanceEvent {
    if (!this.ambulance) this.ambulance = new AmbulanceSystem(this.host.root);
    return this.ambulance.step(dt, elapsed, inCorridor, rider);
  }

  /** Draws the puddles within 160 m of the player (one instanced draw call; re-picked every 30 m or on change) */
  public updatePuddleMeshes(px: number, pz: number): void {
    const key = `${this.host.puddles.version}|${Math.round(px / 30)}|${Math.round(pz / 30)}`;
    if (key === this.puddleDrawKey) return;
    this.puddleDrawKey = key;
    // built the first time it rains (a dry city builds exactly the same scene)
    if (!this.puddleMesh && this.host.puddles.puddles.length === 0) return;
    if (!this.puddleMesh) {
      const geo = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x1f2a37,
        roughness: 0.04,
        metalness: 0.55,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      this.puddleMesh = new THREE.InstancedMesh(geo, mat, PUDDLE_DRAW_MAX);
      this.puddleMesh.name = 'rain_puddles';
      this.puddleMesh.frustumCulled = false;
      this.puddleMesh.receiveShadow = true;
      excludeFromMirrors(this.puddleMesh);
      this.host.root.add(this.puddleMesh);
    }
    const near = this.host.puddles.near(px, pz, 160).slice(0, PUDDLE_DRAW_MAX);
    const m = new THREE.Matrix4();
    near.forEach((p, i) => {
      m.makeScale(p.radius, 1, p.radius * 0.8).setPosition(p.x, 0.055, p.z);
      this.puddleMesh!.setMatrixAt(i, m);
    });
    this.puddleMesh.count = near.length;
    this.puddleMesh.instanceMatrix.needsUpdate = true;
  }
}
