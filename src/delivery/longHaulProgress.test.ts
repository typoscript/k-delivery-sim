import { describe, expect, it } from 'vitest';
import { HalfwayTracker, formatDistance, formatMinSec, longHaulStatus } from './longHaulProgress';

const mission = (over: Record<string, unknown> = {}) =>
  ({ order: { id: 'L1', special: 'longhaul', distanceMeters: 3000 }, pickedUp: true, remainingTimeSec: 600, ...over }) as never;

describe('long haul progress', () => {
  it('pace from the arrival estimate against the time left', () => {
    expect(longHaulStatus(mission(), 1000)).toMatchObject({ remainingM: 1000, pace: 'ok', pastHalfway: true });
    expect(longHaulStatus(mission({ remainingTimeSec: 200 }), 1000)!.pace).toBe('tight'); // 184s needed
    expect(longHaulStatus(mission({ remainingTimeSec: 120 }), 1000)!.pace).toBe('late');
    expect(longHaulStatus(mission(), 2500)!.pastHalfway).toBe(false);
    // not picked up yet / not a long haul: no status
    expect(longHaulStatus(mission({ pickedUp: false }), 1000)).toBeNull();
    expect(longHaulStatus({ order: { id: 'x', distanceMeters: 900 }, pickedUp: true, remainingTimeSec: 300 } as never, 500)).toBeNull();
  });

  it('the halfway line comes once per order', () => {
    const t = new HalfwayTracker();
    expect(t.step('L1', longHaulStatus(mission(), 2500))).toBeNull();
    const line = t.step('L1', longHaulStatus(mission(), 1400));
    expect(line).toContain('절반 왔어요');
    expect(line).toContain('1.4킬로미터');
    expect(t.step('L1', longHaulStatus(mission(), 1000))).toBeNull();
  });

  it('formats', () => {
    expect(formatMinSec(250)).toBe('4분 10초');
    expect(formatMinSec(42)).toBe('42초');
    expect(formatDistance(2340)).toBe('2.3km');
    expect(formatDistance(850)).toBe('850m');
  });
});
