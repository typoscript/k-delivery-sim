import { afterEach, describe, expect, it } from 'vitest';
import {
  DISTANCE_BONUS_CAP_M,
  MAX_TIME_LIMIT_SEC,
  isReasonableTrip,
  setRouteEstimator,
  specialTimeLimit,
  timeLimitFor,
  tripMeters,
  tripNeedSec,
} from './callDistance';
import { pickLocalCustomer } from './localPairing';
import { alttleDistanceBonus, singleDistanceBonus } from './orderFactory';
import { ALTTLE_TIME_LIMIT_SEC, SINGLE_TIME_LIMIT_SEC, SPECIAL_ORDERS } from './deliveryTypes';
import type { DeliveryLocation } from '../types';

afterEach(() => setRouteEstimator(null));

describe('call distance', () => {
  it('manhattan without the navigator, the road distance with it (cached)', () => {
    expect(tripMeters({ x: 0, z: 0 }, { x: 300, z: -400 })).toBe(700);
    let calls = 0;
    setRouteEstimator((ax, az, bx, bz) => (calls++, Math.hypot(bx - ax, bz - az) * 1.3));
    expect(tripMeters({ x: 0, z: 0 }, { x: 300, z: -400 })).toBe(650);
    expect(tripMeters({ x: 0, z: 0 }, { x: 300, z: -400 })).toBe(650);
    expect(calls).toBe(1);
  });

  it('a trip far longer on the roads than in a straight line is not reasonable', () => {
    expect(isReasonableTrip({ x: 0, z: 0 }, { x: 300, z: 0 })).toBe(true); // no navigator: always
    setRouteEstimator((ax, az, bx, bz) => (bx > 250 ? 3000 : Math.hypot(bx - ax, bz - az)));
    expect(isReasonableTrip({ x: 0, z: 0 }, { x: 200, z: 0 })).toBe(true);
    expect(isReasonableTrip({ x: 0, z: 0 }, { x: 300, z: 0 })).toBe(false);
  });

  it('time limits keep the usual 300s / 500s on short trips and grow with long ones', () => {
    expect(timeLimitFor('SINGLE', 300, 500)).toBe(SINGLE_TIME_LIMIT_SEC);
    expect(timeLimitFor('ALTTLE_BUNDLE', 300, 500)).toBe(ALTTLE_TIME_LIMIT_SEC);
    expect(timeLimitFor('SINGLE', 1500, 2000)).toBe(600); // 60 + 3500 / 6.5 = 598.5 -> 600
    expect(timeLimitFor('SINGLE', 20000, 20000)).toBe(MAX_TIME_LIMIT_SEC);
    // urgent stays tight, group stays roomy; both never below their usual limit
    expect(specialTimeLimit('urgent', SPECIAL_ORDERS.urgent.timeLimitSec, tripNeedSec('SINGLE', 200, 400))).toBe(150);
    expect(specialTimeLimit('urgent', 150, tripNeedSec('SINGLE', 1500, 2000))).toBe(420);
    expect(specialTimeLimit('group', SPECIAL_ORDERS.group.timeLimitSec, tripNeedSec('SINGLE', 200, 400))).toBe(420);
  });

  it('the distance surcharge stops at the cap', () => {
    expect(singleDistanceBonus(1000)).toBe(12000);
    expect(singleDistanceBonus(DISTANCE_BONUS_CAP_M)).toBe(24000);
    expect(singleDistanceBonus(9000)).toBe(24000);
  });

  it('알뜰배달: nothing for the first 1km, ₩4/m after, at most ₩6,000', () => {
    expect(alttleDistanceBonus(800)).toBe(0);
    expect(alttleDistanceBonus(1000)).toBe(0);
    expect(alttleDistanceBonus(1600)).toBe(2400);
    expect(alttleDistanceBonus(5000)).toBe(6000);
  });

  it('customers behind an absurd detour are re-rolled', () => {
    const shop = { x: 0, z: 0 };
    const mk = (id: string, x: number): DeliveryLocation => ({ id, name: id, x, z: 0, type: 'residential', emoji: '🏠' });
    const res = [mk('near', 400), mk('loop', 500), mk('ok', 600)];
    setRouteEstimator((ax, _az, bx) => (bx === 500 ? 4000 : Math.abs(bx - ax)));
    const seen = new Set<string>();
    let r = 0;
    const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 200; i++) seen.add(pickLocalCustomer(res, shop, rand).id);
    expect(seen.has('loop')).toBe(false);
    expect(seen.size).toBe(2);
  });
});
