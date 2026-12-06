/** Corridor / stairwell enter & exit transitions and wrong-bag recovery */
import { GameContext } from '../GameContext';
import { getInstructionMeta } from '../../delivery/DeliveryManager';
import { collidesWithWorld } from '../../types';
import {
  MIN_STAMINA_FOR_STAIRS,
  stairClimbStaminaCost,
} from '../../world/corridor/elevatorRush';

export function enterElevatorToCorridor(ctx: GameContext, missionId: string): void {
  const { world, traffic, corridorRoom, weather, delivery, scooterMesh, playerCtrl, camController, audio, hud, modalUi } = ctx;
  const m = delivery.getMissionById(missionId);
  if (!m) return;
  // Physical phone possession check: cannot take proof photo upstairs if phone was left on scooter!
  if (hud.phoneMap.placement === 'mounted') {
    hud.showToast(
      '🚫 휴대폰이 오토바이 거치대에 있습니다! 배달 인증 사진을 찍으려면 먼저 오토바이에서 [Tab]으로 챙겨오세요',
      3800,
    );
    return;
  }
  const isVilla = m.order.customer.residenceKind === 'walkup_villa';
  const isPeak = delivery.demandPhase.isPeak;
  if (!isVilla && !isPeak) {
    audio.playElevatorDoorSlide();
  }
  hud.stowPhoneToPocket();
  modalUi.playQuickDoorTransition(
    isVilla
      ? `🪜 [#${m.order.orderNumber}] ${m.order.customer.name} 원룸·빌라 1층 계단실 진입 중...`
      : isPeak
        ? `🏢 [#${m.order.orderNumber}] ${m.order.customer.name} 1층 엘리베이터 로비 진입 중...`
        : `🛗 [#${m.order.orderNumber}] ${m.order.customer.name} 1층 엘리베이터 탑승 중...`,
    () => {
      // Midpoint while screen is black: occlude entire outdoor world + nav line + rain & audio!
      world.setOutdoorVisible(false);
      traffic.root.visible = false;
      scooterMesh.root.visible = false;
      weather.update(0, 0, 0, 0, true, world.isNight);
      audio.updateWeatherAudio(0, true);

      corridorRoom.configureForUnit(
        m.order.unitNumber,
        m.order.customer.residenceKind ?? 'apartment',
        {
          id: m.order.customer.id,
          name: m.order.customer.name,
        },
        isPeak,
      );
      corridorRoom.root.visible = true;

      delivery.enterCorridor(missionId);
      const sp = corridorRoom.getSpawnPoint();
      playerCtrl.teleportTo(sp.x, sp.y, sp.z, sp.heading, true);
      camController.onFootYaw = sp.heading;
      camController.resetLook();
    },
    () => {
      if (isVilla) {
        const inst = getInstructionMeta(m.order.deliveryInstruction);
        hud.showToast(
          `🪜 원룸·빌라 계단실 진입! (엘리베이터 없음) 계단을 걸어 올라가 ${m.order.unitNumber}로 배달하세요 (${inst.badge})`,
          4600,
        );
      } else if (corridorRoom.elevatorPhase === 'waiting_1f') {
        const cur = corridorRoom.elevatorCurrentFloor;
        const tgt = corridorRoom.elevatorTargetFloor;
        if (corridorRoom.canUseEmergencyStairs()) {
          const cost = stairClimbStaminaCost(tgt, 'up', playerCtrl.state.energyBuffTimer > 0);
          hud.showToast(
            `🔥 피크타임! 엘리베이터가 ${cur}층에서 내려오는 중입니다 — 왼쪽 🏃 비상계단 [E]로 ${tgt}층까지 바로 올라갈 수 있습니다 (체력 -${cost}%)`,
            5400,
          );
        } else {
          hud.showToast(
            `🔥 피크타임 엘리베이터 혼잡! 현재 ${cur}층 ▼ 1층으로 이동 중... 잠시만 기다려주세요`,
            4600,
          );
        }
      } else {
        hud.showToast(
          `🛗 아파트 1층 엘리베이터 탑승 완료! [E]를 눌러 ${corridorRoom.elevatorTargetFloor}층 버튼을 누르세요`,
          4400,
        );
      }
    },
  );
}

