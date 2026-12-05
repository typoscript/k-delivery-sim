import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { StoreRiders } from './storeRiders';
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

describe('StoreRiders (가게 앞 동료 라이더)', () => {
  it('stays lazily unbuilt at construction, spawns near active pickup shops, and hides indoors', () => {
    const parent = new THREE.Group();
    const sr = new StoreRiders(parent, [shop('s1', 10, 0), shop('s2', 200, 0)]);
    expect(sr.root.children.length).toBe(0);

    sr.update(0.1, 0, 0, false, new Set(['s1']));
    expect(sr.activeCount).toBe(1);
    expect(sr.root.visible).toBe(true);

    sr.update(0.1, 0, 0, true, new Set(['s1']));
    expect(sr.root.visible).toBe(false);
  });
});
