import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SkyDome } from './skyDome';

describe('SkyDome (그라데이션 스카이 · 구름 · 별빛)', () => {
  it('builds lazily on first outdoor frame, follows the player, and hides indoors', () => {
    const parent = new THREE.Group();
    const dome = new SkyDome(parent);
    expect(dome.isBuilt).toBe(false);

    dome.update(10, 0, 'clear', 'autumn', 120, -80, false);
    expect(dome.isBuilt).toBe(true);
    expect(dome.root.visible).toBe(true);
    expect(dome.root.children[0].position.x).toBe(120);
    expect(dome.root.children[0].position.z).toBe(-80);

    dome.update(11, 1, 'clear', 'autumn', 120, -80, true);
    expect(dome.root.visible).toBe(false);
  });
});
