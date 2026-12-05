import { eventBonusEarned } from './demandEvents';
import { MIXUP_CLAIM_DEDUCTION } from './bagMixup';
import { QUICK_REPLY_TIP } from './messenger';
import { NO_GROUND_WALK_BONUS, RIVERSIDE_WALK_BONUS, isNoGroundVehicleComplex } from './apartmentRules';
import {
  ActiveMission,
  BASE_FLAT_FEE,
  OPTIMAL_TEMP_BONUS,
  QUIET_DELIVERY_TIP,
  REGULAR_CUSTOMER_TIP,
  VILLA_STAIR_BONUS,
} from './deliveryTypes';

/** Itemized pay for one delivered order (all parts already rounded; `earned` is their exact sum) */
export interface SettlementPay {
  /** Base flat fee part (한집 ₩4,500 / 알뜰 ₩2,800) and the distance surcharge part of baseFee */
  basePart: number;
  distPart: number;
  /** Food damage deduction from the base fee (integrity below 100%) */
  damageDed: number;
  /** Deduction when a wrong bag was previously handed/left to this customer (오배달 혼동 클레임) */
  mixupDeduction: number;
  /** Safety tip (₩500 / ₩200 / ₩0 by integrity, halved for lukewarm food) and what was lost from ₩500 */
  tip: number;
  tipPenalty: number;
  tempBonus: number;
  villaStairBonus: number;
  /** 지상 차량 출입 금지 단지: walked in with the scooter left outside */
  walkInBonus: number;
  /** Answered the customer's mid-ride message (messenger quick reply) */
  replyTip: number;
  promisedTipBonus: number;
  /** Silent doorstep care tip for QUIET_DOOR (아기 수면 벨 금지) */
  quietTip: number;
  rainBonus: number;
  nightBonus: number;
  peakBonus: number;
  /** Special order surcharge (an urgent delivery pays it only when delivered in time) */
  specialBonus: number;
  /** 단골 고객 tip when the food arrives in good shape */
  regularCustomerTip: number;
  /** Demand event surcharge (unspilled soup in the rain / warm late-night snack) */
  eventBonus: number;
  tierBonus: number;
  earned: number;
}

const MAX_SAFETY_TIP = 500;

/**
 * Pay for a delivered order. The payout is the exact sum of the itemized parts so the daily ledger's
 * net profit always matches the real wallet change (no independent ±₩100 rounding drift).
 */
export function computeSettlementPay(m: ActiveMission, tierBonus: number): SettlementPay {
  const o = m.order;
  const baseTip = m.foodIntegrity >= 95 ? MAX_SAFETY_TIP : m.foodIntegrity >= 70 ? 200 : 0;
  // Cold / melted or lukewarm food (< 50%) forfeits half of the safety tip
  const tip = m.foodTemp < 50 ? Math.round((baseTip * 0.5) / 100) * 100 : baseTip;
  const tempBonus = m.foodTemp >= 80 ? OPTIMAL_TEMP_BONUS : 0;
  const villaStairBonus = o.customer.residenceKind === 'walkup_villa' ? VILLA_STAIR_BONUS : 0;
  const walkInBonus =
    o.customer.residenceKind === 'riverside'
      ? RIVERSIDE_WALK_BONUS
      : isNoGroundVehicleComplex(o.customer) && !m.groundRuleBroken
        ? NO_GROUND_WALK_BONUS
        : 0;
  const replyTip = m.chatReplied ? QUICK_REPLY_TIP : 0;
  const promisedTipBonus = m.promisedExtraTip > 0 && m.foodIntegrity >= 85 ? m.promisedExtraTip : 0;
  const quietTip = o.deliveryInstruction === 'QUIET_DOOR' ? QUIET_DELIVERY_TIP : 0;
  const peakBonus = o.peakBonus ?? 0;
  const onTime = m.remainingTimeSec > 0;
  // urgent deliveries and cross-district long hauls pay their bonus only on time
  const specialBonus = (o.special === 'urgent' || o.special === 'longhaul') && !onTime ? 0 : (o.specialBonus ?? 0);
  const regularCustomerTip = o.regularCustomer && m.foodIntegrity >= 80 ? REGULAR_CUSTOMER_TIP : 0;
  const eventBonus = eventBonusEarned(m);
  const damageDed = Math.max(0, Math.round((o.baseFee * (1 - m.foodIntegrity / 100)) / 100) * 100);
  const mixupDeduction = m.mixupClaim ? MIXUP_CLAIM_DEDUCTION : 0;
  // SINGLE ₩4,500 vs ALTTLE ₩2,800 base flat fee; anything above it is the distance surcharge
  const basePart = Math.min(o.baseFee, o.baseFlatFee || BASE_FLAT_FEE);
  const distPart = Math.max(0, o.baseFee - basePart);
  const earned =
    o.baseFee - damageDed - mixupDeduction + tip + o.rainBonus + o.nightBonus + peakBonus + specialBonus + regularCustomerTip +
    eventBonus + tierBonus + tempBonus + villaStairBonus + walkInBonus + replyTip + promisedTipBonus + quietTip;
  return {
    basePart,
    distPart,
    damageDed,
    mixupDeduction,
    tip,
    tipPenalty: MAX_SAFETY_TIP - tip,
    tempBonus,
    villaStairBonus,
    walkInBonus,
    replyTip,
    promisedTipBonus,
    quietTip,
    rainBonus: o.rainBonus,
    nightBonus: o.nightBonus,
    peakBonus,
    specialBonus,
    regularCustomerTip,
    eventBonus,
    tierBonus,
    earned,
  };
}
