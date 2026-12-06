import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildBusGeos,
  buildCarWheelGeo,
  buildCompactGeos,
  buildPorterGeos,
  buildSedanGeos,
  buildSuvGeos,
  buildTaxiCapGeo,
} from './vehicleMeshes';
import { VehicleFleetRenderer } from './VehicleFleetRenderer';

describe('vehicleMeshes & VehicleFleetRenderer', () => {
  it('builds valid non-empty sculpted body, glass, and vertex-coloured trim geometries for all 5 vehicle types', () => {
    for (const geos of [buildSedanGeos(), buildSuvGeos(), buildPorterGeos(), buildCompactGeos()]) {
      expect(geos.body.getAttribute('position').count).toBeGreaterThan(36);
      expect(geos.glass.getAttribute('position').count).toBeGreaterThan(24);
      expect(geos.trim.getAttribute('position').count).toBeGreaterThan(60);
      expect(geos.trim.getAttribute('color')).toBeDefined();
      geos.body.computeBoundingBox();
      expect(geos.body.boundingBox!.max.z).toBeGreaterThan(1.8);
      expect(geos.body.boundingBox!.min.z).toBeLessThan(-1.8);
    }

    const bus = buildBusGeos();
    expect(bus.body.getAttribute('position').count).toBeGreaterThan(36);
    expect(bus.trim.getAttribute('color')).toBeDefined();
    expect(bus.wheel.getAttribute('color')).toBeDefined();
    expect(buildCarWheelGeo().getAttribute('color')).toBeDefined();
    expect(buildTaxiCapGeo().getAttribute('position').count).toBeGreaterThan(12);
  });

  it('keeps the full 24-vehicle fleet instanced within a tight draw-call budget', () => {
    const root = new THREE.Group();
    const styles = ['sedan', 'suv', 'porter', 'compact'] as const;
    const colors = Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 0xf8fafc : 0x334155));
    const taxis = Array.from({ length: 20 }, (_, i) => i % 5 === 0);
    const carStyles = Array.from({ length: 20 }, (_, i) => styles[i % styles.length]);
    const fleet = new VehicleFleetRenderer(root, colors, taxis, 4, carStyles);

    // 4 styles x 3 layers (12) + 6 shared car layers + 9 bus layers = 27 instanced draw calls for all 24 vehicles
    expect(fleet.drawCalls).toBeLessThanOrEqual(28);
    fleet.setCar(0, { x: 10, z: 20, heading: 0.5, braking: true, wheelSpin: 1.2, turnSignal: 1, blinkOn: true });
    fleet.setBus(0, { x: -5, z: 30, heading: 1.2, braking: false, wheelSpin: 2.0, hazardOn: true, blinkOn: true });
    expect(() => fleet.commit()).not.toThrow();
  });
});
