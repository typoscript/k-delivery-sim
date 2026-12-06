import * as THREE from 'three';
import { GraphicsQuality } from '../types';
import { AdaptiveResolution } from './AdaptiveResolution';

/**
 * Per-quality render budget + the two runtime systems that keep it:
 *  - dynamic resolution (AdaptiveResolution) within the quality's pixel-ratio range
 *  - shadow scheduling: the shadow map is re-rendered every N frames instead of every frame
 *    (the sun direction is fixed; only nearby moving objects lag by a frame or two)
 */

export interface QualityProfile {
  maxPixelRatio: number;
  minPixelRatio: number;
  /** Target vertical render resolution ceiling / floor (px) */
  maxRenderHeight: number;
  minRenderHeight: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Re-render the shadow map every N frames */
  shadowInterval: number;
}

const QUALITY_RENDER_HEIGHT: Record<GraphicsQuality, { max: number; min: number }> = {
  high: { max: 1080, min: 720 },
  medium: { max: 900, min: 600 },
  low: { max: 720, min: 540 },
};

const round4 = (v: number) => Math.round(v * 10000) / 10000;

function currentDpr(): number {
  return typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
}

function currentViewportHeight(): number {
  return typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 1080;
}

/**
 * Computes pixel-ratio bounds from both device DPR and viewport height so the internal WebGL render
 * height stays consistent across FHD, QHD, 4K, Windows display scaling and Retina screens:
 *  - high:   up to 1080p (adaptive floor 720p)
 *  - medium: up to 900p  (adaptive floor 600p)
 *  - low:    up to 720p  (adaptive floor 540p)
 */
export function qualityProfile(q: GraphicsQuality, deviceDpr: number, viewportHeight = 1080): QualityProfile {
  const dpr = Math.max(1, deviceDpr || 1);
  const h = Math.max(1, viewportHeight || 1080);
  const { max: maxRenderHeight, min: minRenderHeight } = QUALITY_RENDER_HEIGHT[q] ?? QUALITY_RENDER_HEIGHT.low;
  // Never supersample past native DPR (or 2x), and cap physical height to the tier's ceiling
  const maxPixelRatio = round4(Math.min(dpr, 2, maxRenderHeight / h));
  const minPixelRatio = round4(Math.min(maxPixelRatio, minRenderHeight / h));
  switch (q) {
    case 'high':
      return { maxPixelRatio, minPixelRatio, maxRenderHeight, minRenderHeight, shadows: true, shadowMapSize: 2048, shadowInterval: 2 };
    case 'medium':
      return { maxPixelRatio, minPixelRatio, maxRenderHeight, minRenderHeight, shadows: true, shadowMapSize: 1024, shadowInterval: 3 };
    default:
      return { maxPixelRatio, minPixelRatio, maxRenderHeight, minRenderHeight, shadows: false, shadowMapSize: 512, shadowInterval: 4 };
  }
}

export interface GraphicsSettingsInput {
  graphicsQuality: GraphicsQuality;
  autoResolution: boolean;
}

export class GraphicsRuntime {
  public profile: QualityProfile;
  public readonly adaptive: AdaptiveResolution;
  public autoResolution = true;
  private appliedQuality: GraphicsQuality | null = null;
  private lastViewportHeight = currentViewportHeight();
  private frameIndex = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly sun: THREE.DirectionalLight
  ) {
    this.profile = qualityProfile('high', currentDpr(), this.lastViewportHeight);
    this.adaptive = new AdaptiveResolution({ min: this.profile.minPixelRatio, max: this.profile.maxPixelRatio });
    // Shadows are toggled per light (castShadow) so materials recompile correctly at runtime;
    // the map itself is refreshed on our schedule, not automatically every render() call.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
  }

  public apply(s: GraphicsSettingsInput): void {
    const qualityChanged = s.graphicsQuality !== this.appliedQuality;
    this.appliedQuality = s.graphicsQuality;
    this.lastViewportHeight = currentViewportHeight();
    this.profile = qualityProfile(s.graphicsQuality, currentDpr(), this.lastViewportHeight);
    this.autoResolution = s.autoResolution;
    this.adaptive.setRange(this.profile.minPixelRatio, this.profile.maxPixelRatio);
    // A new quality level (or manual resolution) starts at that level's full resolution;
    // dynamic resolution then steps down only if the GPU actually can't keep up
    if (qualityChanged || !this.autoResolution) this.adaptive.current = this.profile.maxPixelRatio;
    this.renderer.setPixelRatio(this.adaptive.current);

    this.sun.castShadow = this.profile.shadows;
    const size = this.profile.shadowMapSize;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      // Re-allocate the shadow render target at the new size
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Recomputes pixel-ratio cap after a window resize or monitor/DPI change, keeping the current internal height */
  public onResize(viewportHeight = currentViewportHeight(), deviceDpr = currentDpr()): void {
    const prevRenderHeight = this.adaptive.current * this.lastViewportHeight;
    const nextHeight = Math.max(1, viewportHeight || 1080);
    this.lastViewportHeight = nextHeight;
    this.profile = qualityProfile(this.appliedQuality ?? 'high', deviceDpr, nextHeight);
    this.adaptive.setRange(this.profile.minPixelRatio, this.profile.maxPixelRatio);
    if (!this.autoResolution) {
      this.adaptive.current = this.profile.maxPixelRatio;
    } else {
      const targetRatio = round4(prevRenderHeight / nextHeight);
      this.adaptive.current = Math.min(this.profile.maxPixelRatio, Math.max(this.profile.minPixelRatio, targetRatio));
    }
    this.renderer.setPixelRatio(this.adaptive.current);
  }

  /** Current render pixel ratio */
  public get pixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  /** Force a shadow refresh on the next render (teleport, big scene change) */
  public invalidateShadows(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Call once per frame before rendering.
   * `gpuMs`: last measured GPU frame time (null when the browser has no GPU timer),
   * `frameIntervalMs`: time since the previous frame (fallback signal).
   */
  public frame(dtSec: number, gpuMs: number | null, frameIntervalMs: number, holdResolution = false): void {
    this.frameIndex++;
    if (this.profile.shadows && this.frameIndex % this.profile.shadowInterval === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (!this.autoResolution || holdResolution) return;
    // Without a GPU timer, only clearly missed frames count as GPU pressure (16.7ms frame -> ~8ms)
    const cost = gpuMs ?? Math.max(0, frameIntervalMs - 9);
    const next = this.adaptive.update(cost, dtSec);
    if (next !== null) this.renderer.setPixelRatio(next);
  }
}
