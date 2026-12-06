/**
 * 1st-person gloved rider handlebar hands, forearms & animated chrome brake levers.
 * Attached to `handlebarGroup` so hands rotate naturally with steering, twist on throttle,
 * squeeze brake levers on braking, and gracefully drop off the right grip while the rider
 * reaches for the 3D handlebar smartphone or mounts/unmounts the phone.
 */
import * as THREE from 'three';
import { ColoredPart, mergeColoredParts } from '../../world/instancing';
import { excludeFromMirrors } from '../../world/renderLayers';
import type { ScooterState } from '../ScooterPhysics';

const GLOVE_BLACK = new THREE.Color(0x181c22);
const KNUCKLE_CARBON = new THREE.Color(0x2d3542);
const PALM_GRIP = new THREE.Color(0x101318);
const CUFF_DARK_TEAL = new THREE.Color(0x134e4a);
const SLEEVE_TEAL = new THREE.Color(0x0f766e);
const STRIPE_CYAN = new THREE.Color(0x38bdf8);

const SHARED_HAND_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.06,
});

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: THREE.Color,
  rx = 0,
  ry = 0,
  rz = 0,
): ColoredPart {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  return { geometry, matrix, color };
}

function buildOneHandMesh(side: 1 | -1): THREE.Mesh {
  // Local origin (0,0,0) = handlebar grip center; +Z = forward, +X = left, -X = right
  // Forearm extends backward (-Z), slightly downward (-Y), and slightly inward (-side * X) toward the rider's shoulders.
  const parts: ColoredPart[] = [
    // Glove back / metacarpal resting over top-back of grip
    boxPart(0.102, 0.044, 0.088, 0, 0.036, -0.02, GLOVE_BLACK, 0.16, 0, 0),
    // Armored carbon knuckle protector strip across top of hand
    boxPart(0.098, 0.018, 0.03, 0, 0.056, 0.014, KNUCKLE_CARBON, 0.2, 0, 0),
    // Palm heel wrap underneath & behind grip
    boxPart(0.096, 0.042, 0.064, 0, -0.022, -0.022, PALM_GRIP, 0, 0, 0),
    // Outer ring/pinky curled fingers wrapping around front of grip
    boxPart(0.048, 0.056, 0.036, side * 0.026, 0.008, 0.038, GLOVE_BLACK, -0.25, 0, 0),
    // Thumb hugging inner side of grip toward switchgear / turn-signal pod
    boxPart(0.034, 0.034, 0.064, -side * 0.052, 0.012, -0.006, GLOVE_BLACK, 0.05, side * 0.25, 0),
    // Glove wrist cuff strap
    boxPart(0.092, 0.066, 0.068, -side * 0.012, 0.005, -0.092, CUFF_DARK_TEAL, 0.22, -side * 0.18, 0),
    // Rider delivery windbreaker teal forearm sleeve reaching back toward shoulder
    boxPart(0.112, 0.098, 0.34, -side * 0.055, -0.058, -0.27, SLEEVE_TEAL, 0.24, -side * 0.22, 0),
    // High-vis reflective cyan accent band around sleeve forearm
    boxPart(0.116, 0.102, 0.038, -side * 0.036, -0.032, -0.175, STRIPE_CYAN, 0.24, -side * 0.22, 0),
  ];
  const geo = mergeColoredParts(parts);
  for (const p of parts) p.geometry.dispose();
  const mesh = new THREE.Mesh(geo, SHARED_HAND_MAT);
  mesh.name = side > 0 ? 'rider_left_hand' : 'rider_right_hand';
  return mesh;
}

function buildBrakeFingersMesh(side: 1 | -1): THREE.Mesh {
  // Index + middle finger block reaching forward from the knuckle over the brake lever
  const parts: ColoredPart[] = [
    boxPart(0.046, 0.026, 0.072, -side * 0.022, 0.008, 0.038, GLOVE_BLACK, 0.15, 0, 0),
    boxPart(0.044, 0.03, 0.024, -side * 0.022, -0.008, 0.068, KNUCKLE_CARBON, 0.45, 0, 0),
  ];
  const geo = mergeColoredParts(parts);
  for (const p of parts) p.geometry.dispose();
  return new THREE.Mesh(geo, SHARED_HAND_MAT);
}

function buildBrakeLever(side: 1 | -1, chromeMat: THREE.Material): THREE.Group {
  const pivot = new THREE.Group();
  // Pivot mounted inboard of the grip, slightly ahead of the handlebar tube
  pivot.position.set(side * 0.245, 1.12, -0.175);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.014, 0.018), chromeMat);
  arm.position.set(side * 0.072, 0, 0.018);
  arm.rotation.y = -side * 0.18;
  const ballTip = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), chromeMat);
  ballTip.position.set(side * 0.145, 0, 0.032);
  pivot.add(arm, ballTip);
  return pivot;
}

export interface RiderHandAnimState {
  throttleTwist: number;
  brakePull: number;
  rightRelease: number;
}

