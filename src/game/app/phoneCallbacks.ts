/** Smartphone actions: accept / reject calls, route focus, daily report, clock-out, screen taps */
import { QUICK_REPLY_TIP } from '../../delivery/messenger';
import type { PhoneCallbacks } from '../../ui/phone/types';
import { MAX_CONCURRENT_ORDERS } from '../../delivery/DeliveryManager';
import { saveBikeGarage } from '../../vehicle/ScooterModels';
import { setBikeWear } from '../../vehicle/bikeMaintenance';
import { applyGameClock } from '../clockSync';
import type { AppRefs } from './appRefs';

/** Fastest a rider may still be rolling to answer a chat (km/h) */
export const REPLY_MAX_KMH = 3;

export function phoneCallbacks(r: AppRefs): PhoneCallbacks {
  return {
    onAcceptOrder: (orderId) => {
      r.audio.ensureStarted();
      const order = r.delivery.acceptOrder(orderId);
      if (order) {
        r.audio.playChime('accept');
        const rainNote = order.rainBonus > 0 ? ` · 🌧️ 우천할증 +₩${order.rainBonus.toLocaleString()}` : '';
        r.hud.showToast(
          `${order.shop.emoji} ${order.shop.name} [#${order.orderNumber}] 수락! (${r.delivery.activeMissions.length}/${MAX_CONCURRENT_ORDERS}건${rainNote})`,
          3400,
        );
      } else if (!r.delivery.canAcceptMoreOrders()) {
        r.hud.showToast(`최대 ${MAX_CONCURRENT_ORDERS}건까지 동시 묶음 배달이 가능합니다!`, 2600);
      }
    },
    onAcceptDispatchOffer: () => {
      r.audio.ensureStarted();
      r.flow.tryAcceptIncomingOffer();
    },
    onAppSwitched: () => r.audio.playPhoneScreenTap(),
    onChatReply: (threadId, replyId) => {
      // typing on the move is not allowed: stop first (a slow roll is fine)
      if (r.playerCtrl.state.mode === 'riding' && Math.abs(r.scooterPhysics.state.speed) * 3.6 > REPLY_MAX_KMH) {
        r.audio.playKeypadBeep(false);
        r.hud.showToast('🛑 주행 중에는 답장할 수 없어요 · 잠시 멈춘 뒤 답장하세요', 2400);
        return;
      }
      if (r.delivery.replyToChat(threadId, replyId)) {
        r.audio.playPhoneScreenTap();
        r.hud.showToast(`💬 답장을 보냈어요 · 배달 완료 시 빠른 답장 팁 +₩${QUICK_REPLY_TIP.toLocaleString()}`, 2600);
      }
    },
    onRejectDispatchOffer: () => r.flow.handleRejectIncomingOffer(),
    onRefreshOrders: () => {
      r.delivery.refreshAvailableOrders();
      r.hud.showToast(
        r.delivery.isWeatherSnowing
          ? '❄️ 강설 할증(+₩2,000) 신규 배달 콜을 새로고침했습니다'
          : r.delivery.isWeatherRaining
          ? '🌧️ 우천 할증(+₩1,500) 신규 배달 콜을 새로고침했습니다'
          : '신규 배달 콜을 새로고침했습니다',
      );
    },
    onCancelMission: (orderId) => {
      const removed = r.delivery.cancelMission(orderId);
      if (removed) {
        r.world.setLobbyDoorOpen(null);
        r.hud.showToast(`[#${removed.order.orderNumber}] 배달 주문을 취소했습니다`);
      }
    },
    onSelectMission: (missionId) => {
      r.delivery.setSelectedMission(missionId);
      if (missionId === null) {
        r.hud.showToast('🧭 자동 최적 추천 동선 안내로 전환했습니다', 2400);
      } else {
        const m = r.delivery.getMissionById(missionId);
        if (m) {
          r.hud.showToast(`🧭 [#${m.order.orderNumber}] 경로를 우선 안내합니다`, 2400);
        }
      }
    },
    onOpenDailyReport: () => {
      r.hud.phoneMap.setZoomed(false);
      r.modalUi.openDailyReportModal(r.delivery.getDailyLedger());
    },
    onClockOut: () => {
      // the day's route map: taken before the new day clears it
      const dayMap = { route: r.dayRoute.snapshot(), drops: [...r.delivery.todayDrops] };
      const res = r.delivery.clockOut();
      if (!res) {
        r.hud.showToast('📦 배달 중인 주문을 모두 마친 뒤 퇴근할 수 있어요', 3200);
        return;
      }
      r.dayRoute.reset();
      r.delivery.todayDrops = [];
      setBikeWear(r.bikeGarage, r.bikeGarage.modelId, r.scooterPhysics.exportWear());
      saveBikeGarage(r.bikeGarage);
      // Next working day starts at the shift start time (just before the lunch rush)
      r.gameCtx.clock.jumpTo(r.delivery.shiftClockMinute);
      applyGameClock(r.gameCtx, false);
      r.hud.phoneMap.setZoomed(false);
      r.audio.playShiftEndCadence();
      r.modalUi.openDailyReportModal(res.ledger, res, dayMap);
      const bonus = res.awardedAtClockOut.reduce((a, g) => a + g.bonus, 0);
      const weekly = res.recap.weeklyBonus;
      r.hud.showToast(
        `🏁 ${res.day}일차 퇴근 완료${bonus > 0 ? ` · 🎯 목표 보너스 +₩${bonus.toLocaleString()}` : ''}${
          weekly > 0 ? ` · 📅 주간 보너스 +₩${weekly.toLocaleString()}` : ''
        } · ${res.nextDay}일차 ${r.gameCtx.clock.label} 출근!`,
        5200,
      );
      r.voiceNav.speak(`${res.day}일차 근무를 마쳤습니다. 수고하셨습니다.`);
      if (res.recap.repairLateFee) {
        const fee = res.recap.repairLateFee;
        window.setTimeout(
          () =>
            r.hud.showToast(
              `🧾 외상 상환 기한이 지나 연체료 ₩${fee.toLocaleString()}이 붙었어요 (남은 외상 ₩${r.delivery.repairDebt.toLocaleString()})`,
              4200,
            ),
          2600,
        );
      }
      res.recap.newAtClockOut.forEach((a, i) =>
        window.setTimeout(
          () => r.hud.showToast(`🏆 업적 달성! ${a.icon} ${a.title} · ${a.desc}`, 4600),
          5600 + i * 4800,
        ),
      );
      // The new day may start a week (its goals) or complete one by showing up (7일 모두 출근)
      const after = 5600 + res.recap.newAtClockOut.length * 4800;
      const week = r.delivery.getWeekSummary();
      if (week.firstDay === res.nextDay) {
        const goals = r.delivery.getWeekGoalsLive();
        const max = goals.reduce((a, g) => a + g.bonus, 0);
        window.setTimeout(
          () =>
            r.hud.showToast(
              `📆 ${week.week}주차 시작! 이번 주 목표: ${goals.map((g) => `${g.icon} ${g.title}`).join(' · ')} (최대 +₩${max.toLocaleString()})`,
              6000,
            ),
          after,
        );
      }
      r.delivery
        .collectNewlyMetWeekGoals()
        .forEach((g, i) =>
          window.setTimeout(
            () =>
              r.hud.showToast(
                `📆 주간 목표 달성! ${g.icon} ${g.title} · ${week.lastDay}일차 퇴근 때 +₩${g.bonus.toLocaleString()}`,
                4600,
              ),
            after + 6200 + i * 4800,
          ),
        );
    },
    onInteractMission: () => r.flow.handleContextInteract(),
    onTogglePhone: () => r.flow.handleTogglePhone(),
    onToggleZoom: () => r.flow.handleTogglePhoneZoom(),
    onScreenTap: () => {
      r.audio.ensureStarted();
      r.audio.playPhoneScreenTap();
    },
  };
}
