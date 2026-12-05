/**
 * Area character (지역별 특색): each work district is one of four kinds of neighbourhood, and that shapes its calls —
 * which shops get orders at which time of day, which kind of home orders, and a local rush with its own event
 * surcharge (see demandEvents `area`). Pure logic, unit tested.
 */
import type { SuwonDistrictId } from '../data/suwonTypes';
import type { DeliveryLocation, ResidenceKind } from '../types';
import { districtIdAt } from '../data/suwonDistricts';

export type AreaKind = 'campus' | 'office' | 'newtown' | 'oldtown';

export const AREA_OF_DISTRICT: Record<SuwonDistrictId, AreaKind> = {
  ingye: 'office',
  suwon_station: 'office',
  haenggung: 'oldtown',
  jangan: 'oldtown',
  seryu: 'oldtown',
  gwanggyo: 'newtown',
  homaesil: 'newtown',
  yeongtong: 'campus',
  skku: 'campus',
  mangpo: 'newtown',
  hwaseo: 'office',
  worldcup: 'office',
};

interface TimedWeights {
  /** Minutes of the day [from, to) (to may pass midnight: 22:00 -> 02:00 is 1320 -> 120) */
  from: number;
  to: number;
  /** Shop category (its emoji) -> weight; others 1 */
  shops: Partial<Record<string, number>>;
}

export interface AreaSpec {
  kind: AreaKind;
  icon: string;
  label: string;
  /** Shops favoured at certain times of day */
  shopTimes: readonly TimedWeights[];
  /** Customers: home kind -> weight (others 1) */
  homes: Partial<Record<ResidenceKind, number>>;
}

const h = (hours: number, minutes = 0) => hours * 60 + minutes;

export const AREA_SPECS: Record<AreaKind, AreaSpec> = {
  campus: {
    kind: 'campus',
    icon: '🎓',
    label: '대학가',
    shopTimes: [
      // late-night snacks after class and drinks
      { from: h(21), to: h(2), shops: { '🍗': 2.5, '🍢': 2.5, '🍕': 2, '🍔': 2, '🥟': 1.8, '🍺': 2, '🍟': 2 } },
      { from: h(14), to: h(18), shops: { '☕': 1.8, '🍢': 1.5 } },
    ],
    // 원룸·오피스텔 (low-rise villas are the 원룸 buildings here)
    homes: { officetel: 4, walkup_villa: 1.8 },
  },
  office: {
    kind: 'office',
    icon: '🏢',
    label: '업무·역세권',
    shopTimes: [
      { from: h(11), to: h(14), shops: { '🍚': 2.2, '🍲': 2, '🍜': 1.8, '🍣': 1.5 } },
      { from: h(7), to: h(10), shops: { '☕': 2, '🥐': 2 } },
    ],
    homes: { officetel: 3 },
  },
  newtown: {
    kind: 'newtown',
    icon: '🏙️',
    label: '신도시 아파트',
    shopTimes: [{ from: h(17), to: h(21), shops: { '🍗': 2, '🍕': 2, '🥩': 2, '🍣': 1.8 } }],
    homes: { apartment: 2.5 },
  },
  oldtown: {
    kind: 'oldtown',
    icon: '🏮',
    label: '구도심 골목',
    shopTimes: [
      { from: h(14), to: h(17), shops: { '☕': 2, '🥐': 1.8 } },
      { from: h(6), to: h(11), shops: { '🍲': 1.8, '🍚': 1.5 } },
    ],
    // 엘리베이터 없는 구축 빌라
    homes: { walkup_villa: 2.2 },
  },
};

const wrap = (m: number) => ((Math.floor(m) % 1440) + 1440) % 1440;

/** Is minute `m` inside [from, to) (passing midnight when to < from)? */
export function inWindow(m: number, from: number, to: number): boolean {
  const x = wrap(m);
  return from <= to ? x >= from && x < to : x >= from || x < to;
}

/** After midnight the convenience stores are what is open: 🏪 calls this many times as likely, in every area */
export const LATE_NIGHT_STORE_WEIGHT = 2.5;
export const LATE_NIGHT_STORE_HOURS: readonly [number, number] = [0, 5 * 60];

/** Weight of a shop for a call in an area at this minute (1 = no preference) */
export function shopWeight(area: AreaKind, minute: number, shop: Pick<DeliveryLocation, 'emoji'>): number {
  let w = 1;
  for (const t of AREA_SPECS[area].shopTimes) if (inWindow(minute, t.from, t.to)) w = Math.max(w, t.shops[shop.emoji] ?? 1);
  if (shop.emoji === '🏪' && inWindow(minute, LATE_NIGHT_STORE_HOURS[0], LATE_NIGHT_STORE_HOURS[1])) {
    w = Math.max(w, LATE_NIGHT_STORE_WEIGHT);
  }
  return w;
}

/** Weight of a customer for a call in an area (1 = no preference) */
export function homeWeight(area: AreaKind, customer: Pick<DeliveryLocation, 'residenceKind'>): number {
  return customer.residenceKind ? (AREA_SPECS[area].homes[customer.residenceKind] ?? 1) : 1;
}

/** Index picked from weights with one random number (uniform when all weights are 1) */
export function weightedIndex(weights: readonly number[], rand: () => number): number {
  let total = 0;
  for (const w of weights) total += w;
  let r = rand() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

/** The kind of neighbourhood a point is in (the district it belongs to) */
export function areaKindAt(x: number, z: number): AreaKind {
  return AREA_OF_DISTRICT[districtIdAt(x, z)] ?? 'office';
}
