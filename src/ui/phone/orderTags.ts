import { DEMAND_EVENTS } from '../../delivery/demandEvents';
import { DISTRICT_SHORT_LABELS, districtIdAt } from '../../data/suwonDistricts';
import { DeliveryOrder, REGULAR_CUSTOMER_TIP, SPECIAL_ORDERS } from '../../delivery/DeliveryManager';

/** Plain-text tag for a special order, e.g. "⏱️급한 배달 +₩3,000 (150초 내)", "🚚구역 간 특급 광교→영통 +₩8,000 (780초 내)" */
export function specialOrderTag(o: DeliveryOrder): string {
  if (!o.special) return '';
  const s = SPECIAL_ORDERS[o.special];
  // paid only on time: the order's own limit (it grows with the trip)
  const cond = o.special === 'urgent' || o.special === 'longhaul' ? ` (${o.timeLimitSec}초 내)` : '';
  const route = o.special === 'longhaul' ? ` ${longHaulRoute(o)}` : '';
  return `${s.icon}${s.label}${route} +₩${(o.specialBonus ?? 0).toLocaleString()}${cond}`;
}

/** HTML chip for a special order (call list / dispatch popup) */
export function specialOrderChip(o: DeliveryOrder): string {
  return o.special ? ` <span class="special-order-tag ${o.special}">${specialOrderTag(o)}</span>` : '';
}

/** Plain-text tag for a demand event order, e.g. "🍲비 오는 날 국물 +₩1,000 (안 쏟고 배달 시)" */
export function eventOrderTag(o: DeliveryOrder): string {
  if (!o.demandEvent) return '';
  const e = DEMAND_EVENTS[o.demandEvent];
  return `${e.icon}${e.label} +₩${(o.eventBonus ?? 0).toLocaleString()} (${e.conditionText})`;
}

/** Short chip text of an event order: its icon and surcharge, e.g. "🍲+1천" (the full tag is the chip's tooltip) */
export function eventOrderShort(o: DeliveryOrder): string {
  if (!o.demandEvent) return '';
  const won = o.eventBonus ?? 0;
  const amount = won < 1000 ? `${won}` : won % 1000 === 0 ? `${won / 1000}천` : `${(won / 1000).toFixed(1)}천`;
  return `${DEMAND_EVENTS[o.demandEvent].icon}+${amount}`;
}

/** HTML chip for a demand event order (call list / dispatch popup): short, the full condition on hover */
export function eventOrderChip(o: DeliveryOrder): string {
  return o.demandEvent
    ? ` <span class="event-order-tag ${o.demandEvent}" title="${eventOrderTag(o)}">${eventOrderShort(o)}</span>`
    : '';
}

/** HTML chip for a regular customer (단골 고객) */
export function regularCustomerChip(o: DeliveryOrder): string {
  return o.regularCustomer
    ? ` <span class="regular-customer-tag">⭐단골 고객 팁 +₩${REGULAR_CUSTOMER_TIP.toLocaleString()}</span>`
    : '';
}

/** Total shown on call cards: fee + surcharges stamped on the order */
export function orderDisplayFee(o: DeliveryOrder): number {
  return o.baseFee + o.rainBonus + o.nightBonus + (o.peakBonus ?? 0) + (o.specialBonus ?? 0) + (o.eventBonus ?? 0);
}

/** "광교→영통": the districts a cross-district long haul runs between */
export function longHaulRoute(o: Pick<DeliveryOrder, 'shop' | 'customer'>): string {
  const from = DISTRICT_SHORT_LABELS[districtIdAt(o.shop.x, o.shop.z)];
  const to = DISTRICT_SHORT_LABELS[districtIdAt(o.customer.x, o.customer.z)];
  return `${from}→${to}`;
}
