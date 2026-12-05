import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { StreetFoodStalls } from './streetStalls';
import type { DeliveryLocation } from '../types';

const shop = (id: string, x: number, z: number): DeliveryLocation => ({
  id,
  name: `가게-${id}`,
  type: 'shop',
  emoji: '🍗',
  x,
  z,
  facingHeading: 0,
});

describe('StreetFoodStalls (야간 포장마차 · 붕어빵 노점)', () => {
  it('stays hidden/unbuilt in bright daytime, opens at dusk/night near shops, and hides indoors', () => {
    const parent = new THREE.Group();
    const stalls = new StreetFoodStalls(parent, [shop('s0', 10, 0), shop('s1', 20, 0), shop('s2', 30, 0)]);

    // Daytime: stays unbuilt (0 spawn meshes)
    stalls.update(0.1, 0, 0, 0, false);
    expect(stalls.root.visible).toBe(false);
    expect(stalls.root.children.length).toBe(0);

    // Night outdoors: builds pool and opens nearby stalls
    stalls.update(0.1, 0.9, 10, 0, false);
    expect(stalls.root.visible).toBe(true);
    expect(stalls.activeCount).toBeGreaterThanOrEqual(1);

    // Indoors: hides immediately
    stalls.update(0.1, 0.9, 10, 0, true);
    expect(stalls.root.visible).toBe(false);
  });
});
