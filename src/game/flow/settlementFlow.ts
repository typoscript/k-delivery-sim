/** Delivery proof photo validation, settlement receipts, riverside handoffs & post-delivery toasts */
import { GameContext } from '../GameContext';
import type { DeliveryFlowState } from '../deliveryFlow';
import { finishBenchHandoff, startBenchHandoff } from '../../delivery/riversideHandoff';
import { REPUTATION_ORDER } from '../../delivery/reputation';
import type { AchievementSpec } from '../../delivery/careerHistory';
import { validateDeliveryPhotoFrame } from '../../camera/PhotoProofValidator';

/** Toasts newly unlocked achievements one after another */
function announceAchievements(ctx: GameContext, fresh: AchievementSpec[], delayMs: number): void {
  fresh.forEach((a, i) =>
    window.setTimeout(() => {
      ctx.audio.playChime('accept');
      ctx.hud.showToast(`🏆 업적 달성! ${a.icon} ${a.title} · ${a.desc}`, 4600);
    }, delayMs + i * 4800),
  );
}

/** "주간 목표 달성" toast for week goals the last delivery completed (after the achievement toasts) */
function announceWeekGoals(ctx: GameContext, delayMs: number): void {
  const last = ctx.delivery.getWeekSummary().lastDay;
  ctx.delivery.collectNewlyMetWeekGoals().forEach((g, i) =>
    window.setTimeout(() => {
      ctx.audio.playGoalSparkle();
      ctx.hud.showToast(
        `📆 주간 목표 달성! ${g.icon} ${g.title} · ${last}일차 퇴근 때 +₩${g.bonus.toLocaleString()}`,
        4600,
      );
      ctx.hud.phoneMap.notify('📆', '뱅크', `주간 목표 달성 · ${g.title} (퇴근 때 +₩${g.bonus.toLocaleString()})`);
    }, delayMs + i * 4800),
  );
}

export function finalizeCorridorSettlement(ctx: GameContext, state: DeliveryFlowState): void {
  const { renderer, scene, camera, voiceNav, delivery, audio, hud, modalUi } = ctx;
  renderer.render(scene, camera);
  const photoDataUrl = renderer.domElement.toDataURL('image/jpeg', 0.85);
  const repBefore = delivery.getReputation();
  const result = delivery.completePhotoSettlement();
  const repAfter = delivery.getReputation();
  if (result && repAfter.tier !== repBefore.tier) {
    const up = REPUTATION_ORDER.indexOf(repAfter.tier) > REPUTATION_ORDER.indexOf(repBefore.tier);
    window.setTimeout(
      () =>
        hud.showToast(
          `${repAfter.icon} ${up ? '평판이 올랐어요' : '평판이 내려갔어요'}: ${repAfter.label} · ${repAfter.description}`,
          5200,
        ),
      1200,
    );
  }
  if (!result) return;

  audio.playChime('complete');
  if (result.tierPromotedTo) {
    audio.playMissionBonusFanfare();
    voiceNav.speak(`축하합니다! ${result.tierPromotedTo.name} 등급으로 승급했습니다!`);
    hud.showToast(
      `🎉 승급 축하! ${result.tierPromotedTo.icon} ${result.tierPromotedTo.name} 달성! (건당 배달 보너스 +₩${result.tierPromotedTo.bonusPerDelivery.toLocaleString()})`,
      5200,
    );
  }
  if (result.missionJustCompleted) {
    state.pendingMissionBonusPopup = {
      title: result.goalsCompleted.map((g) => `${g.icon} ${g.title}`).join(' · '),
      bonus: result.missionBonusAwarded,
      totalWallet: result.totalEarnings,
    };
  }
  window.setTimeout(() => {
    modalUi.showSettlement(result, photoDataUrl);
  }, 200);
  if (delivery.lastDebtRepaid > 0) {
    const paid = delivery.lastDebtRepaid;
    const left = delivery.repairDebt;
    window.setTimeout(
      () =>
        hud.showToast(
          left > 0
            ? `🧾 외상 수리비 ₩${paid.toLocaleString()} 상환 (남은 외상 ₩${left.toLocaleString()})`
            : `🧾 외상 수리비 ₩${paid.toLocaleString()} 상환 완료! 외상이 모두 정리됐어요`,
          3600,
        ),
      1800,
    );
  }
  const fresh = delivery.collectNewAchievements();
  announceAchievements(ctx, fresh, 2600);
  announceWeekGoals(ctx, 2600 + fresh.length * 4800);
}

