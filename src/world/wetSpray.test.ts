import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WetSprayParticles } from './wetSpray';

describe('WetSprayParticles (빗길 타이어 물보라)', () => {
  it('stays unbuilt when dry, emits spray when riding fast in rain, and hides indoors', () => {
    const parent = new THREE.Group();
    const spray = new WetSprayParticles(parent);

    spray.update(0.05, false, true, 0, { x: 0, z: 0, heading: 0, speed: 12, crashed: false });
    expect(spray.isBuilt).toBe(false);
    expect(spray.root.visible).toBe(false);

    spray.update(0.05, false, true, 0.9, { x: 0, z: 0, heading: 0, speed: 10, crashed: false });
    expect(spray.isBuilt).toBe(true);
    expect(spray.root.visible).toBe(true);

    spray.update(0.05, true, true, 0.9, { x: 0, z: 0, heading: 0, speed: 10, crashed: false });
    expect(spray.root.visible).toBe(false);
  });
});
