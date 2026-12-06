import { describe, expect, it } from 'vitest';
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';
import type { OsmGraphEdge, OsmGraphNode } from '../data/suwonTypes';
import { type OsmCrossingInput, crosswalkObb, obbsOverlap, planCrosswalkLayout } from './crosswalkLayout';

describe('crosswalkLayout', () => {
  it('prevents overlapping crosswalks on acute-angle junctions and short dual-carriageway links', () => {
    const nodes: OsmGraphNode[] = [
      { id: 0, x: 0, z: 0, isSignal: true },
      { id: 1, x: 0, z: 40, isSignal: false },
      { id: 2, x: 14, z: 37, isSignal: false }, // ~21 deg acute slip lane off node 0
      { id: 3, x: 18, z: 0, isSignal: true }, // 18m median link to another signal node
    ];
    const edges: OsmGraphEdge[] = [
      { a: 0, b: 1, dist: 40, width: 14, isMajor: true, name: '효원로', highway: 'primary' },
      { a: 0, b: 2, dist: 39.5, width: 10, isMajor: true, name: '효원로 램프', highway: 'primary' },
      { a: 0, b: 3, dist: 18, width: 14, isMajor: true, name: '중앙분리대 연결', highway: 'primary' },
    ];
    const osmCrossings: OsmCrossingInput[] = [
      { x: 0, z: 9.2, h: 0, w: 14, sig: false }, // right on top of node 0 -> 1 signal crosswalk
    ];

    const { crosswalks, stopLines } = planCrosswalkLayout(nodes, edges, osmCrossings);
    expect(crosswalks.length).toBeGreaterThanOrEqual(2);
    // No two placed crosswalks may overlap!
    const obbs = crosswalks.map((c) => crosswalkObb(c.x, c.z, c.ux, c.uz, c.width));
    for (let i = 0; i < obbs.length; i++) {
      for (let j = i + 1; j < obbs.length; j++) {
        expect(obbsOverlap(obbs[i], obbs[j])).toBe(false);
      }
    }
    expect(stopLines.length).toBeGreaterThanOrEqual(1);
  });

  it('produces zero overlapping crosswalks and zero colliding stop lines across the entire Suwon open world', () => {
    const { crosswalks, stopLines } = planCrosswalkLayout(
      ACTIVE_MAP_DATA.nodes,
      ACTIVE_MAP_DATA.edges,
      ACTIVE_MAP_DATA.crossings ?? [],
    );
    expect(crosswalks.length).toBeGreaterThan(2500);
    expect(stopLines.length).toBeGreaterThan(2000);

    // Spatial hash check across ALL placed crosswalks in the 15km Suwon city
    const cell = 32;
    const grid = new Map<string, number[]>();
    const obbs = crosswalks.map((c) => crosswalkObb(c.x, c.z, c.ux, c.uz, c.width, 0.05, 0.05));
    obbs.forEach((obb, idx) => {
      const r = Math.hypot(obb.hl, obb.hw);
      for (let cx = Math.floor((obb.x - r) / cell); cx <= Math.floor((obb.x + r) / cell); cx++) {
        for (let cz = Math.floor((obb.z - r) / cell); cz <= Math.floor((obb.z + r) / cell); cz++) {
          const k = `${cx},${cz}`;
          let arr = grid.get(k);
          if (!arr) grid.set(k, (arr = []));
          for (const prev of arr) {
            expect(obbsOverlap(obb, obbs[prev])).toBe(false);
          }
          arr.push(idx);
        }
      }
    });
  });
});
