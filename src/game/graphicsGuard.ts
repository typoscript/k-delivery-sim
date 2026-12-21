/**
 * Detects software / severely degraded WebGL rendering (e.g. Chrome with hardware acceleration disabled,
 * SwiftShader, llvmpipe, Microsoft Basic Render Driver) and monitors sustained low FPS during active play
 * so the game can warn the player and offer a one-click switch to low-spec graphics.
 */

export const PERF_WARN_DISMISSED_KEY = 'k_delivery_perf_warn_dismissed_v1';

/** Renderer strings known to run WebGL on the CPU (software rasterization) */
export const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|lavapipe|software|microsoft basic render|basic render driver|mesa offscreen/i;

export interface WebGlDiagnostics {
  /** True when software rasterization or a major performance caveat was detected */
  isSoftware: boolean;
  /** True when WebGL refused context creation with `failIfMajorPerformanceCaveat: true` */
  majorPerformanceCaveat: boolean;
  /** Unmasked (or fallback) WebGL renderer string, empty when unavailable */
  renderer: string;
  /** Unmasked (or fallback) WebGL vendor string, empty when unavailable */
  vendor: string;
}

/** Minimal WebGL context surface needed for inspection (mockable in unit tests) */
export interface InspectableWebGlContext {
  readonly RENDERER: number;
  readonly VENDOR: number;
  getExtension(name: string): unknown;
  getParameter(pname: number): unknown;
}

/** Minimal canvas surface for probing `failIfMajorPerformanceCaveat` */
export interface ProbeCanvas {
  getContext(id: 'webgl2' | 'webgl', opts?: WebGLContextAttributes): InspectableWebGlContext | null;
}

/** True when a WebGL renderer string indicates CPU/software rasterization */
export function isSoftwareRendererName(renderer: string): boolean {
  return SOFTWARE_RENDERER_RE.test(renderer);
}

/** Reads unmasked (when exposed) or standard WebGL renderer & vendor strings from an existing context */
export function inspectWebGlContext(gl: InspectableWebGlContext | null | undefined): {
  renderer: string;
  vendor: string;
  isSoftware: boolean;
} {
  if (!gl) return { renderer: '', vendor: '', isSoftware: false };
  let renderer = '';
  let vendor = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info') as
      | { UNMASKED_RENDERER_WEBGL: number; UNMASKED_VENDOR_WEBGL: number }
      | null;
    if (dbg) {
      const r = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      const v = gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL);
      if (typeof r === 'string') renderer = r;
      if (typeof v === 'string') vendor = v;
    }
    if (!renderer) {
      const r = gl.getParameter(gl.RENDERER);
      if (typeof r === 'string') renderer = r;
    }
    if (!vendor) {
      const v = gl.getParameter(gl.VENDOR);
      if (typeof v === 'string') vendor = v;
    }
  } catch {
    // Restricted or lost context: leave fields empty
  }
  return { renderer, vendor, isSoftware: isSoftwareRendererName(renderer) };
}

function releaseProbeContext(gl: InspectableWebGlContext | null): void {
  if (!gl) return;
  try {
    const lose = gl.getExtension('WEBGL_lose_context') as { loseContext?: () => void } | null;
    lose?.loseContext?.();
  } catch {
    // Ignore cleanup errors on stub contexts
  }
}

/**
 * Probes WebGL acceleration before creating the main renderer (so MSAA can also be skipped on software GPUs):
 *  1. Requests a context with `failIfMajorPerformanceCaveat: true`. If that succeeds, checks the renderer name.
 *  2. If it returns null, retries without the caveat flag. If a fallback context succeeds, Chrome/the browser
 *     explicitly flagged a major performance caveat (typically software WebGL / SwiftShader).
 */
export function probeWebGlEnvironment(
  createCanvas: () => ProbeCanvas = () => document.createElement('canvas') as unknown as ProbeCanvas,
): WebGlDiagnostics {
  if (typeof document === 'undefined') {
    return { isSoftware: false, majorPerformanceCaveat: false, renderer: '', vendor: '' };
  }
  try {
    const fastCanvas = createCanvas();
    const fastGl =
      fastCanvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true }) ??
      fastCanvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (fastGl) {
      const info = inspectWebGlContext(fastGl);
      releaseProbeContext(fastGl);
      return {
        isSoftware: info.isSoftware,
        majorPerformanceCaveat: false,
        renderer: info.renderer,
        vendor: info.vendor,
      };
    }

    // Strict check failed: verify whether WebGL works at all (to distinguish software fallback from no-WebGL stubs)
    const fallbackCanvas = createCanvas();
    const fallbackGl = fallbackCanvas.getContext('webgl2') ?? fallbackCanvas.getContext('webgl');
    if (!fallbackGl) {
      return { isSoftware: false, majorPerformanceCaveat: false, renderer: '', vendor: '' };
    }
    const info = inspectWebGlContext(fallbackGl);
    releaseProbeContext(fallbackGl);
    return {
      isSoftware: true,
      majorPerformanceCaveat: true,
      renderer: info.renderer,
      vendor: info.vendor,
    };
  } catch {
    return { isSoftware: false, majorPerformanceCaveat: false, renderer: '', vendor: '' };
  }
}

