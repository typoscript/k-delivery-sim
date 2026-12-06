import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RiderHandlebarHands, computeRiderHandPose } from './riderHands';
import { highSpeedVibSample, ridingSpeedFov } from '../../camera/CameraController';
import { ridingWindLevel } from '../../audio/ambience';
import type { ScooterState } from '../ScooterPhysics';

describe('1st-person riding hands, speed FOV, vibration & wind audio', () => {
  it('hides handlebar hands when dismounted or crashed, and animates throttle twist, brake squeeze & phone release', () => {
    let st = { throttleTwist: 0, brakePull: 0, rightRelease: 0 };

    // Parked / dismounted -> hidden
    const parked = computeRiderHandPose(
      { mounted: false, crashed: false, throttleAmount: 1, braking: true, speed: 0 },
      st,
      0.05,
      false,
    );
    expect(parked.visible).toBe(false);
    expect(parked.rightVisible).toBe(false);

    // Riding with full throttle -> visible, right wrist twists back
    for (let i = 0; i < 15; i++) {
      const p = computeRiderHandPose(
        { mounted: true, crashed: false, throttleAmount: 1, braking: false, speed: 20 },
        st,
        0.03,
        false,
      );
      st = p.nextState;
      if (i === 14) {
        expect(p.visible).toBe(true);
        expect(p.rightVisible).toBe(true);
        expect(p.rightWristTwistX).toBeGreaterThan(0.28);
        expect(p.brakeLeverPullY).toBeLessThan(0.02);
      }
    }

    // Braking -> levers pull inward and brake fingers curl
    for (let i = 0; i < 15; i++) {
      const p = computeRiderHandPose(
        { mounted: true, crashed: false, throttleAmount: 0, braking: true, speed: 12 },
        st,
        0.03,
        false,
      );
      st = p.nextState;
      if (i === 14) {
        expect(p.brakeLeverPullY).toBeGreaterThan(0.18);
        expect(p.brakeFingerCurlX).toBeGreaterThan(0.4);
      }
    }

    // Touching 3D handlebar phone -> right hand releases & hides cleanly while left hand stays visible
    for (let i = 0; i < 20; i++) {
      const p = computeRiderHandPose(
        { mounted: true, crashed: false, throttleAmount: 0.4, braking: false, speed: 8 },
        st,
        0.03,
        true,
      );
      st = p.nextState;
      if (i === 19) {
        expect(p.visible).toBe(true);
        expect(p.rightVisible).toBe(false);
        expect(p.rightDropY).toBeLessThan(-0.18);
      }
    }
  });

  it('builds merged handlebar hands and brake levers on a handlebar group and syncs cleanly', () => {
    const bar = new THREE.Group();
    const hands = new RiderHandlebarHands(bar, new THREE.MeshBasicMaterial());
    expect(hands.root.visible).toBe(false);
    expect(bar.children).toContain(hands.leftBrakeLever);
    expect(bar.children).toContain(hands.rightBrakeLever);
    expect(bar.children).toContain(hands.root);

    hands.sync(
      { mounted: true, crashed: false, throttleAmount: 0.9, braking: true, speed: 24 } as ScooterState,
      0.05,
      false,
    );
    expect(hands.root.visible).toBe(true);
    expect(hands.rightHandPivot.rotation.x).toBeGreaterThan(0);
    expect(hands.leftBrakeLever.rotation.y).toBeGreaterThan(0);
    expect(hands.rightBrakeLever.rotation.y).toBeLessThan(0);
  });

  it('expands riding FOV smoothly from 40 to 112 km/h and scales vibration & wind rush with speed', () => {
    expect(ridingSpeedFov(8, 68, 1)).toBe(68); // 28.8 km/h -> base FOV
    expect(ridingSpeedFov(11, 68, 1)).toBe(68); // 39.6 km/h -> base FOV
    const fov80 = ridingSpeedFov(80 / 3.6, 68, 1);
    const fov112 = ridingSpeedFov(112 / 3.6, 68, 1);
    expect(fov80).toBeGreaterThan(70);
    expect(fov112).toBeCloseTo(77, 1);
    // Reduced motion softens FOV boost
    expect(ridingSpeedFov(112 / 3.6, 68, 0.25)).toBeLessThan(fov112);

    // High-speed vibration silent <= 55 km/h or when motionScale = 0
    expect(highSpeedVibSample(50 / 3.6, 1.2, 1)).toEqual({ dy: 0, dRoll: 0 });
    expect(highSpeedVibSample(100 / 3.6, 1.2, 0)).toEqual({ dy: 0, dRoll: 0 });
    const vib100 = highSpeedVibSample(100 / 3.6, 0.4, 1);
    expect(Math.abs(vib100.dy) + Math.abs(vib100.dRoll)).toBeGreaterThan(0);

    // Wind rush audio level
    expect(ridingWindLevel(80 / 3.6, false, false)).toBe(0);
    expect(ridingWindLevel(80 / 3.6, true, true)).toBe(0);
    expect(ridingWindLevel(28 / 3.6, true, false)).toBe(0);
    expect(ridingWindLevel(65 / 3.6, true, false)).toBeGreaterThan(0.2);
    expect(ridingWindLevel(108 / 3.6, true, false)).toBe(1);
  });
});
