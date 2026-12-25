/**
 * Sky environment map: windows, cars, chrome and wet asphalt reflect the current sky (weather, season, time of day)
 * and a faint city skyline. A tiny procedural panorama is prefiltered on the GPU (PMREM) and only rebuilt when the
 * sky visibly changed, so it costs no draw calls in a normal frame.
 *
 * Reflections only: ambient light stays with the hemisphere light, otherwise every surface would be lit twice (and
 * Lambert materials, which ignore the environment, would no longer match).
 */
import * as THREE from 'three';
import { seededRandom } from '../seededRandom';

export const SKY_ENV_WIDTH = 256;
export const SKY_ENV_HEIGHT = 128;
/** Reflection strength outdoors (indoors 0: a corridor must not mirror the sky) */
const OUTDOOR_INTENSITY = 0.8;
/** Shortest time between two rebuilds while dusk / dawn fades (s) */
const REBUILD_INTERVAL_SEC = 0.5;

/** What the sky looks like right now (colours in linear space, as THREE.Color stores them) */
export interface SkyState {
  sky: THREE.Color;
  horizon: THREE.Color;
  /** 0 = day .. 1 = night */
  nightness: number;
}

/** Skyline height (radians above the horizon) for each panorama column; wraps around seamlessly */
function buildSkyline(): Float32Array {
  const rand = seededRandom(0x5c1e);
  const out = new Float32Array(SKY_ENV_WIDTH);
  for (let x = 0; x < SKY_ENV_WIDTH; ) {
    const w = 4 + Math.floor(rand() * 10);
    const h = rand() < 0.25 ? 0.02 : 0.08 + rand() * 0.26;
    for (let i = 0; i < w && x < SKY_ENV_WIDTH; i++, x++) out[x] = h;
  }
  return out;
}
const SKYLINE = buildSkyline();

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Paints the panorama (linear RGBA floats, bottom row = straight down) */
export function paintSkyPanorama(out: Float32Array, s: SkyState): void {
  const W = SKY_ENV_WIDTH;
  const H = SKY_ENV_HEIGHT;
  const { sky, horizon } = s;
  const night = Math.max(0, Math.min(1, s.nightness));
  // street lamps and shop signs glow above the horizon at night
  const glow = 0.16 * night;
  for (let y = 0; y < H; y++) {
    const el = ((y + 0.5) / H - 0.5) * Math.PI;
    const up = smooth(0, 0.9, el);
    const zenith = 1 - 0.25 * smooth(0.5, 1.5, el);
    const band = glow * Math.exp(-Math.abs(el) * 5);
    const r = (horizon.r + (sky.r - horizon.r) * up) * zenith + band;
    const g = (horizon.g + (sky.g - horizon.g) * up) * zenith + band * 0.68;
    const b = (horizon.b + (sky.b - horizon.b) * up) * zenith + band * 0.36;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      // ground: grey street lit by the sky; skyline: hazy silhouettes a bit darker than the horizon
      if (el < 0) {
        const lum = (horizon.r + horizon.g + horizon.b) / 3;
        out[i] = lum * 0.24 + band * 0.5;
        out[i + 1] = lum * 0.24 + band * 0.34;
        out[i + 2] = lum * 0.25 + band * 0.18;
      } else {
        const k = el < SKYLINE[x] ? 0.45 : 1;
        out[i] = r * k;
        out[i + 1] = g * k;
        out[i + 2] = b * k;
      }
      out[i + 3] = 1;
    }
  }
}

/** True when the sky changed enough to be visible in a reflection */
export function skyStateChanged(a: SkyState, b: SkyState): boolean {
  const d = (p: THREE.Color, q: THREE.Color) =>
    Math.max(Math.abs(p.r - q.r), Math.abs(p.g - q.g), Math.abs(p.b - q.b));
  return d(a.sky, b.sky) > 0.01 || d(a.horizon, b.horizon) > 0.01 || Math.abs(a.nightness - b.nightness) > 0.03;
}

export const IBL_DIFFUSE_LINE = 'iblIrradiance += getIBLIrradiance( geometryNormal );';

/** Drops the diffuse part of environment lighting from three's shaders (call before the first render) */
export function useReflectionOnlyEnvironment(): void {
  THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace(IBL_DIFFUSE_LINE, '');
}

export class SkyEnvironment {
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly pixels = new Float32Array(SKY_ENV_WIDTH * SKY_ENV_HEIGHT * 4);
  private readonly half = new Uint16Array(this.pixels.length);
  private readonly panorama: THREE.DataTexture;
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly built: SkyState = { sky: new THREE.Color(), horizon: new THREE.Color(), nightness: 0 };
  private sinceBuild = 0;
  private enabled = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly current: SkyState,
  ) {
    useReflectionOnlyEnvironment();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.panorama = new THREE.DataTexture(
      this.half,
      SKY_ENV_WIDTH,
      SKY_ENV_HEIGHT,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
      THREE.EquirectangularReflectionMapping,
      THREE.RepeatWrapping,
      THREE.ClampToEdgeWrapping,
      THREE.LinearFilter,
      THREE.LinearFilter,
    );
    scene.environmentIntensity = OUTDOOR_INTENSITY;
  }

  /** Off on "low" graphics (materials are recompiled without reflections) */
  public setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) this.rebuild();
    this.scene.environment = on ? this.target!.texture : null;
  }

  /** Once per frame before rendering; `dt` in seconds */
  public update(dt: number, indoors: boolean): void {
    this.scene.environmentIntensity = indoors ? 0 : OUTDOOR_INTENSITY;
    this.sinceBuild += dt;
    if (!this.enabled || indoors || this.sinceBuild < REBUILD_INTERVAL_SEC) return;
    if (skyStateChanged(this.built, this.current)) this.rebuild();
  }

  private rebuild(): void {
    this.sinceBuild = 0;
    this.built.sky.copy(this.current.sky);
    this.built.horizon.copy(this.current.horizon);
    this.built.nightness = this.current.nightness;
    paintSkyPanorama(this.pixels, this.built);
    for (let i = 0; i < this.half.length; i++) this.half[i] = THREE.DataUtils.toHalfFloat(this.pixels[i]);
    this.panorama.needsUpdate = true;
    // same render target every time, so materials keep their texture
    this.target = this.pmrem.fromEquirectangular(this.panorama, this.target);
  }
}