/** Low-floor (2F-4F) emergency stairs shortcut from the 1F lobby up to the target floor corridor */
export function useEmergencyStairsUp(ctx: GameContext): void {
  const { corridorRoom, delivery, playerCtrl, camController, audio, hud, modalUi } = ctx;
  const targetFloor = corridorRoom.elevatorTargetFloor;
  if (!corridorRoom.canUseEmergencyStairs()) {
    hud.showToast(
      `🪜 ${targetFloor}층은 비상계단으로 올라가기엔 너무 높습니다! (2~4층만 이용 가능 · 엘리베이터를 이용하세요)`,
      3600,
    );
    return;
  }
  if (playerCtrl.state.stamina < MIN_STAMINA_FOR_STAIRS) {
    hud.showToast('😮‍💨 체력이 너무 부족합니다! 잠시 숨을 돌리거나 엘리베이터를 기다리세요', 3200);
    return;
  }
  const hasBuff = playerCtrl.state.energyBuffTimer > 0;
  const cost = stairClimbStaminaCost(targetFloor, 'up', hasBuff);
  const nextStamina = Math.max(0, playerCtrl.state.stamina - cost);

  audio.playStairFootstep();
  hud.stowPhoneToPocket();
  modalUi.playQuickDoorTransition(
    `🏃 비상계단으로 ${targetFloor}층까지 뛰어 올라가는 중... (체력 -${cost}%)`,
    () => {
      const landing = corridorRoom.enterCorridorViaStairs();
      if (!landing) return;
      playerCtrl.teleportTo(landing.x, landing.y, landing.z, landing.heading, true);
      playerCtrl.state.stamina = nextStamina;
      camController.onFootYaw = landing.heading;
      camController.resetLook();
    },
    () => {
      audio.playStairFootstep();
      const cm = delivery.getCorridorTargetMission() ?? delivery.getCorridorMission();
      const inst = cm ? getInstructionMeta(cm.order.deliveryInstruction) : null;
      const unit = cm?.order.unitNumber ?? `${targetFloor}층`;
      hud.showToast(
        `🏃 비상계단으로 ${targetFloor}층 도착! 엘리베이터 대기를 건너뛰었습니다 — ${unit}로 이동하세요${inst ? ` (${inst.badge})` : ''}`,
        4600,
      );
    },
  );
}

export function exitCorridorToStreet(ctx: GameContext, viaEmergencyStairs = false): void {
  const { world, traffic, corridorRoom, delivery, scooterPhysics, scooterMesh, playerCtrl, camController, audio, hud, modalUi } = ctx;
  const wasVilla = corridorRoom.isVillaMode;
  const wasWrongBagReturn = !!delivery.getCorridorMission()?.wrongBagReturning;
  const stairCost = viaEmergencyStairs
    ? stairClimbStaminaCost(corridorRoom.elevatorTargetFloor, 'down', playerCtrl.state.energyBuffTimer > 0)
    : 0;
  const nextStamina = viaEmergencyStairs ? Math.max(0, playerCtrl.state.stamina - stairCost) : 100;
  audio.setElevatorHum(false);
  if (viaEmergencyStairs) {
    audio.playStairFootstep();
  } else if (!wasVilla) {
    audio.playElevatorDoorSlide();
  }
  hud.stowPhoneToPocket();
  modalUi.playQuickDoorTransition(
    viaEmergencyStairs
      ? `🏃 비상계단으로 ${corridorRoom.elevatorTargetFloor}층 → 1층 로비 뛰어 내려가는 중... (체력 -${stairCost}%)`
      : wasVilla
        ? '🚪 원룸·빌라 1층 현관 출구로 나가는 중...'
        : '🛗 1층 로비 도착 · 밖으로 나가는 중...',
    () => {
      corridorRoom.root.visible = false;

      // Restore outdoor city & traffic visibility!
      world.setOutdoorVisible(true);
      world.setLobbyDoorOpen(null);
      traffic.root.visible = true;
      scooterMesh.root.visible = true;

      // Return player neatly beside their parked scooter outside
      const s = scooterPhysics.state;
      const leftX = Math.cos(s.heading);
      const leftZ = -Math.sin(s.heading);
      let rx = s.x + leftX * 1.45;
      let rz = s.z + leftZ * 1.45;
      if (collidesWithWorld(rx, rz, 0.5, world.getCollisionObstacles())) {
        rx = s.x - leftX * 1.45;
        rz = s.z - leftZ * 1.45;
      }

      playerCtrl.teleportTo(rx, 0, rz, s.heading, false);
      if (viaEmergencyStairs) {
        playerCtrl.state.stamina = nextStamina;
      }
      camController.onFootYaw = s.heading;
      camController.resetLook();
      delivery.finishAfterCorridorExit();
    },
    () => {
      if (wasWrongBagReturn) {
        hud.showToast(
          '🛍️ 1층 복귀 완료! 오토바이 뒤편 배달통 [E]에서 들고 있는 봉투를 넣고 해당 집 주문을 꺼내오세요',
          4400,
        );
        return;
      }
      const rem = delivery.activeMissions.length;
      const prefix = viaEmergencyStairs ? '🏃 비상계단 1층 복귀 완료! ' : '1층 복귀 완료! ';
      hud.showToast(
        rem > 0
          ? `${prefix}남은 묶음 배달 ${rem}건의 다음 경로를 휴대폰 내비에서 확인하세요`
          : `${prefix}[Tab]으로 휴대폰을 꺼내 다음 묶음 콜을 확인하세요`,
        3800,
      );
    },
  );
}

export function pickupWrongDoorBag(ctx: GameContext): void {
  const { corridorRoom, delivery, audio, hud, modalUi } = ctx;
  const m = delivery.getCorridorMission();
  const tm = delivery.getCorridorTargetMission();
  if (!m || !tm || !m.wrongTargetId) return;
  corridorRoom.pickupFoodFromTargetMat();
  delivery.returnWrongBagFromCorridor();
  modalUi.closeAll();
  audio.playCargoBoxSound();
  hud.showToast(
    `🛍️ 잘못 놓은 [#${m.order.orderNumber}] 봉투를 다시 챙겼습니다! 1층으로 내려가 배달통에서 [#${tm.order.orderNumber}]로 바꿔 오세요`,
    4400,
  );
}
