/**
 * Static hazard props (speed cameras, double-parked cars, roadworks) repeat the same shape all over the city: each
 * shape is built and merged once, and every other prop of that shape is a clone sharing its geometry. Only the
 * per-prop materials (blinking LEDs / hazard lights / strobes animated one prop at a time) are swapped in.
 */
import * as THREE from 'three';
import { mergeStaticByMaterial } from '../instancing';

export class HazardProtos {
  private readonly protos = new Map<string, { group: THREE.Group; mats: readonly THREE.Material[] }>();

  /**
   * A prop of shape `key` in its local space (position / rotation are the caller's): the first call builds it with
   * `build(mats)` and merges it by material; later calls clone it, swapping its per-prop materials for `mats`
   * (same order).
   */
  make(key: string, mats: readonly THREE.Material[], build: (mats: readonly THREE.Material[]) => THREE.Group): THREE.Group {
    const p = this.protos.get(key);
    if (!p) {
      const g = build(mats);
      // one mesh per material for this static prop (blinking / flash materials keep working)
      mergeStaticByMaterial(g);
      this.protos.set(key, { group: g, mats });
      return g;
    }
    const g = p.group.clone();
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const i = p.mats.indexOf(m.material as THREE.Material);
      if (i >= 0) m.material = mats[i];
    });
    return g;
  }
}
