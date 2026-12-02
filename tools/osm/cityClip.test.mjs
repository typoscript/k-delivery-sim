import { describe, expect, it } from 'vitest';
import { cityMask } from './cityClip.mjs';

describe('cityMask', () => {
  const ring = [
    { x: 0, z: 0 },
    { x: 1000, z: 0 },
    { x: 1000, z: 1000 },
    { x: 0, z: 1000 },
  ];
  const m = cityMask(ring, { minX: -2000, maxX: 3000, minZ: -2000, maxZ: 3000 });
  it('inside / outside / margin', () => {
    expect(m.inside(500, 500)).toBe(true);
    expect(m.inside(1400, 500)).toBe(false);
    expect(m.inside(1200, 500, 300)).toBe(true);
    expect(m.inside(1600, 500, 300)).toBe(false);
    expect(m.inside(9000, 500, 300)).toBe(false);
  });
});
