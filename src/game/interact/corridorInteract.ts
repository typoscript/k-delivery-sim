import type { InteractEnv } from './interactEnv';
import { MIXUP_CLAIM_DEDUCTION } from '../../delivery/bagMixup';
import { MIN_STAMINA_FOR_STAIRS } from '../../world/corridor/elevatorRush';

/** Inside the building: elevator buttons, emergency stairs, the stairwell, the target door, leaving */
export function interactInCorridor(env: InteractEnv): void {
  const { corridorRoom, delivery, playerCtrl, audio, hud, modalUi } = env.ctx;
  const { state, useEmergencyStairsUp, exitCorridorToStreet, finalizeCorridorSettlement } = env;
  const cm = delivery.getCorridorMission();
  const tm = delivery.getCorridorTargetMission();
  if (!cm || !tm) return;
  const isWrongBag = cm.order.id !== tm.order.id;

  // 0. Real 3D Apartment Elevator Controls & Low-Floor (2F-4F) Emergency Stairs!
  if (!corridorRoom.isVillaMode) {
    const inCabin = corridorRoom.isInsideElevatorCabin(playerCtrl.state.x, playerCtrl.state.z);
    const nearStairs = corridorRoom.isNearEmergencyStairs(playerCtrl.state.x, playerCtrl.state.z);

    if (corridorRoom.elevatorPhase === 'moving_up' || corridorRoom.elevatorPhase === 'moving_down') {
      hud.showToast(`🛗 엘리베이터 이동 중... (현재 ${corridorRoom.elevatorCurrentFloor}층)`, 1600);
      return;
    }

    // 1F Peak-Hour Waiting Lobby: either take the left green emergency stairs (2F-4F) or board when doors open
    if (corridorRoom.elevatorPhase === 'waiting_1f' || corridorRoom.elevatorPhase === 'doors_open_1f') {
      if (nearStairs) {
        useEmergencyStairsUp();
        return;
      }
      if (inCabin && corridorRoom.elevatorPhase === 'doors_open_1f') {
        if (corridorRoom.startElevatorRideUp()) {
          audio.playKeypadBeep(true);
          audio.playElevatorDoorSlide();
          audio.setElevatorHum(true);
          hud.showToast(`🛗 ${corridorRoom.elevatorTargetFloor}층 버튼을 눌렀습니다! 문이 닫히고 올라갑니다...`, 2800);
        }
        return;
      }
      if (corridorRoom.elevatorPhase === 'waiting_1f') {
        const cur = corridorRoom.elevatorCurrentFloor;
        hud.showToast(
          corridorRoom.canUseEmergencyStairs()
            ? `🔥 피크타임 대기 중 (현재 ${cur}층 ▼ 1층 이동) · 왼쪽 🏃 비상계단 문에서 [E]로 바로 올라갈 수 있습니다!`
            : `🔥 피크타임 엘리베이터가 ${cur}층에서 1층으로 내려오고 있습니다... 잠시만 기다려주세요`,
          2800,
        );
      } else {
        hud.showToast('🚶 엘리베이터 문이 열렸습니다! 안으로 걸어 들어가 [E]를 눌러 층수 버튼을 누르세요', 2600);
      }
      return;
    }

    if (inCabin && corridorRoom.elevatorPhase === 'idle_1f') {
      if (corridorRoom.startElevatorRideUp()) {
        audio.playKeypadBeep(true);
        audio.playElevatorDoorSlide();
        audio.setElevatorHum(true);
        hud.showToast(`🛗 ${corridorRoom.elevatorTargetFloor}층 버튼을 눌렀습니다! 문이 닫히고 올라갑니다...`, 2800);
      }
      return;
    }
  }

  if (cm.phase === 'in_corridor') {
    if (!corridorRoom.isNearTargetDoor(playerCtrl.state.x, playerCtrl.state.z, playerCtrl.state.y)) {
      hud.showToast(
        corridorRoom.isVillaMode
          ? `🪜 원룸·빌라 계단을 올라 ${tm.order.unitNumber} 현관문 앞으로 가까이 가세요`
          : `${tm.order.unitNumber} 현관문 앞으로 가까이 가세요`,
      );
      return;
    }

    const inst = tm.order.deliveryInstruction;
    hud.stowPhoneToPocket();

    if (inst === 'PHOTO_DOOR' || inst === 'QUIET_DOOR') {
      // Branch 1 / 4: PHOTO_DOOR or QUIET_DOOR (아기 수면 벨 금지 -> silent placement + camera viewfinder)
      corridorRoom.placeFoodOnTargetMat();
      delivery.placeFoodAtDoor();
      if (inst === 'PHOTO_DOOR') audio.playCargoBoxSound();
      modalUi.openCameraViewfinder(tm.order);
      hud.showToast(
        isWrongBag
          ? `🚨 어라?! 발매트에 놓은 봉투 전표가 [#${cm.order.orderNumber}]입니다! 뷰파인더를 확인하고 [E]/[Esc]로 다시 챙기세요!`
          : inst === 'QUIET_DOOR'
            ? '🍼 아기가 깨지 않게 살며시 내려놓았습니다! [Space]로 무음 인증 사진을 찍으세요 (+₩500 배려 팁)'
            : '📸 음식을 발매트에 내려놓았습니다! [Space]로 인증 사진을 찍으세요',
        3600,
      );
      return;
    }

    if (inst === 'KNOCK_DOOR') {
      // Branch 2: KNOCK_DOOR -> knock sound ("똑똑똑") -> auto place food on mat
      delivery.startKnockDelivery();
      audio.playDoorKnockSound();
      corridorRoom.placeFoodOnTargetMat();
      if (isWrongBag) {
        hud.showToast('✊ 똑똑똑! 문 앞에 음식을 내려놓았습니다...', 1600);
        window.setTimeout(() => {
          const cur = delivery.getCorridorMission();
          if (!cur || cur.phase !== 'knock_waiting') return;
          audio.playKeypadBeep(false);
          delivery.recordMixupClaim(tm, cm);
          corridorRoom.pickupFoodFromTargetMat();
          delivery.returnWrongBagFromCorridor();
          hud.showToast(
            `🚨 오배달 클레임! ${tm.order.unitNumber} 고객이 다른 집 봉투([#${cm.order.orderNumber}])를 발견했습니다 (-₩${MIXUP_CLAIM_DEDUCTION.toLocaleString()} 차감) — 회수했으니 1층 배달통에서 [#${tm.order.orderNumber}]로 바꿔 오세요!`,
            5200,
          );
        }, 1600);
        return;
      }
      hud.showToast('✊ 똑똑똑! 문 앞에 음식을 내려놓았습니다... (3초 후 배달 완료)', 3100);
      window.setTimeout(() => {
        const cur = delivery.getCorridorMission();
        if (cur && cur.phase === 'knock_waiting') {
          finalizeCorridorSettlement();
        }
      }, 3000);
      return;
    }

    if (inst === 'MEET_FACE') {
      // Branch 3: MEET_FACE -> intercom bell ("누구세요? 배달이요!") -> 70° door open -> 3D NPC checks/takes food!
      state.npcTookFoodBag = false;
      delivery.startMeetFaceDelivery();
      corridorRoom.triggerIntercomRing();
      audio.playIntercomBellAndVoice();
      hud.showToast('🔔 딩동! 고객: "누구세요?" — 라이더: "배달이요!"', 2400);

      window.setTimeout(() => {
        const cur = delivery.getCorridorMission();
        if (!cur || cur.phase !== 'meet_waiting') return;
        corridorRoom.openTargetDoorForNpc();
      }, 780);

      if (isWrongBag) {
        window.setTimeout(() => {
          const cur = delivery.getCorridorMission();
          if (!cur || cur.phase !== 'meet_waiting') return;
          audio.playKeypadBeep(false);
          delivery.recordMixupClaim(tm, cm);
          hud.showToast(
            `🚨 고객: "어?! 저희 집 음식(#${tm.order.orderNumber}) 아닌데요?! 봉투에 #${cm.order.orderNumber}라고 적혀 있어요!" (-₩${MIXUP_CLAIM_DEDUCTION.toLocaleString()} 클레임)`,
            4600,
          );
        }, 1550);

        window.setTimeout(() => {
          const cur = delivery.getCorridorMission();
          if (!cur || cur.phase !== 'meet_waiting') return;
          corridorRoom.closeTargetDoorAfterReject();
          delivery.returnWrongBagFromCorridor();
          hud.showToast(
            `🛍️ 1층으로 내려가 오토바이 배달통에서 [#${tm.order.orderNumber}] 봉투로 바꿔 오세요!`,
            4000,
          );
        }, 2400);
        return;
      }

      window.setTimeout(() => {
        const cur = delivery.getCorridorMission();
        if (!cur || cur.phase !== 'meet_waiting') return;
        state.npcTookFoodBag = true;
        corridorRoom.triggerNpcReceiveFood();
        audio.playCargoBoxSound();
        hud.showToast('🙋 고객이 음식을 직접 수령했습니다! "감사합니다, 수고하세요~"', 2200);
      }, 1620);

      window.setTimeout(() => {
        const cur = delivery.getCorridorMission();
        if (!cur || cur.phase !== 'meet_waiting') return;
        corridorRoom.retreatNpcSlightly();
        finalizeCorridorSettlement();
      }, 2850);
      return;
    }
    return;
  }

  if (cm.phase === 'corridor_exit') {
    if (corridorRoom.isVillaMode) {
      if (corridorRoom.isNearElevator(playerCtrl.state.x, playerCtrl.state.z, playerCtrl.state.y)) {
        exitCorridorToStreet();
      } else {
        hud.showToast('🪜 계단을 내려와 원룸·빌라 1층 현관 출구 앞으로 이동해서 [E]를 누르세요');
      }
      return;
    }

    // Real 3D Apartment Elevator Descent OR Low-Floor (2F-4F) Emergency Stairs Exit!
    const inCabin = corridorRoom.isInsideElevatorCabin(playerCtrl.state.x, playerCtrl.state.z);
    const nearStairs = corridorRoom.isNearEmergencyStairs(playerCtrl.state.x, playerCtrl.state.z);
    if (nearStairs) {
      if (!corridorRoom.canUseEmergencyStairs()) {
        hud.showToast(
          `🪜 ${corridorRoom.elevatorTargetFloor}층에서는 비상계단으로 내려가기엔 너무 높습니다! 엘리베이터를 호출하세요`,
          3400,
        );
      } else if (playerCtrl.state.stamina < MIN_STAMINA_FOR_STAIRS) {
        hud.showToast('😮‍💨 체력이 부족합니다! 잠시 숨을 돌리거나 엘리베이터를 이용하세요', 3000);
      } else {
        exitCorridorToStreet(true);
      }
      return;
    }

    if (inCabin) {
      if (corridorRoom.startElevatorRideDown()) {
        audio.playKeypadBeep(true);
        audio.playElevatorDoorSlide();
        audio.setElevatorHum(true);
        hud.showToast('🛗 1층 버튼을 눌렀습니다! 문이 닫히고 1층 로비로 내려갑니다...', 2800);
      }
    } else if (corridorRoom.isNearElevator(playerCtrl.state.x, playerCtrl.state.z, playerCtrl.state.y)) {
      if (corridorRoom.elevatorPhase === 'calling_exit') {
        hud.showToast(
          corridorRoom.canUseEmergencyStairs()
            ? `🛗 엘리베이터가 ${corridorRoom.elevatorCurrentFloor}층 → ${corridorRoom.elevatorTargetFloor}층으로 이동 중... (왼쪽 🏃 비상계단으로 바로 하강 가능!)`
            : `🛗 엘리베이터가 ${corridorRoom.elevatorCurrentFloor}층에서 ${corridorRoom.elevatorTargetFloor}층으로 이동 중입니다...`,
          2600,
        );
      } else if (!corridorRoom.isElevatorDoorsOpen()) {
        const res = corridorRoom.openElevatorForExit(delivery.demandPhase.isPeak);
        if (res) {
          audio.playKeypadBeep(true);
          if (res === 'calling') {
            hud.showToast(
              corridorRoom.canUseEmergencyStairs()
                ? `🔥 엘리베이터 호출! 현재 ${corridorRoom.elevatorCurrentFloor}층에서 이동 중 · 왼쪽 🏃 비상계단으로 바로 내려갈 수도 있습니다`
                : `🔥 엘리베이터 호출! 현재 ${corridorRoom.elevatorCurrentFloor}층에서 ${corridorRoom.elevatorTargetFloor}층으로 이동 중입니다...`,
              3800,
            );
          } else {
            audio.playElevatorDing();
            audio.playElevatorDoorSlide();
            hud.showToast('🛗 엘리베이터 문이 열립니다! 안으로 걸어 들어가 [E]로 1층 버튼을 누르세요', 3400);
          }
        }
      } else {
        hud.showToast('🚶 엘리베이터 안으로 걸어 들어가 [E]를 눌러 1층으로 내려가세요', 2600);
      }
    } else {
      hud.showToast(
        corridorRoom.canUseEmergencyStairs()
          ? '복도 끝 엘리베이터 호출 [E] 또는 왼쪽 🏃 비상계단 [E]으로 1층에 내려가세요'
          : '복도 끝 엘리베이터 앞으로 이동해서 [E]로 호출하세요',
      );
    }
    return;
  }
}
