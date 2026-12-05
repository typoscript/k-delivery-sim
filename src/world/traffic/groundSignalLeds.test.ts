import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GroundSignalLeds, approachingSignalOf } from './groundSignalLeds';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';

describe('GroundSignalLeds & approachingSignalOf (바닥 LED 신호등 · 카운트다운)', () => {
  it('stays lazily unbuilt at construction, builds 2 instanced axis meshes outdoors, and hides indoors', () => {
    const parent = new THREE.Group();
    const leds = new GroundSignalLeds(parent);
    expect(leds.stripCount).toBe(0);
    expect(leds.root.children.length).toBe(0);

    const sp = ACTIVE_MAP_DATA.meta.playerSpawn;
    leds.update({ ns: 'green', ew: 'red', remainingSec: 5 }, 1.0, 0.9, 0, sp.x, sp.z, false);
    expect(leds.stripCount).toBeGreaterThan(0);
    expect(leds.root.children.length).toBe(2); // only 2 draw calls (NS + EW)
    expect(leds.root.visible).toBe(true);

    leds.update({ ns: 'green', ew: 'red', remainingSec: 5 }, 1.2, 0.9, 0, sp.x, sp.z, true);
    expect(leds.root.visible).toBe(false);
  });

  it('detects an approaching signalized junction ahead and returns its axis color and countdown', () => {
    const sig = ACTIVE_MAP_DATA.nodes.find((n) => n.isSignal)!;
    // Stand 7m south of the signal facing north (heading = 0 -> +Z)
    const found = approachingSignalOf(sig.x, sig.z - 7, 0, { ns: 'green', ew: 'red', remainingSec: 6.4 });
    expect(found).not.toBeNull();
    expect(found!.nodeId).toBe(sig.id);
    expect(found!.sec).toBeCloseTo(6.4, 2);
    expect(found!.distM).toBeCloseTo(7, 1);

    // Facing away (south, heading = PI) -> does not report the node behind us
    const behind = approachingSignalOf(sig.x, sig.z - 7, Math.PI, { ns: 'green', ew: 'red', remainingSec: 6.4 });
    expect(behind?.nodeId).not.toBe(sig.id);
  });
});
