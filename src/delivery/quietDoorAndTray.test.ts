import { describe, expect, it } from 'vitest';
import { computeSettlementPay } from './settlementPay';
import { QUIET_DELIVERY_TIP, getInstructionMeta } from './deliveryTypes';
import { generateCustomerReview } from './customerReviews';
import { settlementLines } from '../ui/receiptLines';
import { DeliveryManager } from './DeliveryManager';
import type { ActiveMission } from './deliveryTypes';

describe('QUIET_DOOR instruction & pickup tray cooling (#4)', () => {
  it('pays +₩500 quiet care tip, shows receipt line, and generates baby-care 5-star review', () => {
    const meta = getInstructionMeta('QUIET_DOOR');
    expect(meta.badge).toContain('벨 금지');

    const mission = {
      order: {
        id: 'o-quiet',
        orderNumber: 'Q-01',
        dispatchType: 'SINGLE',
        deliveryInstruction: 'QUIET_DOOR',
        baseFlatFee: 4500,
        timeLimitSec: 300,
        shop: { id: 's1', name: '수원분식', type: 'shop', emoji: '🍢', x: 0, z: 0, facingHeading: 0 },
        customer: { id: 'c1', name: '행궁아파트', type: 'residential', residenceKind: 'apartment', emoji: '🏢', x: 100, z: 0, facingHeading: 0 },
        unitNumber: '802호',
        doorPin: '1234',
        doorPinLabel: '1234',
        menuName: '떡볶이 세트',
        foodTempType: 'hot',
        isSpillSensitive: false,
        foodCategoryTag: '🔥 따끈 보온',
        baseFee: 4500,
        rainBonus: 0,
        nightBonus: 0,
        distanceMeters: 200,
      },
      phase: 'photo_mode',
      foodIntegrity: 100,
      foodTemp: 92,
      spillDamageAccum: 0,
      startedAt: 0,
      remainingTimeSec: 210,
      cookingDurationSec: 0,
      cookingRemainingSec: 0,
      cargoSlot: null,
      pickedUp: true,
      chatEventTriggered: false,
      chatTriggerDelaySec: 0,
      chatLoadedElapsedSec: 0,
      chatNote: null,
      promisedExtraTip: 0,
    } as unknown as ActiveMission;

    const pay = computeSettlementPay(mission, 0);
    expect(pay.quietTip).toBe(QUIET_DELIVERY_TIP);

    const lines = settlementLines({
      order: mission.order,
      baseFee: 4500,
      rainBonus: 0,
      nightBonus: 0,
      peakBonus: 0,
      specialBonus: 0,
      regularCustomerTip: 0,
      eventBonus: 0,
      damageDeduction: 0,
      tierBonus: 0,
      tierPromotedTo: null,
      foodIntegrity: 100,
      foodTemp: 92,
      spillDamageAccum: 0,
      tempBonus: pay.tempBonus,
      villaStairBonus: 0,
      walkInBonus: 0,
      replyTip: 0,
      promisedTipBonus: 0,
      quietTip: pay.quietTip,
      tip: pay.tip,
      tipPenalty: 0,
      earned: pay.earned,
      totalEarnings: pay.earned,
      completedCount: 1,
      missionJustCompleted: false,
      missionBonusAwarded: 0,
      goalsCompleted: [],
      review: {
        id: 'r1',
        orderNumber: 'Q-01',
        shopId: 's1',
        shopName: '수원분식',
        shopEmoji: '🍢',
        customerName: '행궁아파트',
        unitNumber: '802호',
        menuName: '떡볶이 세트',
        stars: 5,
        comment: '',
        tags: [],
        createdAt: '12:00',
      },
    });
    expect(lines.some((l) => l.key === 'quietTip' && l.amount === QUIET_DELIVERY_TIP)).toBe(true);

    const rev = generateCustomerReview({
      orderNumber: 'Q-01',
      shopId: 's1',
      shopName: '수원분식',
      shopEmoji: '🍢',
      customerName: '행궁아파트',
      unitNumber: '802호',
      menuName: '떡볶이 세트',
      foodTempType: 'hot',
      isSpillSensitive: false,
      foodIntegrity: 100,
      foodTemp: 92,
      spillDamageAccum: 0,
      remainingRatio: 0.7,
      isWalkupVilla: false,
      isRain: false,
      isNight: false,
      deliveryInstruction: 'QUIET_DOOR',
      createdAt: '12:00',
    });
    expect(rev.stars).toBe(5);
    expect(rev.tags).toContain('#아기배려');
  });

  it('cools uncollected pickup_ready food after 15s and posts a shop reminder at 25s', () => {
    const dm = new DeliveryManager([
      { id: 's1', name: '수원분식', type: 'shop', emoji: '🍢', x: 0, z: 0, facingHeading: 0, menus: ['떡볶이'] },
      { id: 'c1', name: '행궁아파트', type: 'residential', residenceKind: 'apartment', emoji: '🏢', x: 120, z: 0, facingHeading: 0 },
    ]);
    const order = dm.availableOrders[0];
    dm.acceptOrder(order.id);
    const m = dm.activeMissions[0];
    const pos = dm.completePosPickup(m.order.id, true)!;
    expect(pos.status).toBe('cooking');
    dm.stepTimers(pos.waitSec + 0.5);
    expect(m.phase).toBe('pickup_ready');
    const tempBefore = m.foodTemp;
    dm.stepTimers(26);
    expect(m.foodTemp).toBeLessThan(tempBefore);
    expect(m.readyCoolWarned).toBe(true);
  });
});
