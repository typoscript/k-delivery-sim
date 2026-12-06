import * as THREE from 'three';
import type { DeliveryLocation, WeatherMode } from '../types';
import type { ChunkStreamer } from './openworld/ChunkStreamer';
import type { WaterLineData } from './openworld/OpenWorldTypes';
import type { CityMapInfo } from './CityWorld';
import { SIDEWALK_MIN_OFFSET_M } from '../game/trafficViolations';
import { StreamFlood } from '../game/streamFlood';
import { EMBANKMENT_M } from './openworld/ChunkMeshBuilder';
import { activeRoadProximity } from './roadProximity';
import { WALKWAY_M, isWadingAt as isWadingAtStream } from './streamPaths';
import { StreamWater } from './streamWater';
import { FloodOverlay } from './floodOverlay';
import { StreamStrollers } from './pedestrians/streamStrollers';
import { BenchCustomers } from './benchCustomers';

export interface CityStreamsHost {
  readonly root: THREE.Group;
  readonly mapInfo: CityMapInfo;
  readonly weatherMode: WeatherMode;
  readonly streamer?: ChunkStreamer | null;
  readonly streamWater?: StreamWater;
}

/**
 * Stream ecosystem & flood manager for open-world Suwon streams:
 * cached water lines, distance/walkway/wading queries, rain flood water sheet,
 * walkway strollers, and riverside bench customers.
 */
export class CityStreams {
  /** Streams rise in the rain; above the closing level the walkways are under water (see game/streamFlood) */
  public readonly flood = new StreamFlood();

  private lines: WaterLineData[] = [];
  private linesVersion = -1;
  private floodOverlay: FloodOverlay | null = null;
  private strollers: StreamStrollers | null = null;
  private benchCustomers: BenchCustomers | null = null;
  /** One stable function (the strollers cache stone rows per road grid function) */
  private readonly curbOffsetFn = (x: number, z: number) => activeRoadProximity().curbOffset(x, z);

  constructor(private readonly host: CityStreamsHost) {}

  /** The stream-walkway strollers (null until a stream was near) */
  public get streamStrollers(): StreamStrollers | null {
    return this.strollers;
  }

  private refreshLines(): void {
    const streamer = this.host.streamer;
    if (streamer && streamer.version !== this.linesVersion) {
      this.linesVersion = streamer.version;
      this.lines = streamer.getBuiltChunkData().flatMap((c) => c.waterLines);
    }
  }

  /** Metres from (x, z) to the nearest loaded stream's water edge (Infinity when none is loaded) */
  public distanceToStream(x: number, z: number): number {
    this.refreshLines();
    let best = Infinity;
    for (const wl of this.lines) {
      for (let i = 1; i < wl.pts.length; i++) {
        const [px, pz] = wl.pts[i - 1];
        const [qx, qz] = wl.pts[i];
        const dx = qx - px;
        const dz = qz - pz;
        const l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - px) * dx + (z - pz) * dz) / l2)) : 0;
        best = Math.min(best, Math.hypot(x - (px + dx * t), z - (pz + dz * t)) - wl.width / 2);
      }
    }
    return best;
  }

  /** Keeps the flooded-walkway water sheet in step with the flood (every frame, cheap when nothing changed) */
  public syncFloodOverlay(): void {
    if (!this.host.streamer || !this.host.streamWater) return;
    if (!this.floodOverlay) {
      if (!this.flood.closed) return;
      this.floodOverlay = new FloodOverlay(this.host.root, this.host.streamWater.material);
    }
    this.refreshLines();
    this.floodOverlay.sync(this.flood.closed, this.lines, this.linesVersion, this.curbOffsetFn);
    this.host.mapInfo.streamsFlooded = this.flood.closed;
  }

  /** Steps the stream-walkway strollers around (px, pz); returns how many the scooter newly startled */
  public updateStrollers(
    dt: number,
    px: number,
    pz: number,
    scooter?: { x: number; z: number; speed: number },
  ): number {
    if (!this.host.streamer) return 0;
    this.refreshLines();
    if (!this.strollers) {
      if (this.lines.length === 0) return 0;
      this.strollers = new StreamStrollers(this.host.root);
    }
    this.strollers.setWeather(this.host.weatherMode);
    // flooded walkways: everybody has left them
    return this.strollers.update(dt, px, pz, this.flood.closed ? [] : this.lines, this.curbOffsetFn, scooter);
  }

  /**
   * On a stream walkway at (x, z): beside the water within the walkway and embankment strip, not on a road.
   * Riding there counts as sidewalk riding.
   */
  public isOnWalkway(x: number, z: number): boolean {
    const d = this.distanceToStream(x, z);
    return d >= -0.3 && d <= WALKWAY_M + EMBANKMENT_M && activeRoadProximity().curbOffset(x, z) > SIDEWALK_MIN_OFFSET_M;
  }

  /** Standing in a stream's water at (x, z) - not on a stepping stone, bridge or road (open world only) */
  public isWadingAt(x: number, z: number): boolean {
    if (!this.host.streamer) return false;
    this.refreshLines();
    if (this.lines.length === 0) return false;
    const grid = activeRoadProximity();
    // flooded: the walkways and the stepping stones are under water too
    if (this.flood.closed && grid.curbOffset(x, z) >= 0.3 && this.distanceToStream(x, z) <= WALKWAY_M + 0.2) return true;
    return isWadingAtStream(this.lines, x, z, (px, pz) => grid.curbOffset(px, pz));
  }

  /** Seats / stands / waves the riverside customers of the orders on their way (see benchCustomers.ts) */
  public syncBenchCustomers(
    dt: number,
    px: number,
    pz: number,
    waiting: readonly DeliveryLocation[],
    carryingTo: string | null,
  ): void {
    if (!this.benchCustomers) {
      if (waiting.length === 0) return;
      this.benchCustomers = new BenchCustomers(this.host.root);
    }
    this.benchCustomers.update(dt, px, pz, waiting, carryingTo);
  }
}
