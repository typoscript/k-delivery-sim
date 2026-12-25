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

  it('ships every photo', () => {
    for (const f of ['asphalt_color', 'asphalt_normal', 'paver_color', 'paver_normal'])
      expect(existsSync(`public/textures/surfaces/${f}.webp`)).toBe(true);
  });
});
