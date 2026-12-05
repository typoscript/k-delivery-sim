import { describe, expect, it } from 'vitest';
import {
  LANDMARK_ALL_COMPLETE_BONUS,
  LANDMARK_STAMP_BONUS,
  LandmarkStampBook,
  SUWON_STAMP_SPOTS,
} from './landmarkStampBook';
import type { LandmarkMarker } from '../types';

function memStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('LandmarkStampBook (수원 명소 라이더 도감)', () => {
  it('stamps a landmark within 58m, persists to storage, and does not double-award', () => {
    const store = memStorage();
    const book = new LandmarkStampBook(store);
    const lms: LandmarkMarker[] = [
      { name: '장안문 (북문)', shortLabel: '장안문', icon: '🏯', x: 100, z: 200, color: '#991b1b' },
    ];
    expect(book.checkVisit(0, 0, lms)).toBeNull();

    const first = book.checkVisit(120, 210, lms);
    expect(first).not.toBeNull();
    expect(first!.spot.id).toBe('janganmun');
    expect(first!.bonus).toBe(LANDMARK_STAMP_BONUS);
    expect(first!.collected).toBe(1);

    // Same spot visited again does not re-trigger
    expect(book.checkVisit(105, 200, lms)).toBeNull();

    // Reloaded from storage retains the stamp
    const reloaded = new LandmarkStampBook(store);
    expect(reloaded.has('janganmun')).toBe(true);
    expect(reloaded.count).toBe(1);
  });

  it('awards the full-Suwon completion bonus when the 12th landmark is stamped', () => {
    const store = memStorage();
    const book = new LandmarkStampBook(store);
    const lms: LandmarkMarker[] = SUWON_STAMP_SPOTS.map((s, idx) => ({
      name: s.title,
      shortLabel: s.match,
      icon: s.icon,
      x: idx * 200,
      z: 0,
      color: '#991b1b',
    }));
    let last = null;
    for (let idx = 0; idx < SUWON_STAMP_SPOTS.length; idx++) {
      last = book.checkVisit(idx * 200 + 10, 0, lms);
    }
    expect(book.count).toBe(SUWON_STAMP_SPOTS.length);
    expect(last?.completedAllBonus).toBe(LANDMARK_ALL_COMPLETE_BONUS);
  });
});
