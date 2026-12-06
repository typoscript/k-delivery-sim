import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import type { ChunkData, ChunkGridSpec } from './OpenWorldTypes';
import {
  StreetTrafficSigns,
  planChunkTrafficSigns,
  trafficSignFaceGeometry,
} from './streetTrafficSigns';
import { installCanvasStub } from '../../test/sceneFingerprint';

installCanvasStub();

const spec: ChunkGridSpec = { originX: 0, originZ: 0, cols: 10, rows: 10, size: 200 };

function makeChunk(ix: number, iz: number, schoolName = ''): ChunkData {
  return {
    ix,
    iz,
    buildings: schoolName
      ? [
          {
            cx: 22,
            cz: 20,
            w: 30,
            d: 20,
            minX: 7,
            maxX: 37,
            minZ: 10,
            maxZ: 30,
            height: 14,
            area: 600,
            kind: 'public',
            name: schoolName,
            pts: [
              [7, 10],
              [37, 10],
              [37, 30],
              [7, 30],
            ],
          },
        ]
      : [],
    parks: [],
    waters: [],
    waterLines: [],
    pedestrianPlazas: [],
  };
}

describe('streetTrafficSigns', () => {
  const nodes: OsmGraphNode[] = [
    { id: 0, x: 10, z: 10, isSignal: false },
    { id: 1, x: 10, z: 70, isSignal: true },
    { id: 2, x: 45, z: 10, isSignal: false },
    { id: 3, x: 45, z: 50, isSignal: false },
  ];
  const edges: OsmGraphEdge[] = [
    { a: 0, b: 1, dist: 60, width: 12, isMajor: true, name: '효원로', highway: 'primary' },
    { a: 2, b: 3, dist: 40, width: 8, isMajor: false, name: '효원로10번길', highway: 'residential', oneway: true },
  ];

  it('plans blue street name signs, school-zone 30 signs, and one-way / no-entry signs', () => {
    const chunk = makeChunk(0, 0, '매탄초등학교');
    const signs = planChunkTrafficSigns(chunk, nodes, edges);

    expect(signs.some((s) => s.kind === 'street_name' && s.label === '효원로')).toBe(true);
    expect(signs.some((s) => s.kind === 'school_zone' && s.label === '30')).toBe(true);
    expect(signs.some((s) => s.kind === 'oneway')).toBe(true);
    expect(signs.some((s) => s.kind === 'no_entry')).toBe(true);
  });

  it('orients sign face quads toward approaching drivers (matching outward normal)', () => {
    const chunk = makeChunk(0, 0, '매탄초등학교');
    const signs = planChunkTrafficSigns(chunk, nodes, edges);
    const geo = trafficSignFaceGeometry(signs);
    expect(geo.attributes.position.count).toBe(signs.length * 6);

    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
      const b = new THREE.Vector3(pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1));
      const c = new THREE.Vector3(pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      const faceN = new THREE.Vector3().crossVectors(b.sub(a), c.sub(a));
      const attrN = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i));
      expect(faceN.dot(attrN)).toBeGreaterThan(0);
    }
  });

  it('streams chunks within 3x3 around the player and disposes unloaded chunks', () => {
    const parent = new THREE.Group();
    const mgr = new StreetTrafficSigns(parent, nodes, edges, spec);
    const c0 = makeChunk(0, 0, '매탄초등학교');
    mgr.update(0, 0, 1, () => [c0]);
    expect(mgr.count).toBe(1);
    // Moving far away frees chunk 0_0
    mgr.update(5, 5, 1, () => [c0]);
    expect(mgr.count).toBe(0);
  });
});
