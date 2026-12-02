import { describe, expect, it } from 'vitest';
import { AREA_OF_DISTRICT, areaKindAt, homeWeight, inWindow, shopWeight, weightedIndex } from './areaCharacter';
import { SUWON_DISTRICTS } from '../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../data/suwonUnified';
import { DEMAND_EVENTS, activeDemandEvents, eventsForArea } from './demandEvents';
import { buildDeliveryOrder } from './orderFactory';
import type { DeliveryLocation } from '../types';

describe('area character', () => {
  it('every district has a kind of neighbourhood; a work district station is in its own', () => {
    for (const d of SUWON_DISTRICTS) expect(AREA_OF_DISTRICT[d.id]).toBeDefined();
    const yt = SUWON_OPEN_WORLD.workDistricts!.find((w) => w.id === 'yeongtong')!;
    expect(areaKindAt(yt.station.x, yt.station.z)).toBe('campus');
    const hm = SUWON_OPEN_WORLD.workDistricts!.find((w) => w.id === 'homaesil')!;
    expect(areaKindAt(hm.station.x, hm.station.z)).toBe('newtown');
  });

  it('time windows pass midnight', () => {
    expect(inWindow(23 * 60, 22 * 60, 2 * 60)).toBe(true);
    expect(inWindow(60, 22 * 60, 2 * 60)).toBe(true);
    expect(inWindow(3 * 60, 22 * 60, 2 * 60)).toBe(false);
    expect(inWindow(12 * 60, 11 * 60, 14 * 60)).toBe(true);
  });

  it('campus nights favour chicken and 분식, new towns apartments, old towns walk-up villas', () => {
    expect(shopWeight('campus', 23 * 60, { emoji: '🍗' })).toBe(2.5);
    expect(shopWeight('campus', 12 * 60, { emoji: '🍗' })).toBe(1);
    expect(shopWeight('office', 12 * 60, { emoji: '🍚' })).toBe(2.2);
    expect(homeWeight('newtown', { residenceKind: 'apartment' })).toBe(2.5);
    expect(homeWeight('oldtown', { residenceKind: 'walkup_villa' })).toBe(2.2);
    expect(homeWeight('oldtown', { residenceKind: 'apartment' })).toBe(1);
  });

  it('weighted picks follow the weights and stay uniform with all ones', () => {
    let s = 1;
    const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    const counts = [0, 0];
    for (let i = 0; i < 4000; i++) counts[weightedIndex([1, 3], rand)]++;
    expect(counts[1] / counts[0]).toBeGreaterThan(2.5);
    expect(counts[1] / counts[0]).toBeLessThan(3.5);
    // same index as a plain uniform pick for the same random number
    for (const r of [0, 0.2, 0.5, 0.99]) expect(weightedIndex([1, 1, 1, 1], () => r)).toBe(Math.floor(r * 4));
  });

  it('a local rush runs in its hours and only joins calls from shops of its area', () => {
    const at22 = activeDemandEvents(false, true, '', false, null, false, 22 * 60).map((e) => e.id);
    expect(at22).toContain('campus_night');
    expect(at22).not.toContain('office_lunch');
    expect(activeDemandEvents(false, true).map((e) => e.id)).not.toContain('campus_night'); // no minute: as before
    const evs = [DEMAND_EVENTS.campus_night, DEMAND_EVENTS.late_snack];
    expect(eventsForArea(evs, 'office').map((e) => e.id)).toEqual(['late_snack']);
    const shop: DeliveryLocation = { id: 's', name: '치킨집', x: 0, z: 0, type: 'shop', emoji: '🍗', menus: ['후라이드 치킨 + 콜라'] };
    const home: DeliveryLocation = { id: 'h', name: '원룸', x: 300, z: 0, type: 'residential', emoji: '🏠' };
    const base = { id: 'o', orderNumber: 'A-01', type: 'SINGLE' as const, shop, customer: home, rand: () => 0 };
    const surcharges = { rainBonus: 0, nightBonus: 0, peakBonus: 0, events: [DEMAND_EVENTS.campus_night] };
    expect(buildDeliveryOrder({ ...base, surcharges, shopArea: 'campus' }).demandEvent).toBe('campus_night');
    expect(buildDeliveryOrder({ ...base, surcharges, shopArea: 'office' }).demandEvent).toBeUndefined();
  });
});
