/**
 * Multi-bag store pickup verification & multi-order wrong-bag mix-up rules (묶음 배달 봉투 혼동 & 픽업대 다중 봉투 확인):
 *  1. Store pickup tray (`buildPickupTrayBags`): during peak hours, multi-order pickups at the same shop, or busy
 *     counters (~60% of cooked pickups), 2~3 takeout bags sit on the tray with receipt slips (#A-12 vs decoy #K-48).
 *     Grabbing another rider's bag triggers the shop owner's warning so the rider checks the order slip.
 *  2. Multi-order bag mix-up (`getCustomerLobbyVisit`, `recordMixupClaim`, ...): when carrying order B's bag to
 *     order A's building/bench, the rider can unlock order A's lobby and go all the way to order A's door.
 *     - PHOTO_DOOR: the camera proof validator flags the wrong order slip on the bag (#B != #A) and blocks completion
 *       until the rider picks the bag back up ([E]/[Esc]) and swaps it at the scooter's cargo box (time lost, ₩0 fine).
 *     - KNOCK_DOOR / MEET_FACE / riverside bench: the customer sees the wrong bag, sends a messenger complaint, and
 *       order A incurs a one-time -₩1,000 mix-up claim deduction + review note; the rider brings order B back down.
 */
import type { DeliveryManager } from './DeliveryManager';
import { ActiveMission, INTERACT_ZONE_RADIUS } from './deliveryTypes';

export const MIXUP_CLAIM_DEDUCTION = 1000;

export interface TrayBagOption {
  bagId: string;
  orderNumber: string;
  menuName: string;
  /** True when this bag belongs to one of the rider's ready missions at this shop */
  isMine: boolean;
  /** Active mission id when `isMine` is true; null for another rider's decoy bag */
  missionId: string | null;
}

export type LobbyVisitMatch =
  | { kind: 'match'; carried: ActiveMission; target: ActiveMission }
  | { kind: 'wrong_bag'; carried: ActiveMission; target: ActiveMission };

const DECOY_LETTERS = ['K', 'M', 'P', 'R', 'S', 'T', 'H', 'J'] as const;
const FALLBACK_MENUS = [
  '김치찌개 2인 세트',
  '반반 치킨 + 콜라',
  '차돌 떡볶이 세트',
  '특국밥 + 수육',
  '아이스 아메리카노 3잔',
  '돈카츠 정식',
] as const;

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic check: whether a single `pickup_ready` mission at a shop has decoy bags beside it on the tray */
export function hasDecoyBagsOnTray(mission: ActiveMission, isPeak: boolean, readyAtShopCount: number): boolean {
  if (readyAtShopCount >= 2) return true;
  if (isPeak) return true;
  return hashStr(mission.order.id) % 5 < 3; // 60% of off-peak cooked orders share the tray with another order
}

/**
 * Builds the 1~3 takeout bags currently sitting on `shopId`'s outdoor pickup tray for `pickup_ready` missions.
 * Deterministic per mission id so opening/closing the tray modal shows the exact same slips in the same order.
 */
export function buildPickupTrayBags(host: DeliveryManager, shopId: string): TrayBagOption[] {
  const ready = host.activeMissions.filter((m) => m.phase === 'pickup_ready' && m.order.shop.id === shopId);
  if (ready.length === 0) return [];

  const first = ready[0];
  const isPeak = host.demandPhase.isPeak;
  if (!hasDecoyBagsOnTray(first, isPeak, ready.length)) {
    return [
      {
        bagId: first.order.id,
        orderNumber: first.order.orderNumber,
        menuName: first.order.menuName,
        isMine: true,
        missionId: first.order.id,
      },
    ];
  }

  const usedNumbers = new Set<string>(host.activeMissions.map((m) => m.order.orderNumber));
  for (const o of host.availableOrders) usedNumbers.add(o.orderNumber);

  const bags: TrayBagOption[] = ready.map((m) => ({
    bagId: m.order.id,
    orderNumber: m.order.orderNumber,
    menuName: m.order.menuName,
    isMine: true,
    missionId: m.order.id,
  }));

  const targetTotal = isPeak ? 3 : Math.max(2, Math.min(3, ready.length + 1));
  const shopMenus = first.order.shop.menus && first.order.shop.menus.length > 0 ? first.order.shop.menus : FALLBACK_MENUS;
  let seed = hashStr(`${first.order.id}:${first.order.orderNumber}`);
  let decoyIdx = 0;

  while (bags.length < targetTotal) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const prefix = DECOY_LETTERS[seed % DECOY_LETTERS.length];
    const num = 10 + ((seed >>> 8) % 89);
    const code = `${prefix}-${num}`;
    if (usedNumbers.has(code)) continue;
    usedNumbers.add(code);
    const menuName = shopMenus[(seed >>> 16) % shopMenus.length];
    bags.push({
      bagId: `decoy:${decoyIdx++}`,
      orderNumber: code,
      menuName,
      isMine: false,
      missionId: null,
    });
  }

  // Deterministic Fisher-Yates shuffle so the player's bag isn't always slot #1
  let shuf = hashStr(`order:${first.order.id}`);
  for (let i = bags.length - 1; i > 0; i--) {
    shuf = (Math.imul(shuf, 22695477) + 1) >>> 0;
    const j = shuf % (i + 1);
    const tmp = bags[i];
    bags[i] = bags[j];
    bags[j] = tmp;
  }
  return bags;
}

