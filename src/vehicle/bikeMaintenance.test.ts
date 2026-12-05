import { describe, expect, it } from 'vitest';
import {
  OIL_CHANGE_COST,
  OIL_LIFE_M,
  TIRE_LIFE_M,
  TIRE_REPLACE_COST,
  WEAR_PLATEAU_PCT,
  WEAR_WARN_PCT,
  advanceBikeWear,
  computeWearEffects,
  consumableMeta,
  freshBikeWear,
  getBikeWear,
  needsConsumableService,
  oilHealthPct,
  parseGarageWearMap,
  replaceConsumable,
  setBikeWear,
  tireHealthPct,
} from './bikeMaintenance';
import { BikeGarageSave } from './ScooterModels';
import { ScooterInput, ScooterPhysics } from './ScooterPhysics';

const DT = 1 / 60;
const idle: ScooterInput = { throttle: false, brake: false, steerLeft: false, steerRight: false, handbrake: false };

describe('bikeMaintenance domain logic', () => {
  it('tracks odometer, tire life (40km) and oil life (25km), and resets only the serviced consumable', () => {
    const w = freshBikeWear();
    expect(tireHealthPct(w)).toBe(100);
    expect(oilHealthPct(w)).toBe(100);
    expect(needsConsumableService(w, 'tires')).toBe(false);
    expect(needsConsumableService(w, 'oil')).toBe(false);

    advanceBikeWear(w, 12_500);
    expect(w.odometerM).toBe(12_500);
    expect(oilHealthPct(w)).toBeCloseTo(50, 5);
    expect(tireHealthPct(w)).toBeCloseTo(68.75, 5);
    expect(needsConsumableService(w, 'tires')).toBe(true);
    expect(needsConsumableService(w, 'oil')).toBe(true);

    replaceConsumable(w, 'oil');
    expect(w.oilDistM).toBe(0);
    expect(oilHealthPct(w)).toBe(100);
    expect(w.tireDistM).toBe(12_500);
    expect(w.odometerM).toBe(12_500);

    // Clamps wear distances at full life while odometer keeps counting
    advanceBikeWear(w, 60_000);
    expect(w.odometerM).toBe(72_500);
    expect(w.tireDistM).toBe(TIRE_LIFE_M);
    expect(w.oilDistM).toBe(OIL_LIFE_M);
    expect(tireHealthPct(w)).toBe(0);
    expect(oilHealthPct(w)).toBe(0);
  });

  it('keeps 1.0x multipliers on the fresh plateau (>= 70%) and degrades smoothly below it', () => {
    expect(computeWearEffects(100, 100)).toEqual({
      dryGripMul: 1,
      wetGripMul: 1,
      dryBrakeMul: 1,
      accelMul: 1,
      fuelBurnMul: 1,
    });
    expect(computeWearEffects(WEAR_PLATEAU_PCT, WEAR_PLATEAU_PCT)).toEqual({
      dryGripMul: 1,
      wetGripMul: 1,
      dryBrakeMul: 1,
      accelMul: 1,
      fuelBurnMul: 1,
    });

    const half = computeWearEffects(35, 35);
    const dead = computeWearEffects(0, 0);
    expect(half.wetGripMul).toBeLessThan(1);
    expect(dead.wetGripMul).toBeLessThan(half.wetGripMul);
    expect(dead.wetGripMul).toBeCloseTo(0.74, 5);
    expect(dead.dryGripMul).toBeCloseTo(0.9, 5);
    expect(dead.dryBrakeMul).toBeCloseTo(0.88, 5);
    expect(dead.accelMul).toBeCloseTo(0.88, 5);
    expect(dead.fuelBurnMul).toBeCloseTo(1.2, 5);
  });

  it('adapts oil service labels for electric vs internal-combustion scooters', () => {
    expect(consumableMeta('tires', false).cost).toBe(TIRE_REPLACE_COST);
    expect(consumableMeta('oil', false).name).toContain('엔진오일');
    expect(consumableMeta('oil', true).name).toContain('EV 감속기');
    expect(consumableMeta('oil', true).cost).toBe(OIL_CHANGE_COST);
  });

  it('stores per-bike wear cleanly and strips invalid save entries', () => {
    const g: BikeGarageSave = {
      modelId: 'pcx',
      paintId: 'pearl_white',
      ownedModels: ['pcx', 'electric'],
      ownedPaints: ['pearl_white'],
    };
    setBikeWear(g, 'pcx', freshBikeWear());
    expect(g.wear).toBeUndefined();

    setBikeWear(g, 'pcx', { odometerM: 15234.56, tireDistM: 8100, oilDistM: 4200 });
    setBikeWear(g, 'electric', { odometerM: 3200, tireDistM: 3200, oilDistM: 1000 });
    expect(getBikeWear(g, 'pcx')).toEqual({ odometerM: 15234.6, tireDistM: 8100, oilDistM: 4200 });
    expect(getBikeWear(g, 'cub')).toEqual(freshBikeWear());

    expect(
      parseGarageWearMap({
        pcx: { odometerM: 5000, tireDistM: 999_999, oilDistM: -20 },
        cub: { odometerM: 0, tireDistM: 0, oilDistM: 0 },
        rocket: { odometerM: 1000, tireDistM: 500, oilDistM: 500 },
        toString: { odometerM: 1000 },
      }),
    ).toEqual({
      pcx: { odometerM: 5000, tireDistM: TIRE_LIFE_M, oilDistM: 0 },
    });
    expect(parseGarageWearMap('bad')).toBeUndefined();
  });
});

