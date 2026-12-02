import { DeliveryLocation } from '../types';
import { DISTANCE_BONUS_CAP_M, specialTimeLimit, timeLimitFor, tripMeters, tripNeedSec } from './callDistance';
import { DemandEventSpec, eventForOrder, eventsForArea, pickMenu } from './demandEvents';
import type { AreaKind } from './areaCharacter';
import {
  ALTTLE_FLAT_FEE,
  ActiveMission,
  DeliveryOrder,
  DispatchOrderType,
  SINGLE_FLAT_FEE,
  SPECIAL_ORDERS,
  SpecialOrderKind,
  classifyMenuFood,
  generateKoreanLobbyPin,
  generateRandomInstruction,
  generateUnitNumberForLocation,
} from './deliveryTypes';

/** Weather / time-of-day surcharges stamped on an order when it is generated */
export interface OrderSurcharges {
  rainBonus: number;
  nightBonus: number;
  peakBonus: number;
  /** It is snowing (rainBonus is the snow surcharge) */
  snowDay?: boolean;
  /** Demand events running now (menu choice + surcharge); none when omitted */
  events?: readonly DemandEventSpec[];
}

/** 알뜰배달 distance surcharge: ₩4 per metre past the first ALTTLE_FREE_M of the trip, rounded to ₩100, at most ALTTLE_BONUS_CAP */
export const ALTTLE_FREE_M = 1000;
export const ALTTLE_BONUS_CAP = 6000;
export function alttleDistanceBonus(distanceMeters: number): number {
  return Math.min(ALTTLE_BONUS_CAP, Math.round((Math.max(0, distanceMeters - ALTTLE_FREE_M) * 4) / 100) * 100);
}

/** 한집배달 distance surcharge: ₩12 per metre of the trip (up to DISTANCE_BONUS_CAP_M), rounded to ₩100 */
export function singleDistanceBonus(distanceMeters: number): number {
  return Math.round((Math.min(distanceMeters, DISTANCE_BONUS_CAP_M) * 12) / 100) * 100;
}

/**
 * Builds one delivery order between a shop and a customer: random menu, door PIN, delivery instruction and
 * unit number, food physics class, fee (한집 ₩4,500 + distance / 알뜰 ₩2,800 + distance past 1km) and time limit
 * (300s / 500s, more for long trips).
 * Shared by the phone call board (DeliveryManager) and the 20s dispatch popup (OrderDispatchManager).
 */
export function buildDeliveryOrder(opts: {
  id: string;
  orderNumber: string;
  type: DispatchOrderType;
  shop: DeliveryLocation;
  customer: DeliveryLocation;
  surcharges: OrderSurcharges;
  /** Make it a special order (한집배달 only) */
  special?: SpecialOrderKind;
  regularCustomer?: boolean;
  /** Where the rider is when the call comes in (the ride to the shop counts toward the time limit) */
  rider?: { x: number; z: number };
  /** Kind of neighbourhood the shop is in (areaCharacter): local rush events apply only there */
  shopArea?: AreaKind;
  rand?: () => number;
}): DeliveryOrder {
  const { shop, customer, type } = opts;
  const rand = opts.rand ?? Math.random;
  const spec = opts.special && type === 'SINGLE' ? SPECIAL_ORDERS[opts.special] : null;
  const menus = shop.menus ?? ['배달 음식 세트'];
  // local rushes (대학가 야식 ...) only for shops in their own kind of neighbourhood
  const events = eventsForArea(opts.surcharges.events ?? [], opts.shopArea ?? null);
  const shopMenu = pickMenu(menus, events, rand);
  const event = eventForOrder(shopMenu, customer, events);
  const menuName = spec ? spec.menuFormat(shopMenu) : shopMenu;
  // the trip on the roads (manhattan without the game's navigator); the ride to the shop adds to the time limit
  const distanceMeters = tripMeters(shop, customer);
  const pickupMeters = opts.rider ? tripMeters(opts.rider, shop) : 0;
  const needSec = tripNeedSec(type, pickupMeters, distanceMeters);
  const isSingle = type === 'SINGLE';
  const baseFlatFee = isSingle ? SINGLE_FLAT_FEE : ALTTLE_FLAT_FEE;
  const pin = generateKoreanLobbyPin();
  const food = classifyMenuFood(menuName, shop.id);
  return {
    id: opts.id,
    orderNumber: opts.orderNumber,
    dispatchType: type,
    // a riverside customer waits on the bench: always handed over in person
    deliveryInstruction: customer.residenceKind === 'riverside' ? (generateRandomInstruction(), 'MEET_FACE') : generateRandomInstruction(),
    baseFlatFee,
    timeLimitSec: spec ? specialTimeLimit(spec.kind, spec.timeLimitSec, needSec) : timeLimitFor(type, pickupMeters, distanceMeters),
    shop,
    customer,
    unitNumber: generateUnitNumberForLocation(customer),
    doorPin: pin.code,
    doorPinLabel: pin.label,
    menuName,
    foodTempType: food.tempType,
    isSpillSensitive: food.isSpillSensitive,
    foodCategoryTag: food.categoryTag,
    ...(food.tempDecayMul ? { tempDecayMul: food.tempDecayMul } : {}),
    ...(food.spillDamageMul ? { spillDamageMul: food.spillDamageMul } : {}),
    baseFee: baseFlatFee + (isSingle ? singleDistanceBonus(distanceMeters) : alttleDistanceBonus(distanceMeters)),
    rainBonus: opts.surcharges.rainBonus,
    nightBonus: opts.surcharges.nightBonus,
    peakBonus: opts.surcharges.peakBonus,
    ...(opts.surcharges.snowDay ? { snowDay: true } : {}),
    ...(spec ? { special: spec.kind, specialBonus: spec.bonus } : {}),
    ...(event ? { demandEvent: event.id, eventBonus: event.bonus } : {}),
    ...(opts.regularCustomer ? { regularCustomer: true } : {}),
    distanceMeters,
  };
}

