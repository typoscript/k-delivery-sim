import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  IBL_DIFFUSE_LINE,
  SKY_ENV_HEIGHT,
  SKY_ENV_WIDTH,
  SkyState,
  paintSkyPanorama,
  skyStateChanged,
  useReflectionOnlyEnvironment,
} from './skyEnvironment';

const state = (sky: number, horizon: number, nightness: number): SkyState => ({
  sky: new THREE.Color(sky),
  horizon: new THREE.Color(horizon),
  nightness,
});
const paint = (s: SkyState) => {
  const out = new Float32Array(SKY_ENV_WIDTH * SKY_ENV_HEIGHT * 4);
  paintSkyPanorama(out, s);
  return out;
};
const rowMean = (px: Float32Array, y: number) => {
  const sum = [0, 0, 0];
  for (let x = 0; x < SKY_ENV_WIDTH; x++) for (let c = 0; c < 3; c++) sum[c] += px[(y * SKY_ENV_WIDTH + x) * 4 + c];
  return sum.map((v) => v / SKY_ENV_WIDTH);
};
const DAY = state(0x93c5fd, 0xa5d4fb, 0);
const NIGHT = state(0x0b1220, 0x0b1220, 1);

describe('sky environment map', () => {
  it('puts the sky at the top and the darker street at the bottom', () => {
    const px = paint(DAY);
    const top = rowMean(px, SKY_ENV_HEIGHT - 1);
    const bottom = rowMean(px, 0);
    expect(top[2]).toBeGreaterThan(top[0]);
    expect(top[2]).toBeGreaterThan(bottom[2] * 2);
    expect(px.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
  });

  it('is dark at night with a warm city glow at the horizon', () => {
    const px = paint(NIGHT);
    const horizon = rowMean(px, SKY_ENV_HEIGHT / 2);
    expect(rowMean(px, SKY_ENV_HEIGHT - 1)[2]).toBeLessThan(0.05);
    expect(horizon[0]).toBeGreaterThan(horizon[2]);
  });

  it('is rebuilt only for visible sky changes', () => {
    expect(skyStateChanged(DAY, state(0x93c5fd, 0xa5d4fb, 0.01))).toBe(false);
    expect(skyStateChanged(DAY, state(0x5b6d80, 0x5b6d80, 0))).toBe(true);
    expect(skyStateChanged(DAY, NIGHT)).toBe(true);
  });

  it('removes only the diffuse part of environment light (guards three.js upgrades)', () => {
    expect(THREE.ShaderChunk.lights_fragment_maps).toContain(IBL_DIFFUSE_LINE);
    useReflectionOnlyEnvironment();
    expect(THREE.ShaderChunk.lights_fragment_maps).not.toContain(IBL_DIFFUSE_LINE);
    expect(THREE.ShaderChunk.lights_fragment_maps).toContain('getIBLRadiance');
  });
});