describe('ScooterPhysics consumable integration', () => {
  it('accumulates real moved distance (not teleport or wall-blocked throttle) and warns once at <= 25%', () => {
    const p = new ScooterPhysics();
    const warnings: string[] = [];
    p.setOnWearWarning((kind, pct) => warnings.push(`${kind}:${Math.round(pct)}`));
    p.loadWear({
      odometerM: 18_700,
      tireDistM: TIRE_LIFE_M * (1 - (WEAR_WARN_PCT + 0.2) / 100),
      oilDistM: OIL_LIFE_M * (1 - (WEAR_WARN_PCT + 0.2) / 100),
    });
    p.placeAt(0, 0, 0);
    // Teleporting does not add distance or wipe wear
    expect(p.state.odometerM).toBe(18_700);
    p.setMounted(true);

    for (let t = 0; t < 8; t += DT) {
      p.step(DT, { ...idle, throttle: true }, []);
    }
    expect(p.state.odometerM).toBeGreaterThan(18_780);
    // Oil (25km life -> 50m for 0.2%) crosses 25% before tires (40km life -> 80m for 0.2%)
    expect(warnings).toEqual(['oil:25', 'tires:25']);

    // Pressing throttle while wedged against a wall does not add fake mileage
    p.placeAt(0, 0, 0);
    p.setMounted(true);
    const odoBeforeWall = p.state.odometerM;
    const blockingWall = [{ minX: -10, maxX: 10, minZ: 0.6, maxZ: 5 }];
    for (let t = 0; t < 3; t += DT) {
      p.step(DT, { ...idle, throttle: true }, blockingWall);
    }
    expect(p.state.odometerM - odoBeforeWall).toBeLessThan(1);

    // Replacing oil resets oil health to 100% and re-arms its warning without touching tires
    p.replaceConsumable('oil');
    expect(p.state.oilHealth).toBe(100);
    expect(p.state.tireHealth).toBeLessThanOrEqual(WEAR_WARN_PCT);
  });

  it('worn tires lengthen wet braking distance and worn oil burns more fuel with slower acceleration', () => {
    const wetStop = (tireDistM: number) => {
      const p = new ScooterPhysics();
      p.loadWear({ odometerM: tireDistM, tireDistM, oilDistM: 0 });
      p.placeAt(0, 0, 0);
      p.setMounted(true);
      const wet = { isRaining: true, surface: 'none' as const };
      for (let t = 0; t < 4; t += DT) p.step(DT, { ...idle, throttle: true }, [], wet);
      const z0 = p.state.z;
      for (let t = 0; t < 6 && p.state.speed > 0.05; t += DT) p.step(DT, { ...idle, brake: true }, [], wet);
      return p.state.z - z0;
    };
    expect(wetStop(TIRE_LIFE_M)).toBeGreaterThan(wetStop(0) * 1.2);

    const accelRun = (oilDistM: number) => {
      const p = new ScooterPhysics();
      p.loadWear({ odometerM: oilDistM, tireDistM: 0, oilDistM });
      p.placeAt(0, 0, 0);
      p.setMounted(true);
      for (let t = 0; t < 3; t += DT) p.step(DT, { ...idle, throttle: true }, []);
      return { speed: p.state.speed, fuelUsed: 100 - p.state.fuel };
    };
    const fresh = accelRun(0);
    const oldOil = accelRun(OIL_LIFE_M);
    expect(oldOil.speed).toBeLessThan(fresh.speed);
    expect(oldOil.fuelUsed).toBeGreaterThan(fresh.fuelUsed);
  });
});
