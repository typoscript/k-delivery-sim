// @vitest-environment happy-dom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CorridorRoom } from '../CorridorRoom';
import {
  EMERGENCY_STAIRS_MAX_FLOOR,
  PEAK_ELEVATOR_WAIT_SEC_PER_FLOOR,
  canUseEmergencyStairs,
  computeExitCallStartFloor,
  computePeakWaitStartFloor,
  stairClimbStaminaCost,
} from './elevatorRush';

beforeAll(() => {
  const ctx: unknown = new Proxy(function () {}, {
    get: (_t, key) => {
      if (key === 'canvas') return document.createElement('canvas');
      if (key === 'measureText') return () => ({ width: 100 });
      return ctx;
    },
    set: () => true,
    apply: () => ctx,
  });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
});

describe('elevatorRush pure rules', () => {
  it('allows emergency stairs only on low apartment floors (2F–4F)', () => {
    expect(canUseEmergencyStairs(1)).toBe(false);
    expect(canUseEmergencyStairs(2)).toBe(true);
    expect(canUseEmergencyStairs(3)).toBe(true);
    expect(canUseEmergencyStairs(EMERGENCY_STAIRS_MAX_FLOOR)).toBe(true);
    expect(canUseEmergencyStairs(5)).toBe(false);
    expect(canUseEmergencyStairs(14)).toBe(false);
  });

  it('scales stair stamina cost by floor count, direction, and energy drink buff', () => {
    expect(stairClimbStaminaCost(2, 'up', false)).toBe(18);
    expect(stairClimbStaminaCost(4, 'up', false)).toBe(54);
    expect(stairClimbStaminaCost(4, 'up', true)).toBe(27);
    expect(stairClimbStaminaCost(3, 'down', false)).toBe(12);
    expect(stairClimbStaminaCost(3, 'down', true)).toBe(6);
  });

  it('parks elevator at 1F off-peak and on a deterministic upper floor (7F–18F) during peak rush', () => {
    expect(computePeakWaitStartFloor(false, 'apt-1:302호')).toBe(1);
    const f1 = computePeakWaitStartFloor(true, 'apt-1:302호');
    const f2 = computePeakWaitStartFloor(true, 'apt-1:302호');
    expect(f1).toBe(f2);
    expect(f1).toBeGreaterThanOrEqual(7);
    expect(f1).toBeLessThanOrEqual(18);
  });

  it('computes exit elevator start floor for off-peak, stairs-up, and peak rush', () => {
    // Off-peak + rode elevator up -> elevator is still waiting on target floor
    expect(computeExitCallStartFloor(12, false, false, 'apt-1:1202호')).toBe(12);
    // Off-peak + climbed emergency stairs up -> elevator was left on 1F
    expect(computeExitCallStartFloor(3, false, true, 'apt-1:302호')).toBe(1);
    // Peak rush -> elevator moved to another floor at least 4 floors away
    const peakExit = computeExitCallStartFloor(10, true, false, 'apt-1:1002호');
    expect(peakExit).not.toBe(10);
    expect(Math.abs(peakExit - 10)).toBeGreaterThanOrEqual(4);
    expect(peakExit).toBeGreaterThanOrEqual(1);
    expect(peakExit).toBeLessThanOrEqual(20);
  });
});

