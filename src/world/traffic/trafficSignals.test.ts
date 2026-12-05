import { describe, expect, it } from 'vitest';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { activeRoadProximity } from '../roadProximity';
import { computeSignalCorners } from './trafficSignals';

describe('computeSignalCorners (신호등 기둥 도로 침범 방지)', () => {
  it('places every traffic signal gantry pole strictly on the sidewalk (never on asphalt road)', () => {
    const prox = activeRoadProximity();
    const corners = computeSignalCorners(
      ACTIVE_MAP_DATA.nodes,
      ACTIVE_MAP_DATA.edges,
      (x, z) => prox.curbOffset(x, z),
    );
    expect(corners.length).toBeGreaterThan(200);
    for (const c of corners) {
      expect(prox.curbOffset(c.x, c.z)).toBeGreaterThanOrEqual(0.45);
    }
  });
});
