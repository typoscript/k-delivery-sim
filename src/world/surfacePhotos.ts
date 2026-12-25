/**
 * Photographic road asphalt and interlocking sidewalk pavers (CC0, public/textures/surfaces). The procedural canvas
 * textures are drawn first and stay on "low" graphics; the photos download in the background and are swapped in when
 * ready, so they never delay the start and a failed download just keeps the procedural look.
 */
import * as THREE from 'three';
import { SURFACE_ANISOTROPY } from './textures/roadTextures';

/** Real size of one photo (m) */
export const ASPHALT_TILE_M = 2.1;
export const PAVER_TILE_M = 2.5;

const BASE_URL = './textures/surfaces/';

export type SurfaceKind = 'asphalt' | 'paver';

export interface SurfaceTarget {
  kind: SurfaceKind;
  material: THREE.MeshStandardMaterial;
  /** Texture repeat per mesh UV unit that gives one photo its real size */
  repeat: number;
  normalScale: number;
  /** Asphalt only: large procedural layer (tyre tracks, repair patches) laid over the photo, and its repeat */
  macro?: { texture: THREE.Texture; repeat: number };
}

/** GLSL: soft value noise used to hide the repetition of a photo tile */
const NOISE_GLSL = `
uniform sampler2D uSurfaceMacro;
uniform float uSurfaceMacroScale;
varying vec2 vSurfWorld;
float surfHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float surfNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(surfHash(i), surfHash(i + vec2(1.0, 0.0)), f.x),
             mix(surfHash(i + vec2(0.0, 1.0)), surfHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/**
 * Asphalt: two rotated copies of the photo blended by noise, times the procedural wear (mean reflectance ~0.12).
 * Photo and noise follow the world position, so road segments and junctions (which have their own UVs) join without
 * a seam; only the wear runs along the road.
 */
const ASPHALT_MAP_GLSL = `
  vec2 surfUv = vSurfWorld / ${ASPHALT_TILE_M.toFixed(2)};
  vec3 surfA = texture2D(map, surfUv).rgb;
  vec3 surfB = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * surfUv + 0.37).rgb;
  vec3 surfCol = mix(surfA, surfB, smoothstep(0.35, 0.65, surfNoise(vSurfWorld * 0.15)));
  surfCol *= mix(vec3(1.0), surfCol / 0.115, 0.7); // deepen the fine aggregate
  // mip bias: keep the tracks and patches, blur away the coarse painted grain
  vec3 surfWear = texture2D(uSurfaceMacro, vMapUv * uSurfaceMacroScale, 4.0).rgb / 0.125;
  surfCol *= mix(vec3(1.0), surfWear, 0.6) * (0.88 + 0.24 * surfNoise(vSurfWorld * 0.06));
  diffuseColor.rgb *= surfCol;`;

/** Pavers: the pattern must stay aligned, so only large soft stains vary the colour */
const PAVER_MAP_GLSL = `
  vec3 surfCol = texture2D(map, vMapUv).rgb;
  surfCol *= 0.8 + 0.24 * surfNoise(vSurfWorld * 0.044) + 0.16 * surfNoise(vSurfWorld * 0.17 + 7.0);
  diffuseColor.rgb *= surfCol;`;

/**
 * Patches a ground material once (before its first render); the new code only runs while a normal map is set, i.e.
 * while the photos are in use. Keeps earlier patches (wet asphalt, snow cover).
 */
export function patchSurfaceMaterial(t: SurfaceTarget): void {
  const mat = t.material;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey();
  const mapGlsl = t.kind === 'asphalt' ? ASPHALT_MAP_GLSL : PAVER_MAP_GLSL;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSurfaceMacro = { value: t.macro?.texture ?? null };
    shader.uniforms.uSurfaceMacroScale = { value: (t.macro?.repeat ?? 0) / t.repeat };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurfWorld;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vec4 surfWorld = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    surfWorld = instanceMatrix * surfWorld;
  #endif
  vSurfWorld = (modelMatrix * surfWorld).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#ifdef USE_NORMALMAP${NOISE_GLSL}\n#endif`)
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_NORMALMAP\n{${mapGlsl}\n}\n#else\n#include <map_fragment>\n#endif`,
      );
  };
  mat.customProgramCacheKey = () => `${prevKey}|surface-${t.kind}`;
}

type LoadTexture = (url: string) => Promise<THREE.Texture>;
const loadWithThree: LoadTexture = (url) => new THREE.TextureLoader().loadAsync(url);

interface PhotoPair {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}

export class SurfacePhotos {
  private readonly procedural: Array<Pick<THREE.MeshStandardMaterial, 'map' | 'bumpMap'>>;
  private pairs: PhotoPair[] | null = null;
  private loading: Promise<void> | null = null;
  private enabled = false;

  constructor(
    private readonly targets: readonly SurfaceTarget[],
    private readonly load: LoadTexture = loadWithThree,
  ) {
    this.procedural = targets.map(({ material }) => ({ map: material.map, bumpMap: material.bumpMap }));
    for (const t of targets) patchSurfaceMaterial(t);
  }

  /** Photos on (downloaded the first time) or back to the procedural textures ("low" graphics) */
  public async setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (on && !this.pairs) {
      this.loading ??= this.loadPairs();
      try {
        await this.loading;
      } catch (err) {
        this.loading = null; // tried again the next time the settings are applied
        console.warn('[surface] ground photos unavailable, keeping procedural textures', err);
        return;
      }
    }
    // the setting may have changed while the photos were downloading
    this.apply();
  }

  private async loadPairs(): Promise<void> {
    this.pairs = await Promise.all(
      this.targets.map(async (t) => {
        const [map, normalMap] = await Promise.all([
          this.load(`${BASE_URL}${t.kind}_color.webp`),
          this.load(`${BASE_URL}${t.kind}_normal.webp`),
        ]);
        map.colorSpace = THREE.SRGBColorSpace;
        for (const tex of [map, normalMap]) {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(t.repeat, t.repeat);
          tex.anisotropy = SURFACE_ANISOTROPY;
        }
        return { map, normalMap };
      }),
    );
  }

  private apply(): void {
    this.targets.forEach((t, i) => {
      const m = t.material;
      const photo = this.enabled ? this.pairs?.[i] : undefined;
      if (m.normalMap === (photo?.normalMap ?? null)) return;
      m.map = photo?.map ?? this.procedural[i].map;
      m.normalMap = photo?.normalMap ?? null;
      m.bumpMap = photo ? null : this.procedural[i].bumpMap;
      m.normalScale.setScalar(t.normalScale);
      m.needsUpdate = true;
    });
  }
}
