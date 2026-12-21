import { FramePacer, InputActivity, targetFps } from './PowerSaver';
import { BusLaneWatch, SchoolZoneWatch } from './specialLanes';
import { ParkingWatch, type ParkSpot } from './parkingEnforcement';
import { GraphicsRuntime } from './GraphicsRuntime';
import { LowFpsWatch } from './graphicsGuard';
import { makeStaticContainer, skipHiddenChildrenInMatrixUpdates } from '../world/renderLayers';
import { PerfMonitor } from './PerfMonitor';
import { applyGameClock } from './clockSync';
import { activeRoadProximity } from '../world/roadProximity';
import { RiderAlertMonitor, SafeStopTracker } from './riderAlerts';
import type { SpeedCameraTriggerEvent } from '../world/RoadHazardManager';
import {
  SidewalkRidingMonitor,
  WrongWayMonitor,
  TICKET_RATING_PENALTY,
} from './trafficViolations';

import { GAME_MINUTES_PER_SECOND } from './GameClock';
import { CORRIDOR_ORIGIN_Y } from '../world/CorridorRoom';
import { ScooterInput } from '../vehicle/ScooterPhysics';
import { GameContext } from './GameContext';
import type { RoadProximityGrid } from '../world/roadProximity';
import { stepWorldFrame } from './frame/worldFrame';
import { stepPhysicsFrame } from './frame/physicsFrame';
import { stepDeliveryFrame } from './frame/deliveryFrame';
import { stepVisualsFrame } from './frame/visualsFrame';
import { stepGuidanceFrame } from './frame/guidanceFrame';

/** Game-flow hooks the per-frame loop needs from main.ts */
export interface GameLoopHooks {
  /** Live set of held key codes from installKeyboardInput */
  pressed: Set<string>;
  exitCorridorToStreet: () => void;
  isPlayerNearCargoBox: () => boolean;
  /** True once the MEET_FACE customer NPC has taken the food bag */
  isNpcHoldingFoodBag: () => boolean;
  /** Dynamic resolution + shadow scheduling */
  graphics: GraphicsRuntime;
  /** True when software WebGL rendering (e.g. Chrome acceleration disabled) was detected at startup */
  softwareWebGl?: boolean;
  /** Fired at most once when sustained low FPS is measured during active play */
  onLowFps?: (avgFps: number) => void;
}

/** Long-lived helpers the per-frame stages share (created once in startGameLoop) */
export interface LoopState {
  roadProximity: RoadProximityGrid;
  sidewalkMonitor: SidewalkRidingMonitor;
  /** Riding against a one-way street */
  wrongWayMonitor: WrongWayMonitor;
  /** The scooter left standing (주정차 단속) and the kind of spot of this stop */
  parkingWatch: ParkingWatch;
  parkSpotAt: { x: number; z: number; spot: ParkSpot } | null;
  /** The rider has ridden this session (parking enforcement starts then) */
  hasRidden: boolean;
  /** 어린이보호구역 / 버스전용차로 */
  schoolZoneWatch: SchoolZoneWatch;
  busLaneWatch: BusLaneWatch;
  riderAlerts: RiderAlertMonitor;
  /** Follows each warning: stopping / slowing in time counts as a safe stop */
  safeStops: SafeStopTracker;
  /** Reused id buffer for nearby signals */
  nearSignalIds: number[];
  issuePatrolTicket: (ticket: SpeedCameraTriggerEvent, what: string) => void;
  NEUTRAL_SCOOTER_INPUT: ScooterInput;
  perf: PerfMonitor;
  /** The "wading is slow" hint was shown this session */
  wadingHintShown: boolean;
  /** The bridge crosswind hint was shown this session */
  windHintShown: boolean;
  /** The "how to ride ice" tip was shown this session (first fall on ice) */
  iceTipShown: boolean;
}

/** This frame's basics, computed once at the top of the frame */
export interface FrameState {
  dt: number;
  elapsed: number;
  inCorridor: boolean;
  isRiding: boolean;
  /** A modal / menu holds the controls */
  movementBlocked: boolean;
}

/** Upper bound for simulated & rendered frames per second */
export const MAX_FPS = 60;

