import { describe, expect, it } from 'vitest';
import {
  BUS_LANE_COOLDOWN_SEC,
  BUS_LANE_GRACE_SEC,
  BUS_LANE_ROLL_SEC,
  BusLaneWatch,
  SCHOOL_ZONE_FINE,
  SchoolZoneWatch,
  inBusLane,
  isBusLaneHour,
} from './specialLanes';
import { SPEED_CAMERA_FINE } from '../world/hazards/hazardTypes';

describe('어린이보호구역', () => {
  it('a heads-up on entering, the camera once when passed too fast, twice the usual fine', () => {
    expect(SCHOOL_ZONE_FINE).toBe(SPEED_CAMERA_FINE * 2);
    const w = new SchoolZoneWatch();
    expect(w.step('초등학교@1,1', 80, 45)).toEqual({ kind: 'enter_school' });
    expect(w.step('초등학교@1,1', 40, 45)).toBeNull(); // camera not reached yet
    expect(w.step('초등학교@1,1', 10, 30)).toBeNull(); // slow enough at the camera
    expect(w.step('초등학교@1,1', 10, 42)).toEqual({ kind: 'school_ticket', kmh: 42 });
    expect(w.step('초등학교@1,1', 5, 50)).toBeNull(); // once per zone
    expect(w.step(null, Infinity, 50)).toBeNull();
    expect(w.step('유치원@9,9', 80, 20)).toEqual({ kind: 'enter_school' });
  });
});

describe('버스전용차로', () => {
  it('hours and the outer lane', () => {
    expect(isBusLaneHour(8 * 60)).toBe(true);
    expect(isBusLaneHour(18 * 60 + 30)).toBe(true);
    expect(isBusLaneHour(12 * 60)).toBe(false);
    expect(isBusLaneHour(9 * 60)).toBe(false);
    expect(inBusLane(6.5, 7.25)).toBe(true);
    expect(inBusLane(2, 7.25)).toBe(false);
    expect(inBusLane(-6.5, 7.25)).toBe(false); // the other side
  });

  it('a heads-up, then after the grace a lane camera roll (a patrol: at once), one ticket per cooldown', () => {
    const w = new BusLaneWatch();
    expect(w.step(1, true, true, 30, false, () => 0.99)).toEqual({ kind: 'enter_bus' });
    for (let t = 1; t < BUS_LANE_GRACE_SEC + BUS_LANE_ROLL_SEC * 4; t++) expect(w.step(1, true, true, 30, false, () => 0.99)).toBeNull();
    expect(w.step(1, true, true, 30, true)).toEqual({ kind: 'bus_ticket' });
    for (let t = 0; t < BUS_LANE_COOLDOWN_SEC - 2; t++) expect(w.step(1, true, true, 30, true)).toBeNull();
    // outside the hours / out of the lane: nothing
    const quiet = new BusLaneWatch();
    expect(quiet.step(1, true, false, 30, true)).toBeNull();
    expect(quiet.step(1, false, true, 30, true)).toBeNull();
  });
});