/** Chance that a 한집배달 call is a special order */
export const SPECIAL_ORDER_CHANCE = 0.14;

/**
 * Rolls a special order for a 한집배달 call: none most of the time; urgent deliveries mostly at night,
 * group orders mostly during the lunch / dinner rush.
 */
export function rollSpecialOrder(
  isNight: boolean,
  isPeak: boolean,
  rand: () => number = Math.random,
  /** Rider reputation multiplier on the base chance */
  chanceMul = 1
): SpecialOrderKind | undefined {
  if (rand() >= SPECIAL_ORDER_CHANCE * chanceMul) return undefined;
  const urgentWeight = isNight ? 3 : 1;
  const groupWeight = isPeak ? 3 : 1;
  return rand() * (urgentWeight + groupWeight) < urgentWeight ? 'urgent' : 'group';
}

/** Random order number like "B-07" not already in use (adds it to `used`), or `fallback` after 25 tries */
export function pickOrderNumber(
  used: Set<string>,
  prefixes: readonly string[],
  fallback: string,
  rand: () => number = Math.random
): string {
  for (let tries = 0; tries < 25; tries++) {
    const p = prefixes[Math.floor(rand() * prefixes.length)];
    const code = `${p}${String(1 + Math.floor(rand() * 98)).padStart(2, '0')}`;
    if (!used.has(code)) {
      used.add(code);
      return code;
    }
  }
  return fallback;
}

/** Cooked-food shops whose kitchens often keep riders waiting (chicken, pizza, burger, bunsik, ...) */
export const BUSY_KITCHEN_SHOPS: ReadonlySet<string> = new Set([
  'shop-chicken',
  'shop-bunsik',
  'shop-burger',
  'shop-pizza',
  'shop-katsu',
  'shop-mara',
  'shop-gukbap',
  'shop-haejang',
  'shop-jjamppong',
  'shop-sundae',
  'shop-burgerking',
  'shop-lotteria',
  'shop-pho',
  'shop-sushi',
  'shop-mcd',
]);

/** Chance the food isn't ready at the counter: busy kitchens or several of your orders from the same shop */
export function kitchenDelayChance(shopId: string, sameShopOrders: number): number {
  return BUSY_KITCHEN_SHOPS.has(shopId) || sameShopOrders > 1 ? 0.8 : 0.45;
}

/** A freshly accepted order; ~62% of them get a customer chat event a few seconds after loading */
export function createActiveMission(order: DeliveryOrder, startedAt: number, rand: () => number = Math.random): ActiveMission {
  const willChat = rand() < 0.62;
  return {
    order,
    phase: 'to_pickup',
    foodIntegrity: 100,
    foodTemp: 100,
    spillDamageAccum: 0,
    startedAt,
    remainingTimeSec: order.timeLimitSec,
    cookingDurationSec: 0,
    cookingRemainingSec: 0,
    cargoSlot: null,
    pickedUp: false,
    chatEventTriggered: false,
    chatTriggerDelaySec: willChat ? 4.5 + rand() * 6.5 : 0,
    chatLoadedElapsedSec: 0,
    chatNote: null,
    promisedExtraTip: 0,
  };
}
