import * as THREE from 'three';
import type { WeatherMode } from '../types';
import type { SeasonId } from '../game/seasons';
import { withPrivateRandom } from './PedestrianFactory';

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunset;
uniform float uSunsetAmt;
uniform float uNight;
uniform float uCloudCover;
uniform float uTime;
uniform vec3 uSunDir;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float a = 0.0;
  float w = 0.55;
  for (int i = 0; i < 3; i++) {
    a += w * vnoise(p);
    p = p * 2.07 + vec2(13.1, 7.7);
    w *= 0.48;
  }
  return a;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, 0.0, 1.0);

  // Smooth atmospheric zenith-to-horizon gradient
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.55));

  // Warm sunset / dawn glow hugging the horizon around the sun direction
  float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
  float horizonBand = pow(1.0 - h, 3.2);
  col = mix(col, uSunset, uSunsetAmt * horizonBand * (0.45 + 0.55 * sunDot));

  // Crisp solar disc + warm halo by day; soft silvery moon halo at night
  float sunVis = (1.0 - uNight) * (1.0 - uCloudCover * 0.72);
  col += vec3(1.0, 0.94, 0.78) * (pow(sunDot, 220.0) * 1.4 + pow(sunDot, 16.0) * 0.28) * sunVis;
  vec3 moonDir = normalize(vec3(-uSunDir.x, max(0.32, uSunDir.y + 0.15), -uSunDir.z));
  float moonDot = max(dot(dir, moonDir), 0.0);
  float moonVis = uNight * (1.0 - uCloudCover * 0.75);
  col += vec3(0.84, 0.9, 1.0) * (pow(moonDot, 360.0) * 1.15 + pow(moonDot, 22.0) * 0.14) * moonVis;

  // Procedural drifting cloud deck on the upper dome
  if (dir.y > 0.03) {
    vec2 uv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(uTime * 0.012, uTime * 0.005);
    float n = fbm(uv);
    float thresh = mix(0.62, 0.34, uCloudCover);
    float cloud = smoothstep(thresh, thresh + 0.24, n) * smoothstep(0.03, 0.22, dir.y);
    vec3 cloudDay = mix(vec3(0.97, 0.98, 1.0), uSunset * 1.15, uSunsetAmt * 0.65);
    vec3 cloudNight = vec3(0.14, 0.19, 0.29);
    vec3 cloudCol = mix(cloudDay, cloudNight, uNight);
    col = mix(col, cloudCol, cloud * mix(0.55, 0.82, uCloudCover));
  }

  // Subtle twinkling night stars in clear skies above horizon
  if (uNight > 0.4 && dir.y > 0.14) {
    vec2 starGrid = floor(dir.xz / (dir.y + 0.05) * 95.0);
    float r = hash21(starGrid);
    if (r > 0.992) {
      float twinkle = 0.55 + 0.45 * sin(uTime * 2.5 + r * 620.0);
      float starVis = smoothstep(0.4, 0.95, uNight) * (1.0 - uCloudCover * 0.85) * smoothstep(0.14, 0.4, dir.y);
      col += vec3(0.88, 0.93, 1.0) * twinkle * starVis * 0.78;
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * Single-draw-call procedural atmospheric sky dome with zenith-to-horizon scattering,
 * golden sunset/dawn band, drifting clouds, sun/moon glow, and twinkling night stars.
 * Built lazily on first outdoor frame (0 spawn scene meshes/verts).
 */
export class SkyDome {
  public readonly root = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private uniforms: {
    uZenith: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunset: { value: THREE.Color };
    uSunsetAmt: { value: number };
    uNight: { value: number };
    uCloudCover: { value: number };
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
  } | null = null;

  private readonly cZenithDay = new THREE.Color();
  private readonly cHorizonDay = new THREE.Color();
  private readonly cZenithNight = new THREE.Color();
  private readonly cHorizonNight = new THREE.Color();

  constructor(parent: THREE.Group) {
    this.root.name = 'suwon_sky_dome';
    parent.add(this.root);
  }

  public get isBuilt(): boolean {
    return this.mesh !== null;
  }

  private ensureBuilt(): void {
    if (this.mesh) return;
    withPrivateRandom(() => {
      this.uniforms = {
        uZenith: { value: new THREE.Color(0x3b82f6) },
        uHorizon: { value: new THREE.Color(0xbae6fd) },
        uSunset: { value: new THREE.Color(0xfb923c) },
        uSunsetAmt: { value: 0 },
        uNight: { value: 0 },
        uCloudCover: { value: 0.25 },
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.55, 0.62, 0.56).normalize() },
      };
      const geo = new THREE.SphereGeometry(560, 24, 14);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        uniforms: this.uniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      });
      this.mesh = new THREE.Mesh(geo, mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = -10;
      this.root.add(this.mesh);
    });
  }

  public update(
    elapsed: number,
    nightness: number,
    weather: WeatherMode,
    season: SeasonId | null,
    playerX: number,
    playerZ: number,
    inCorridor: boolean,
  ): void {
    this.root.visible = !inCorridor;
    if (inCorridor) return;
    this.ensureBuilt();
    if (!this.mesh || !this.uniforms) return;

    // Follow player horizontally so the sky dome never clips into the far plane
    this.mesh.position.set(playerX, 0, playerZ);
    const k = Math.max(0, Math.min(1, nightness));
    const u = this.uniforms;
    u.uTime.value = elapsed;
    u.uNight.value = k;

    // Weather-driven cloud cover
    const cover = weather === 'rain' ? 0.92 : weather === 'snow' ? 0.95 : weather === 'cloudy' ? 0.72 : 0.22;
    u.uCloudCover.value = cover;

    // Sunset/dawn peaks right around dusk/dawn transition (nightness ~ 0.45)
    const sunsetPeak = Math.max(0, 1 - Math.abs(k - 0.48) * 2.4) * (weather === 'clear' ? 1 : weather === 'cloudy' ? 0.55 : 0.15);
    u.uSunsetAmt.value = sunsetPeak;
    u.uSunset.value.setHex(season === 'autumn' ? 0xf97316 : 0xfb923c);

    // Day & night sky palette by weather + season
    if (weather === 'rain') {
      this.cZenithDay.setHex(0x3f4e60);
      this.cHorizonDay.setHex(0x64748b);
      this.cZenithNight.setHex(0x04070e);
      this.cHorizonNight.setHex(0x0b1220);
    } else if (weather === 'snow') {
      this.cZenithDay.setHex(0x9aa8b8);
      this.cHorizonDay.setHex(0xd4dce6);
      this.cZenithNight.setHex(0x111827);
      this.cHorizonNight.setHex(0x273244);
    } else if (weather === 'cloudy') {
      this.cZenithDay.setHex(0x647d99);
      this.cHorizonDay.setHex(0x9fb2c5);
      this.cZenithNight.setHex(0x070d19);
      this.cHorizonNight.setHex(0x131d30);
    } else {
      // Clear sky: crisp Korean seasonal blue
      this.cZenithDay.setHex(season === 'summer' ? 0x1d6ce0 : season === 'winter' ? 0x608cb8 : 0x2f7be5);
      this.cHorizonDay.setHex(season === 'autumn' ? 0xc2daf0 : season === 'spring' ? 0xd2e6f7 : 0xa5d4fb);
      this.cZenithNight.setHex(0x050914);
      this.cHorizonNight.setHex(0x111c33);
    }

    u.uZenith.value.copy(this.cZenithDay).lerp(this.cZenithNight, k);
    u.uHorizon.value.copy(this.cHorizonDay).lerp(this.cHorizonNight, k);

    // Sun drops toward horizon as dusk approaches
    const sunElev = Math.max(0.06, 0.72 * (1 - k));
    u.uSunDir.value.set(0.58, sunElev, 0.52).normalize();
  }
}
