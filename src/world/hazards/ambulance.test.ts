import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AMBULANCE_YIELD_BONUS, AmbulanceSystem } from './ambulance';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';

describe('AmbulanceSystem (119 구급차)', () => {
  it('stays lazily unbuilt at construction (0 spawn scene meshes) and hides indoors', () => {
    const parent = new THREE.Group();
    const amb = new AmbulanceSystem(parent);
    expect(amb.root.children.length).toBe(0);

    const sp = ACTIVE_MAP_DATA.meta.playerSpawn;
    const evIndoor = amb.step(0.05, 1, true, { x: sp.x, z: sp.z, heading: 0, speedMps: 0, isRiding: false });
    expect(amb.root.visible).toBe(false);
    expect(evIndoor.sirenVol).toBeNull();
    expect(amb.root.children.length).toBe(0);

    amb.step(0.05, 1.1, false, { x: sp.x, z: sp.z, heading: 0, speedMps: 5, isRiding: true });
    expect(amb.root.visible).toBe(true);
    expect(amb.root.children.length).toBe(1);
  });

  it('plays siren, warns when approaching, and awards yield bonus when rider slows & lets it pass', () => {
    const parent = new THREE.Group();
    const amb = new AmbulanceSystem(parent);
    const sp = ACTIVE_MAP_DATA.meta.playerSpawn;
    // Initialize onto a real road edge near spawn
    amb.step(0.05, 1, false, { x: sp.x, z: sp.z, heading: 0, speedMps: 0, isRiding: true });
    // Position rider 16m directly ahead of ambulance heading in same direction
    const fx = Math.sin(amb.heading);
    const fz = Math.cos(amb.heading);
    const rx = amb.x + fx * 16;
    const rz = amb.z + fz * 16;

    const warn = amb.step(0.05, 2, false, { x: rx, z: rz, heading: amb.heading, speedMps: 8, isRiding: true });
    expect(warn.approachingWarning).toBe(true);
    expect(warn.sirenVol).not.toBeNull();

    // Rider pulls over & slows down while ambulance advances past the rider
    let bonus = 0;
    for (let i = 0; i < 60; i++) {
      const ev = amb.step(0.05, 2.05 + i * 0.05, false, {
        x: rx + -fz * 2.6,
        z: rz + fx * 2.6,
        heading: amb.heading,
        speedMps: 2,
        isRiding: true,
      });
      if (ev.yieldedBonus > 0) {
        bonus = ev.yieldedBonus;
        break;
      }
    }
    expect(bonus).toBe(AMBULANCE_YIELD_BONUS);
  });
});
