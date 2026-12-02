/**
 * Demand events (이벤트 콜): weather and time of day change what people order. While it rains, soups and stews come
 * in more often and pay a surcharge if they arrive unspilled; after sunset late-night snacks (chicken, 족발, pizza ...)
 * do, paying extra if they arrive warm. The lunch rush brings hearty meals (paid when on time) and the quiet
 * afternoon brings coffee and desserts (paid when not spilled). Pure logic, unit tested.
 */
import type { ActiveMission, DeliveryOrder } from './deliveryTypes';
import type { SeasonId } from '../game/seasons';
import { type AreaKind, inWindow } from './areaCharacter';

export type DemandEventId =
  | 'rain_soup'
  | 'snow_warm'
  | 'late_snack'
  | 'lunch_meal'
  | 'cafe_time'
  | 'winter_snack'
  | 'spring_picnic'
  | 'summer_cool'
  | 'autumn_baseball'
  | 'riverside_outing'
  | 'campus_night'
  | 'office_lunch'
  | 'family_dinner'
  | 'alley_cafe';

export interface DemandEventSpec {
  id: DemandEventId;
  icon: string;
  /** Short tag on call cards / receipts */
  label: string;
  bonus: number;
  /** Chance that a call from a shop that has a matching menu picks one of them */
  pickChance: number;
  /** Menus this event is about */
  menu: RegExp;
  /** When the surcharge is paid (a spilled soup / cold chicken earns nothing extra) */
  condition: { integrityMin?: number; tempMin?: number; onTime?: boolean };
  /** What the rider has to do for the surcharge (shown on the card) */
  conditionText: string;
  /** Why the surcharge was not paid (settlement receipt) */
  missedText: string;
  /** What people order more of (toasts: "🍲 국물 요리 주문 증가") */
  menuNoun: string;
  /** Applies to orders for this kind of customer (any menu) instead of matching menus */
  customerKind?: 'riverside';
  /** A local rush: only calls from shops in this kind of neighbourhood join it (areaCharacter), during `hours` */
  area?: AreaKind;
  /** Minutes of the day [from, to) the local rush runs (to may pass midnight) */
  hours?: readonly [number, number];
}

/** Soups / stews / noodles in broth (탕수육 is not a soup) */
const SOUP_MENU =
  /국밥|해장국|곰탕|추어탕|감자탕|오뎅탕|매운탕|닭개장|짬뽕|라면|라멘|우동|칼국수|쌀국수|전골|찌개|국물|탄탄면|순두부|탕(?!수)/;
/** Late-night snacks */
const SNACK_MENU = /치킨|통닭|족발|보쌈|피자|떡볶이|닭발|곱창|순대|야식|윙봉|똥집|후라이드|양념/;
/** Hearty lunch meals */
const LUNCH_MENU = /백반|정식|국밥|덮밥|도시락|김밥|비빔밥|제육|돈카츠|돈까스|불고기|쌈밥|볶음밥|한상|카레/;
/** Coffee and desserts */
const CAFE_MENU =
  /아메리카노|라떼|커피|콜드브루|스무디|에이드|케이크|마카롱|와플|크루아상|빙수|밀크티|티라미수|프라푸치노/;

/** Winter street food and warm comfort food */
const WINTER_MENU = /만두|떡볶이|국밥|어묵|오뎅|호떡|붕어빵|군고구마|우동|라면|핫초코/;
/** Spring picnic boxes */
const PICNIC_MENU = /도시락|김밥|샌드위치|유부초밥/;
/** Autumn baseball season: chicken & beer sets for the game on TV */
const BASEBALL_MENU = /치킨|통닭|후라이드|양념|닭강정|피자|맥주|치맥/;
/** Summer cold dishes and iced drinks */
const SUMMER_MENU = /냉면|밀면|콩국수|빙수|스무디|에이드|아이스|콜드브루|프라푸치노/;

/** Never matches a menu (customer-based events) */
const NO_MENU = /(?!)/;

/** Family dinner orders in the new-town apartment blocks */
const FAMILY_MENU = /치킨|피자|족발|보쌈|초밥|갈비|찜닭|탕수육|스테이크|파스타|세트|2인|中|L/;

