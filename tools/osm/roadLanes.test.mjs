import { describe, expect, it } from 'vitest';
import { drivingComponents, fixDualCarriagewayLanes, propagateStreetLanes, relaxOneWays, roadWidthOf } from './roadLanes.mjs';

describe('roadLanes', () => {
  it('one-way streets that would trap a driver go two-way (scaling one-way lanes up), a one-way loop stays', () => {
    // square loop 0->1->2->3->0 one-way, plus a one-way dead end 2->4 with 3 one-way lanes
    const edges = [
      { a: 0, b: 1, oneway: true, lanes: 2 },
      { a: 1, b: 2, oneway: true, lanes: 2 },
      { a: 2, b: 3, oneway: true, lanes: 2 },
      { a: 3, b: 0, oneway: true, lanes: 2 },
      { a: 2, b: 4, oneway: true, lanes: 3 },
    ];
    expect(relaxOneWays(edges)).toBe(1);
    expect(edges.map((e) => e.oneway)).toEqual([true, true, true, true, false]);
    expect(edges[4].lanes).toBe(6); // 3 one-way lanes -> 6 two-way lanes
    expect(new Set(drivingComponents(5, edges)).size).toBe(1);
  });

  it('halves dual-carriageway total lane tags (6..8) when an opposite parallel half lies nearby', () => {
    const nodes = [
      { x: 0, z: 0 },
      { x: 0, z: 100 },
      { x: 20, z: 100 },
      { x: 20, z: 0 },
    ];
    const edges = [
      { a: 0, b: 1, oneway: true, lanes: 8, name: '권광로' },
      { a: 2, b: 3, oneway: true, lanes: 0, name: '권광로' },
    ];
    expect(fixDualCarriagewayLanes(edges, nodes)).toBe(1);
    expect(edges[0].lanes).toBe(4);
  });

  it('propagates median lanes across untagged segments of the same street', () => {
    const edges = [
      { name: '정조로', highway: 'tertiary', oneway: false, lanes: 4 },
      { name: '정조로', highway: 'tertiary', oneway: false, lanes: 5 },
      { name: '정조로', highway: 'tertiary', oneway: false, lanes: 4 },
      { name: '정조로', highway: 'tertiary', oneway: false, lanes: 0 },
      { name: '정조로', highway: 'residential', oneway: false, lanes: 0 }, // different highway class: untouched
    ];
    expect(propagateStreetLanes(edges)).toBe(1);
    expect(edges[3].lanes).toBe(4);
    expect(edges[4].lanes).toBe(0);
  });

  it('road width from the lane count, capped near the class width', () => {
    const primary = { width: 14.5, major: true };
    const residential = { width: 8.6, major: false };
    expect(roadWidthOf(primary, false, 0)).toBe(14.5);
    expect(roadWidthOf(primary, false, 4)).toBe(14.2);
    expect(roadWidthOf(primary, false, 8)).toBe(18.9); // capped at 1.3x
    expect(roadWidthOf(primary, true, 0)).toBe(10.1); // one half of a dual carriageway
    expect(roadWidthOf(residential, true, 0)).toBe(8.6);
    expect(roadWidthOf(residential, false, 1)).toBe(5.6);
  });
});
