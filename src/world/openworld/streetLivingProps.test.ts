import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import type { ChunkData, ChunkGridSpec } from './OpenWorldTypes';
import {
  StreetLivingProps,
  aviationBeaconPulse,
  classifyCivicBuilding,
  planChunkAlleyUtilities,
  planChunkAviationBeacons,
  planChunkCivicPlaques,
  planChunkParasols,
  planChunkParkProps,
  planChunkSchoolFences,
  shouldOpenCrosswalkParasol,
} from './streetLivingProps';
import { installCanvasStub } from '../../test/sceneFingerprint';

installCanvasStub();

const spec: ChunkGridSpec = { originX: 0, originZ: 0, cols: 10, rows: 10, size: 200 };

const nodes: OsmGraphNode[] = [
  { id: 0, x: 50, z: 20, isSignal: true },
  { id: 1, x: 50, z: 80, isSignal: false },
];
const edges: OsmGraphEdge[] = [
  { a: 0, b: 1, dist: 60, width: 12, isMajor: true, name: '정조로', highway: 'primary' },
];

const sampleChunk: ChunkData = {
  ix: 0,
  iz: 0,
  buildings: [
    {
      cx: 82,
      cz: 50,
      w: 24,
      d: 18,
      minX: 70,
      maxX: 94,
      minZ: 41,
      maxZ: 59,
      height: 14,
      area: 432,
      kind: 'public',
      name: '영동초등학교',
      pts: [
        [70, 41],
        [94, 41],
        [94, 59],
        [70, 59],
      ],
    },
    {
      cx: 15,
      cz: 50,
      w: 20,
      d: 16,
      minX: 5,
      maxX: 25,
      minZ: 42,
      maxZ: 58,
      height: 12,
      area: 320,
      kind: 'public',
      name: '영통구보건소',
      pts: [
        [5, 42],
        [25, 42],
        [25, 58],
        [5, 58],
      ],
    },
  ],
  parks: [
    {
      name: '효원근린공원',
      pts: [
        [110, 110],
        [170, 110],
        [170, 170],
        [110, 170],
      ],
    },
  ],
  waters: [],
  waterLines: [],
  pedestrianPlazas: [],
};

describe('streetLivingProps', () => {
  it('opens crosswalk parasols on fair spring-autumn days and folds them in winter, rain, or snow', () => {
    expect(shouldOpenCrosswalkParasol('clear', 'summer')).toBe(true);
    expect(shouldOpenCrosswalkParasol('cloudy', 'spring')).toBe(true);
    expect(shouldOpenCrosswalkParasol('clear', 'autumn')).toBe(true);
    expect(shouldOpenCrosswalkParasol('clear', 'winter')).toBe(false);
    expect(shouldOpenCrosswalkParasol('rain', 'summer')).toBe(false);
    expect(shouldOpenCrosswalkParasol('snow', 'winter')).toBe(false);
  });

  it('classifies named schools, hospitals, and civic halls accurately', () => {
    expect(classifyCivicBuilding('영동초등학교')).toBe('school');
    expect(classifyCivicBuilding('소망유치원')).toBe('school');
    expect(classifyCivicBuilding('영통구보건소')).toBe('medical');
    expect(classifyCivicBuilding('광교2동 행정복지센터')).toBe('civic');
    expect(classifyCivicBuilding('수원법원종합청사')).toBe('civic');
    expect(classifyCivicBuilding('래미안 101동')).toBeNull();
  });

  it('plans crosswalk parasols, school-zone safety guardrails, and civic entrance plaques', () => {
    const parasols = planChunkParasols(sampleChunk, nodes, edges);
    const fences = planChunkSchoolFences(sampleChunk, nodes, edges);
    const plaques = planChunkCivicPlaques(sampleChunk);

    expect(parasols.length).toBeGreaterThanOrEqual(1);
    expect(fences.length).toBeGreaterThanOrEqual(1);
    expect(plaques).toHaveLength(2);
    expect(plaques.map((p) => p.category).sort()).toEqual(['medical', 'school']);
  });

  it('plans park pavilions, benches, bollard lamps, and sidewalk KEPCO/clothing/vending utilities', () => {
    const parkProps = planChunkParkProps(sampleChunk);
    const utilities = planChunkAlleyUtilities(sampleChunk, nodes, edges);

    expect(parkProps.some((p) => p.kind === 'pavilion')).toBe(true);
    expect(parkProps.some((p) => p.kind === 'bench')).toBe(true);
    expect(parkProps.some((p) => p.kind === 'bollard_lamp')).toBe(true);
    expect(utilities.length).toBeGreaterThanOrEqual(1);
    expect(['kepco_box', 'clothing_bin', 'vending_machine']).toContain(utilities[0].kind);
  });

  it('plans rooftop red aviation beacons only on 25m+ high-rise towers and pulses them at night', () => {
    const towerChunk: ChunkData = {
      ...sampleChunk,
      buildings: [
        ...sampleChunk.buildings,
        {
          cx: 140,
          cz: 60,
          w: 30,
          d: 16,
          minX: 125,
          maxX: 155,
          minZ: 52,
          maxZ: 68,
          height: 38,
          area: 480,
          kind: 'residential',
          name: '래미안 101동',
          pts: [
            [125, 52],
            [155, 52],
            [155, 68],
            [125, 68],
          ],
        },
      ],
    };
    const beacons = planChunkAviationBeacons(towerChunk);
    expect(beacons).toHaveLength(2);
    expect(beacons[0].y).toBeGreaterThan(38);
    expect(aviationBeaconPulse(0, 1.0)).toBe(0);
    expect(aviationBeaconPulse(1, 0.65)).toBeGreaterThan(0.5);

    const parent = new THREE.Group();
    const mgr = new StreetLivingProps(parent, nodes, edges, spec);
    mgr.update(0, 0, 1, () => [towerChunk]);
    mgr.setNightness(0, 0);
    expect(mgr.areBeaconsLit).toBe(false);
    mgr.setNightness(0.9, 0.7);
    expect(mgr.areBeaconsLit).toBe(true);
    mgr.setNightness(0, 0);
  });

  it('streams chunks, toggles open vs folded canopies cleanly, and disposes when leaving', () => {
    const parent = new THREE.Group();
    const mgr = new StreetLivingProps(parent, nodes, edges, spec);
    mgr.update(0, 0, 1, () => [sampleChunk]);
    expect(mgr.count).toBe(1);
    expect(mgr.areParasolsOpen).toBe(true);

    mgr.setConditions('rain', 'summer');
    expect(mgr.areParasolsOpen).toBe(false);

    mgr.setConditions('clear', 'winter');
    expect(mgr.areParasolsOpen).toBe(false);

    mgr.setConditions('clear', 'spring');
    expect(mgr.areParasolsOpen).toBe(true);

    mgr.update(6, 6, 1, () => [sampleChunk]);
    expect(mgr.count).toBe(0);
  });
});
