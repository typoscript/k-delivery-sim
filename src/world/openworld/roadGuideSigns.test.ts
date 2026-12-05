import { describe, expect, it } from 'vitest';
import type { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import { planRoadGuideSigns } from './roadGuideSigns';

describe('Korean arterial road guide signs', () => {
  it('assigns real Left / Straight / Right destinations according to approach direction', () => {
    // Signalized 4-way junction at (0, 0), approaching from south (0, -80) heading +Z (north)
    // Heading +Z: +X is left (west), -X is right (east)
    const nodes: OsmGraphNode[] = [
      { id: 0, x: 0, z: 0, isSignal: true },
      { id: 1, x: 0, z: -80, isSignal: false },
      { id: 2, x: 0, z: 80, isSignal: false },
      { id: 3, x: 80, z: 0, isSignal: false },
    ];
    const edges: OsmGraphEdge[] = [
      { a: 1, b: 0, dist: 80, width: 16, highway: 'primary', name: '경수대로', isMajor: true },
      { a: 0, b: 2, dist: 80, width: 14, highway: 'primary', name: '경수대로', isMajor: true },
      { a: 0, b: 3, dist: 80, width: 14, highway: 'secondary', name: '효원로', isMajor: true },
    ];
    const targets = [
      { name: '장안문', x: 0, z: 1200 }, // straight (+Z)
      { name: '수원역', x: 1200, z: 0 }, // left (+X)
      { name: '광교', x: -1200, z: 0 }, // right (-X)
    ];
    const signs = planRoadGuideSigns(nodes, edges, targets, () => 1.5);
    expect(signs).toHaveLength(1);
    expect(signs[0].straight).toBe('장안문');
    expect(signs[0].left).toBe('수원역');
    expect(signs[0].right).toBe('광교');
    // Pole sits on the right-hand sidewalk (-X when heading +Z)
    expect(signs[0].x).toBeLessThan(0);
  });
});
