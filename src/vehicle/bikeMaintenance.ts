import { clamp } from '../types';
import type { BikeGarageSave, ScooterModelId } from './ScooterModels';

/**
 * Distance-based scooter consumables (주행거리 기반 소모품 관리):
 * - Tires (전·후륜 타이어): wear over TIRE_LIFE_M (40km). Worn tread cuts wet/snow cornering & braking grip
 *   sharply (-26% at 0%) and dry grip/braking mildly (-10% / -12%).
 * - Engine oil / EV gear oil & brake pads (엔진오일 · EV 감속기 오일): wear over OIL_LIFE_M (25km).
 *   Old oil lowers acceleration (-12% at 0%) and increases fuel/battery burn (+20% at 0%).
 *
 * Above WEAR_PLATEAU_PCT (70% remaining life) consumables perform at 100% (1.0x), matching real-world
 * fresh tread / viscosity and keeping short-ride physics fingerprints identical.
 */

export type ConsumableKind = 'tires' | 'oil';

/** Full front/rear tire set life in meters (40km) */
export const TIRE_LIFE_M = 40_000;
/** Engine oil / EV gear-oil & pad service interval in meters (25km) */
export const OIL_LIFE_M = 25_000;

/** Health % above which no performance penalty applies */
export const WEAR_PLATEAU_PCT = 70;
/** Health % at or below which dashboard / toast maintenance warnings appear */
export const WEAR_WARN_PCT = 25;

/** Minimum worn distance (meters) before replacement is needed (~99% health) */
export const MIN_REPLACE_DIST_M = 300;

export const TIRE_REPLACE_COST = 18_000;
export const OIL_CHANGE_COST = 9_000;

export interface BikeWearState {
  /** Cumulative distance ridden on this bike (meters) */
  odometerM: number;
  /** Distance ridden since the last tire replacement (meters, 0..TIRE_LIFE_M) */
  tireDistM: number;
  /** Distance ridden since the last oil / drivetrain service (meters, 0..OIL_LIFE_M) */
  oilDistM: number;
}

export interface WearEffects {
  dryGripMul: number;
  wetGripMul: number;
  dryBrakeMul: number;
  accelMul: number;
  fuelBurnMul: number;
}

export interface ConsumableMeta {
  kind: ConsumableKind;
  icon: string;
  name: string;
  shortName: string;
  actionLabel: string;
  lifeKm: number;
  cost: number;
}

export function freshBikeWear(): BikeWearState {
  return { odometerM: 0, tireDistM: 0, oilDistM: 0 };
}

export function tireHealthPct(wear: Pick<BikeWearState, 'tireDistM'>): number {
  return clamp(100 * (1 - wear.tireDistM / TIRE_LIFE_M), 0, 100);
}

export function oilHealthPct(wear: Pick<BikeWearState, 'oilDistM'>): number {
  return clamp(100 * (1 - wear.oilDistM / OIL_LIFE_M), 0, 100);
}

export function consumableHealthPct(wear: BikeWearState, kind: ConsumableKind): number {
  return kind === 'tires' ? tireHealthPct(wear) : oilHealthPct(wear);
}

export function needsConsumableService(wear: BikeWearState, kind: ConsumableKind): boolean {
  const dist = kind === 'tires' ? wear.tireDistM : wear.oilDistM;
  return dist >= MIN_REPLACE_DIST_M;
}

export function advanceBikeWear(wear: BikeWearState, distM: number): void {
  if (!(distM > 0) || !Number.isFinite(distM)) return;
  wear.odometerM += distM;
  wear.tireDistM = Math.min(TIRE_LIFE_M, wear.tireDistM + distM);
  wear.oilDistM = Math.min(OIL_LIFE_M, wear.oilDistM + distM);
}

export function replaceConsumable(wear: BikeWearState, kind: ConsumableKind): void {
  if (kind === 'tires') wear.tireDistM = 0;
  else wear.oilDistM = 0;
}

