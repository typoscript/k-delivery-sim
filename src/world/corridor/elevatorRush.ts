/**
 * Peak-hour apartment elevator rush & low-floor (2F–4F) emergency stairs rules.
 * Pure deterministic logic (no Three.js or DOM) so it can be unit-tested directly.
 */
import { seededRandom } from '../../seededRandom';
import { clamp } from '../../types';

/** Highest floor reachable via the apartment emergency stairs shortcut (2F, 3F, 4F) */
export const EMERGENCY_STAIRS_MAX_FLOOR = 4;

/** Stamina drained per climbed floor when running up the emergency stairs */
export const STAIR_UP_STAMINA_PER_FLOOR = 18;

/** Stamina drained per descended floor when running down the emergency stairs */
export const STAIR_DOWN_STAMINA_PER_FLOOR = 6;

/** Minimum stamina needed to sprint up or down the emergency stairs */
export const MIN_STAMINA_FOR_STAIRS = 10;

/** Seconds per floor while waiting for a busy peak-hour elevator to reach the caller */
export const PEAK_ELEVATOR_WAIT_SEC_PER_FLOOR = 0.48;

/** Seconds per floor when calling the elevator after delivery */
export const EXIT_CALL_SEC_PER_FLOOR = 0.42;

function hashSeed(key: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

/** True when an apartment delivery floor (2F–4F) allows taking the emergency stairs */
export function canUseEmergencyStairs(targetFloor: number): boolean {
  return targetFloor >= 2 && targetFloor <= EMERGENCY_STAIRS_MAX_FLOOR;
}

/** Stamina cost of taking the emergency stairs between 1F and targetFloor */
export function stairClimbStaminaCost(
  targetFloor: number,
  direction: 'up' | 'down',
  hasEnergyBuff: boolean,
): number {
  const floors = Math.max(1, targetFloor - 1);
  const perFloor = direction === 'up' ? STAIR_UP_STAMINA_PER_FLOOR : STAIR_DOWN_STAMINA_PER_FLOOR;
  const raw = floors * perFloor;
  return Math.round(hasEnergyBuff ? raw * 0.5 : raw);
}

/**
 * Starting floor of the apartment elevator when entering the 1F lobby.
 * Off-peak: already parked at 1F.
 * Peak hours (점심/저녁 피크): busy on an upper floor (7F..18F) so the rider must wait or take 2F–4F stairs.
 */
export function computePeakWaitStartFloor(isPeak: boolean, seedKey: string): number {
  if (!isPeak) return 1;
  const rng = seededRandom(hashSeed(`wait:${seedKey}`));
  return 7 + Math.floor(rng() * 12); // 7..18
}

/**
 * Floor where the elevator currently is when the rider presses the corridor call button to leave.
 * - Off-peak & rode the elevator up: still parked on targetFloor (opens immediately).
 * - Took emergency stairs up OR peak hours: elevator is away on another floor (4..10 floors away) and must travel.
 */
export function computeExitCallStartFloor(
  targetFloor: number,
  isPeak: boolean,
  usedEmergencyStairsUp: boolean,
  seedKey: string,
): number {
  if (!isPeak && !usedEmergencyStairsUp) return targetFloor;
  const rng = seededRandom(hashSeed(`exit:${seedKey}:${targetFloor}`));
  if (!isPeak && usedEmergencyStairsUp) {
    // Rider climbed up the stairs off-peak: elevator was left down at 1F (or a nearby floor)
    return 1;
  }
  const offset = 4 + Math.floor(rng() * 7); // 4..10 floors away
  const preferUp = targetFloor <= 8 ? true : targetFloor >= 14 ? false : rng() < 0.5;
  const candidate = preferUp ? targetFloor + offset : targetFloor - offset;
  const clamped = clamp(candidate, 1, 20);
  return clamped === targetFloor ? clamp(targetFloor + 4, 1, 20) : clamped;
}
