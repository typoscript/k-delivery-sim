/**
 * How far a call really is on the city-sized map, and what that means for its fee and time limit. Distances are
 * road distances when the game has set a route estimator (the navigator's A*: one-way streets and rivers make
 * some trips much longer than the straight line); without one (tests, tools) the manhattan distance as before.
 * Pure logic, unit tested.
 */
import { ALTTLE_TIME_LIMIT_SEC, SINGLE_TIME_LIMIT_SEC } from './deliveryTypes';

type Point = { x: number; z: number };
type RouteEstimator = (ax: number, az: number, bx: number, bz: number) => number;

let estimator: RouteEstimator | null = null;
/** Recent road distances (shop / customer pairs repeat a lot while the board refills): key -> metres */
const cache = new Map<string, number>();
const CACHE_MAX = 4000;

/** The game sets the navigator's road distance here (null: back to manhattan) */
export function setRouteEstimator(fn: RouteEstimator | null): void {
  estimator = fn;
  cache.clear();
}

/** Forgets cached road distances (construction zones / ice moved the routes) */
export function clearTripCache(): void {
  cache.clear();
}

/** Road metres from a to b (manhattan without a route estimator), rounded */
export function tripMeters(a: Point, b: Point): number {
  if (!estimator) return Math.round(Math.abs(a.x - b.x) + Math.abs(a.z - b.z));
  const key = `${Math.round(a.x)},${Math.round(a.z)},${Math.round(b.x)},${Math.round(b.z)}`;
  let d = cache.get(key);
  if (d === undefined) {
    d = Math.round(estimator(a.x, a.z, b.x, b.z));
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, d);
  }
  return d;
}

/** A trip whose road route is longer than this many times the straight line (plus a little) is not offered */
export const MAX_DETOUR_RATIO = 2.5;
export const DETOUR_SLACK_M = 600;

/** Is the road trip a sensible call (no 3km loop around a one-way carriageway for a 300m hop)? Always true without an estimator */
export function isReasonableTrip(a: Point, b: Point): boolean {
  if (!estimator) return true;
  const straight = Math.hypot(a.x - b.x, a.z - b.z);
  return tripMeters(a, b) <= Math.max(straight * MAX_DETOUR_RATIO, straight + DETOUR_SLACK_M);
}

/** Average speed the time limit assumes over the whole trip (m/s, ~23 km/h with junctions and signals) */
export const TRIP_SPEED_MPS = 6.5;
/** Pickup counter, parking and the door: seconds on top of the riding */
export const HANDLING_SEC = 60;
/** No call gets more than this */
export const MAX_TIME_LIMIT_SEC = 900;

/** Seconds the trip itself needs: handling plus the ride to the shop and on to the customer (a bundle: half again) */
export function tripNeedSec(type: 'SINGLE' | 'ALTTLE_BUNDLE', pickupMeters: number, deliveryMeters: number): number {
  const need = HANDLING_SEC + (pickupMeters + deliveryMeters) / TRIP_SPEED_MPS;
  return type === 'SINGLE' ? need : need * 1.5;
}

const roundUp10 = (sec: number) => Math.ceil(sec / 10) * 10;

/**
 * Time limit of a call: the usual 300s (한집) / 500s (알뜰) when the trip is short, more when the ride to the shop
 * plus the delivery needs it (rounded up to 10s, at most MAX_TIME_LIMIT_SEC).
 */
export function timeLimitFor(type: 'SINGLE' | 'ALTTLE_BUNDLE', pickupMeters: number, deliveryMeters: number): number {
  const base = type === 'SINGLE' ? SINGLE_TIME_LIMIT_SEC : ALTTLE_TIME_LIMIT_SEC;
  return Math.min(MAX_TIME_LIMIT_SEC, Math.max(base, roundUp10(tripNeedSec(type, pickupMeters, deliveryMeters))));
}

/**
 * Special orders keep their character on any trip: urgent ones get 70% of what the trip needs (never less than their
 * usual 150s), group orders and cross-district long hauls 130% (never less than 420s / 600s)
 */
export function specialTimeLimit(kind: 'urgent' | 'group' | 'longhaul', specLimit: number, needSec: number): number {
  return Math.min(MAX_TIME_LIMIT_SEC, Math.max(specLimit, roundUp10(needSec * (kind === 'urgent' ? 0.7 : 1.3))));
}

/** 한집배달 distance surcharge stops growing past this many metres (no ₩30,000 surcharge for an odd long call) */
export const DISTANCE_BONUS_CAP_M = 2000;
