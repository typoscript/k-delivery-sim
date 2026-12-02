/**
 * Children's protection zones (어린이보호구역) and bus-only lanes (버스전용차로). Near a school, kindergarten or daycare
 * (the roads painted 어린이보호구역) the limit is 30 km/h and the zone's camera fines twice the usual; the outer lane of
 * the widest two-way roads is for buses during the commuting hours, enforced by lane cameras and patrol cars.
 * Pure logic, unit tested.
 */
import { SPEED_CAMERA_FINE } from '../world/hazards/hazardTypes';

export const SCHOOL_ZONE_LIMIT_KMH = 30;
/** Fined above the limit plus this */
export const SCHOOL_ZONE_GRACE_KMH = 5;
/** A school zone's camera stands on the road nearest the school: passed within this many metres it measures */
export const SCHOOL_CAMERA_REACH_M = 15;
/** 어린이보호구역 과속: twice the usual camera fine */
export const SCHOOL_ZONE_FINE = SPEED_CAMERA_FINE * 2;

/** Bus-only lane hours (minutes of the day): 07:00~09:00 and 17:00~20:00 */
export const BUS_LANE_HOURS: ReadonlyArray<readonly [number, number]> = [
  [7 * 60, 9 * 60],
  [17 * 60, 20 * 60],
];
/** Width of the bus lane at each edge of the road (the blue line one lane in) */
export const BUS_LANE_WIDTH_M = 3.3;
/** Riding in the bus lane this long (s) at riding speed counts */
export const BUS_LANE_GRACE_SEC = 3;
export const BUS_LANE_MIN_KMH = 10;
/** A lane camera checks every this many seconds while the rider stays in the lane ... */
export const BUS_LANE_ROLL_SEC = 5;
/** ... and catches with this chance (a patrol car close by always does) */
export const BUS_LANE_CAMERA_CHANCE = 0.25;
export const BUS_LANE_FINE = 40000;
/** At most one bus-lane ticket per this many seconds */
export const BUS_LANE_COOLDOWN_SEC = 120;

export function isBusLaneHour(minute: number): boolean {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  return BUS_LANE_HOURS.some(([a, b]) => m >= a && m < b);
}

/**
 * In the bus lane of a road: `rightOfCentre` is the rider's distance to the right of the road's centre line (their
 * own direction), `halfWidth` half the road width; the lane is the outer BUS_LANE_WIDTH_M on the rider's side
 */
export function inBusLane(rightOfCentre: number, halfWidth: number): boolean {
  return rightOfCentre >= halfWidth - BUS_LANE_WIDTH_M && rightOfCentre <= halfWidth + 0.5;
}

export type LaneEvent = { kind: 'enter_school' } | { kind: 'school_ticket'; kmh: number } | { kind: 'enter_bus' } | { kind: 'bus_ticket' } | null;

/** One school zone visit: a heads-up on entering, the camera once when passing it too fast */
export class SchoolZoneWatch {
  private zoneId: string | null = null;
  private fined = new Set<string>();

  step(zoneId: string | null, distToCamera: number, speedKmh: number): LaneEvent {
    if (zoneId !== this.zoneId) {
      this.zoneId = zoneId;
      if (zoneId) return { kind: 'enter_school' };
    }
    if (!zoneId || this.fined.has(zoneId)) return null;
    if (distToCamera <= SCHOOL_CAMERA_REACH_M && speedKmh > SCHOOL_ZONE_LIMIT_KMH + SCHOOL_ZONE_GRACE_KMH) {
      this.fined.add(zoneId);
      return { kind: 'school_ticket', kmh: Math.round(speedKmh) };
    }
    return null;
  }

  /** Leaving the zone lets its camera measure again next time */
  get current(): string | null {
    return this.zoneId;
  }

  forgetFines(): void {
    this.fined.clear();
  }
}

export class BusLaneWatch {
  private inFor = 0;
  private sinceRoll = 0;
  private cooldown = 0;
  private told = false;

  step(dt: number, inLane: boolean, hours: boolean, speedKmh: number, patrolNear: boolean, rand: () => number = Math.random): LaneEvent {
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!inLane || !hours || speedKmh < BUS_LANE_MIN_KMH) {
      this.inFor = 0;
      this.sinceRoll = 0;
      if (!inLane) this.told = false;
      return null;
    }
    this.inFor += dt;
    if (!this.told) {
      this.told = true;
      return { kind: 'enter_bus' };
    }
    if (this.inFor < BUS_LANE_GRACE_SEC || this.cooldown > 0) return null;
    this.sinceRoll += dt;
    if (!patrolNear && this.sinceRoll < BUS_LANE_ROLL_SEC) return null;
    this.sinceRoll = 0;
    if (patrolNear || rand() < BUS_LANE_CAMERA_CHANCE) {
      this.cooldown = BUS_LANE_COOLDOWN_SEC;
      return { kind: 'bus_ticket' };
    }
    return null;
  }
}
