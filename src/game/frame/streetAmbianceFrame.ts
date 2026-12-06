/** Outdoor street life, ambiance visuals, curb physics, 119 ambulance, street audio & landmark stamps */
import type { GameContext } from '../GameContext';
import type { FrameState, LoopState } from '../gameLoop';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { StreetAudioTracker } from '../streetAudio';
import { landmarkStampBook } from '../landmarkStampBook';
import { CurbStepTracker } from '../curbElevation';

interface AmbianceTrackers {
  streetAudio: StreetAudioTracker;
  curb: CurbStepTracker;
  stampCheckTimer: number;
  blinkerPhase: number | undefined;
}

const trackersByLoop = new WeakMap<LoopState, AmbianceTrackers>();
let cachedSignalIds: number[] | null = null;

function getTrackers(loop: LoopState): AmbianceTrackers {
  let t = trackersByLoop.get(loop);
  if (!t) {
    t = {
      streetAudio: new StreetAudioTracker(),
      curb: new CurbStepTracker(),
      stampCheckTimer: 0,
      blinkerPhase: undefined,
    };
    trackersByLoop.set(loop, t);
  }
  return t;
}

function nearestSignalDist(x: number, z: number): number {
  const nodes = ACTIVE_MAP_DATA.nodes;
  if (!cachedSignalIds) cachedSignalIds = nodes.filter((n) => n.isSignal).map((n) => n.id);
  let bestSq = 900; // 30m cutoff
  for (const id of cachedSignalIds) {
    const n = nodes[id];
    const dSq = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (dSq < bestSq) bestSq = dSq;
  }
  return bestSq < 900 ? Math.sqrt(bestSq) : Infinity;
}