export function computeWearEffects(tirePct: number, oilPct: number): WearEffects {
  const tWear = tirePct >= WEAR_PLATEAU_PCT ? 0 : clamp((WEAR_PLATEAU_PCT - tirePct) / WEAR_PLATEAU_PCT, 0, 1);
  const oWear = oilPct >= WEAR_PLATEAU_PCT ? 0 : clamp((WEAR_PLATEAU_PCT - oilPct) / WEAR_PLATEAU_PCT, 0, 1);
  return {
    dryGripMul: 1 - 0.1 * tWear,
    wetGripMul: 1 - 0.26 * tWear,
    dryBrakeMul: 1 - 0.12 * tWear,
    accelMul: 1 - 0.12 * oWear,
    fuelBurnMul: 1 + 0.2 * oWear,
  };
}

export function consumableMeta(kind: ConsumableKind, isElectric: boolean): ConsumableMeta {
  if (kind === 'tires') {
    return {
      kind: 'tires',
      icon: '🛞',
      name: '전·후륜 타이어 세트',
      shortName: '타이어',
      actionLabel: '교체',
      lifeKm: TIRE_LIFE_M / 1000,
      cost: TIRE_REPLACE_COST,
    };
  }
  return isElectric
    ? {
        kind: 'oil',
        icon: '⚙️',
        name: 'EV 감속기 오일 · 패드 점검',
        shortName: '구동계',
        actionLabel: '점검',
        lifeKm: OIL_LIFE_M / 1000,
        cost: OIL_CHANGE_COST,
      }
    : {
        kind: 'oil',
        icon: '🛢️',
        name: '100% 합성 엔진오일',
        shortName: '엔진오일',
        actionLabel: '교환',
        lifeKm: OIL_LIFE_M / 1000,
        cost: OIL_CHANGE_COST,
      };
}

/** Reads a bike's saved wear (returns a fresh copy if the bike has not been ridden yet) */
export function getBikeWear(garage: BikeGarageSave, modelId: ScooterModelId = garage.modelId): BikeWearState {
  const w = garage.wear?.[modelId];
  return w ? { odometerM: w.odometerM, tireDistM: w.tireDistM, oilDistM: w.oilDistM } : freshBikeWear();
}

/** Writes a bike's live wear into the garage save (omits untouched 0m entries so clean saves stay compact) */
export function setBikeWear(garage: BikeGarageSave, modelId: ScooterModelId, wear: BikeWearState | unknown): void {
  if (!wear || typeof wear !== 'object') return;
  const w = wear as Partial<BikeWearState>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const clean: BikeWearState = {
    odometerM: Math.round(num(w.odometerM) * 10) / 10,
    tireDistM: clamp(Math.round(num(w.tireDistM) * 10) / 10, 0, TIRE_LIFE_M),
    oilDistM: clamp(Math.round(num(w.oilDistM) * 10) / 10, 0, OIL_LIFE_M),
  };
  if (clean.odometerM <= 0 && clean.tireDistM <= 0 && clean.oilDistM <= 0) {
    if (garage.wear) {
      delete garage.wear[modelId];
      if (Object.keys(garage.wear).length === 0) delete garage.wear;
    }
    return;
  }
  if (!garage.wear) garage.wear = {};
  garage.wear[modelId] = clean;
}

const VALID_MODELS: readonly ScooterModelId[] = ['pcx', 'cub', 'electric'];

/** Parses and sanitizes `wear` from localStorage; returns undefined when empty or invalid */
export function parseGarageWearMap(raw: unknown): Partial<Record<ScooterModelId, BikeWearState>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Partial<Record<ScooterModelId, BikeWearState>> = {};
  let count = 0;
  for (const id of VALID_MODELS) {
    if (!Object.hasOwn(raw, id)) continue;
    const entry = (raw as Record<string, unknown>)[id];
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
    const odometerM = Math.round(num(e.odometerM) * 10) / 10;
    const tireDistM = clamp(Math.round(num(e.tireDistM) * 10) / 10, 0, TIRE_LIFE_M);
    const oilDistM = clamp(Math.round(num(e.oilDistM) * 10) / 10, 0, OIL_LIFE_M);
    if (odometerM > 0 || tireDistM > 0 || oilDistM > 0) {
      out[id] = { odometerM, tireDistM, oilDistM };
      count++;
    }
  }
  return count > 0 ? out : undefined;
}