/** Merges the pre-probe result with info read from the real Three.js WebGL context (in case either exposed more) */
export function mergeWebGlDiagnostics(
  probed: WebGlDiagnostics,
  activeGl: InspectableWebGlContext | null | undefined,
): WebGlDiagnostics {
  const active = inspectWebGlContext(activeGl);
  const renderer = active.renderer || probed.renderer;
  const vendor = active.vendor || probed.vendor;
  return {
    isSoftware: probed.isSoftware || probed.majorPerformanceCaveat || active.isSoftware,
    majorPerformanceCaveat: probed.majorPerformanceCaveat,
    renderer,
    vendor,
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isPerfWarningDismissed(storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(PERF_WARN_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePerfWarningDismissed(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(PERF_WARN_DISMISSED_KEY, '1');
  } catch {
    // Ignore private-mode / quota errors
  }
}

export interface LowFpsSample {
  /** Frame delta time in seconds */
  dtSec: number;
  /** Measured interval since previous rendered frame in ms */
  frameIntervalMs: number;
  /**
   * True only when the game is actively targeting 60fps in a visible tab (never while power-saving at 30fps,
   * benchmarking, hidden tab, or already on 'low' graphics quality).
   */
  active: boolean;
}

export interface LowFpsWatchOptions {
  /** Ignore initial startup / chunk streaming / shader compile spikes (s) */
  warmupSec?: number;
  /** Smoothed frame interval (ms) above which performance counts as low (~23.8 fps at 42ms) */
  badFrameMs?: number;
  /** Smoothed frame interval (ms) below which the bad streak resets (~28.6 fps at 35ms) */
  recoverFrameMs?: number;
  /** Continuous seconds of low FPS before triggering the one-time warning */
  sustainedSec?: number;
}

/**
 * Watches real frame intervals during active gameplay and fires at most once when FPS stays persistently low,
 * ignoring initial startup spikes, background tabs, and deliberate 30fps power-saving intervals.
 */
export class LowFpsWatch {
  private readonly warmupSec: number;
  private readonly badFrameMs: number;
  private readonly recoverFrameMs: number;
  private readonly sustainedSec: number;
  private elapsedActiveSec = 0;
  private badStreakSec = 0;
  private emaMs = -1;
  private triggered = false;

  constructor(opts: LowFpsWatchOptions = {}) {
    this.warmupSec = opts.warmupSec ?? 5;
    this.badFrameMs = opts.badFrameMs ?? 42;
    this.recoverFrameMs = opts.recoverFrameMs ?? 35;
    this.sustainedSec = opts.sustainedSec ?? 4;
  }

  public get hasTriggered(): boolean {
    return this.triggered;
  }

  /** Silences future triggers (e.g. software warning already shown or player switched to 'low') */
  public dismiss(): void {
    this.triggered = true;
  }

  /**
   * Feeds one rendered frame. Returns `{ avgFps }` once when sustained low FPS is detected, otherwise null.
   */
  public step(s: LowFpsSample): { avgFps: number } | null {
    if (this.triggered || !s.active) return null;
    if (!Number.isFinite(s.dtSec) || s.dtSec <= 0 || !Number.isFinite(s.frameIntervalMs) || s.frameIntervalMs <= 0) {
      return null;
    }
    // Clamp absurd single-frame pauses (e.g. alert dialog / tab resume) so one hiccup cannot trip the detector
    const dt = Math.min(s.dtSec, 0.25);
    const interval = Math.min(s.frameIntervalMs, 250);
    this.elapsedActiveSec += dt;
    if (this.elapsedActiveSec < this.warmupSec) return null;

    this.emaMs = this.emaMs < 0 ? interval : this.emaMs + (interval - this.emaMs) * 0.12;
    if (this.emaMs >= this.badFrameMs) {
      this.badStreakSec += dt;
      if (this.badStreakSec >= this.sustainedSec) {
        this.triggered = true;
        return { avgFps: Math.max(1, Math.round(1000 / this.emaMs)) };
      }
    } else if (this.emaMs <= this.recoverFrameMs) {
      this.badStreakSec = 0;
    }
    return null;
  }
}
