/** Per-frame stage of the game loop (gameLoop.ts calls the stages in order each frame) */
import type { GameContext } from '../GameContext';
import type { FrameState, GameLoopHooks, LoopState } from '../gameLoop';
import { stepRoadConditions } from './roadConditionsFrame';
import { stepRiderWatch } from './riderWatchFrame';
import { stepCorridorFrame } from './corridorFrame';
import { RED_LIGHT_TICKET_FINE } from '../trafficViolations';
import { PedestrianCollisionEvent } from '../../world/PedestrianManager';
import { SCOOTER_SPECS } from '../../vehicle/ScooterPhysics';
import { PLAYER_RADIUS } from '../../player/PlayerController';
import { pushOutOfBodies } from '../../world/vehicleBodies';
import { NO_GROUND_WALK_BONUS } from '../../delivery/apartmentRules';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { StreetAudioTracker } from '../streetAudio';
import { landmarkStampBook } from '../landmarkStampBook';
import { CurbStepTracker } from '../curbElevation';

const streetAudioTrackers = new WeakMap<LoopState, StreetAudioTracker>();
const stampCheckTimers = new WeakMap<LoopState, number>();
const blinkerPhases = new WeakMap<LoopState, number>();
const curbTrackers = new WeakMap<LoopState, CurbStepTracker>();
let cachedSignalIds: number[] | null = null;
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

/**
 * Outdoors: streaming, road conditions (roadConditionsFrame), traffic, pedestrians and hazards, then the rider watch
 * (riderWatchFrame: sidewalk / red-light / pedestrian warnings). Indoors: the corridor and elevator (corridorFrame).
 */
