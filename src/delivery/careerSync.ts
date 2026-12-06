/** Career persistence, weekly goals tracking, safe-stop / rating updates, upgrades & special bonuses */
import type { DeliveryManager } from './DeliveryManager';
import { UpgradeId, saveRiderCareer } from './RiderCareer';
import {
  SAFE_STOP_COUNTER,
  SAFE_STOP_RATING_DAILY_MAX,
  SAFE_STOP_RATING_GAIN,
  ShiftGoalSpec,
} from './ShiftDay';
import { weekOfDay, weekSummary } from './careerHistory';
import { pickShiftLedger } from './dailyLedger';
import { historyWithToday } from './shiftClose';
import {
  WeekGoalSpec,
  WeekGoalStatus,
  rotatingWeekGoalIds,
  weekGoalStatuses,
  weekGoalsFor,
  weekGoalsFromIds,
} from './weeklyGoals';

/** Trust rating lost for soaking pedestrians from a puddle */
export const PUDDLE_SPLASH_RATING_PENALTY = 0.1;

/** Saves the live wallet, debt, rating, shift ledger & counters back into RiderCareerSave */
export function persistCareer(host: DeliveryManager): void {
  if (host.savesFrozen) return;
  host.career.walletBalance = Math.round(host.totalEarnings);
  if (host.repairDebt > 0) {
    host.career.repairDebt = host.repairDebt;
    host.career.repairDebtSince = host.repairDebtSince;
  } else {
    delete host.career.repairDebt;
    delete host.career.repairDebtSince;
  }
  host.career.lifetimeCompleted = host.lifetimeCompleted;
  host.career.riderRating = Math.round(host.riderRating * 10) / 10;
  host.career.shift = {
    day: host.shiftDay,
    clockMinute: Math.floor(host.shiftClockMinute),
    counters: { ...host.progress.counters },
    claimed: [...host.progress.claimed],
    ledger: pickShiftLedger(host),
    rotatingGoals: host.progress.rotatingGoalIds(host.shiftDay),
  };
  host.weekGoalSpecs(); // pins the current week's goals (a new week pins its own)
  saveRiderCareer(host.career);
}

/**
 * This week's goals: pinned in the career save the first time the week's goals are needed, so goals added or
 * reordered in an update never change a week in progress (a pinned goal that no longer exists: drawn again).
 */
export function weekGoalSpecs(host: DeliveryManager, week = weekOfDay(host.shiftDay)): WeekGoalSpec[] {
  const pin = host.career.weekGoals;
  const pinned = pin && pin.week === week ? weekGoalsFromIds(pin.ids) : null;
  if (pinned) return pinned;
  const goals = weekGoalsFor(week);
  host.career.weekGoals = { week, ids: rotatingWeekGoalIds(goals) };
  return goals;
}

/** This week's goals counting today's work so far (shown in the phone while riding) */
export function getWeekGoalsLive(host: DeliveryManager): WeekGoalStatus[] {
  const w = weekSummary(historyWithToday(host), host.shiftDay);
  return weekGoalStatuses(w, host.weekGoalSpecs(), w.lastDay - host.shiftDay);
}

/** Week goals met for the first time since the last call (toast once per goal and week) */
export function collectNewlyMetWeekGoals(host: DeliveryManager): WeekGoalStatus[] {
  const week = weekOfDay(host.shiftDay);
  if (host.weekGoalsSeen.week !== week) host.weekGoalsSeen = { week, ids: new Set() };
  const fresh = getWeekGoalsLive(host).filter((g) => g.met && !host.weekGoalsSeen.ids.has(g.id));
  for (const g of fresh) host.weekGoalsSeen.ids.add(g.id);
  return fresh;
}

/**
 * The rider stopped (red light) or slowed down (pedestrian) after a warning: counts toward the safe-stop goal
 * (paid right away when it completes) and gives back a little rider rating, a few times a day.
 */
export function recordSafeStop(
  host: DeliveryManager,
): { count: number; ratingGain: number; newRating: number; goals: ShiftGoalSpec[]; bonus: number } {
  host.progress.bump(SAFE_STOP_COUNTER);
  const count = host.progress.counters[SAFE_STOP_COUNTER] ?? 0;
  let ratingGain = 0;
  if (count <= SAFE_STOP_RATING_DAILY_MAX && host.riderRating < 5) {
    const next = Math.min(5, Math.round((host.riderRating + SAFE_STOP_RATING_GAIN) * 10) / 10);
    ratingGain = Math.round((next - host.riderRating) * 10) / 10;
    host.riderRating = next;
  }
  const { goals, bonus } = host.awardDueGoals('delivery');
  host.persistCareer();
  return { count, ratingGain, newRating: host.riderRating, goals, bonus };
}

/** Purchases a garage upgrade and logs it to today's upgrade expense */
export function buyUpgrade(host: DeliveryManager, id: UpgradeId, cost: number): boolean {
  if (host.hasUpgrade(id)) return false;
  const rounded = Math.max(0, Math.round(cost / 100) * 100);
  host.career.upgrades.push(id);
  host.upgradeExpense += rounded;
  host.totalEarnings -= rounded;
  host.persistCareer();
  return true;
}

/** Splashed pedestrians from a puddle: trust rating -0.1 (rude riding, like a near miss) */
export function penalizePuddleSplash(host: DeliveryManager): number {
  const before = host.riderRating;
  host.riderRating = Math.max(0, Math.round((host.riderRating - PUDDLE_SPLASH_RATING_PENALTY) * 10) / 10);
  host.persistCareer();
  return Math.round((before - host.riderRating) * 10) / 10;
}

/** Credits a special bonus (e.g. 119 ambulance yield, Suwon landmark stamp) directly to today's bonus ledger & wallet */
export function awardBonus(host: DeliveryManager, amount: number): number {
  const rounded = Math.max(0, Math.round(amount / 100) * 100);
  if (rounded <= 0) return 0;
  host.missionBonusTotal += rounded;
  host.totalEarnings += rounded;
  host.persistCareer();
  return rounded;
}

/** Adjusts rider trust rating clamped within [0.0, 5.0] */
export function adjustRiderRating(host: DeliveryManager, delta: number): number {
  host.riderRating = Math.max(0, Math.min(5, Math.round((host.riderRating + delta) * 10) / 10));
  host.persistCareer();
  return host.riderRating;
}
