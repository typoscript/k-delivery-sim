/**
 * Parking enforcement (주정차 단속): a scooter left standing where it may not stay gets a ticket after a grace time.
 * Parking lots and service station pads are always fine; beside the call's own shop / customer a rider may stop for
 * a delivery (a long grace); on a sidewalk or in a lane it is a ticket after a couple of minutes. After the grace an
 * enforcement check rolls every ENFORCE_ROLL_SEC: a patrol car close by always writes it, else 단속반 now and then.
 * One ticket per stop (moving the scooter starts over). Pure logic, unit tested.
 */

export type ParkSpot = 'lot' | 'station' | 'delivery' | 'road' | 'sidewalk' | 'other';

/** Seconds a scooter may stand in each kind of spot before a ticket can come (Infinity: never) */
export const PARK_GRACE_SEC: Record<ParkSpot, number> = {
  lot: Infinity,
  station: Infinity,
  delivery: 360,
  other: 300,
  sidewalk: 180,
  road: 120,
};
/** After the grace an enforcement check every this many seconds ... */
export const ENFORCE_ROLL_SEC = 20;
/** ... writing a ticket with this chance without a patrol car around */
export const ENFORCE_CHANCE = 0.18;
/** Extra parking grace seconds when the rider leaves the scooter's hazard lights (비상등) ON */
export const HAZARD_GRACE_BONUS_SEC = 60;
/** Warned this many seconds before the grace ends */
export const PARK_WARN_BEFORE_SEC = 30;
/** 이륜차 주정차 위반 과태료 */
export const PARKING_FINE = 30000;

/** Where a parked scooter stands, from what is around it */
export function classifyParkSpot(p: {
  inLot: boolean;
  onStationPad: boolean;
  /** Within reach of an active call's shop / customer */
  atDeliveryStop: boolean;
  /** Metres beyond the road edge (negative: on the road) */
  curbOffset: number;
}): ParkSpot {
  if (p.inLot) return 'lot';
  if (p.onStationPad) return 'station';
  if (p.atDeliveryStop) return 'delivery';
  if (p.curbOffset < 0) return 'road';
  if (p.curbOffset <= 6) return 'sidewalk';
  return 'other';
}

export type ParkingEvent = { kind: 'warn'; spot: ParkSpot; secondsLeft: number } | { kind: 'ticket'; spot: ParkSpot } | null;

export class ParkingWatch {
  private parkedFor = 0;
  private sinceRoll = 0;
  private warned = false;
  private ticketed = false;
  private spot: ParkSpot | null = null;

  /** The scooter is ridden / moved: the next stop starts over */
  moved(): void {
    this.parkedFor = 0;
    this.sinceRoll = 0;
    this.warned = false;
    this.ticketed = false;
    this.spot = null;
  }

  /** The kind of spot of the current stop (set when the rider gets off) */
  get currentSpot(): ParkSpot | null {
    return this.spot;
  }

  step(
    dt: number,
    spot: ParkSpot,
    patrolNear: boolean,
    rand: () => number = Math.random,
    hazardOn = false,
  ): ParkingEvent {
    this.spot = spot;
    if (this.ticketed) return null;
    this.parkedFor += dt;
    const baseGrace = PARK_GRACE_SEC[spot];
    if (!Number.isFinite(baseGrace)) return null;
    const grace = baseGrace + (hazardOn ? HAZARD_GRACE_BONUS_SEC : 0);
    if (!this.warned && this.parkedFor >= grace - PARK_WARN_BEFORE_SEC) {
      this.warned = true;
      return { kind: 'warn', spot, secondsLeft: Math.max(0, Math.round(grace - this.parkedFor)) };
    }
    if (this.parkedFor < grace) return null;
    this.sinceRoll += dt;
    if (this.sinceRoll < ENFORCE_ROLL_SEC && !patrolNear) return null;
    this.sinceRoll = 0;
    if (patrolNear || rand() < ENFORCE_CHANCE) {
      this.ticketed = true;
      return { kind: 'ticket', spot };
    }
    return null;
  }
}
