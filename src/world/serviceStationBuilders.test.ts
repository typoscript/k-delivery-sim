import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildDetailedConvenienceStore,
  buildDetailedGasStation,
  buildDetailedRepairShop,
  classifyGasBrand,
  isServiceStationNightLit,
  setServiceStationNightness,
} from './serviceStationBuilders';
import { installCanvasStub } from '../test/sceneFingerprint';

installCanvasStub();

function dummySignTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  return new THREE.CanvasTexture(c);
}

describe('serviceStationBuilders', () => {
  it('classifies major Korean gas station brands with distinct colours and prices', () => {
    expect(classifyGasBrand('SK에너지 영통주유소').id).toBe('sk');
    expect(classifyGasBrand('GS칼텍스 팔달주유소').id).toBe('gs');
    expect(classifyGasBrand('S-OIL 광교셀프주유소').id).toBe('soil');
    expect(classifyGasBrand('HD현대오일뱅크 수원').id).toBe('hyundai');
    expect(classifyGasBrand('수원 알뜰주유소').id).toBe('altteul');
    expect(classifyGasBrand('동네 주유소').id).toBe('koil');
    expect(classifyGasBrand('알뜰주유소').gasolinePrice).toBeLessThan(
      classifyGasBrand('SK에너지').gasolinePrice,
    );
  });

  it('builds low-draw-call merged meshes for gas station, repair shop, and convenience store and disposes cleanly', () => {
    const gas = buildDetailedGasStation(10, 20, 0.5, '⛽ SK에너지 주유소', 'SK에너지 영통', dummySignTex);
    const repair = buildDetailedRepairShop(30, 40, 1.0, '영통', dummySignTex);
    const cvs = buildDetailedConvenienceStore(50, 60, -0.5, dummySignTex);

    for (const [built, expectedName, maxMeshes] of [
      [gas, 'gas_station', 6],
      [repair, 'repair_shop', 5],
      [cvs, 'convenience_store', 5],
    ] as const) {
      expect(built.object.name).toBe(expectedName);
      const meshes: THREE.Mesh[] = [];
      built.object.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshes.push(obj);
      });
      expect(meshes.length).toBeGreaterThanOrEqual(3);
      expect(meshes.length).toBeLessThanOrEqual(maxMeshes);
      // Merged opaque mesh carries vertex colours and non-zero geometry
      const merged = meshes[0];
      expect(merged.geometry.getAttribute('position').count).toBeGreaterThan(100);
      expect(merged.geometry.getAttribute('color')).toBeDefined();
      expect(() => built.dispose()).not.toThrow();
    }

    setServiceStationNightness(0);
    expect(isServiceStationNightLit()).toBe(false);
    setServiceStationNightness(0.85);
    expect(isServiceStationNightLit()).toBe(true);
    setServiceStationNightness(0);
  });
});