export function takeDeliveryPhoto(ctx: GameContext, state: DeliveryFlowState): void {
  const { camera, corridorRoom, delivery, audio, hud, modalUi } = ctx;
  const m = delivery.getCorridorMission();
  const tm = delivery.getCorridorTargetMission();
  if (!m || !tm || m.phase !== 'photo_mode') return;

  // Validate that BOTH the floor food bag AND door unit plaque are framed in central 60% viewfinder (and order slip matches!)
  const { foodBagMesh, doorPlateMesh } = corridorRoom.getProofTargets();
  const mismatch =
    m.order.id !== tm.order.id
      ? { placedOrderNumber: m.order.orderNumber, expectedOrderNumber: tm.order.orderNumber }
      : undefined;
  const check = validateDeliveryPhotoFrame(camera, foodBagMesh, doorPlateMesh, mismatch);

  if (!check.valid) {
    audio.playKeypadBeep(false);
    modalUi.showCameraValidationWarning(check);
    hud.showToast(
      check.wrongBag
        ? `🚨 오배달 봉투 감지! [#${check.wrongBag.placedOrderNumber}]은 다른 집 주문입니다 — [E] 또는 [Esc]로 다시 챙기세요!`
        : '⚠️ 현관문 호수와 음식 봉투가 모두 보이도록 찍어주세요!',
      3800,
    );
    return;
  }

  audio.playCameraShutter();
  modalUi.triggerCameraFlash();
  hud.showToast('✅ 인증 사진 확인 완료 — 배달 완료 승인!', 2600);
  finalizeCorridorSettlement(ctx, state);
}

/** 산책로 쉼터: the customer on the bench takes the food; the settlement opens right on the walkway */
export function handleRiversideHandoff(ctx: GameContext, state: DeliveryFlowState, missionId: string): void {
  if (!startBenchHandoff(ctx.delivery, missionId)) return;
  state.riversideHandoff = true;
  ctx.audio.playChime('pickup');
  ctx.voiceNav.speak('손님께 음식을 전달했습니다.');
  finalizeCorridorSettlement(ctx, state);
}

export function handleSettlementClose(ctx: GameContext, state: DeliveryFlowState): void {
  const { corridorRoom, delivery, audio, hud, modalUi } = ctx;
  const riverside = state.riversideHandoff === true;
  if (riverside) {
    // outdoors already: the delivery ends right here
    state.riversideHandoff = false;
    finishBenchHandoff(delivery);
  }
  if (state.pendingMissionBonusPopup) {
    const info = state.pendingMissionBonusPopup;
    state.pendingMissionBonusPopup = null;
    audio.playMissionBonusFanfare();
    window.setTimeout(() => audio.playGoalSparkle(), 420);
    modalUi.showMissionBonusPopup(info.title, info.bonus, info.totalWallet);
    hud.showToast(`🏆 오늘의 목표 달성! ${info.title} +₩${info.bonus.toLocaleString()} 보너스 지급!`, 4600);
    hud.phoneMap.notify('🏆', '뱅크', `오늘의 목표 달성 · ${info.title} +₩${info.bonus.toLocaleString()}`);
    return;
  }
  if (riverside) {
    hud.showToast('🌿 배달 완료! 산책로를 따라 오토바이로 돌아가세요 (징검다리로 건너면 지름길)', 3600);
    return;
  }
  hud.showToast(
    corridorRoom.isVillaMode
      ? '배달 완료! 원룸·빌라 계단을 내려와 1층 현관 출구 앞에서 [E]로 나가세요'
      : '배달 완료! 복도 엘리베이터로 돌아가 [E] 호출 후 탑승해 1층으로 내려가세요',
    3800,
  );
}
