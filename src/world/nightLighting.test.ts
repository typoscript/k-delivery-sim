import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { NightLandmarkLights } from './nightLighting';
import type { LandmarkMarker } from '../types';

describe('NightLandmarkLights (수원화성 4대문 야간 경관조명)', () => {
  const landmarks: LandmarkMarker[] = [
    { name: '팔달문 (남문)', shortLabel: '팔달문', icon: '🏯', x: 0, z: 0, color: '#b91c1c' },
    { name: '장안문 (북문)', shortLabel: '장안문', icon: '🏯', x: 500, z: 0, color: '#991b1b' },
    { name: '수원역', shortLabel: '수원역', icon: '🚉', x: 20, z: 20, color: '#0284c7' },
  ];

  it('stays lazily unbuilt during daytime and illuminates nearby Hwaseong gates at night', () => {
    const parent = new THREE.Group();
    const lights = new NightLandmarkLights(parent, landmarks);
    // Daytime: stays unbuilt (0 spawn scene meshes)
    lights.update(0, 0, 0, false);
    expect(lights.rigCount).toBe(0);
    expect(lights.root.visible).toBe(false);

    // Night near 팔달문: builds only the 2 Hwaseong gate rigs (skips 수원역) and lights nearby one
    lights.update(1, 10, 10, false);
    expect(lights.rigCount).toBe(2);
    expect(lights.root.visible).toBe(true);

    // Indoors: hides immediately
    lights.update(1, 10, 10, true);
    expect(lights.root.visible).toBe(false);
  });
});
