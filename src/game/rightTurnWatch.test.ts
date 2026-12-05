import { describe, expect, it } from 'vitest';
import { RightTurnWatch } from './rightTurnWatch';

describe('RightTurnWatch (우회전 횡단보도 일시정지)', () => {
  it('rewards yielding when rider turns right and stops for a crossing pedestrian ahead', () => {
    const w = new RightTurnWatch();
    // Ride north (heading = 0), then turn right to east (heading = -PI/2)
    for (let k = 0; k <= 10; k++) {
      const h = (-Math.PI / 2) * (k / 10);
      w.step({ dt: 0.15, isRiding: true, crashed: false, x: 0, z: 0, heading: h, speedKmh: 15, pedestrians: [] });
    }
    // Heading is now -PI/2 -> forward is (-1, 0) in Three.js (+X left, -X right)
    const outcome = w.step({
      dt: 0.1,
      isRiding: true,
      crashed: false,
      x: 0,
      z: 0,
      heading: -Math.PI / 2,
      speedKmh: 2,
      pedestrians: [{ x: -6, z: 0.5, fsm: 'crossing' }],
    });
    expect(outcome).toBe('yielded');
  });

  it('flags violation when rider turns right and blows past a crossing pedestrian at >=18 km/h', () => {
    const w = new RightTurnWatch();
    for (let k = 0; k <= 10; k++) {
      const h = (-Math.PI / 2) * (k / 10);
      w.step({ dt: 0.15, isRiding: true, crashed: false, x: 0, z: 0, heading: h, speedKmh: 22, pedestrians: [] });
    }
    const outcome = w.step({
      dt: 0.1,
      isRiding: true,
      crashed: false,
      x: 0,
      z: 0,
      heading: -Math.PI / 2,
      speedKmh: 24,
      pedestrians: [{ x: -4.5, z: 0.3, fsm: 'crossing' }],
    });
    expect(outcome).toBe('violation');
  });

  it('does not trigger on a left turn', () => {
    const w = new RightTurnWatch();
    for (let k = 0; k <= 10; k++) {
      const h = (Math.PI / 2) * (k / 10);
      w.step({ dt: 0.15, isRiding: true, crashed: false, x: 0, z: 0, heading: h, speedKmh: 22, pedestrians: [] });
    }
    const outcome = w.step({
      dt: 0.1,
      isRiding: true,
      crashed: false,
      x: 0,
      z: 0,
      heading: Math.PI / 2,
      speedKmh: 24,
      pedestrians: [{ x: 4.5, z: 0.3, fsm: 'crossing' }],
    });
    expect(outcome).toBeNull();
  });
});
