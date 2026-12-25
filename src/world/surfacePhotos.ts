/**
 * Photographic asphalt, sidewalk pavers and building walls (CC0, public/textures/surfaces), plus reflective window
 * glass. Facades keep their procedural Korean window layout; a mask puts the photo on the plain wall only. The procedural canvas
 * textures are drawn first and stay on "low" graphics; the photos download in the background and are swapped in when
 * ready, so they never delay the start and a failed download just keeps the procedural look.
 */
import * as THREE from 'three';
import { SURFACE_ANISOTROPY } from './textures/roadTextures';
import type { BuildingMaterialSet, FacadeLayout } from './textures/buildingFacades';

/** Real size of one photo (m) */
export const ASPHALT_TILE_M = 2.1;
export const PAVER_TILE_M = 2.5;

const BASE_URL = './textures/surfaces/';

/** File name prefix of the photo pair; 'glass' (curtain walls) needs no photo, only the reflective windows */
export type SurfaceKind = 'asphalt' | 'paver' | 'brick' | 'plaster' | 'stone' | 'glass';

export interface SurfaceTarget {
  kind: SurfaceKind;
  material: THREE.MeshStandardMaterial;
  /** Texture repeat per mesh UV unit that gives one photo its real size */
  repeat: number;
  normalScale: number;
  /** Asphalt only: large procedural layer (tyre tracks, repair patches) laid over the photo, and its repeat */
  macro?: { texture: THREE.Texture; repeat: number };
  /** Building facades: wall / glass mask and window grid; the facade drawing stays the colour map */
  facade?: FacadeLayout;
  /** Facades: brightness of the wall photo (light walls keep their contrast to the glass in the shade) */
  gain?: number;
}

/** The four wall materials of the open world (their UVs are metres) */
export function facadeTargets(b: BuildingMaterialSet): SurfaceTarget[] {
  return [
    { kind: 'brick', material: b.villaWallMat, repeat: 1 / 2, normalScale: 1.2, facade: b.facades.villa },
    { kind: 'plaster', material: b.aptWallMat, repeat: 1 / 3, normalScale: 0.8, gain: 1.2, facade: b.facades.apt },
    { kind: 'stone', material: b.publicWallMat, repeat: 1 / 2.4, normalScale: 1.5, gain: 1.45, facade: b.facades.public },
    { kind: 'glass', material: b.shopWallMat, repeat: 1, normalScale: 0, facade: b.facades.shop },
  ];
}

/** GLSL: soft value noise used to hide the repetition of a photo tile */
const NOISE_GLSL = `
uniform sampler2D uSurfaceMacro;
uniform float uSurfaceMacroScale;
uniform sampler2D uWallPhoto;
uniform vec2 uWallCells;
uniform float uWallGain;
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

/** Facades: photo on the plain wall (red mask), with soft stains, rain streaks and grime near the ground */
const FACADE_MAP_GLSL = `
  #include <map_fragment>
  #ifdef USE_NORMALMAP
    float wallMask = texture2D(roughnessMap, vRoughnessMapUv).r;
    vec3 wallCol = texture2D(uWallPhoto, vNormalMapUv).rgb;
    vec2 wallM = vMapUv * 12.5; // metres along the wall / above the ground
    float wallTone = 0.84 + 0.2 * surfNoise(wallM * 0.21) + 0.12 * surfNoise(vec2(wallM.x * 1.7, wallM.y * 0.16));
    wallTone *= mix(0.78, 1.0, smoothstep(0.0, 1.6, wallM.y + 0.6 * surfNoise(wallM * 1.3)));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * min(wallCol * wallTone * uWallGain, vec3(0.9)), wallMask);
  #endif`;

/** Each pane sits at a slightly different angle, so neighbouring windows mirror different bits of sky */
const FACADE_NORMAL_GLSL = `
  vec3 wallFlatNormal = normal;
  #include <normal_fragment_maps>
  vec3 wallTexel = texture2D(roughnessMap, vRoughnessMapUv).rgb;
  normal = normalize(mix(wallFlatNormal, normal, wallTexel.r));
  vec2 paneId = floor(vRoughnessMapUv * uWallCells);
  vec3 paneTilt = vec3(surfHash(paneId), surfHash(paneId + 17.0), surfHash(paneId + 41.0)) - 0.5;
  normal = normalize(normal + paneTilt * 0.05 * wallTexel.b);`;

