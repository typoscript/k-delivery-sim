import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { installCanvasStub } from '../../test/sceneFingerprint';
import type { OsmBuildingData } from '../../data/suwonTypes';
import type { ChunkData } from './OpenWorldTypes';
import {
  AptDongSigns,
  DONG_OUT_M,
  dongSignCorners,
  dongSignGeometry,
  extractDongNumber,
  planChunkDongSigns,
} from './aptDongNumbers';

installCanvasStub();

const aptBox = (cx: number, cz: number, w: number, d: number, height: number, name = ''): OsmBuildingData => ({
  name,
  kind: 'residential',
  height,
  area: w * d,
  cx,
  cz,
  w,
  d,
  minX: cx - w / 2,
  maxX: cx + w / 2,
  minZ: cz - d / 2,
  maxZ: cz + d / 2,
  pts: [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
  ],
});

const chunkOf = (ix: number, iz: number, buildings: OsmBuildingData[]): ChunkData => ({
  ix,
  iz,
  buildings,
  parks: [],
  waters: [],
  waterLines: [],
  pedestrianPlazas: [],
});

describe('apartment dong number signage', () => {
  it('extracts dong numbers from Korean apartment names and bare OSM tower numbers', () => {
    expect(extractDongNumber('711동')).toBe('711');
    expect(extractDongNumber('광교호반베르디움아파트 1004동')).toBe('1004');
    expect(extractDongNumber('106')).toBe('106');
    expect(extractDongNumber('스타벅스 수원시청점')).toBeNull();
    expect(extractDongNumber('')).toBeNull();
  });

  it('plans upper-wall signs for apartment towers (OSM name -> nearby residence -> fallback), skipping villas', () => {
    const chunk = chunkOf(0, 0, [
      aptBox(0, 0, 24, 14, 48, '703동'),
      aptBox(40, 0, 20, 14, 42, ''),
      aptBox(80, 0, 20, 14, 40, ''),
      aptBox(120, 0, 14, 12, 12, '101동'), // low villa: skipped
    ]);
    const residences = [{ name: '수원아이파크시티 7단지 701동', x: 42, z: 10, residenceKind: 'apartment' as const }];
    const signs = planChunkDongSigns(chunk, residences);

    const labels = [...new Set(signs.map((s) => s.label))];
    expect(labels).toContain('703');
    expect(labels).toContain('701');
    // Unnamed third tower still receives a deterministic 3-digit dong number
    expect(labels.length).toBe(3);
    // Low villa at x=120 got no dong sign
    expect(signs.every((s) => s.x < 100)).toBe(true);
    // Neighbouring towers in the same 140m complex share the same brand stripe colour
    const c0 = signs.find((s) => s.label === '703')!.colorIdx;
    const c1 = signs.find((s) => s.label === '701')!.colorIdx;
    expect(c0).toBe(c1);
  });

  it('emits outward front-facing quads offset by DONG_OUT_M', () => {
    const signs = planChunkDongSigns(chunkOf(0, 0, [aptBox(0, 0, 24, 14, 48, '102동')]));
    expect(signs.length).toBe(2);
    const geo = dongSignGeometry(signs);
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const stored = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      c.fromBufferAttribute(p, i + 2);
      stored.fromBufferAttribute(n, i);
      expect(b.clone().sub(a).cross(c.clone().sub(a)).dot(stored)).toBeGreaterThan(0);
    }
    const { bl } = dongSignCorners(signs[0]);
    const distFromWall = Math.abs(
      (bl[0] - signs[0].x) * Math.sin(signs[0].h) + (bl[2] - signs[0].z) * Math.cos(signs[0].h)
    );
    expect(distFromWall).toBeCloseTo(DONG_OUT_M, 4);
    geo.dispose();
  });

  it('AptDongSigns loads only 3x3 chunks around the player and disposes unloaded ones', () => {
    const parent = new THREE.Group();
    const mgr = new AptDongSigns(parent);
    const cNear = chunkOf(5, 5, [aptBox(0, 0, 24, 14, 48, '101동')]);
    const cFar = chunkOf(9, 9, [aptBox(0, 0, 24, 14, 48, '202동')]);

    mgr.update(5, 5, 1, () => [cNear, cFar]);
    expect(mgr.count).toBe(1);
    const mesh = mgr.root.children[0] as THREE.Mesh;
    let disposed = false;
    mesh.geometry.addEventListener('dispose', () => (disposed = true));

    mgr.update(9, 9, 2, () => [cNear, cFar]);
    expect(disposed).toBe(true);
    expect(mgr.count).toBe(1);
  });
});
