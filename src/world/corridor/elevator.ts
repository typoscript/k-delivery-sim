/** Apartment elevator: LED floor display, cabin / door checks, peak wait, emergency stairs and rides */
import type { CorridorRoom } from '../CorridorRoom';
import {
  EXIT_CALL_SEC_PER_FLOOR,
  canUseEmergencyStairs,
  computeExitCallStartFloor,
} from './elevatorRush';

/** Redraws the live glowing red/amber LED floor indicator inside & outside the 3D apartment elevator */
/** @internal corridor/* */
export function redrawElevatorLedDisplay(host: CorridorRoom, floor: number, dir: 'up' | 'down' | 'idle'): void {
  const ctx = host.elevLedCtx;
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 90);

  const arrow = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●';
  ctx.fillStyle = dir === 'up' ? '#22c55e' : dir === 'down' ? '#f97316' : '#f59e0b';
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(arrow, 22, 49);

  ctx.fillStyle = '#ef4444';
  ctx.font = '900 54px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${floor}F`, 234, 51);
  host.elevLedTex.needsUpdate = true;
}

export function isInsideElevatorCabin(host: CorridorRoom, px: number, pz: number): boolean {
  if (host.isVillaMode) return false;
  return pz < -8.0 && Math.abs(px) <= 1.18;
}

export function isElevatorDoorsOpen(host: CorridorRoom): boolean {
  return host.elevDoorOpenCur > 0.65;
}

/** Player presses floor button inside the 3D elevator cabin at 1F -> doors close, rides up to target floor! */
export function startElevatorRideUp(host: CorridorRoom): boolean {
  if (host.isVillaMode) return false;
  if (host.elevatorPhase !== 'idle_1f' && host.elevatorPhase !== 'doors_open_1f') return false;
  host.elevatorPhase = 'moving_up';
  host.elevatorStepTimer = 0;
  host.elevDoorOpenTarget = 0;
  host.elevBtnGlowMat.emissiveIntensity = 3.2;
  host.elevCallBtnMat.emissiveIntensity = 0.35;
  host.redrawElevatorLedDisplay(host.elevatorCurrentFloor, 'up');
  return true;
}

/**
 * Low-floor (2F-4F) emergency stairs shortcut from 1F lobby straight onto the target floor corridor,
 * skipping the peak-hour elevator wait and ride.
 */
export function enterCorridorViaStairs(
  host: CorridorRoom,
): { x: number; y: number; z: number; heading: number } | null {
  if (host.isVillaMode) return null;
  if (!canUseEmergencyStairs(host.elevatorTargetFloor)) return null;
  if (host.elevatorPhase !== 'waiting_1f' && host.elevatorPhase !== 'doors_open_1f') return null;

  host.usedEmergencyStairsUp = true;
  host.elevatorPhase = 'arrived_floor';
  host.elevatorCurrentFloor = host.elevatorTargetFloor;
  host.elevatorStepTimer = 0;
  host.elevDoorOpenCur = 0;
  host.elevDoorOpenTarget = 0;
  host.elevDoorL.position.x = -0.46;
  host.elevDoorR.position.x = 0.46;
  host.elevCallBtnMat.emissiveIntensity = 0.4;
  host.targetHighlightRing.visible = true;
  host.redrawElevatorLedDisplay(host.elevatorTargetFloor, 'idle');
  return host.stairLandingSpawn;
}

/**
 * Player presses corridor call button after delivery.
 * - Off-peak & rode the elevator up: doors open immediately ('opened').
 * - Peak rush OR rode up via emergency stairs: elevator travels from another floor first ('calling').
 */
export function openElevatorForExit(
  host: CorridorRoom,
  isPeak = host.isPeakElevatorRush,
): 'opened' | 'calling' | null {
  if (host.isVillaMode) return null;
  if (host.elevatorPhase === 'calling_exit') return null;
  if (host.elevatorPhase === 'doors_open_exit' && host.elevDoorOpenTarget > 0.5) return null;

  const startFloor = computeExitCallStartFloor(
    host.elevatorTargetFloor,
    isPeak,
    host.usedEmergencyStairsUp,
    host.elevatorSeedKey,
  );
  if (startFloor !== host.elevatorTargetFloor) {
    host.elevatorCurrentFloor = startFloor;
    host.elevatorPhase = 'calling_exit';
    host.elevatorStepTimer = 0;
    host.elevatorWaitSecPerFloor = EXIT_CALL_SEC_PER_FLOOR;
    host.elevDoorOpenTarget = 0;
    host.elevCallBtnMat.emissiveIntensity = 2.8;
    host.redrawElevatorLedDisplay(startFloor, startFloor < host.elevatorTargetFloor ? 'up' : 'down');
    return 'calling';
  }

  host.elevatorPhase = 'doors_open_exit';
  host.elevDoorOpenTarget = 1;
  host.elevCallBtnMat.emissiveIntensity = 2.8;
  return 'opened';
}

/** Player presses 1F button inside the 3D elevator cabin -> doors close, rides down to 1F! */
export function startElevatorRideDown(host: CorridorRoom): boolean {
  if (host.isVillaMode) return false;
  if (host.elevatorPhase === 'moving_down') return false;
  host.elevatorPhase = 'moving_down';
  host.elevatorStepTimer = 0;
  host.elevDoorOpenTarget = 0;
  host.elevBtnGlowMat.emissiveIntensity = 3.2;
  host.elevCallBtnMat.emissiveIntensity = 0.35;
  host.redrawElevatorLedDisplay(host.elevatorCurrentFloor, 'down');
  return true;
}
