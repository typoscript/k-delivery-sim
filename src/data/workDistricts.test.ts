import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { SUWON_OPEN_WORLD, districtSpawnOf, nearestDistrictId } from './suwonUnified';
import { SELECTABLE_DISTRICTS, deliverableDistricts } from './suwonDistricts';
import { RoadNavigator } from '../world/RoadNavigator';
import { ACTIVE_MAP_DATA } from './suwonDistricts';
import { chunkCoordOf } from '../world/openworld/ChunkGrid';
import { gridSpecOf, type ChunkData } from '../world/openworld/OpenWorldTypes';
import { WORK_LANDMARKS } from '../world/landmarks/workDistricts';

const work = SUWON_OPEN_WORLD.workDistricts ?? [];

function pointInRing(x: number, z: number, ring: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function buildingsAround(x: number, z: number) {
  const spec = gridSpecOf(SUWON_OPEN_WORLD);
  const c = chunkCoordOf(spec, x, z);
  const out: ChunkData['buildings'] = [];
  for (let dx = -1; dx <= 1; dx++)
    for (let dz = -1; dz <= 1; dz++) {
      const f = `public/map/suwon/chunks/c_${c.ix + dx}_${c.iz + dz}.json`;
      if (existsSync(f)) out.push(...(JSON.parse(readFileSync(f, 'utf8')) as ChunkData).buildings);
    }
  return out;
}

describe('work districts (open world)', () => {
  it('each has a landmark near its station', () => {
    for (const w of work) {
      expect(WORK_LANDMARKS[w.id], w.id).toBeDefined();
      expect(Math.hypot(w.landmark.x - w.station.x, w.landmark.z - w.station.z), w.id).toBeLessThan(250);
    }
  });

  it('eight more districts in the [P] list and the district goals, each nearest to its own station', () => {
    expect(work.map((w) => w.id)).toEqual(['yeongtong', 'skku', 'jangan', 'homaesil', 'seryu', 'mangpo', 'hwaseo', 'worldcup']);
    expect(SELECTABLE_DISTRICTS).toHaveLength(12);
    expect(deliverableDistricts()).toHaveLength(12);
    for (const w of work) {
      expect(nearestDistrictId(w.station.x, w.station.z)).toBe(w.id);
      expect(districtSpawnOf(w.id as never)?.playerSpawn).toEqual(w.playerSpawn);
    }
    // Every extra landmark (6 remaining stations + 3 Hwaseong gates) also got a clear sidewalk bay
    expect(SUWON_OPEN_WORLD.extraLandmarks).toHaveLength(9);
  });

  it('spawns on a road near the station; repair shop and store off the road and out of buildings', () => {
    const nav = new RoadNavigator();
    for (const w of work) {
      const s = w.scooterSpawn;
      const p = nav.projectToRoad(s.x, s.z);
      const edge = ACTIVE_MAP_DATA.edges[p.edgeIdx];
      expect(p.distFromSource, w.id).toBeLessThan(edge.width / 2);
      expect(Math.hypot(s.x - w.station.x, s.z - w.station.z), w.id).toBeLessThan(400);
      const buildings = buildingsAround(s.x, s.z);
      for (const spot of [w.serviceSpots.repair, w.serviceSpots.convenience, w.landmark]) {
        const q = nav.projectToRoad(spot.x, spot.z);
        expect(q.distFromSource, w.id).toBeGreaterThan(ACTIVE_MAP_DATA.edges[q.edgeIdx].width / 2);
        expect(buildings.some((b) => pointInRing(spot.x, spot.z, b.pts)), w.id).toBe(false);
      }
    }
  });
});
