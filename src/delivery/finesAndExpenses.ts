/** Money going out: traffic tickets, fines, pedestrian accident penalty, expenses & repair credit */
import type { DeliveryManager } from './DeliveryManager';
import { VIOLATION_COUNTER } from './ShiftDay';
import { GARAGE_VISIT_COUNTER, repairLateFee } from './repairCredit';
import { FineKind, PEDESTRIAN_ACCIDENT_FINE, PEDESTRIAN_RATING_PENALTY, fineCounterKey } from './deliveryTypes';

/** Ticket written by a patrol (red light / sidewalk): fine + rider trust rating penalty */
export function applyTrafficTicket(
  host: DeliveryManager,
  fine: number,
  ratingPenalty: number,
  kind: FineKind,
): { fine: number; newRating: number } {
  host.applyFine(fine, kind);
  host.riderRating = Math.max(0, Math.round((host.riderRating - ratingPenalty) * 10) / 10);
  host.persistCareer();
  return { fine, newRating: host.riderRating };
}

/** Fine paid from the wallet; `kind` sorts it on the daily statement (untyped fines show as 기타) */
export function applyFine(host: DeliveryManager, amount: number, kind?: FineKind): number {
  host.fineExpense += amount;
  if (kind) host.progress.bump(fineCounterKey(kind), amount);
  if (kind && kind !== 'pedestrian') host.progress.bump(VIOLATION_COUNTER);
  host.totalEarnings -= amount;
  host.persistCareer();
  return amount;
}

/**
 * Applies pedestrian collision accident penalties:
 * - Immediately deducts -₩50,000 fine & settlement from player wallet balance (and daily ledger)
 * - Deducts 1.0 point from Rider Trust Rating (min 0.0)
 */
export function applyPedestrianAccidentPenalty(host: DeliveryManager): {
  fine: number;
  ratingLoss: number;
  newRating: number;
  newBalance: number;
} {
  const fine = host.applyFine(PEDESTRIAN_ACCIDENT_FINE, 'pedestrian');
  host.pedestrianAccidentCount += 1;
  const prevRating = host.riderRating;
  host.riderRating = Math.max(0, Math.round((host.riderRating - PEDESTRIAN_RATING_PENALTY) * 10) / 10);
  host.persistCareer();
  return {
    fine,
    ratingLoss: Math.round((prevRating - host.riderRating) * 10) / 10,
    newRating: host.riderRating,
    newBalance: host.totalEarnings,
  };
}

export function recordFuelExpense(host: DeliveryManager, amount: number): void {
  const rounded = Math.max(0, Math.round(amount / 100) * 100);
  host.fuelExpense += rounded;
  host.totalEarnings -= rounded;
  host.persistCareer();
}

export function recordRepairExpense(host: DeliveryManager, amount: number): void {
  const rounded = Math.max(0, Math.round(amount / 100) * 100);
  host.repairExpense += rounded;
  host.totalEarnings -= rounded;
  host.persistCareer();
}

export function recordConvenienceExpense(host: DeliveryManager, amount: number): void {
  const rounded = Math.max(0, Math.round(amount / 100) * 100);
  host.convenienceExpense += rounded;
  host.totalEarnings -= rounded;
  host.persistCareer();
}

/** A repair was done at the shop (paid or on credit): counts toward the garage level */
export function recordGarageVisit(host: DeliveryManager): void {
  host.progress.bump(GARAGE_VISIT_COUNTER);
  host.persistCareer();
}

/**
 * 외상 수리: fixes the scooter now and owes the cost. One credit at a time (none while a debt is open) and the
 * owed part within the garage level's limit; the wallet pays what it can right away.
 */
export function repairOnCredit(host: DeliveryManager, cost: number): 'ok' | 'debt_open' | 'over_limit' | 'nothing' {
  if (cost <= 0) return 'nothing';
  if (host.repairDebt > 0) return 'debt_open';
  const paidNow = Math.max(0, Math.min(cost, Math.floor(host.totalEarnings / 100) * 100));
  if (cost - paidNow > host.garageLevel.limit) return 'over_limit';
  if (paidNow > 0) host.recordRepairExpense(paidNow);
  host.repairDebt = cost - paidNow;
  host.repairDebtSince = host.shiftDay;
  host.persistCareer();
  return 'ok';
}

/** At clock-out: an overdue debt grows by the late fee (returned, 0 when none) */
export function applyRepairLateFee(host: DeliveryManager, closingDay: number): number {
  const fee = repairLateFee(host.repairDebt, host.repairDebtSince, closingDay);
  if (fee > 0) host.repairDebt += fee;
  return fee;
}

/** Pays the repair debt back from a settlement's earnings (today's 외상 상환 line) */
export function repayRepairDebt(host: DeliveryManager, earned: number): number {
  if (host.repairDebt <= 0 || earned <= 0) return 0;
  const pay = Math.min(host.repairDebt, Math.round(earned / 100) * 100);
  if (pay <= 0) return 0;
  host.debtRepayExpense += pay;
  host.totalEarnings -= pay;
  host.repairDebt -= pay;
  host.persistCareer();
  return pay;
}
