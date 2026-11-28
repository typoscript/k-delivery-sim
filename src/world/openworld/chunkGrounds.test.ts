import { describe, expect, it } from 'vitest';
import { GeoBuffer } from './ChunkMeshBuilder';
import { addChunkGrounds } from './chunkGrounds';
import type { ChunkData } from './OpenWorldTypes';
import type { ObstacleBox } from '../../types';
import { collidesWithWorld } from '../../types';

const chunk: ChunkData = {
  ix: 0,
  iz: 0,
  buildings: [],
  parks: [],
  waters: [],
  waterLines: [],
  pedestrianPlazas: [],
  lots: [
    {
      pts: [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
      ],
      stalls: [
        [5, 3, 0, 2],
        [10, 3, 0, -1],
      ],
    },
  ],
  pitches: [
    {
      pts: [
        [100, 0],
        [160, 0],
        [160, 40],
        [100, 40],
      ],
      k: 'field',
      r: [130, 20, Math.PI / 2, 60, 40],
    },
  ],
  walls: [
    {
      k: 'w',
      h: 2,
      pts: [
        [0, 50],
        [30, 50],
      ],
    },
  ],
};

describe('chunk grounds', () => {
  it('lots go with the roads; stall lines, cars, pitches and walls with the paint; cars and walls collide', () => {
    const road = new GeoBuffer();
    const paint = new GeoBuffer(true);
    const obstacles: ObstacleBox[] = [];
    addChunkGrounds(chunk, road, paint, obstacles);
    expect(road.triangles).toBe(2);
    expect(paint.triangles).toBeGreaterThan(50);
    // one parked car + one wall segment
    expect(obstacles.length).toBe(2);
    expect(collidesWithWorld(5, 3, 0.4, obstacles, 1e6)).toBe(true); // in the parked car
    expect(collidesWithWorld(10, 3, 0.4, obstacles, 1e6)).toBe(false); // empty stall
    expect(collidesWithWorld(15, 50, 0.4, obstacles, 1e6)).toBe(true); // against the wall
    expect(collidesWithWorld(15, 51, 0.4, obstacles, 1e6)).toBe(false);
    expect(collidesWithWorld(130, 20, 0.4, obstacles, 1e6)).toBe(false); // the field is open ground
  });

  it('without a paint buffer: asphalt only, no invisible colliders', () => {
    const road = new GeoBuffer();
    const obstacles: ObstacleBox[] = [];
    addChunkGrounds(chunk, road, null, obstacles);
    expect(road.triangles).toBe(2);
    expect(obstacles).toEqual([]);
  });
});