/** Runs outdoor street ambiance, curb elevation, blinker relay, 119 ambulance, street audio & landmark stamps */
export function stepStreetAmbiance(ctx: GameContext, loop: LoopState, f: FrameState): void {
  const { world, traffic, delivery, scooterPhysics, playerCtrl, audio, hud } = ctx;
  const { dt, elapsed, isRiding } = f;
  const trackers = getTrackers(loop);

  const rx = isRiding ? scooterPhysics.state.x : playerCtrl.state.x;
  const rz = isRiding ? scooterPhysics.state.z : playerCtrl.state.z;

  const startled = world.updateStreamStrollers(
    dt,
    rx,
    rz,
    isRiding && !scooterPhysics.state.crashed ? scooterPhysics.state : undefined,
  );
  if (startled > 0) audio.playPedestrianStartle();

  const ambWorld = world.ambiance;
  ambWorld.updateBusStopPassengers(dt, rx, rz, false, traffic.getDwellingBuses());
  const activeShopIds = new Set(delivery.activeMissions.map((m) => m.order.shop.id));
  ambWorld.updateStoreRiders(dt, rx, rz, false, activeShopIds);
  ambWorld.updateNightLandmarkLights(rx, rz, false);
  world.streetLivingProps?.setNightness(world.sky.currentNightness, elapsed);
  ambWorld.updateSkyDome(elapsed, rx, rz, false);
  ambWorld.updateStreetStalls(dt, rx, rz, false);
  ambWorld.updateGroundSignalLeds(traffic.signalState, elapsed, ctx.weather.rainIntensity, rx, rz, false);
  ambWorld.updateWetSpray(dt, false, isRiding, ctx.weather.rainIntensity, scooterPhysics.state);

  // Physical 1st-person sidewalk curb step-up & scooter curb-hop jolt / drag
  const spCur = scooterPhysics.state;
  const curbRes = trackers.curb.step(
    dt,
    false,
    isRiding,
    loop.roadProximity.curbOffset(playerCtrl.state.x, playerCtrl.state.z),
    loop.roadProximity.curbOffset(spCur.x, spCur.z),
    spCur.speed,
  );
  ctx.camController.curbEyeLift = curbRes.eyeLiftY;
  ctx.scooterMesh.curbLiftY = curbRes.scooterLiftY;
  if (curbRes.curbHopJolt > 0) {
    ctx.camController.triggerRoadJolt(curbRes.curbHopJolt);
    audio.playSpeedBumpThud(curbRes.curbHopJolt * 0.7);
    if (curbRes.climbedUp) {
      spCur.speed *= 0.88;
    }
    if (curbRes.hardCurbHit) {
      hud.showToast('⚠️ 보도블록 턱 충격! 인도로 올라갈 때는 속도를 줄이세요', 2600);
    }
  }

  // Motorcycle turn-signal / hazard flasher relay click ("똑딱-똑딱") synced to 2.5Hz blink phase
  const sp = scooterPhysics.state;
  const blinkerActive = isRiding && !sp.crashed && (sp.leftBlinker || sp.rightBlinker || sp.hazard);
  if (blinkerActive) {
    const phase = Math.floor(elapsed * 2.5) % 2;
    if (trackers.blinkerPhase !== undefined && trackers.blinkerPhase !== phase) {
      audio.playBlinkerRelayClick(phase === 0);
    }
    trackers.blinkerPhase = phase;
  } else {
    trackers.blinkerPhase = undefined;
  }

  // Korean 119 ambulance: siren audio + yield-to-emergency bonus
  const amb = ambWorld.updateAmbulance(dt, elapsed, false, {
    x: rx,
    z: rz,
    heading: isRiding ? scooterPhysics.state.heading : playerCtrl.state.heading,
    speedMps: isRiding ? scooterPhysics.state.speed : 0,
    isRiding,
  });
  if (amb.sirenVol !== null) audio.playAmbulanceSiren(amb.sirenVol);
  if (amb.approachingWarning) {
    hud.showToast('🚑 119 구급차 접근 중! 감속하거나 갓길로 양보해 주세요', 3200);
  }
  if (amb.yieldedBonus > 0) {
    delivery.awardBonus(amb.yieldedBonus);
    const safe = delivery.recordSafeStop();
    audio.playGoalSparkle();
    hud.showToast(
      `🚑 119 구급차 양보 완료! 모범 라이더 보너스 +₩${amb.yieldedBonus.toLocaleString()} (★ ${safe.newRating.toFixed(1)})`,
      4000,
    );
    hud.phoneMap.notify('🚑', '뱅크', `119 구급차 양보 보너스 +₩${amb.yieldedBonus.toLocaleString()}`);
  }

  // Street & riding audio realism: bridge joint clunk, heavy vehicle Doppler pass-by, crosswalk acoustic chirp
  const onBridge =
    isRiding &&
    world.roadStructures.structureAt(scooterPhysics.state.x, scooterPhysics.state.z, scooterPhysics.state.heading) ===
      'bridge';
  const sigAxis = traffic.signalState.ns === 'green' ? 'ns' : traffic.signalState.ew === 'green' ? 'ew' : null;
  const ev = trackers.streetAudio.step({
    dt,
    inCorridor: false,
    isRiding,
    x: rx,
    z: rz,
    heading: isRiding ? scooterPhysics.state.heading : playerCtrl.state.heading,
    speedMps: isRiding ? scooterPhysics.state.speed : 0,
    onBridge,
    heavyVehicles: traffic.getHeavyVehicles(),
    nearestSignalDist: nearestSignalDist(rx, rz),
    signalGreenAxis: sigAxis,
  });
  if (ev.bridgeJointSpeed !== null) {
    audio.playBridgeJointClunk(ev.bridgeJointSpeed);
    ctx.camController.triggerRoadJolt(Math.min(0.65, ev.bridgeJointSpeed / 22));
  }
  if (isRiding && !sp.crashed && Math.abs(sp.lastLongAccel) > 10.8 && Math.abs(sp.speed) > 4.5) {
    ctx.camController.triggerRoadJolt(0.28);
  }
  if (ev.heavyPassIntensity !== null) audio.playHeavyPassBy(ev.heavyPassIntensity);
  if (ev.crosswalkChirp) audio.playCrosswalkChirp(ev.crosswalkChirp.variant, ev.crosswalkChirp.vol);

  // Suwon Landmark Rider Stamp Book auto-discovery (throttled ~0.4s)
  trackers.stampCheckTimer -= dt;
  if (trackers.stampCheckTimer <= 0) {
    trackers.stampCheckTimer = 0.4;
    const found = landmarkStampBook.checkVisit(rx, rz, world.landmarks);
    if (found) {
      const totalBonus = found.bonus + found.completedAllBonus;
      delivery.awardBonus(totalBonus);
      audio.playGoalSparkle();
      const completeNote =
        found.completedAllBonus > 0
          ? ` 🎉 수원 12대 명소 완주 보너스 +₩${found.completedAllBonus.toLocaleString()}!`
          : '';
      hud.showToast(
        `🗺️ 수원 명소 도감 스탬프! [${found.spot.icon} ${found.spot.title}] (${found.collected}/${found.total}) +₩${found.bonus.toLocaleString()}${completeNote}`,
        4800,
      );
      hud.phoneMap.notify(
        '🗺️',
        '뱅크',
        `명소 스탬프 획득 · ${found.spot.title} (${found.collected}/${found.total}) +₩${totalBonus.toLocaleString()}`,
      );
    }
  }
}
