/**
 * Physical sidewalk-to-road curb elevation (인도-도로 턱) for 1st-person walking and scooter riding:
 * - On asphalt road (curbOffset <= -0.05m): elevation 0
 * - On raised Korean sidewalk apron (0.22m .. 3.0m outside road edge): elevation +0.14m
 * - Crossing the curb on a scooter produces a tactile suspension jolt, thud sound, and climb resistance.
 */
export const SIDEWALK_STEP_M = 0.14;

/** Smooth visual/physical ground elevation (m) from signed curbOffset (<0 road, >0 sidewalk) */
export function curbElevationAt(curbOffset: number): number {
  if (!Number.isFinite(curbOffset) || curbOffset <= -0.05) return 0;
  if (curbOffset < 0.25) {
    // Smooth 30cm climb across the granite curbstone
    const t = (curbOffset + 0.05) / 0.3;
    return SIDEWALK_STEP_M * t * t * (3 - 2 * t);
  }
  if (curbOffset <= 3.05) return SIDEWALK_STEP_M;
  if (curbOffset < 3.65) {
    // Gentle bevel down at outer edge of the sidewalk apron
    const t = 1 - (curbOffset - 3.05) / 0.6;
    return SIDEWALK_STEP_M * t * t * (3 - 2 * t);
  }
  return 0;
}

export interface CurbStepResult {
  /** Smoothed player eye lift (m) for 1st-person walking */
  eyeLiftY: number;
  /** Smoothed scooter root Y lift (m) */
  scooterLiftY: number;
  /** Non-zero jolt intensity (0..1) when a riding scooter hops up or drops off a curb */
  curbHopJolt: number;
  /** True when the scooter climbed UP onto the sidewalk at speed (applies climb drag) */
  climbedUp: boolean;
  /** True when the scooter slammed into a curb hard (>= 24 km/h) */
  hardCurbHit: boolean;
}

export class CurbStepTracker {
  private eyeY = 0;
  private scooterY = 0;
  private wasOnSidewalk: boolean | null = null;
  private hopCooldown = 0;

  public step(
    dt: number,
    inCorridor: boolean,
    isRiding: boolean,
    playerCurbOffset: number,
    scooterCurbOffset: number,
    scooterSpeedMps: number,
  ): CurbStepResult {
    const clampedDt = Math.min(dt, 0.05);
    if (this.hopCooldown > 0) this.hopCooldown = Math.max(0, this.hopCooldown - clampedDt);

    if (inCorridor) {
      this.eyeY = 0;
      this.wasOnSidewalk = null;
      return { eyeLiftY: 0, scooterLiftY: this.scooterY, curbHopJolt: 0, climbedUp: false, hardCurbHit: false };
    }

    const targetScooterY = curbElevationAt(scooterCurbOffset);
    const targetEyeY = isRiding ? 0 : curbElevationAt(playerCurbOffset);
    const blend = Math.min(1, clampedDt * 16);
    this.scooterY += (targetScooterY - this.scooterY) * blend;
    this.eyeY += (targetEyeY - this.eyeY) * blend;

    let curbHopJolt = 0;
    let climbedUp = false;
    let hardCurbHit = false;

    const nowOnSidewalk = scooterCurbOffset >= 0.15 && scooterCurbOffset <= 3.4;
    const nowOnRoad = scooterCurbOffset <= -0.1;

    if (isRiding) {
      if (this.wasOnSidewalk !== null && this.hopCooldown <= 0) {
        const kmh = Math.abs(scooterSpeedMps) * 3.6;
        if (!this.wasOnSidewalk && nowOnSidewalk && kmh >= 5) {
          // Hopped UP the 15cm granite curb onto the sidewalk!
          curbHopJolt = Math.min(0.85, 0.28 + kmh / 40);
          climbedUp = true;
          hardCurbHit = kmh >= 24;
          this.hopCooldown = 0.85;
        } else if (this.wasOnSidewalk && nowOnRoad && kmh >= 5) {
          // Dropped OFF the curb back onto the asphalt road
          curbHopJolt = Math.min(0.6, 0.2 + kmh / 55);
          this.hopCooldown = 0.85;
        }
      }
      if (nowOnSidewalk) this.wasOnSidewalk = true;
      else if (nowOnRoad) this.wasOnSidewalk = false;
    } else {
      this.wasOnSidewalk = nowOnSidewalk ? true : nowOnRoad ? false : this.wasOnSidewalk;
    }

    return {
      eyeLiftY: this.eyeY,
      scooterLiftY: this.scooterY,
      curbHopJolt,
      climbedUp,
      hardCurbHit,
    };
  }
}
