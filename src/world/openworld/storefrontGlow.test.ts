import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createStorefrontMaterials, setStorefrontNightGlow } from './openWorldMaterials';
import {
  HORIZONTAL_SIGN_COUNT,
  VERTICAL_SIGN_COUNT,
  horizontalSignUv,
  verticalSignUv,
} from './storefrontSignAtlas';
import { addStorefronts } from './chunkBuildings';
import { GeoBuffer } from './geoBuffer';
import { installCanvasStub } from '../../test/sceneFingerprint';

installCanvasStub();

describe('storefront night glow & Korean sign atlas', () => {
  it('lit atlas + colours by day; textured signs and warm shop windows glow at night, scaled by nightness', () => {
    const { storefront } = createStorefrontMaterials();
    const lambert = storefront as THREE.MeshLambertMaterial;
    expect(lambert.vertexColors).toBe(true);
    expect(lambert.map).toBeInstanceOf(THREE.CanvasTexture);

    const u = storefront.userData.nightGlow;
    setStorefrontNightGlow(storefront, 0);
    expect(u.uSignGlow.value).toBe(0);
    expect(u.uInteriorLight.value.r).toBe(0);
    setStorefrontNightGlow(storefront, 1);
    const night = u.uSignGlow.value;
    expect(night).toBeGreaterThan(0.5);
    expect(u.uInteriorLight.value.r).toBeGreaterThan(u.uInteriorLight.value.b); // warm
    setStorefrontNightGlow(storefront, 0.5);
    expect(u.uSignGlow.value).toBeCloseTo(night / 2);

    // the glow is patched into the lit shader (same material, no extra draw call)
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <emissivemap_fragment>\n}',
    };
    storefront.onBeforeCompile(shader as never, {} as never);
    expect(shader.uniforms.uSignGlow).toBe(u.uSignGlow);
    expect(shader.vertexShader).toContain('vSignUv = uv');
    expect(shader.fragmentShader).toContain('isTexturedSign');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += signBase * uSignGlow');
  });

  it('packs horizontal and vertical Korean sign UV tiles cleanly above the pure-white untextured strip', () => {
    for (let i = 0; i < HORIZONTAL_SIGN_COUNT; i++) {
      const r = horizontalSignUv(i);
      expect(r.u0).toBeGreaterThan(0);
      expect(r.u1).toBeLessThan(1);
      expect(r.u1).toBeGreaterThan(r.u0);
      expect(r.v0).toBeGreaterThan(0.24);
      expect(r.v1).toBeLessThan(1);
      expect(r.v1).toBeGreaterThan(r.v0);
    }
    for (let i = 0; i < VERTICAL_SIGN_COUNT; i++) {
      const r = verticalSignUv(i);
      expect(r.u0).toBeGreaterThan(0);
      expect(r.u1).toBeLessThan(1);
      expect(r.u1).toBeGreaterThan(r.u0);
      expect(r.v0).toBeGreaterThanOrEqual(0.032); // strictly above the v < 0.031 pure-white strip
      expect(r.v1).toBeLessThan(0.26);
      expect(r.v1).toBeGreaterThan(r.v0);
    }
  });

  it('maps sign front faces to the Korean sign atlas while keeping glass/plinth in the untextured white strip', () => {
    const buf = new GeoBuffer(true);
    const b = {
      cx: 0,
      cz: 14,
      w: 20,
      d: 12,
      minX: -10,
      maxX: 10,
      minZ: 8,
      maxZ: 20,
      height: 12,
      area: 240,
      kind: 'shop' as const,
      name: '',
      pts: [
        [-10, 8],
        [10, 8],
        [10, 20],
        [-10, 20],
      ] as Array<[number, number]>,
    };
    const curbOffset = (_x: number, z: number) => Math.abs(z) - 4;
    const units = addStorefronts(buf, buf, b, curbOffset, true);
    expect(units).toBeGreaterThan(0);

    let whiteStripVerts = 0;
    let texturedSignVerts = 0;
    for (let i = 1; i < buf.uv.length; i += 2) {
      if (buf.uv[i] < 0.03) whiteStripVerts++;
      else texturedSignVerts++;
    }
    expect(whiteStripVerts).toBeGreaterThan(0);
    expect(texturedSignVerts).toBeGreaterThan(0);
  });
});
