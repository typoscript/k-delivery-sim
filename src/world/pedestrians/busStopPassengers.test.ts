import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BusStopPassengers } from './busStopPassengers';
import type { BusStopPoint } from '../../types';

const stop = (x: number, z: number): BusStopPoint => ({
  name: '수원시청역',
  x,
  z,
  shelterX: x + 3,
  shelterZ: z,
  facingHeading: -Math.PI / 2,
  edgeIndex: 0,
});

describe('BusStopPassengers', () => {
  it('places waiting commuters at nearby bus stops and hides indoors', () => {
    const parent = new THREE.Group();
    const mgr = new BusStopPassengers(parent, [stop(0, 0), stop(300, 0)]);
    mgr.update(0.1, 5, 0, false, []);
    expect(mgr.activeCount).toBeGreaterThanOrEqual(1);
    expect(mgr.activeCount).toBeLessThanOrEqual(2);
    mgr.update(0.1, 5, 0, true, []);
    expect(mgr.root.visible).toBe(false);
  });

  it('commuters walk to board when a city bus stops at their shelter, then alight after it leaves', () => {
    const parent = new THREE.Group();
    const mgr = new BusStopPassengers(parent, [stop(0, 0)]);
    mgr.update(0.1, 5, 0, false, []);
    const initial = mgr.activeCount;
    expect(initial).toBeGreaterThan(0);
    // Bus stops right at (0, 0) for 3 seconds -> commuters walk to it and board
    for (let i = 0; i < 35; i++) {
      mgr.update(0.1, 5, 0, false, [{ x: 0, z: 0, heading: 0, waitSec: 3 }]);
    }
    expect(mgr.activeCount).toBe(0);
    // Bus departs -> alighting passengers step back onto the sidewalk
    mgr.update(0.1, 5, 0, false, []);
    expect(mgr.activeCount).toBe(initial);
  });
});
