import { describe, expect, it } from 'vitest';
import { CurbStepTracker, SIDEWALK_STEP_M, curbElevationAt } from './curbElevation';

describe('CurbStepTracker & curbElevationAt (인도-도로 턱 물리/시점)', () => {
  it('returns 0 on asphalt road and +0.14m on the raised sidewalk deck', () => {
    expect(curbElevationAt(-2)).toBe(0);
    expect(curbElevationAt(1.2)).toBeCloseTo(SIDEWALK_STEP_M, 4);
    expect(curbElevationAt(0.1)).toBeGreaterThan(0);
    expect(curbElevationAt(0.1)).toBeLessThan(SIDEWALK_STEP_M);
    expect(curbElevationAt(6)).toBe(0);
  });

  it('smoothly lifts on-foot eyes on sidewalk and triggers a jolt + hard-hit when riding up a curb at speed', () => {
    const tracker = new CurbStepTracker();
    // Walking on sidewalk lifts eye height toward SIDEWALK_STEP_M
    let eye = 0;
    for (let i = 0; i < 20; i++) {
      eye = tracker.step(0.05, false, false, 1.0, -1.0, 0).eyeLiftY;
    }
    expect(eye).toBeGreaterThan(0.12);

    // Start riding on road
    tracker.step(0.05, false, true, -1.0, -1.0, 8.0); // ~28.8 km/h
    // Ride up onto the sidewalk across the curb
    const hop = tracker.step(0.05, false, true, 0.5, 0.5, 8.0);
    expect(hop.climbedUp).toBe(true);
    expect(hop.hardCurbHit).toBe(true);
    expect(hop.curbHopJolt).toBeGreaterThan(0.5);
  });
});
