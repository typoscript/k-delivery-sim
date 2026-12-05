/**
 * Outdoor street & riding audio realism tracker (pure state machine, unit tested):
 *  - Bridge expansion-joint double clunk ("덜컹-덜컹!") on entering or leaving a bridge at riding speed
 *  - Heavy vehicle (Suwon city bus / 1-ton Porter truck) Doppler pass-by whoosh when sweeping close past
 *  - Korean crosswalk pedestrian acoustic signal (시각장애인 음향신호기 bird/cricket chirp) near green signal junctions
 */

export interface StreetAudioEvents {
  bridgeJointSpeed: number | null;
  heavyPassIntensity: number | null;
  crosswalkChirp: { variant: 'bird' | 'cricket'; vol: number } | null;
}

export interface HeavyVehicleSample {
  id: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
}

export interface StreetAudioInput {
  dt: number;
  inCorridor: boolean;
  isRiding: boolean;
  x: number;
  z: number;
  heading: number;
  speedMps: number;
  onBridge: boolean;
  heavyVehicles: readonly HeavyVehicleSample[];
  /** Distance to nearest signalized intersection (m, Infinity if none close) */
  nearestSignalDist: number;
  /** True while NS or EW walk phase is green */
  signalGreenAxis: 'ns' | 'ew' | null;
}

const BRIDGE_JOINT_MIN_SPEED = 4.0;
const HEAVY_PASS_DIST_M = 6.2;
const HEAVY_PASS_MIN_REL_SPEED = 5.0;
const HEAVY_PASS_COOLDOWN_SEC = 4.0;
const CROSSWALK_CHIRP_RADIUS_M = 24;
const CROSSWALK_CHIRP_INTERVAL_SEC = 2.5;

export class StreetAudioTracker {
  private wasOnBridge = false;
  private bridgeCooldown = 0;
  private chirpTimer = 0.8;
  private readonly heavyCooldowns = new Map<number, number>();

  public step(input: StreetAudioInput): StreetAudioEvents {
    const out: StreetAudioEvents = { bridgeJointSpeed: null, heavyPassIntensity: null, crosswalkChirp: null };
    const dt = Math.max(0, input.dt);

    if (this.bridgeCooldown > 0) this.bridgeCooldown = Math.max(0, this.bridgeCooldown - dt);
    for (const [id, cd] of this.heavyCooldowns) {
      const next = cd - dt;
      if (next <= 0) this.heavyCooldowns.delete(id);
      else this.heavyCooldowns.set(id, next);
    }

    if (input.inCorridor) {
      this.wasOnBridge = false;
      return out;
    }

    // 1. Bridge steel expansion-joint clunk on entering or leaving a bridge at riding speed
    const absSpd = Math.abs(input.speedMps);
    if (input.isRiding && input.onBridge !== this.wasOnBridge && absSpd >= BRIDGE_JOINT_MIN_SPEED && this.bridgeCooldown <= 0) {
      out.bridgeJointSpeed = absSpd;
      this.bridgeCooldown = 0.6;
    }
    this.wasOnBridge = input.isRiding && input.onBridge;

    // 2. Heavy vehicle (bus / Porter truck) Doppler pass-by whoosh
    const pvx = input.isRiding ? Math.sin(input.heading) * input.speedMps : 0;
    const pvz = input.isRiding ? Math.cos(input.heading) * input.speedMps : 0;
    let bestIntensity = 0;
    let bestId = -1;
    for (const hv of input.heavyVehicles) {
      if (this.heavyCooldowns.has(hv.id)) continue;
      const dist = Math.hypot(hv.x - input.x, hv.z - input.z);
      if (dist > HEAVY_PASS_DIST_M) continue;
      const hvx = Math.sin(hv.heading) * hv.speed;
      const hvz = Math.cos(hv.heading) * hv.speed;
      const relSpd = Math.hypot(hvx - pvx, hvz - pvz);
      if (relSpd < HEAVY_PASS_MIN_REL_SPEED) continue;
      const intensity = Math.min(1, (1 - dist / HEAVY_PASS_DIST_M) * 0.6 + Math.min(1, relSpd / 18) * 0.5);
      if (intensity > bestIntensity) {
        bestIntensity = intensity;
        bestId = hv.id;
      }
    }
    if (bestId >= 0) {
      this.heavyCooldowns.set(bestId, HEAVY_PASS_COOLDOWN_SEC);
      out.heavyPassIntensity = bestIntensity;
    }

    // 3. Korean crosswalk acoustic signal near green signalized intersections (audible while walking or stopped/slow)
    this.chirpTimer -= dt;
    if (
      this.chirpTimer <= 0 &&
      input.signalGreenAxis !== null &&
      input.nearestSignalDist <= CROSSWALK_CHIRP_RADIUS_M &&
      (!input.isRiding || absSpd < 7.5)
    ) {
      const vol = Math.max(0.2, 1 - input.nearestSignalDist / CROSSWALK_CHIRP_RADIUS_M);
      out.crosswalkChirp = { variant: input.signalGreenAxis === 'ns' ? 'bird' : 'cricket', vol };
      this.chirpTimer = CROSSWALK_CHIRP_INTERVAL_SEC;
    }

    return out;
  }
}
