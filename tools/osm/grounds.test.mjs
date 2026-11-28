import { describe, expect, it } from 'vitest';
import { lotStalls, pitchKind, ringFrame, wallPieces } from './grounds.mjs';

describe('grounds', () => {
  const lot = [
    [0, 0],
    [30, 0],
    [30, 16.8],
    [0, 16.8],
  ];

  it('a 30 x 16.8m lot gets two rows of stalls around one aisle, facing it', () => {
    const stalls = lotStalls(lot, () => false, () => 30);
    // 11 stalls a row (0.6m margin, 2.5m each), two rows
    expect(stalls.length).toBe(22);
    const f = ringFrame(lot);
    const vOf = ([x, z]) => x * f.vx + z * f.vz;
    const rows = [...new Set(stalls.map((s) => Math.round(vOf(s))))].sort((a, b) => a - b);
    expect(rows.length).toBe(2);
    // the cars of the two rows face each other (toward the aisle between them)
    const h0 = stalls.find((s) => Math.round(vOf(s)) === rows[0])[2];
    const h1 = stalls.find((s) => Math.round(vOf(s)) === rows[1])[2];
    expect(Math.abs(Math.abs(h0 - h1) - Math.PI)).toBeLessThan(1e-2);
    // stable occupancy, and some empty stalls
    expect(lotStalls(lot, () => false, () => 30)).toEqual(stalls);
    expect(stalls.some((s) => s[3] < 0)).toBe(true);
    expect(stalls.some((s) => s[3] >= 0)).toBe(true);
  });

  it('no stalls inside buildings or on the road', () => {
    expect(lotStalls(lot, () => true, () => 30)).toEqual([]);
    expect(lotStalls(lot, () => false, () => 0)).toEqual([]);
  });

  it('walls are cut where they come near a road or a spot, short leftovers dropped', () => {
    const line = [
      [0, 0],
      [40, 0],
    ];
    const pieces = wallPieces(line, (x) => x > 18 && x < 24);
    expect(pieces.length).toBe(2);
    expect(pieces[0][0]).toEqual([0, 0]);
    expect(pieces[0].at(-1)[0]).toBeLessThanOrEqual(18);
    expect(pieces[1].at(-1)).toEqual([40, 0]);
    expect(wallPieces(line, (x) => x > 1.5)).toEqual([]);
  });

  it('pitch surfaces', () => {
    expect(pitchKind({ leisure: 'pitch', sport: 'soccer' }, 900)).toBe('field');
    expect(pitchKind({ leisure: 'pitch', sport: 'tennis' }, 600)).toBe('tennis');
    expect(pitchKind({ leisure: 'pitch', sport: 'basketball' }, 400)).toBe('court');
    expect(pitchKind({ leisure: 'pitch' }, 3000)).toBe('field');
    expect(pitchKind({ leisure: 'track' }, 300)).toBe('field');
  });
});
