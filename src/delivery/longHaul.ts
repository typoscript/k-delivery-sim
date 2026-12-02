/**
 * Cross-district long hauls (구역 간 특급): now and then on the whole-city map a 한집배달 popup is a long trip from a
 * shop near the rider to a customer in another district, 2~4.5km away on the roads, with a big on-time bonus and a
 * roomy time limit (SPECIAL_ORDERS.longhaul). Pure logic, unit tested.
 */
import type { DeliveryLocation } from '../types';
import { isReasonableTrip, tripMeters } from './callDistance';

/** Chance that a 한집배달 popup is a long haul (whole-city map, at most one delivery under way) */
export const LONGHAUL_CHANCE = 0.08;
/** Road distance of a long haul */
export const LONGHAUL_MIN_M = 2000;
export const LONGHAUL_MAX_M = 4500;
/** Straight-line band the candidates are drawn from before measuring them on the roads */
const STRAIGHT_MIN_M = 1500;
const STRAIGHT_MAX_M = 3600;
const TRIES = 10;

/**
 * A customer in another district for a long haul from `shop` (district of a point: `districtOf`), or null when
 * none fits (a shop at the edge of the city with no other district in reach).
 */
export function pickLongHaulCustomer(
  residences: readonly DeliveryLocation[],
  shop: DeliveryLocation,
  districtOf: (x: number, z: number) => string,
  rand: () => number = Math.random,
): DeliveryLocation | null {
  const home = districtOf(shop.x, shop.z);
  const pool = residences.filter((r) => {
    if (r.residenceKind === 'riverside') return false;
    const d = Math.hypot(r.x - shop.x, r.z - shop.z);
    return d >= STRAIGHT_MIN_M && d <= STRAIGHT_MAX_M && districtOf(r.x, r.z) !== home;
  });
  for (let i = 0; i < TRIES && pool.length > 0; i++) {
    const c = pool[Math.floor(rand() * pool.length)];
    const m = tripMeters(shop, c);
    if (m >= LONGHAUL_MIN_M && m <= LONGHAUL_MAX_M && isReasonableTrip(shop, c)) return c;
  }
  return null;
}