/** Starts the requestAnimationFrame loop: simulation step for every system, then rendering */
export function startGameLoop(ctx: GameContext, hooks: GameLoopHooks): void {
  const { renderer, scene, camera, world, traffic, pedestrians, roadHazards, delivery, scooterPhysics, scooterMesh, playerCtrl, audio, hud, modalUi, districtUi, onboardingSettings } = ctx;

  const NEUTRAL_SCOOTER_INPUT: ScooterInput = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    handbrake: false,
  };

  const roadProximity = activeRoadProximity();
  const sidewalkMonitor = new SidewalkRidingMonitor();
  const wrongWayMonitor = new WrongWayMonitor();
  const riderAlerts = new RiderAlertMonitor();
  const safeStops = new SafeStopTracker();
  const nearSignalIds: number[] = [];
  /** Red-light / sidewalk ticket written by a patrol car: fine, rider rating, siren and the ticket card */
  const issuePatrolTicket = (ticket: SpeedCameraTriggerEvent, what: string) => {
    const res = delivery.applyTrafficTicket(ticket.fine, TICKET_RATING_PENALTY, ticket.kind === 'patrol_sidewalk' ? 'sidewalk' : 'signal');
    audio.playPoliceSiren();
    hud.triggerSpeedCameraFlash();
    hud.showFineTicketPopup(ticket);
    hud.showToast(
      `🚓 ${ticket.label} 현장 단속! (${what}) 과태료 -₩${res.fine.toLocaleString()} · 신뢰 평점 ${res.newRating.toFixed(1)}`,
      4600
    );
  };

  let lastTime = performance.now();
  let elapsed = 0;

  scene.matrixWorldAutoUpdate = false;
  // Containers that never move: keep them from force-updating every descendant each frame
  for (const c of [scene, traffic.root, pedestrians.root, roadHazards.root]) makeStaticContainer(c);
  world.markStaticContainers();
  skipHiddenChildrenInMatrixUpdates(pedestrians.root);
  skipHiddenChildrenInMatrixUpdates(roadHazards.root);

  // F9 / ?perf=1 profiler overlay, `window.__perf.benchmark()` for A/B measurements
  const perf = new PerfMonitor(renderer);
  perf.setSun(world.sunLight);
  perf.setSceneInfo((): Record<string, string | number> => {
    const st = world.streamingStats;
    const p = playerCtrl.state;
    const g = hooks.graphics;
    const renderW = Math.round(window.innerWidth * g.pixelRatio);
    const renderH = Math.round(window.innerHeight * g.pixelRatio);
    const gfx = {
      해상도: `${renderW}×${renderH} (${g.pixelRatio.toFixed(2)}x${g.autoResolution ? ' 자동' : ''})`,
      목표fps: currentTargetFps < MAX_FPS ? `${currentTargetFps} (절전)` : `${currentTargetFps}`,
      그림자: g.profile.shadows ? `${g.profile.shadowMapSize}px/${g.profile.shadowInterval}f` : '끔',
      ...(hooks.softwareWebGl ? { 렌더러: '소프트웨어(가속 꺼짐)' } : {}),
    };
    return st
      ? { ...gfx, 청크: st.built, 건물: st.buildings, 위치: `${Math.round(p.x)},${Math.round(p.z)}` }
      : { ...gfx, 위치: `${Math.round(p.x)},${Math.round(p.z)}` };
  });
  (window as unknown as { __perf: PerfMonitor }).__perf = perf;
  const loop: LoopState = { roadProximity, sidewalkMonitor, wrongWayMonitor, parkingWatch: new ParkingWatch(), parkSpotAt: null, hasRidden: false, schoolZoneWatch: new SchoolZoneWatch(), busLaneWatch: new BusLaneWatch(), riderAlerts, safeStops, nearSignalIds, issuePatrolTicket, NEUTRAL_SCOOTER_INPUT, perf, wadingHintShown: false, windHintShown: false, iceTipShown: false };
  // 60fps cap: phase-accumulating pacer keeps 60fps on 60/75/120/144/165/240Hz displays without
  // dropping 144Hz to 48fps or 75Hz to 37.5fps while still skipping redundant high-Hz callbacks.
  const pacer = new FramePacer();
  let lastFrameAt = -Infinity;
  // Idle / menu power saving: 30fps while nothing needs 60 (decided at the end of each frame)
  const activity = new InputActivity();
  let currentTargetFps = MAX_FPS;
  let prevTargetFps = MAX_FPS;
  const lowFpsWatch = new LowFpsWatch();
  if (hooks.softwareWebGl) lowFpsWatch.dismiss();
  (window as unknown as { __power: () => number }).__power = () => currentTargetFps;
  // debug handle (automated checks): the loop's monitors, e.g. parking enforcement
  (window as unknown as { __kdsLoop: LoopState }).__kdsLoop = loop;

  function animate(now: number): void {
    requestAnimationFrame(animate);
    // Fresh input while power-saving -> render at the 60fps pace right away (no 33ms wait)
    const pace = activity.secondsSince(now) < 0.1 ? MAX_FPS : currentTargetFps;
    if (!pacer.shouldRender(now, pace)) return;
    const frameIntervalMs = lastFrameAt > 0 ? now - lastFrameAt : 16.7;
    lastFrameAt = now;
    perf.beginFrame(now);

    const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
    lastTime = now;
    elapsed += dt;

    // Game time of day: dusk / dawn lighting, night surcharge, rush-hour demand (1 real s = 1 game min)
    ctx.clock.advance(dt);
    applyGameClock(ctx, true, dt * GAME_MINUTES_PER_SECOND);

    const inCorridor = playerCtrl.state.inCorridor;
    const isRiding = playerCtrl.state.mode === 'riding';
    const movementBlocked =
      modalUi.isBlockingMovement() || onboardingSettings.isSettingsOpen || districtUi.isOpen;

    const f: FrameState = { dt, elapsed, inCorridor, isRiding, movementBlocked };
    stepWorldFrame(ctx, hooks, loop, f);
    perf.lap('hazards');
    stepPhysicsFrame(ctx, hooks, loop, f);
    perf.lap('physics');
    const navPlan = stepDeliveryFrame(ctx, hooks, loop, f);
    perf.lap('delivery/nav');
    stepVisualsFrame(ctx, hooks, loop, f, navPlan);
    stepGuidanceFrame(ctx, hooks, loop, f, navPlan);
    perf.lap('hud/phone');
    // Update all world matrices ONCE per frame; the mirror passes and the main pass reuse them
    // (renderer.render() would otherwise traverse the whole scene again for every pass)
    scene.updateMatrixWorld();
    perf.lap('matrices');
    // Only render scooter mirrors when outdoors & riding
    // Shadow refresh schedule + dynamic resolution (driven by the measured GPU frame time)
    // Fallback (no GPU timer) uses the frame interval: discount the deliberate 30fps power-save gap
    const pacedInterval = currentTargetFps < MAX_FPS ? frameIntervalMs - (1000 / currentTargetFps - 1000 / MAX_FPS) : frameIntervalMs;
    hooks.graphics.frame(dt, perf.gpuFrameMs, pacedInterval, perf.isBenchmarking);
    const skipMirrorsForSoftwareLow =
      Boolean(hooks.softwareWebGl) && onboardingSettings.settings.graphicsQuality === 'low';
    if (!inCorridor && isRiding && !perf.flags.skipMirrors && !skipMirrorsForSoftwareLow) {
      perf.gpuBegin('mirrors');
      scooterMesh.renderMirrors(renderer, scene, scooterPhysics.state);
      perf.gpuEnd();
    } else {
      perf.clearGpuLatest('mirrors');
    }
    perf.lap('mirrors');

    void CORRIDOR_ORIGIN_Y;
    perf.gpuBegin('main');
    renderer.render(scene, camera);
    perf.gpuEnd();
    perf.lap('render');
    perf.endFrame();

    const lowFpsHit = lowFpsWatch.step({
      dtSec: dt,
      frameIntervalMs,
      active:
        prevTargetFps >= MAX_FPS &&
        currentTargetFps >= MAX_FPS &&
        !perf.isMeasuring &&
        !document.hidden &&
        onboardingSettings.settings.graphicsQuality !== 'low',
    });
    if (lowFpsHit) hooks.onLowFps?.(lowFpsHit.avgFps);

    prevTargetFps = currentTargetFps;
    currentTargetFps = targetFps({
      enabled: onboardingSettings.settings.powerSaving && !perf.isMeasuring,
      photoMode: modalUi.activeModal === 'camera',
      menuOpen: movementBlocked,
      phoneZoomed: hud.phoneMap.isZoomed,
      moving:
        Math.abs(scooterPhysics.state.speed) > 0.3 ||
        playerCtrl.state.moveSpeed > 0.1 ||
        playerCtrl.state.mode === 'knockdown',
      secondsSinceInput: activity.secondsSince(now),
    });
  }

  requestAnimationFrame(animate);
}
