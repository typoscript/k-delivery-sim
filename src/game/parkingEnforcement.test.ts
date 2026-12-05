import { describe, expect, it } from 'vitest';
import { ENFORCE_ROLL_SEC, HAZARD_GRACE_BONUS_SEC, PARK_GRACE_SEC, PARK_WARN_BEFORE_SEC, ParkingWatch, classifyParkSpot } from './parkingEnforcement';

const wait = (w: ParkingWatch, sec: number, spot: Parameters<ParkingWatch['step']>[1], patrol = false, rand = () => 0.99) => {
  const events = [];
  for (let t = 0; t < sec; t += 1) {
    const e = w.step(1, spot, patrol, rand);
    if (e) events.push({ t: t + 1, ...e });
  }
  return events;
};

describe('parking enforcement', () => {
  it('classifies the spot', () => {
    const base = { inLot: false, onStationPad: false, atDeliveryStop: false, curbOffset: 20 };
    expect(classifyParkSpot({ ...base, inLot: true, curbOffset: -2 })).toBe('lot');
    expect(classifyParkSpot({ ...base, onStationPad: true })).toBe('station');
    expect(classifyParkSpot({ ...base, atDeliveryStop: true, curbOffset: -1 })).toBe('delivery');
    expect(classifyParkSpot({ ...base, curbOffset: -1 })).toBe('road');
    expect(classifyParkSpot({ ...base, curbOffset: 2 })).toBe('sidewalk');
    expect(classifyParkSpot(base)).toBe('other');
  });

  it('a parking lot is always fine', () => {
    expect(wait(new ParkingWatch(), 3600, 'lot', true)).toEqual([]);
  });

  it('on the road: a warning before the grace ends, then a patrol car writes the ticket, once', () => {
    const w = new ParkingWatch();
    const ev = wait(w, PARK_GRACE_SEC.road + 5, 'road', true);
    expect(ev[0]).toMatchObject({ kind: 'warn', t: PARK_GRACE_SEC.road - PARK_WARN_BEFORE_SEC });
    expect(ev[1]).toMatchObject({ kind: 'ticket', t: PARK_GRACE_SEC.road });
    expect(wait(w, 600, 'road', true)).toEqual([]);
    // moving the scooter starts a new stop
    w.moved();
    expect(wait(w, PARK_GRACE_SEC.road, 'road', true).map((e) => e.kind)).toEqual(['warn', 'ticket']);
  });

  it('without a patrol: 단속반 rolls every ENFORCE_ROLL_SEC after the grace', () => {
    const lucky = wait(new ParkingWatch(), PARK_GRACE_SEC.sidewalk + ENFORCE_ROLL_SEC * 10, 'sidewalk', false, () => 0.99);
    expect(lucky.map((e) => e.kind)).toEqual(['warn']);
    const caught = wait(new ParkingWatch(), PARK_GRACE_SEC.sidewalk + ENFORCE_ROLL_SEC + 1, 'sidewalk', false, () => 0.01);
    // the roll clock starts on the step the grace runs out
    expect(caught.at(-1)).toMatchObject({ kind: "ticket", t: PARK_GRACE_SEC.sidewalk + ENFORCE_ROLL_SEC - 1 });
  });

  it('leaving hazard lights (비상등) ON extends the parking grace period by +60s', () => {
    const w = new ParkingWatch();
    const events: Array<{ t: number; kind: string }> = [];
    for (let t = 1; t <= PARK_GRACE_SEC.road + HAZARD_GRACE_BONUS_SEC + 2; t++) {
      const e = w.step(1, 'road', true, () => 0.99, true);
      if (e) events.push({ t, kind: e.kind });
    }
    expect(events[0]).toEqual({ t: PARK_GRACE_SEC.road + HAZARD_GRACE_BONUS_SEC - PARK_WARN_BEFORE_SEC, kind: 'warn' });
    expect(events[1]).toEqual({ t: PARK_GRACE_SEC.road + HAZARD_GRACE_BONUS_SEC, kind: 'ticket' });
  });
});
