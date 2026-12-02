import { afterEach, describe, expect, it } from 'vitest';
import { LONGHAUL_MAX_M, LONGHAUL_MIN_M, pickLongHaulCustomer } from './longHaul';
import { setRouteEstimator, tripMeters } from './callDistance';
import { buildDeliveryOrder } from './orderFactory';
import { SPECIAL_ORDERS } from './deliveryTypes';
import { computeSettlementPay } from './settlementPay';
import { specialOrderTag } from '../ui/phone/orderTags';
import type { DeliveryLocation } from '../types';

afterEach(() => setRouteEstimator(null));

const loc = (id: string, x: number, z: number, kind?: DeliveryLocation['residenceKind']): DeliveryLocation => ({
  id,
  name: id,
  x,
  z,
  type: kind ? 'residential' : 'shop',
  emoji: kind ? '🏠' : '🍗',
  ...(kind ? { residenceKind: kind } : { menus: ['후라이드 치킨'] }),
});

describe('cross-district long hauls', () => {
  // two "districts": west of x = 1000 and east of it
  const districtOf = (x: number) => (x < 1000 ? 'west' : 'east');
  const shop = loc('shop', 0, 0);

  it('picks a customer in another district 2~4.5km away on the roads, else none', () => {
    setRouteEstimator((ax, az, bx, bz) => Math.hypot(bx - ax, bz - az) * 1.2);
    const res = [loc('same', 800, 0, 'apartment'), loc('near-east', 1200, 0, 'apartment'), loc('far-east', 2500, 0, 'apartment')];
    let r = 0.1;
    const c = pickLongHaulCustomer(res, shop, districtOf, () => (r = (r + 0.37) % 1));
    expect(c?.id).toBe('far-east');
    const m = tripMeters(shop, c!);
    expect(m).toBeGreaterThanOrEqual(LONGHAUL_MIN_M);
    expect(m).toBeLessThanOrEqual(LONGHAUL_MAX_M);
    expect(pickLongHaulCustomer([loc('same', 800, 0, 'apartment')], shop, districtOf)).toBeNull();
  });

  it('a long haul has a roomy limit and pays its bonus only on time', () => {
    setRouteEstimator((ax, az, bx, bz) => Math.hypot(bx - ax, bz - az) * 1.2);
    const customer = loc('far-east', 2500, 0, 'apartment');
    const o = buildDeliveryOrder({
      id: 'L',
      orderNumber: 'S-01',
      type: 'SINGLE',
      shop,
      customer,
      special: 'longhaul',
      surcharges: { rainBonus: 0, nightBonus: 0, peakBonus: 0 },
      rider: { x: 0, z: 300 },
    });
    expect(o.specialBonus).toBe(SPECIAL_ORDERS.longhaul.bonus);
    expect(o.timeLimitSec).toBeGreaterThan(SPECIAL_ORDERS.longhaul.timeLimitSec);
    expect(specialOrderTag(o)).toContain(`(${o.timeLimitSec}초 내)`);
    const mission = { order: o, foodIntegrity: 100, foodTemp: 100, remainingTimeSec: 30 } as never;
    expect(computeSettlementPay(mission, 0).specialBonus).toBe(SPECIAL_ORDERS.longhaul.bonus);
    const late = { order: o, foodIntegrity: 100, foodTemp: 100, remainingTimeSec: 0 } as never;
    expect(computeSettlementPay(late, 0).specialBonus).toBe(0);
  });
});
