import { describe, expect, it } from 'vitest';
import { DayRouteRecorder, ROUTE_MAX_POINTS, routeBounds } from './dayRoute';
import { dayRouteSectionHtml } from '../ui/modals/serviceModals';

const districtOf = (x: number) => (x < 1000 ? 'ingye' : 'yeongtong');

describe("the day's route", () => {
  it('samples every few metres, a teleport starts a new line without distance', () => {
    const r = new DayRouteRecorder(districtOf);
    r.step(0, 0);
    r.step(5, 0); // too close: skipped
    r.step(20, 0);
    r.step(40, 0);
    r.step(5000, 0); // teleport
    r.step(5030, 0);
    const s = r.snapshot();
    expect(s.lines).toEqual([
      [0, 0, 20, 0, 40, 0],
      [5000, 0, 5030, 0],
    ]);
    expect(s.distanceM).toBe(70);
    expect(s.districts.sort()).toEqual(['ingye', 'yeongtong']);
    r.reset();
    expect(r.snapshot()).toEqual({ lines: [], distanceM: 0, districts: [] });
  });

  it('keeps the shape when the day gets long (thinned, ends kept)', () => {
    const r = new DayRouteRecorder(districtOf);
    for (let i = 0; i <= ROUTE_MAX_POINTS + 10; i++) r.step(i * 20, 0);
    const line = r.snapshot().lines[0];
    expect(line.length / 2).toBeLessThan(ROUTE_MAX_POINTS);
    expect(line.slice(0, 2)).toEqual([0, 0]);
    expect(r.snapshot().distanceM).toBe((ROUTE_MAX_POINTS + 10) * 20);
  });

  it('bounds cover the route and the drops, at least 800m', () => {
    const b = routeBounds({ lines: [[0, 0, 100, 0]], distanceM: 100, districts: [] }, [{ x: 50, z: 300, emoji: '🍗' }])!;
    expect(b.maxX - b.minX).toBe(800);
    expect(b.minZ).toBeLessThanOrEqual(0);
    expect(b.maxZ).toBeGreaterThanOrEqual(300);
    expect(routeBounds({ lines: [], distanceM: 0, districts: [] }, [])).toBeNull();
  });

  it('the statement section: distance, drops and districts', () => {
    const html = dayRouteSectionHtml({
      route: { lines: [[0, 0, 100, 0]], distanceM: 12345, districts: ['ingye', 'yeongtong'] },
      drops: [{ x: 0, z: 0, emoji: '🍗' }, { x: 9, z: 9, emoji: '☕' }],
    });
    expect(html).toContain('12.3km');
    expect(html).toContain('2곳 (지도의 번호 순서)');
    expect(html).toContain('인계동 · 영통');
    expect(html).toContain('id="rep-route-map"');
  });
});