describe('CorridorRoom peak elevator wait & emergency stairs flow', () => {
  it('spawns inside cabin at 1F off-peak and rides straight up', () => {
    const room = new CorridorRoom(new THREE.Scene());
    room.root.visible = true;
    room.configureForUnit('1202호', 'apartment', { id: 'b-1', name: '래미안' }, false);

    expect(room.elevatorPhase).toBe('idle_1f');
    expect(room.elevatorCurrentFloor).toBe(1);
    expect(room.getSpawnPoint()).toEqual(room.elevatorSpawn);
    expect(room.canUseEmergencyStairs()).toBe(false);
    expect(room.startElevatorRideUp()).toBe(true);
    expect(room.elevatorPhase).toBe('moving_up');
  });

  it('waits in 1F lobby during peak rush, counts down LED floors, opens doors, and allows boarding', () => {
    const room = new CorridorRoom(new THREE.Scene());
    room.root.visible = true;
    room.configureForUnit('1402호', 'apartment', { id: 'b-peak', name: '힐스테이트' }, true);

    expect(room.elevatorPhase).toBe('waiting_1f');
    expect(room.elevatorCurrentFloor).toBeGreaterThanOrEqual(7);
    expect(room.getSpawnPoint()).toEqual(room.lobbyWaitSpawn);
    // Clamped to 1F waiting zone (cannot walk down upper unit hallway while waiting)
    const [, clampedZ] = room.clampPlayerInside(0, 4.0);
    expect(clampedZ).toBeLessThanOrEqual(-4.5);

    const onTick = vi.fn();
    const onArrivedLobby = vi.fn();
    let t = 0;
    for (let i = 0; i < 60 && room.elevatorPhase === 'waiting_1f'; i++) {
      t += PEAK_ELEVATOR_WAIT_SEC_PER_FLOOR;
      room.updateVisual(t, PEAK_ELEVATOR_WAIT_SEC_PER_FLOOR, -5.8, {
        onFloorTick: onTick,
        onArrivedWaitingLobby: onArrivedLobby,
      });
    }

    expect(room.elevatorPhase).toBe('doors_open_1f');
    expect(room.elevatorCurrentFloor).toBe(1);
    expect(onTick).toHaveBeenCalled();
    expect(onArrivedLobby).toHaveBeenCalledTimes(1);

    // Once doors open at 1F, rider steps into cabin and starts ride up
    expect(room.startElevatorRideUp()).toBe(true);
    expect(room.elevatorPhase).toBe('moving_up');
  });

  it('lets low-floor (2F–4F) deliveries bypass peak wait via emergency stairs and triggers exit call wait', () => {
    const room = new CorridorRoom(new THREE.Scene());
    room.root.visible = true;
    room.configureForUnit('302호', 'apartment', { id: 'b-low', name: '푸르지오' }, true);

    expect(room.elevatorPhase).toBe('waiting_1f');
    expect(room.canUseEmergencyStairs()).toBe(true);
    expect(room.isNearEmergencyStairs(-1.9, -7.0)).toBe(true);
    expect(room.isNearEmergencyStairs(0.0, -7.0)).toBe(false);

    const landing = room.enterCorridorViaStairs();
    expect(landing).toEqual(room.stairLandingSpawn);
    expect(room.usedEmergencyStairsUp).toBe(true);
    expect(room.elevatorPhase).toBe('arrived_floor');
    expect(room.elevatorCurrentFloor).toBe(3);

    // After delivery, calling the elevator during peak rush transitions to calling_exit until it arrives
    expect(room.openElevatorForExit(true)).toBe('calling');
    expect(room.elevatorPhase).toBe('calling_exit');
    expect(room.elevatorCurrentFloor).not.toBe(3);

    const onExitArrived = vi.fn();
    let t = 0;
    for (let i = 0; i < 60 && room.elevatorPhase === 'calling_exit'; i++) {
      t += 0.45;
      room.updateVisual(t, 0.45, -6.5, { onExitElevatorArrived: onExitArrived });
    }
    expect(room.elevatorPhase).toBe('doors_open_exit');
    expect(room.elevatorCurrentFloor).toBe(3);
    expect(onExitArrived).toHaveBeenCalledWith(3);
  });

  it('rejects emergency stairs shortcut on 5F+ deliveries', () => {
    const room = new CorridorRoom(new THREE.Scene());
    room.root.visible = true;
    room.configureForUnit('802호', 'apartment', { id: 'b-mid', name: '자이' }, true);

    expect(room.canUseEmergencyStairs()).toBe(false);
    expect(room.enterCorridorViaStairs()).toBeNull();
    expect(room.elevatorPhase).toBe('waiting_1f');
  });
});
