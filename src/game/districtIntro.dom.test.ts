// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { VisitedDistricts, VISITED_DISTRICTS_KEY, compassWord, districtIntro } from './districtIntro';
import { DistrictIntroCard } from '../ui/districtIntroCard';
import type { ServiceStationInfo } from '../types';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const station = (name: string, kind: ServiceStationInfo['kind'], x: number, z: number) =>
  ({ name, kind, interactX: x, interactZ: z }) as ServiceStationInfo;

describe('first visit to a district', () => {
  it('compass words (+Z north, +X west)', () => {
    expect(compassWord(0, 100)).toBe('북쪽');
    expect(compassWord(-100, 0)).toBe('동쪽');
    expect(compassWord(100, 0)).toBe('서쪽');
    expect(compassWord(-70, -70)).toBe('남동쪽');
  });

  it('the card: area, local rush and the nearest gas station / repair shop', () => {
    const intro = districtIntro('yeongtong', 0, 0, [
      station('먼 주유소', 'gas', 0, 2000),
      station('가까운 주유소', 'gas', -300, 0),
      station('번개 오토바이 센터', 'repair', 0, -120),
    ])!;
    expect(intro.area).toBe('🎓 대학가');
    expect(intro.rush).toContain('대학가 야식 22:00~02:00');
    expect(intro.nearby).toEqual(['⛽ 가까운 주유소 · 동쪽 300m', '🔧 번개 오토바이 센터 · 남쪽 120m']);
  });

  it('remembers visits (first time only), survives a reload and junk storage', () => {
    const s = memory();
    const v = new VisitedDistricts(s);
    expect(v.enter('ingye')).toBe(true);
    expect(v.enter('ingye')).toBe(false);
    expect(new VisitedDistricts(s).has('ingye')).toBe(true);
    s.m.set(VISITED_DISTRICTS_KEY, '{oops');
    expect(new VisitedDistricts(s).enter('ingye')).toBe(true);
    expect(new VisitedDistricts(null).enter('skku')).toBe(true);
  });

  it('shows the card and closes it with ✕', () => {
    const card = new DistrictIntroCard();
    card.show(districtIntro('homaesil', 0, 0, [])!);
    expect(card.visible).toBe(true);
    const el = document.getElementById('district-intro-card')!;
    expect(el.textContent).toContain('호매실');
    expect(el.textContent).toContain('신도시 가족 저녁');
    (el.querySelector('.dic-close') as HTMLButtonElement).click();
    expect(card.visible).toBe(false);
  });
});
