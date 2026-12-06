/** Messenger integration, quick-reply handling, mission countdown/cooking timers & live customer chat events */
import type { DeliveryManager } from './DeliveryManager';
import { QUICK_REPLY_COUNTER } from './careerHistory';
import { CUSTOMER_REPLIES, LATE_ASK_SEC, LATE_REPLIES } from './messenger';
import {
  ActiveMission,
  CustomerChatEvent,
  DeliveryOrder,
  SettlementResult,
  getInstructionMeta as instructionMetaOf,
} from './deliveryTypes';
import { createCustomerChatEvent } from './cargoCare';

/** Game clock "HH:MM" for messenger timestamps */
export function clockLabelOf(shiftClockMinute: number): string {
  const m = ((Math.floor(shiftClockMinute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Messenger: the customer's chat opens when an order is assigned to the rider */
export function postOrderAssigned(host: DeliveryManager, o: DeliveryOrder): void {
  const time = host.clockLabel();
  const chat = { kind: 'customer' as const, title: `${o.customer.name} ${o.unitNumber}`, icon: '🙋', missionId: o.id };
  host.messenger.post(`c:${o.id}`, chat, {
    from: 'system',
    text: `🛵 [#${o.orderNumber}] ${o.shop.name} → ${o.customer.name} ${o.unitNumber} 배정 · ${o.menuName}`,
    time,
  });
  host.messenger.post(`c:${o.id}`, chat, {
    from: 'them',
    text: `요청사항: ${instructionMetaOf(o.deliveryInstruction).detailText} 감사합니다!`,
    time,
  });
  // regulars say hello; on rainy / snowy days some customers worry about the rider
  if (o.regularCustomer) {
    host.messenger.post(`c:${o.id}`, chat, { from: 'them', text: '또 뵙네요 😊 늘 빠르게 와주셔서 감사해요!', time });
  } else if (
    (host.isWeatherRaining || host.isWeatherSnowing) &&
    o.orderNumber.charCodeAt(o.orderNumber.length - 1) % 2 === 0
  ) {
    host.messenger.post(`c:${o.id}`, chat, {
      from: 'them',
      text: host.isWeatherSnowing ? '눈길 미끄러우니 천천히 오세요 ❄️' : '비 오는데 조심히 오세요 ☔',
      time,
    });
  }
}

/** Messenger: a message from the order's shop */
export function postShopMessage(host: DeliveryManager, m: ActiveMission, text: string): void {
  host.messenger.post(
    `s:${m.order.shop.id}`,
    { kind: 'shop', title: m.order.shop.name, icon: m.order.shop.emoji },
    { from: 'them', text, time: host.clockLabel() },
  );
}

/** Messenger: customer posts their star review right after settlement */
export function postSettlementReview(host: DeliveryManager, r: SettlementResult): void {
  const o = r.order;
  host.messenger.post(
    `c:${o.id}`,
    { kind: 'customer', title: `${o.customer.name} ${o.unitNumber}`, icon: '🙋', missionId: o.id },
    { from: 'them', text: `${'⭐'.repeat(r.review.stars)} ${r.review.comment}`, time: host.clockLabel() },
  );
}

/**
 * The rider answers a customer's message with a quick reply (messenger app). Answering a mid-ride request before
 * the delivery earns the 빠른 답장 tip at the settlement. Returns false when that reply is not offered.
 */
export function replyToChat(host: DeliveryManager, threadId: string, replyId: string): boolean {
  const t = host.messenger.reply(threadId, replyId, host.clockLabel());
  if (!t) return false;
  const m = t.missionId ? host.getMissionById(t.missionId) : null;
  if (m) {
    // an apology for running late softens the review; answering a request earns the 빠른 답장 tip
    if (LATE_REPLIES.some((r) => r.id === replyId)) m.lateApologized = true;
    else {
      m.chatReplied = true;
      host.progress.bump(QUICK_REPLY_COUNTER);
    }
  }
  return true;
}

/** Steps active mission delivery countdowns, late-order messages, cooking completion & pickup tray cooling */
export function stepMissionTimers(
  host: DeliveryManager,
  dt: number,
  onCookingReady?: (mission: ActiveMission) => void,
): void {
  for (const m of host.activeMissions) {
    if (m.phase === 'corridor_exit') continue;
    m.remainingTimeSec = Math.max(0, m.remainingTimeSec - dt);
    // running late: the customer asks where the food is (once)
    if (!m.lateAsked && m.pickedUp && m.remainingTimeSec < LATE_ASK_SEC && m.phase !== 'photo_mode') {
      m.lateAsked = true;
      const o = m.order;
      host.messenger.post(
        `c:${o.id}`,
        { kind: 'customer', title: `${o.customer.name} ${o.unitNumber}`, icon: '🙋', missionId: o.id },
        { from: 'them', text: '언제 오세요? 시간이 거의 다 됐어요 😥', time: host.clockLabel() },
        LATE_REPLIES,
      );
    }

    if (m.phase === 'cooking_wait') {
      m.cookingRemainingSec = Math.max(0, m.cookingRemainingSec - dt);
      if (m.cookingRemainingSec <= 0) {
        m.phase = 'pickup_ready';
        m.cookingRemainingSec = 0;
        m.readyWaitSec = 0;
        host.invalidateNavCache();
        host.messenger.post(
          `s:${m.order.shop.id}`,
          { kind: 'shop', title: m.order.shop.name, icon: m.order.shop.emoji },
          {
            from: 'them',
            text: `[#${m.order.orderNumber}] ${m.order.menuName} 조리 완료! 픽업대에 올려뒀어요 🛍️`,
            time: host.clockLabel(),
          },
        );
        if (onCookingReady) {
          onCookingReady(m);
        }
      }
    } else if (m.phase === 'pickup_ready') {
      // Food sitting uncollected on the outdoor pickup tray starts slowly cooling after 15s
      m.readyWaitSec = (m.readyWaitSec ?? 0) + dt;
      if (m.readyWaitSec > 15) {
        m.foodTemp = Math.max(0, m.foodTemp - 0.22 * dt);
      }
      if (m.readyWaitSec >= 25 && !m.readyCoolWarned) {
        m.readyCoolWarned = true;
        host.messenger.post(
          `s:${m.order.shop.id}`,
          { kind: 'shop', title: m.order.shop.name, icon: m.order.shop.emoji },
          {
            from: 'them',
            text: `♨️ [#${m.order.orderNumber}] 음식이 픽업대에서 식고 있어요! 어서 수령해 가세요`,
            time: host.clockLabel(),
          },
        );
      }
    }
  }
}

/** Fires one live customer chat event per frame at most, a few seconds after an order is loaded on the scooter */
export function stepCustomerChatEvents(
  host: DeliveryManager,
  dt: number,
  inCorridor: boolean,
  isRiding: boolean,
  onChatEvent: (ev: CustomerChatEvent) => void,
): void {
  if (inCorridor || !isRiding) return;
  const clampedDt = Math.min(dt, 0.05);
  for (const m of host.activeMissions) {
    if (m.phase !== 'cargo_loaded' || m.chatEventTriggered || m.chatTriggerDelaySec <= 0) continue;
    m.chatLoadedElapsedSec += clampedDt;
    if (m.chatLoadedElapsedSec < m.chatTriggerDelaySec) continue;
    m.chatEventTriggered = true;
    const ev = createCustomerChatEvent(m, host.isWeatherRaining || host.isWeatherSnowing);
    host.invalidateNavCache();
    const o = m.order;
    host.messenger.post(
      `c:${o.id}`,
      { kind: 'customer', title: `${o.customer.name} ${o.unitNumber}`, icon: '🙋', missionId: o.id },
      { from: 'them', text: ev.message, time: host.clockLabel() },
      CUSTOMER_REPLIES,
    );
    host.messenger.post(
      `c:${o.id}`,
      { kind: 'customer', title: '', icon: '' },
      { from: 'system', text: ev.effectBadge, time: host.clockLabel() },
    );
    onChatEvent(ev);
    break;
  }
}