export const DEMAND_EVENTS: Record<DemandEventId, DemandEventSpec> = {
  campus_night: {
    id: 'campus_night',
    icon: '🎓',
    label: '대학가 야식',
    bonus: 1000,
    pickChance: 0.6,
    menu: SNACK_MENU,
    condition: { tempMin: 50 },
    conditionText: '대학가(영통·성균관대) 가게 야식을 따뜻하게 배달 시',
    missedText: '음식이 식어',
    menuNoun: '대학가 야식',
    area: 'campus',
    hours: [22 * 60, 2 * 60],
  },
  office_lunch: {
    id: 'office_lunch',
    icon: '🏢',
    label: '직장인 점심',
    bonus: 800,
    pickChance: 0.6,
    menu: LUNCH_MENU,
    condition: { onTime: true },
    conditionText: '업무·역세권(인계동·수원역) 가게 점심을 제시간에 배달 시',
    missedText: '점심시간이 지나',
    menuNoun: '직장인 점심',
    area: 'office',
    hours: [11 * 60 + 30, 13 * 60 + 30],
  },
  family_dinner: {
    id: 'family_dinner',
    icon: '👨‍👩‍👧',
    label: '신도시 가족 저녁',
    bonus: 900,
    pickChance: 0.6,
    menu: FAMILY_MENU,
    condition: { integrityMin: 80 },
    conditionText: '신도시(광교·호매실) 가게 저녁을 흐트러짐 없이 배달 시',
    missedText: '음식이 흐트러져',
    menuNoun: '가족 저녁 메뉴',
    area: 'newtown',
    hours: [17 * 60 + 30, 20 * 60],
  },
  alley_cafe: {
    id: 'alley_cafe',
    icon: '🏮',
    label: '골목 카페',
    bonus: 700,
    pickChance: 0.6,
    menu: CAFE_MENU,
    condition: { integrityMin: 80 },
    conditionText: '구도심(행궁동·장안·세류) 골목 카페 음료를 안 쏟고 배달 시',
    missedText: '음료가 쏟아져',
    menuNoun: '골목 카페 음료',
    area: 'oldtown',
    hours: [14 * 60, 17 * 60],
  },
  riverside_outing: {
    id: 'riverside_outing',
    icon: '🌿',
    label: '나들이 콜',
    bonus: 1000,
    pickChance: 0,
    menu: NO_MENU,
    condition: { onTime: true },
    conditionText: '제한시간 안에 산책로 쉼터로 배달 시',
    missedText: '늦게 도착해',
    menuNoun: '산책로 쉼터',
    customerKind: 'riverside',
  },
  winter_snack: {
    id: 'winter_snack',
    icon: '🥟',
    label: '겨울 따끈한 분식',
    bonus: 1000,
    pickChance: 0.5,
    menu: WINTER_MENU,
    condition: { tempMin: 70 },
    conditionText: '따뜻하게(온도 70% 이상) 배달 시',
    missedText: '음식이 식어',
    menuNoun: '만두·떡볶이·국밥',
  },
  spring_picnic: {
    id: 'spring_picnic',
    icon: '🌸',
    label: '봄 나들이 도시락',
    bonus: 800,
    pickChance: 0.5,
    menu: PICNIC_MENU,
    condition: { integrityMin: 85 },
    conditionText: '안 흐트러지게(상태 85% 이상) 배달 시',
    missedText: '도시락이 흐트러져',
    menuNoun: '도시락·김밥·샌드위치',
  },
  autumn_baseball: {
    id: 'autumn_baseball',
    icon: '⚾',
    label: '가을 야구 치맥',
    bonus: 1000,
    pickChance: 0.5,
    menu: BASEBALL_MENU,
    condition: { onTime: true },
    conditionText: '경기 시작 전에(제시간) 배달 시',
    missedText: '경기가 이미 시작해',
    menuNoun: '치킨·피자',
  },
  summer_cool: {
    id: 'summer_cool',
    icon: '🍧',
    label: '여름 시원한 메뉴',
    bonus: 1000,
    pickChance: 0.5,
    menu: SUMMER_MENU,
    condition: { tempMin: 70 },
    conditionText: '시원하게(보냉 70% 이상) 배달 시',
    missedText: '시원함이 사라져',
    menuNoun: '냉면·아이스 음료',
  },
  rain_soup: {
    id: 'rain_soup',
    icon: '🍲',
    label: '비 오는 날 국물',
    bonus: 1000,
    pickChance: 0.6,
    menu: SOUP_MENU,
    condition: { integrityMin: 70 },
    conditionText: '안 쏟고 배달 시',
    missedText: '국물이 쏟아져',
    menuNoun: '국물 요리',
  },
  snow_warm: {
    id: 'snow_warm',
    icon: '❄️',
    label: '눈 오는 날 따끈한 국물',
    bonus: 1200,
    pickChance: 0.6,
    menu: SOUP_MENU,
    condition: { tempMin: 70 },
    conditionText: '따뜻하게(온도 70% 이상) 배달 시',
    missedText: '국물이 식어',
    menuNoun: '따끈한 국물 요리',
  },
  late_snack: {
    id: 'late_snack',
    icon: '🍗',
    label: '야식 타임',
    bonus: 800,
    pickChance: 0.55,
    menu: SNACK_MENU,
    condition: { tempMin: 50 },
    conditionText: '따뜻하게 배달 시',
    missedText: '음식이 식어',
    menuNoun: '야식',
  },
  lunch_meal: {
    id: 'lunch_meal',
    icon: '🍱',
    label: '점심 든든 한 끼',
    bonus: 700,
    pickChance: 0.5,
    menu: LUNCH_MENU,
    condition: { onTime: true },
    conditionText: '제시간 배달 시',
    missedText: '제한시간을 넘겨',
    menuNoun: '점심 식사',
  },
  cafe_time: {
    id: 'cafe_time',
    icon: '☕',
    label: '오후 카페 타임',
    bonus: 600,
    pickChance: 0.5,
    menu: CAFE_MENU,
    condition: { integrityMin: 80 },
    conditionText: '음료 안 쏟고 배달 시',
    missedText: '음료가 쏟아져',
    menuNoun: '커피·디저트',
  },
};