export interface RiderHandPose {
  visible: boolean;
  rightVisible: boolean;
  /** Right hand rotation.x (radians, positive rolls wrist back toward rider as throttle twists!) */
  rightWristTwistX: number;
  /** Brake finger curl rotation.x (radians) */
  brakeFingerCurlX: number;
  /** Brake lever squeeze magnitude (radians, applied as +side * leverPullY) */
  brakeLeverPullY: number;
  /** Vertical drop (m) of right hand while reaching away to phone */
  rightDropY: number;
  nextState: RiderHandAnimState;
}

/** Pure deterministic solver for handlebar hand animations (throttle twist, brake squeeze, phone release) */
export function computeRiderHandPose(
  state: Pick<ScooterState, 'mounted' | 'crashed' | 'throttleAmount' | 'braking' | 'speed'>,
  prev: RiderHandAnimState,
  dt: number,
  rightHandBusy: boolean,
): RiderHandPose {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  const alphaFast = Math.min(1, clampedDt * 14);
  const alphaMed = Math.min(1, clampedDt * 11);

  const visible = state.mounted && !state.crashed;
  const targetThrottle = visible && !rightHandBusy ? Math.max(0, Math.min(1, state.throttleAmount)) : 0;
  const targetBrake = visible && state.braking ? 1 : 0;
  const targetRelease = visible && rightHandBusy ? 1 : 0;

  const throttleTwist = prev.throttleTwist + (targetThrottle - prev.throttleTwist) * alphaFast;
  const brakePull = prev.brakePull + (targetBrake - prev.brakePull) * alphaFast;
  const rightRelease = prev.rightRelease + (targetRelease - prev.rightRelease) * alphaMed;

  return {
    visible,
    rightVisible: visible && rightRelease < 0.88,
    // Twisting a real motorcycle throttle rolls the wrist back (toward rider): positive X rotation in local space (+Z fwd)
    rightWristTwistX: throttleTwist * 0.34,
    // Pulling brake levers curls the index/middle fingers downward/back toward the grip
    brakeFingerCurlX: 0.08 + brakePull * 0.42,
    // Levers sweep back (-Z) toward the grip when squeezed
    brakeLeverPullY: brakePull * 0.24,
    rightDropY: -rightRelease * 0.22,
    nextState: { throttleTwist, brakePull, rightRelease },
  };
}

export class RiderHandlebarHands {
  public readonly root = new THREE.Group();
  public readonly leftHandPivot = new THREE.Group();
  public readonly rightHandPivot = new THREE.Group();
  public readonly leftBrakeFingers = new THREE.Group();
  public readonly rightBrakeFingers = new THREE.Group();
  public readonly leftBrakeLever: THREE.Group;
  public readonly rightBrakeLever: THREE.Group;

  private animState: RiderHandAnimState = { throttleTwist: 0, brakePull: 0, rightRelease: 0 };

  constructor(handlebarGroup: THREE.Group, chromeMat: THREE.Material) {
    this.root.name = 'rider_handlebar_hands';
    this.root.visible = false;

    // Chrome brake levers stay mounted on the handlebar even when parked
    this.leftBrakeLever = buildBrakeLever(1, chromeMat);
    this.rightBrakeLever = buildBrakeLever(-1, chromeMat);
    handlebarGroup.add(this.leftBrakeLever, this.rightBrakeLever);

    // Left gloved hand + sleeve (grip center at +0.35, 1.12, -0.22)
    this.leftHandPivot.position.set(0.35, 1.12, -0.22);
    this.leftHandPivot.add(buildOneHandMesh(1));
    this.leftBrakeFingers.position.set(0, 0.025, 0.012);
    this.leftBrakeFingers.add(buildBrakeFingersMesh(1));
    this.leftHandPivot.add(this.leftBrakeFingers);

    // Right gloved hand + sleeve (grip center at -0.35, 1.12, -0.22)
    this.rightHandPivot.position.set(-0.35, 1.12, -0.22);
    this.rightHandPivot.add(buildOneHandMesh(-1));
    this.rightBrakeFingers.position.set(0, 0.025, 0.012);
    this.rightBrakeFingers.add(buildBrakeFingersMesh(-1));
    this.rightHandPivot.add(this.rightBrakeFingers);

    this.root.add(this.leftHandPivot, this.rightHandPivot);
    excludeFromMirrors(this.root);
    handlebarGroup.add(this.root);
  }

  public sync(state: ScooterState, dt: number, rightHandBusy = false): void {
    const pose = computeRiderHandPose(state, this.animState, dt, rightHandBusy);
    this.animState = pose.nextState;

    this.root.visible = pose.visible;
    this.leftBrakeLever.rotation.y = pose.brakeLeverPullY;
    this.rightBrakeLever.rotation.y = -pose.brakeLeverPullY;

    if (!pose.visible) return;

    this.leftBrakeFingers.rotation.x = pose.brakeFingerCurlX;
    this.rightBrakeFingers.rotation.x = pose.brakeFingerCurlX;

    this.rightHandPivot.visible = pose.rightVisible;
    this.rightHandPivot.position.set(-0.35, 1.12 + pose.rightDropY, -0.22);
    this.rightHandPivot.rotation.x = pose.rightWristTwistX;
  }
}