/** Coated window glass mirrors far more than bare plaster (4%) */
const FACADE_GLASS_GLSL = `
  #include <lights_physical_fragment>
  material.specularColor = mix(material.specularColor, vec3(0.1, 0.105, 0.11), wallTexel.b);`;

/**
 * Patches a ground material once (before its first render); the new code only runs while a normal map (facades: a
 * roughness map) is set, i.e. while the photos are in use. Keeps earlier patches (wet asphalt, snow cover).
 */
export function patchSurfaceMaterial(t: SurfaceTarget): { wallPhoto: { value: THREE.Texture | null } } {
  const mat = t.material;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey();
  const wallPhoto = { value: null as THREE.Texture | null };
  const guard = t.facade ? 'USE_ROUGHNESSMAP' : 'USE_NORMALMAP';
  const swap = (glsl: string, chunk: string) => `#ifdef ${guard}\n${glsl}\n#else\n${chunk}\n#endif`;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSurfaceMacro = { value: t.macro?.texture ?? null };
    shader.uniforms.uSurfaceMacroScale = { value: (t.macro?.repeat ?? 0) / t.repeat };
    shader.uniforms.uWallPhoto = wallPhoto;
    shader.uniforms.uWallGain = { value: t.gain ?? 1 };
    shader.uniforms.uWallCells = { value: new THREE.Vector2(...(t.facade?.cells ?? [1, 1])) };
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>\n#ifdef ${guard}${NOISE_GLSL}\n#endif`,
    );
    if (t.facade) {
      for (const [chunk, glsl] of [
        ['#include <map_fragment>', FACADE_MAP_GLSL],
        ['#include <normal_fragment_maps>', FACADE_NORMAL_GLSL],
        ['#include <lights_physical_fragment>', FACADE_GLASS_GLSL],
      ])
        shader.fragmentShader = shader.fragmentShader.replace(chunk, swap(glsl, chunk));
      return;
    }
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
    const mapGlsl = t.kind === 'asphalt' ? ASPHALT_MAP_GLSL : PAVER_MAP_GLSL;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurfWorld;')
      .replace('#include <map_fragment>', swap(`{${mapGlsl}\n}`, '#include <map_fragment>'));
  };
  mat.customProgramCacheKey = () => `${prevKey}|surface-${t.facade ? 'facade' : t.kind}`;
  return { wallPhoto };
}

type LoadTexture = (url: string) => Promise<THREE.Texture>;
const loadWithThree: LoadTexture = (url) => new THREE.TextureLoader().loadAsync(url);

interface PhotoPair {
  map: THREE.Texture;
  normalMap: THREE.Texture;
}

export class SurfacePhotos {
  private readonly procedural: Array<Pick<THREE.MeshStandardMaterial, 'map' | 'bumpMap' | 'roughness'>>;
  private readonly patches: Array<ReturnType<typeof patchSurfaceMaterial>>;
  private pairs: Array<PhotoPair | null> | null = null;
  private loading: Promise<void> | null = null;
  private enabled = false;
  private applied = false;

  constructor(
    private readonly targets: readonly SurfaceTarget[],
    private readonly load: LoadTexture = loadWithThree,
  ) {
    this.procedural = targets.map(({ material }) => ({
      map: material.map,
      bumpMap: material.bumpMap,
      roughness: material.roughness,
    }));
    this.patches = targets.map(patchSurfaceMaterial);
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
        console.warn('[surface] photos unavailable, keeping procedural textures', err);
        return;
      }
    }
    // the setting may have changed while the photos were downloading
    this.apply();
  }

  private async loadPairs(): Promise<void> {
    this.pairs = await Promise.all(
      this.targets.map(async (t) => {
        if (t.kind === 'glass') return null;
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
    const on = this.enabled && this.pairs !== null;
    if (on === this.applied) return;
    this.applied = on;
    this.targets.forEach((t, i) => {
      const m = t.material;
      const photo = on ? this.pairs![i] : null;
      const before = this.procedural[i];
      m.normalMap = photo?.normalMap ?? null;
      m.normalScale.setScalar(t.normalScale);
      m.bumpMap = on ? null : before.bumpMap;
      if (t.facade) {
        this.patches[i].wallPhoto.value = photo?.map ?? null;
        m.roughnessMap = on ? t.facade.mask : null;
        m.roughness = on ? 1 : before.roughness;
      } else {
        m.map = photo?.map ?? before.map;
      }
      m.needsUpdate = true;
    });
  }
}
