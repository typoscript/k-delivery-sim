import { describe, expect, it } from 'vitest';
import { CUP_NOODLE_SPILL_MUL, ICE_CREAM_MELT_MUL, classifyMenuFood } from './deliveryTypes';
import { applySpeedBumpToCargo, stepFoodCondition } from './cargoCare';
import { getUpgradeEffects } from './riderCatalog';
import { LATE_NIGHT_STORE_WEIGHT, shopWeight } from './areaCharacter';
import { buildDeliveryOrder } from './orderFactory';
import type { DeliveryLocation } from '../types';

const fx = getUpgradeEffects([]);
const store: DeliveryLocation = { id: 's', name: 'GS25 영통역점', x: 0, z: 0, type: 'shop', emoji: '🏪', menus: [] };
const home: DeliveryLocation = { id: 'h', name: '원룸', x: 300, z: 0, type: 'residential', emoji: '🏠' };
const order = (menu: string) =>
  buildDeliveryOrder({
    id: 'o',
    orderNumber: 'A-01',
    type: 'SINGLE',
    shop: { ...store, menus: [menu] },
    customer: home,
    surcharges: { rainBonus: 0, nightBonus: 0, peakBonus: 0 },
  });
const mission = (menu: string) =>
  ({ order: order(menu), pickedUp: true, phase: 'cargo_loaded', foodTemp: 100, foodIntegrity: 100, spillDamageAccum: 0 }) as never;

describe('🏪 편의점 calls', () => {
  it('ice cream melts fast, cup noodles spill easily, others as before', () => {
    expect(classifyMenuFood('아이스크림 3개 + 과자', 'gen')).toMatchObject({ tempType: 'cold', tempDecayMul: ICE_CREAM_MELT_MUL });
    expect(classifyMenuFood('컵라면 2개 + 삼각김밥', 'gen')).toMatchObject({ tempType: 'hot', isSpillSensitive: true, spillDamageMul: CUP_NOODLE_SPILL_MUL });
    expect(classifyMenuFood('아이스 아메리카노 2잔', 'gen').tempDecayMul).toBeUndefined();
    expect(order('편의점 도시락 + 음료').tempDecayMul).toBeUndefined();
  });

  it('in the top box ice cream loses its cold ICE_CREAM_MELT_MUL times as fast as a smoothie', () => {
    const ice = mission('아이스크림 3개 + 과자');
    const smoothie = mission('딸기 스무디 2잔');
    const still = { leanAngle: 0, lastLongAccel: 0, speed: 0, crashed: false } as never;
    stepFoodCondition([ice, smoothie], still, true, fx, 10);
    const lostIce = 100 - (ice as { foodTemp: number }).foodTemp;
    const lostSmoothie = 100 - (smoothie as { foodTemp: number }).foodTemp;
    expect(lostIce / lostSmoothie).toBeCloseTo(ICE_CREAM_MELT_MUL, 5);
  });

  it('cup noodles take more damage over a speed bump than a soup', () => {
    const cup = mission('컵라면 2개 + 삼각김밥');
    const soup = mission('진한 돼지국밥 특');
    applySpeedBumpToCargo([cup], 40, fx);
    applySpeedBumpToCargo([soup], 40, fx);
    expect(100 - (cup as { foodIntegrity: number }).foodIntegrity).toBeGreaterThan(100 - (soup as { foodIntegrity: number }).foodIntegrity);
  });

  it('after midnight convenience stores get the calls, in every area', () => {
    for (const area of ['campus', 'office', 'newtown', 'oldtown'] as const) {
      expect(shopWeight(area, 60, { emoji: '🏪' })).toBe(LATE_NIGHT_STORE_WEIGHT);
      expect(shopWeight(area, 14 * 60, { emoji: '🏪' })).toBe(1);
    }
  });
});
