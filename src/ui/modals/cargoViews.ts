/** HTML builders for the 3-slot scooter cargo box modal & multi-bag shop pickup tray */
import { noGroundTagHtml } from '../../delivery/apartmentRules';
import type { TrayBagOption } from '../../delivery/bagMixup';
import { ActiveMission, CARGO_SLOT_COUNT, getInstructionMeta } from '../../delivery/DeliveryManager';

/** Banner above the 3 slots: the bag in hand, or empty hands */
export function cargoHandBanner(carrying: ActiveMission | null): { className: string; html: string } {
  if (!carrying) {
    return {
      className: 'cargo-hand-banner free',
      html: `
        <div class="chb-top">
          <span>✋ 양손 비어 있음</span>
          <span class="chb-tag">적재된 슬롯을 선택해 꺼내기</span>
        </div>
      `,
    };
  }
  const actionLabel = carrying.phase === 'carrying_to_box' ? '픽업 음식 적재 대기' : '꺼낸 음식 (다시 적재 가능)';
  return {
    className: 'cargo-hand-banner carrying',
    html: `
        <div class="chb-top">
          <span>🛍️ 손에 든 음식: <b>#${carrying.order.orderNumber}</b></span>
          <span class="chb-tag">${actionLabel}</span>
        </div>
        <div class="chb-sub">${carrying.order.shop.emoji} ${carrying.order.shop.name} → ${carrying.order.customer.emoji} ${carrying.order.customer.name} ${carrying.order.unitNumber}</div>
      `,
  };
}

const levelColor = (pct: number) => (pct >= 80 ? '#34d399' : pct >= 50 ? '#fbbf24' : '#f87171');

function emptySlotCard(i: number, carrying: ActiveMission | null): string {
  const slotNo = i + 1;
  const canLoad = carrying !== null && (carrying.phase === 'carrying_to_box' || carrying.phase === 'carrying_to_lobby');
  return `
          <div class="cargo-slot-card empty ${canLoad ? 'actionable' : ''}">
            <div class="cs-left">
              <div class="cs-slot-badge"><kbd>${slotNo}</kbd> 슬롯 ${slotNo}</div>
              <div class="cs-empty-text">비어 있음</div>
            </div>
            <button class="cs-btn load" data-slot="${i}" ${canLoad ? '' : 'disabled'}>
              ${canLoad ? `+ #${carrying!.order.orderNumber} 적재` : '빈 칸'}
            </button>
          </div>
        `;
}

function loadedSlotCard(i: number, m: ActiveMission, carrying: ActiveMission | null, playerX: number, playerZ: number): string {
  const slotNo = i + 1;
  const dist = Math.round(Math.hypot(playerX - m.order.customer.x, playerZ - m.order.customer.z));
  const isHere = dist <= 18;
  const canUnload = carrying === null;
  const intPct = Math.round(m.foodIntegrity);
  const tempPct = Math.round(m.foodTemp);
  const tempIcon = m.order.foodTempType === 'cold' ? '🧊' : '🔥';
  const villaBadge =
    m.order.customer.residenceKind === 'walkup_villa'
      ? '<span class="villa-tag">🪜 계단 +₩500</span>'
      : noGroundTagHtml(m.order.customer);
  const chatBadge = m.chatNote ? `<div class="chat-note-tag">💬 ${m.chatNote}</div>` : '';
  return `
          <div class="cargo-slot-card occupied ${isHere ? 'near-dest' : ''}">
            <div class="cs-main">
              <div class="cs-top-row">
                <span class="cs-slot-badge filled"><kbd>${slotNo}</kbd> 슬롯 ${slotNo}</span>
                <span class="cs-ord-num">#${m.order.orderNumber}</span>
                <span class="cs-dist ${isHere ? 'here' : ''}">${isHere ? `📍 바로 앞 (${dist}m)` : `${dist}m`}</span>
              </div>
              <div class="cs-dest">${m.order.customer.emoji} ${m.order.customer.name} <b>${m.order.unitNumber}</b>${villaBadge}</div>
              <div class="cs-meta">
                <span>${m.order.shop.emoji} ${m.order.shop.name} · ${m.order.menuName} <span class="food-meta-chip ${m.order.foodTempType === 'cold' ? 'cold' : m.order.isSpillSensitive ? 'spill' : ''}">${m.order.foodCategoryTag}</span></span>
              </div>
              ${chatBadge}
              <div class="cs-foot-row">
                <span class="cs-pin">현관 <b>${m.order.doorPinLabel}</b> · ${getInstructionMeta(m.order.deliveryInstruction).badge}</span>
                <span class="cs-int" style="color:${levelColor(tempPct)}">${tempIcon}${tempPct}%</span>
                <span class="cs-int" style="color:${levelColor(intPct)}">상태 ${intPct}%</span>
              </div>
            </div>
            <button class="cs-btn unload" data-slot="${i}" ${canUnload ? '' : 'disabled'}>
              ${canUnload ? '꺼내기' : '손 사용중'}
            </button>
          </div>
        `;
}

/** One card per cargo slot: empty (load the bag in hand) or loaded (destination, food state, unload) */
export function cargoSlotCardsHtml(
  slotMission: (slot: number) => ActiveMission | null,
  carrying: ActiveMission | null,
  playerX: number,
  playerZ: number,
): string {
  const cards: string[] = [];
  for (let i = 0; i < CARGO_SLOT_COUNT; i++) {
    const m = slotMission(i);
    cards.push(m ? loadedSlotCard(i, m, carrying, playerX, playerZ) : emptySlotCard(i, carrying));
  }
  return cards.join('');
}

/** Multi-bag store pickup counter: receipt cards on the tray (order slip + menu, no spoilers on decoys) */
export function pickupTrayBagsHtml(bags: readonly TrayBagOption[]): string {
  return bags
    .map(
      (b, i) => `
          <div class="cargo-slot-card occupied actionable">
            <div class="cs-main">
              <div class="cs-top-row">
                <span class="cs-slot-badge filled"><kbd>${i + 1}</kbd> 봉투 ${i + 1}</span>
                <span class="cs-ord-num">전표 #${b.orderNumber}</span>
              </div>
              <div class="cs-dest">🛍️ ${b.menuName}</div>
              <div class="cs-meta"><span>픽업 전 영수증 주문번호를 꼭 확인하세요</span></div>
            </div>
            <button class="cs-btn load" data-tray-idx="${i}">수령</button>
          </div>
        `,
    )
    .join('');
}