export function stepWorldFrame(ctx: GameContext, hooks: GameLoopHooks, loop: LoopState, f: FrameState): void {
  const { world, traffic, pedestrians, roadHazards, delivery, scooterPhysics, playerCtrl, audio, hud } = ctx;
  const { issuePatrolTicket, perf } = loop;
  const { dt, elapsed, inCorridor, isRiding } = f;
  if (!inCorridor) {
    // Open-world chunk streaming & prop culling around whoever is moving (rider follows the scooter)
    world.updateStreaming(
      isRiding ? scooterPhysics.state.x : playerCtrl.state.x,
      isRiding ? scooterPhysics.state.z : playerCtrl.state.z,
    );
    delivery.setReferencePosition(playerCtrl.state.x, playerCtrl.state.z);
    world.updateLobbyDoors(dt);
    const gateEvent = world.updateApartmentGates(
      dt,
      isRiding ? scooterPhysics.state.x : playerCtrl.state.x,
      isRiding ? scooterPhysics.state.z : playerCtrl.state.z,
      isRiding,
      (id) => delivery.activeMissions.some((m) => m.order.customer.id === id && m.pickedUp),
    );
    stepRoadConditions(ctx, loop, f);
    if (gateEvent) {
      hud.showToast(
        gateEvent.kind === 'blocked'
          ? `👮 경비원: "지상 차량 출입 금지 단지예요! 오토바이는 여기 밖에 세우고 걸어가세요" (도보 수당 +₩${NO_GROUND_WALK_BONUS.toLocaleString()})`
          : '👮 경비원: "배달 오셨어요? 들어가세요~" (차단기 올라감)',
        3800,
      );
      if (gateEvent.kind === 'blocked') audio.playKeypadBeep(false);
    }
    perf.lap('streaming');
    traffic.step(
      dt,
      elapsed,
      world.isNight,
      playerCtrl.state.x,
      playerCtrl.state.z,
      scooterPhysics.state.speed,
      isRiding,
      () => {
        const ticket = roadHazards.witnessTicket(
          'patrol_red_light',
          scooterPhysics.state.x,
          scooterPhysics.state.z,
          Math.abs(scooterPhysics.state.speed) * 3.6,
        );
        if (ticket) {
          issuePatrolTicket(ticket, '빨간불 교차로 진입');
          return;
        }
        const fine = delivery.applyFine(1000, 'signal');
        hud.showToast(
          fine > 0
            ? `🚨 신호 위반! 빨간불 교차로 통과 (-₩${fine.toLocaleString()}) · 순찰차에 걸리면 ₩${RED_LIGHT_TICKET_FINE.toLocaleString()}`
            : '🚨 신호 위반! 교차로 빨간불에 정지하세요!',
          3600,
        );
      },
      (carX, carZ) => {
        const relX = carX - scooterPhysics.state.x;
        const relZ = carZ - scooterPhysics.state.z;
        const leftX = Math.cos(scooterPhysics.state.heading);
        const leftZ = -Math.sin(scooterPhysics.state.heading);
        const hitSide = relX * leftX + relZ * leftZ >= 0 ? 1 : -1;
        scooterPhysics.triggerExternalCrash(hitSide);
      },
      () => {
        audio.playAiCarHorn();
        hud.showToast('📢 빵빵! 차량 차선 끼어들기 주의!', 1800);
      },
      pedestrians.agents,
      isRiding ? null : { x: scooterPhysics.state.x, z: scooterPhysics.state.z },
      (vehicleLabel) => {
        audio.playCameraApproachBeep(true);
        hud.showToast(`⚠️ 전방 ${vehicleLabel} 비상등 갓길 급정차 주의! 감속하거나 차로를 변경하세요`, 2800);
      },
    );
    // Cars never end up inside the scooter or the walking player: anything a car moved into is pushed out
    const carBodies = traffic.getCarBodies();
    const scooterOut = pushOutOfBodies(scooterPhysics.state.x, scooterPhysics.state.z, SCOOTER_SPECS.radius, carBodies);
    if (scooterOut) {
      scooterPhysics.state.x = scooterOut.x;
      scooterPhysics.state.z = scooterOut.z;
    }
    if (playerCtrl.state.mode === 'on_foot') {
      const footOut = pushOutOfBodies(playerCtrl.state.x, playerCtrl.state.z, PLAYER_RADIUS, carBodies);
      if (footOut) {
        playerCtrl.state.x = footOut.x;
        playerCtrl.state.z = footOut.z;
      }
    }
    const handlePedestrianHit = (hitEvent: PedestrianCollisionEvent) => {
      // 1. Immediate scooter slip crash (triggers heavy food damage '-55%' + rider ejection!)
      scooterPhysics.triggerExternalCrash(hitEvent.hitSide, 'pedestrian_hit');
      // 2. Immediate -₩50,000 fine/settlement & -1.0 Rider Trust Rating deduction
      const penalty = delivery.applyPedestrianAccidentPenalty();
      // 3. Emergency audio + prominent top banner ("보행자 접촉 사고 발생!")
      audio.playPedestrianAccidentAlert();
      hud.showAccidentBanner(penalty.fine, penalty.ratingLoss, penalty.newRating);
    };

    const scooterProx = {
      x: scooterPhysics.state.x,
      z: scooterPhysics.state.z,
      heading: scooterPhysics.state.heading,
      speedMps: scooterPhysics.state.speed,
      isRiding,
      crashed: scooterPhysics.state.crashed,
    };

    perf.lap('traffic');
    pedestrians.update(
      dt,
      traffic.signalState,
      playerCtrl.state.x,
      playerCtrl.state.z,
      scooterPhysics.state.x,
      scooterPhysics.state.z,
      inCorridor,
      scooterProx,
      handlePedestrianHit,
      () => {
        audio.playPedestrianStartle();
      },
      carBodies,
    );

    if (!inCorridor) {
      const rx = isRiding ? scooterPhysics.state.x : playerCtrl.state.x;
      const rz = isRiding ? scooterPhysics.state.z : playerCtrl.state.z;
      const startled = world.updateStreamStrollers(
        dt,
        rx,
        rz,
        isRiding && !scooterPhysics.state.crashed ? scooterPhysics.state : undefined,
      );
      if (startled > 0) audio.playPedestrianStartle();
      world.updateBusStopPassengers(dt, rx, rz, false, traffic.getDwellingBuses());
      const activeShopIds = new Set(delivery.activeMissions.map((m) => m.order.shop.id));
      world.updateStoreRiders(dt, rx, rz, false, activeShopIds);
      world.updateNightLandmarkLights(rx, rz, false);
      world.updateSkyDome(elapsed, rx, rz, false);
      world.updateStreetStalls(dt, rx, rz, false);
      world.updateGroundSignalLeds(traffic.signalState, elapsed, ctx.weather.rainIntensity, rx, rz, false);
      world.updateWetSpray(dt, false, isRiding, ctx.weather.rainIntensity, scooterPhysics.state);

      // Physical 1st-person sidewalk curb step-up & scooter curb-hop jolt / drag
      let curbTracker = curbTrackers.get(loop);
      if (!curbTracker) curbTrackers.set(loop, (curbTracker = new CurbStepTracker()));
      const spCur = scooterPhysics.state;
      const curbRes = curbTracker.step(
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
        const prev = blinkerPhases.get(loop);
        if (prev !== undefined && prev !== phase) {
          audio.playBlinkerRelayClick(phase === 0);
        }
        blinkerPhases.set(loop, phase);
      } else {
        blinkerPhases.delete(loop);
      }

      // Korean 119 ambulance: siren audio + yield-to-emergency bonus
      const amb = world.updateAmbulance(dt, elapsed, false, {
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
      let tracker = streetAudioTrackers.get(loop);
      if (!tracker) streetAudioTrackers.set(loop, (tracker = new StreetAudioTracker()));
      const onBridge = isRiding && world.roadStructures.structureAt(scooterPhysics.state.x, scooterPhysics.state.z, scooterPhysics.state.heading) === 'bridge';
      const sigAxis = traffic.signalState.ns === 'green' ? 'ns' : traffic.signalState.ew === 'green' ? 'ew' : null;
      const ev = tracker.step({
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
      const nextCheck = (stampCheckTimers.get(loop) ?? 0) - dt;
      if (nextCheck <= 0) {
        stampCheckTimers.set(loop, 0.4);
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
      } else {
        stampCheckTimers.set(loop, nextCheck);
      }
    }
    perf.lap('pedestrians');
    roadHazards.step(
      dt,
      elapsed,
      inCorridor,
      scooterProx,
      traffic.signalState,
      (camEv) => {
        delivery.applyFine(camEv.fine, camEv.kind === 'red_light' ? 'signal' : 'speeding');
        audio.playSpeedCameraFlash();
        hud.triggerSpeedCameraFlash();
        hud.showFineTicketPopup(camEv);
        const reason =
          camEv.kind === 'speeding'
            ? `📸 무인 과속 단속! (${camEv.measuredKmh}km/h / 제한 ${camEv.limitKmh}km/h · ${camEv.label})`
            : `📸 무인 신호위반 단속 카메라 적발! (${camEv.label})`;
        hud.showToast(`${reason} 과태료 -₩${camEv.fine.toLocaleString()}`, 4400);
      },
      (popEv) => {
        audio.playPedestrianStartle();
        hud.showToast(`⚠️ 사각지대 돌발 주의! ${popEv.hazardName} 뒤에서 보행자 갑툭튀!`, 3200);
      },
      handlePedestrianHit,
      (overSpeed) => {
        audio.playCameraApproachBeep(overSpeed);
      },
      (patrolEv) => {
        delivery.applyFine(patrolEv.fine, 'speeding');
        audio.playPoliceSiren();
        hud.triggerSpeedCameraFlash();
        hud.showFineTicketPopup(patrolEv);
        hud.showToast(
          `🚓 ${patrolEv.label} 현장 단속! (${patrolEv.measuredKmh}km/h 과속) 과태료 -₩${patrolEv.fine.toLocaleString()}`,
          4600,
        );
      },
      { x: playerCtrl.state.x, z: playerCtrl.state.z },
    );
    world.mapInfo.upcomingCamera = roadHazards.upcomingCamera;

    stepRiderWatch(ctx, loop, f);
  } else {
    ctx.camController.curbEyeLift = 0;
    stepCorridorFrame(ctx, hooks, f);
  }
}
