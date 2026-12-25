import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { existsSync } from 'node:fs';
import { SurfacePhotos, SurfaceTarget } from './surfacePhotos';

const target = (): SurfaceTarget => ({
  kind: 'paver',
  material: new THREE.MeshStandardMaterial({ map: new THREE.Texture(), bumpMap: new THREE.Texture() }),
  repeat: 4,
  normalScale: 1,
});

describe('ground surface photos', () => {
  it('swaps the photos in, and the procedural textures back on low graphics', async () => {
    const t = target();
    const { map, bumpMap } = t.material;
    const load = vi.fn(async (url: string) => Object.assign(new THREE.Texture(), { name: url }));
    const photos = new SurfacePhotos([t], load);
    await photos.setEnabled(true);
    expect(t.material.map?.name).toContain('paver_color.webp');
    expect(t.material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(t.material.map?.repeat.x).toBe(4);
    expect(t.material.normalMap?.name).toContain('paver_normal.webp');
    expect(t.material.normalMap?.colorSpace).toBe(THREE.NoColorSpace);
    expect(t.material.bumpMap).toBeNull();
    await photos.setEnabled(false);
    expect(t.material.map).toBe(map);
    expect(t.material.bumpMap).toBe(bumpMap);
    expect(t.material.normalMap).toBeNull();
    await photos.setEnabled(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the procedural look when turned off during the download or when it fails', async () => {
    const t = target();
    const map = t.material.map;
    const photos = new SurfacePhotos([t], async () => new THREE.Texture());
    const on = photos.setEnabled(true);
    await photos.setEnabled(false);
    await on;
    expect(t.material.map).toBe(map);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await new SurfacePhotos([t], () => Promise.reject(new Error('offline'))).setEnabled(true);
    expect(t.material.map).toBe(map);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('keeps the facade drawing and adds the wall / glass mask; curtain walls need no photo', async () => {
    const mask = new THREE.Texture() as THREE.CanvasTexture;
    const facade = { mask, cells: [3, 4] as [number, number] };
    const brick: SurfaceTarget = { ...target(), kind: 'brick', facade };
    const glass: SurfaceTarget = { ...target(), kind: 'glass', facade };
    brick.material.roughness = 0.84;
    const drawing = brick.material.map;
    const load = vi.fn(async () => new THREE.Texture());
    const photos = new SurfacePhotos([brick, glass], load);
    await photos.setEnabled(true);
    expect(load).toHaveBeenCalledTimes(2);
    expect(brick.material.map).toBe(drawing);
    expect(brick.material.roughnessMap).toBe(mask);
    expect(brick.material.normalMap).not.toBeNull();
    expect(glass.material.roughnessMap).toBe(mask);
    expect(glass.material.normalMap).toBeNull();
    await photos.setEnabled(false);
    expect(brick.material.roughnessMap).toBeNull();
    expect(brick.material.roughness).toBe(0.84);
  });

  it('patches shader chunks that exist in this three.js version', () => {
    const src = THREE.ShaderLib.standard.fragmentShader;
    for (const chunk of ['map_fragment', 'normal_fragment_maps', 'lights_physical_fragment'])
      expect(src).toContain(`#include <${chunk}>`);
    expect(THREE.ShaderChunk.lights_physical_fragment).toContain('material.specularColor');
  });

  it('ships every photo', () => {
    for (const kind of ['asphalt', 'paver', 'brick', 'plaster', 'stone'])
      for (const map of ['color', 'normal'])
        expect(existsSync(`public/textures/surfaces/${kind}_${map}.webp`)).toBe(true);
  });
});