/** Shop ids whose outdoor pickup tray currently holds 2+ bags (renders a second 3D bag on the counter) */
export function multiBagReadyShopIds(host: DeliveryManager): Set<string> {
  const byShop = new Map<string, ActiveMission[]>();
  for (const m of host.activeMissions) {
    if (m.phase !== 'pickup_ready') continue;
    const list = byShop.get(m.order.shop.id);
    if (list) list.push(m);
    else byShop.set(m.order.shop.id, [m]);
  }
  const out = new Set<string>();
  for (const [shopId, list] of byShop.entries()) {
    if (hasDecoyBagsOnTray(list[0], host.demandPhase.isPeak, list.length)) {
      out.add(shopId);
    }
  }
  return out;
}

/**
 * Checks whether the rider (holding a food bag on foot) is at a customer lobby / bench:
 *  - `match`: at the carried bag's own customer destination
 *  - `wrong_bag`: holding order B's bag while standing at another active mission A's customer destination!
 */
export function getCustomerLobbyVisit(
  host: DeliveryManager,
  x: number,
  z: number,
): LobbyVisitMatch | null {
  const carrying = host.getCarryingMission();
  if (!carrying) return null;
  if (carrying.phase !== 'carrying_to_lobby' && carrying.phase !== 'lobby_unlocked') return null;

  // 1. Already unlocked a wrong building's lobby with this bag
  if (carrying.wrongTargetId) {
    const target = host.getMissionById(carrying.wrongTargetId);
    if (target && Math.hypot(x - target.order.customer.x, z - target.order.customer.z) <= INTERACT_ZONE_RADIUS) {
      return { kind: 'wrong_bag', carried: carrying, target };
    }
  }

  // 2. Normal match: standing at the carried bag's own customer
  const ownCust = carrying.order.customer;
  if (Math.hypot(x - ownCust.x, z - ownCust.z) <= INTERACT_ZONE_RADIUS) {
    return { kind: 'match', carried: carrying, target: carrying };
  }

  // 3. Wrong-bag mix-up: holding `carrying` while standing at another active order's customer building/bench
  if (carrying.phase === 'carrying_to_lobby') {
    let best: ActiveMission | null = null;
    let bestD = INTERACT_ZONE_RADIUS;
    for (const m of host.activeMissions) {
      if (m.order.id === carrying.order.id || m.phase === 'corridor_exit') continue;
      if (m.order.customer.id === ownCust.id) continue;
      const d = Math.hypot(x - m.order.customer.x, z - m.order.customer.z);
      if (d <= bestD) {
        best = m;
        bestD = d;
      }
    }
    if (best) {
      return { kind: 'wrong_bag', carried: carrying, target: best };
    }
  }

  return null;
}

/** The mission whose apartment/villa corridor the rider is currently inside (differs from carried mission on a mix-up) */
export function getCorridorTargetMission(host: DeliveryManager): ActiveMission | null {
  const cm = host.getCorridorMission();
  if (!cm) return null;
  if (cm.wrongTargetId) {
    return host.getMissionById(cm.wrongTargetId) ?? cm;
  }
  return cm;
}

/**
 * Records a customer's wrong-bag complaint (once per target order) when the customer actually saw the wrong bag
 * (KNOCK_DOOR, MEET_FACE, or riverside bench hand-over). Posts an urgent message in the customer's messenger thread.
 */
export function recordMixupClaim(
  host: DeliveryManager,
  targetMission: ActiveMission,
  wrongCarriedMission: ActiveMission,
): boolean {
  const firstTime = !targetMission.mixupClaim;
  targetMission.mixupClaim = true;
  const o = targetMission.order;
  const w = wrongCarriedMission.order;
  host.messenger.post(
    `c:${o.id}`,
    { kind: 'customer', title: `${o.customer.name} ${o.unitNumber}`, icon: '🙋', missionId: o.id },
    {
      from: 'them',
      text: `어?! 기사님 방금 주신 봉투(#${w.orderNumber} · ${w.menuName}) 저희 집 주문(#${o.orderNumber} · ${o.menuName})이 아닌데요?! 😱 배달통에서 저희 음식으로 꼭 바꿔다 주세요!`,
      time: host.clockLabel(),
    },
  );
  return firstTime;
}
