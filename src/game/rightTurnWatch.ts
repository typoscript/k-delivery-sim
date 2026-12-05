import { wrapAngle } from '../types';

export interface RightTurnPedestrian {
  x: number;
  z: number;
  fsm: string;
  markedCrossTo?: { x: number; z: number } | null;
}

export type RightTurnOutcome = 'yielded' | 'violation' | null;

export interface RightTurnInput {
  dt: number;
  isRiding: boolean;
  crashed: boolean;
  x: number;
  z: number;
  heading: number;
  speedKmh: number;
  pedestrians: readonly RightTurnPedestrian[];
}

/**
 * Korean right-turn crosswalk pedestrian yield rule (교차로 우회전 일시정지):
 * - In Three.js right-handed coordinates (+Z north, +X left, -X right), turning right decreases heading.
 * - After a right turn (40°..140° over ~2.2s), if a pedestrian is crossing or waiting at a marked crosswalk ahead:
 *   - Slowing/stopping (<= 4.5 km/h within 11m) -> 'yielded' (safe-stop reward)
 *   - Passing through within 6.5m at >= 18 km/h -> 'violation' (right-turn pedestrian protection penalty)
 */
export class RightTurnWatch {
  private readonly history: Array<{ age: number; heading: number }> = [];
  private rightTurnWindow = 0;
  private cooldown = 0;

  public step(i: RightTurnInput): RightTurnOutcome {
    const dt = Math.min(i.dt, 0.1);
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.rightTurnWindow > 0) this.rightTurnWindow = Math.max(0, this.rightTurnWindow - dt);

    if (!i.isRiding || i.crashed) {
      this.history.length = 0;
      this.rightTurnWindow = 0;
      return null;
    }

    // Record heading history over the last 2.4s to spot a right turn
    for (const h of this.history) h.age += dt;
    while (this.history.length > 0 && this.history[0].age > 2.4) this.history.shift();
    if (this.history.length === 0 || this.history[this.history.length - 1].age >= 0.15) {
      this.history.push({ age: 0, heading: i.heading });
    }

    if (this.history.length >= 2) {
      const oldest = this.history[0];
      const delta = wrapAngle(i.heading - oldest.heading);
      // Right turn = negative heading delta (-0.70 .. -2.45 rad ≈ -40° .. -140°)
      if (delta <= -0.7 && delta >= -2.45) {
        this.rightTurnWindow = 4.5;
      }
    }

    if (this.rightTurnWindow <= 0 || this.cooldown > 0) return null;

    const fx = Math.sin(i.heading);
    const fz = Math.cos(i.heading);
    let nearestCrossing = Infinity;
    for (const p of i.pedestrians) {
      const activeCrossing = p.fsm === 'crossing' || Boolean(p.markedCrossTo);
      if (!activeCrossing) continue;
      const dx = p.x - i.x;
      const dz = p.z - i.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < 0.5 || ahead > 11.5) continue;
      const lateral = Math.abs(dx * -fz + dz * fx);
      if (lateral > 4.2) continue;
      const dist = Math.hypot(dx, dz);
      if (dist < nearestCrossing) nearestCrossing = dist;
    }

    if (nearestCrossing === Infinity) return null;

    if (i.speedKmh <= 4.5 && nearestCrossing <= 11.5) {
      this.rightTurnWindow = 0;
      this.cooldown = 12;
      return 'yielded';
    }
    if (i.speedKmh >= 18 && nearestCrossing <= 6.5) {
      this.rightTurnWindow = 0;
      this.cooldown = 12;
      return 'violation';
    }
    return null;
  }
}