/**
 * Events running now: rain or snow first (a rainy / snowy lunch or night favours soups), then the season's call, then
 * the time of day - the lunch rush (demand phase `lunch_peak`), the quiet afternoon (`afternoon`) or the night.
 */
export function activeDemandEvents(
  raining: boolean,
  night: boolean,
  phaseId = '',
  snowing = false,
  season: SeasonId | null = null,
  outing = false,
  /** Minute of the day: adds the local rushes running now (they apply only to calls from their own area) */
  minute: number | null = null,
): DemandEventSpec[] {
  const out: DemandEventSpec[] = [];
  if (minute !== null) {
    for (const e of Object.values(DEMAND_EVENTS)) if (e.area && e.hours && inWindow(minute, e.hours[0], e.hours[1])) out.push(e);
  }
  if (outing) out.push(DEMAND_EVENTS.riverside_outing);
  if (raining) out.push(DEMAND_EVENTS.rain_soup);
  else if (snowing) out.push(DEMAND_EVENTS.snow_warm);
  // the season's own call
  const seasonal = season ? SEASON_EVENTS[season] : undefined;
  if (seasonal) out.push(DEMAND_EVENTS[seasonal]);
  if (phaseId === 'lunch_peak') out.push(DEMAND_EVENTS.lunch_meal);
  else if (phaseId === 'afternoon') out.push(DEMAND_EVENTS.cafe_time);
  if (night) out.push(DEMAND_EVENTS.late_snack);
  return out;
}

/** The seasonal event call of each season */
export const SEASON_EVENTS: Partial<Record<SeasonId, DemandEventId>> = {
  winter: 'winter_snack',
  spring: 'spring_picnic',
  summer: 'summer_cool',
  autumn: 'autumn_baseball',
};

/** The first running event this menu belongs to, or null */
export function eventForMenu(menu: string, events: readonly DemandEventSpec[]): DemandEventSpec | null {
  return events.find((e) => e.menu.test(menu)) ?? null;
}

/**
 * 🌿 나들이 콜: a clear (or cloudy) weekend afternoon - the 6th and 7th working day of each week, 13:00-18:00 - with
 * the walkways open brings people out to the stream benches
 */
export function isOutingTime(day: number, minute: number, raining: boolean, snowing: boolean, flooded: boolean): boolean {
  const dow = ((day - 1) % 7) + 1;
  return (dow === 6 || dow === 7) && minute >= 13 * 60 && minute < 18 * 60 && !raining && !snowing && !flooded;
}

/**
 * The event a new order joins (one per order): a customer-based one first (나들이 콜 for a bench customer - it is why
 * they ordered), else its menu's event
 */
export function eventForOrder(
  menu: string,
  customer: { residenceKind?: string },
  events: readonly DemandEventSpec[],
): DemandEventSpec | null {
  return events.find((e) => e.customerKind && e.customerKind === customer.residenceKind) ?? eventForMenu(menu, events);
}

/**
 * Menu for a new call: during an event a shop that has matching menus picks one of them `pickChance` of the time,
 * otherwise any menu. With no events running it draws exactly like before (one random number).
 */
export function pickMenu(menus: readonly string[], events: readonly DemandEventSpec[], rand: () => number): string {
  const any = () => menus[Math.floor(rand() * menus.length)];
  if (events.length === 0) return any();
  for (const e of events) {
    if (e.customerKind) continue; // about who orders, not what
    const matching = menus.filter((m) => e.menu.test(m));
    if (matching.length > 0 && rand() < e.pickChance) return matching[Math.floor(rand() * matching.length)];
  }
  return any();
}

/** Event surcharge earned by a delivered order (0 when the food missed the event's condition) */
export function eventBonusEarned(
  m: Pick<ActiveMission, 'foodIntegrity' | 'foodTemp'> &
    Partial<Pick<ActiveMission, 'remainingTimeSec'>> & { order: Pick<DeliveryOrder, 'demandEvent' | 'eventBonus'> },
): number {
  const id = m.order.demandEvent;
  if (!id || !m.order.eventBonus) return 0;
  const c = DEMAND_EVENTS[id].condition;
  if (c.integrityMin !== undefined && m.foodIntegrity < c.integrityMin) return 0;
  if (c.tempMin !== undefined && m.foodTemp < c.tempMin) return 0;
  if (c.onTime && (m.remainingTimeSec ?? 0) <= 0) return 0;
  return m.order.eventBonus;
}

/** The events a call from a shop in this kind of neighbourhood can join (other areas' local rushes left out) */
export function eventsForArea(events: readonly DemandEventSpec[], area: AreaKind | null): DemandEventSpec[] {
  return events.filter((e) => !e.area || e.area === area);
}
