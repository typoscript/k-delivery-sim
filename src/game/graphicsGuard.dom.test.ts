// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  InspectableWebGlContext,
  LowFpsWatch,
  PERF_WARN_DISMISSED_KEY,
  ProbeCanvas,
  inspectWebGlContext,
  isPerfWarningDismissed,
  isSoftwareRendererName,
  mergeWebGlDiagnostics,
  probeWebGlEnvironment,
  savePerfWarningDismissed,
} from './graphicsGuard';
import { PerfWarningBanner } from '../ui/perfWarningBanner';

function mockGl(opts: {
  unmaskedRenderer?: string;
  unmaskedVendor?: string;
  renderer?: string;
  vendor?: string;
  onLose?: () => void;
}): InspectableWebGlContext {
  const UNMASKED_RENDERER = 0x9246;
  const UNMASKED_VENDOR = 0x9245;
  const RENDERER = 0x1f01;
  const VENDOR = 0x1f00;
  return {
    RENDERER,
    VENDOR,
    getExtension(name: string) {
      if (name === 'WEBGL_debug_renderer_info' && (opts.unmaskedRenderer || opts.unmaskedVendor)) {
        return { UNMASKED_RENDERER_WEBGL: UNMASKED_RENDERER, UNMASKED_VENDOR_WEBGL: UNMASKED_VENDOR };
      }
      if (name === 'WEBGL_lose_context') {
        return { loseContext: () => opts.onLose?.() };
      }
      return null;
    },
    getParameter(pname: number) {
      if (pname === UNMASKED_RENDERER) return opts.unmaskedRenderer ?? null;
      if (pname === UNMASKED_VENDOR) return opts.unmaskedVendor ?? null;
      if (pname === RENDERER) return opts.renderer ?? null;
      if (pname === VENDOR) return opts.vendor ?? null;
      return null;
    },
  };
}

describe('graphicsGuard: WebGL software renderer detection', () => {
  it('classifies known CPU / software renderer strings accurately', () => {
    expect(isSoftwareRendererName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')).toBe(true);
    expect(isSoftwareRendererName('Google SwiftShader')).toBe(true);
    expect(isSoftwareRendererName('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
    expect(isSoftwareRendererName('ANGLE (Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0)')).toBe(true);
    expect(isSoftwareRendererName('ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Direct3D11 vs_5_0 ps_5_0)')).toBe(false);
    expect(isSoftwareRendererName('Apple M2')).toBe(false);
    expect(isSoftwareRendererName('ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11)')).toBe(false);
  });

  it('detects majorPerformanceCaveat when strict context fails but fallback succeeds', () => {
    let lost = 0;
    const makeCanvas = (): ProbeCanvas => ({
      getContext(_id, opts) {
        if (opts?.failIfMajorPerformanceCaveat) return null;
        return mockGl({
          unmaskedRenderer: 'ANGLE (Google, SwiftShader)',
          unmaskedVendor: 'Google Inc.',
          onLose: () => lost++,
        });
      },
    });
    const diag = probeWebGlEnvironment(makeCanvas);
    expect(diag.isSoftware).toBe(true);
    expect(diag.majorPerformanceCaveat).toBe(true);
    expect(diag.renderer).toContain('SwiftShader');
    expect(lost).toBe(1);
  });

  it('recognizes hardware-accelerated GPUs without flagging them', () => {
    let lost = 0;
    const makeCanvas = (): ProbeCanvas => ({
      getContext() {
        return mockGl({
          unmaskedRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)',
          unmaskedVendor: 'Google Inc. (NVIDIA)',
          onLose: () => lost++,
        });
      },
    });
    const diag = probeWebGlEnvironment(makeCanvas);
    expect(diag.isSoftware).toBe(false);
    expect(diag.majorPerformanceCaveat).toBe(false);
    expect(diag.renderer).toContain('RTX 3060');
    expect(lost).toBe(1);
  });

  it('does not falsely flag environments where WebGL is completely unavailable (e.g. headless DOM tests)', () => {
    const diag = probeWebGlEnvironment(() => ({ getContext: () => null }));
    expect(diag.isSoftware).toBe(false);
    expect(diag.majorPerformanceCaveat).toBe(false);
  });

  it('falls back to standard RENDERER parameter and merges active context info', () => {
    const info = inspectWebGlContext(mockGl({ renderer: 'WebKit WebGL', vendor: 'WebKit' }));
    expect(info).toEqual({ renderer: 'WebKit WebGL', vendor: 'WebKit', isSoftware: false });

    const merged = mergeWebGlDiagnostics(
      { isSoftware: false, majorPerformanceCaveat: false, renderer: '', vendor: '' },
      mockGl({ unmaskedRenderer: 'llvmpipe' }),
    );
    expect(merged.isSoftware).toBe(true);
    expect(merged.renderer).toBe('llvmpipe');
  });

  it('persists dismissal flag safely in storage', () => {
    const store = new Map<string, string>();
    const s = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(isPerfWarningDismissed(s)).toBe(false);
    savePerfWarningDismissed(s);
    expect(store.get(PERF_WARN_DISMISSED_KEY)).toBe('1');
    expect(isPerfWarningDismissed(s)).toBe(true);
    expect(isPerfWarningDismissed(null)).toBe(false);
  });
});

describe('graphicsGuard: LowFpsWatch', () => {
  it('ignores warmup spikes and transient hitches, and fires once on sustained low FPS', () => {
    const w = new LowFpsWatch({ warmupSec: 2, sustainedSec: 2, badFrameMs: 42, recoverFrameMs: 35 });

    // During warmup, even very slow frames do not trigger
    for (let i = 0; i < 40; i++) {
      expect(w.step({ dtSec: 0.05, frameIntervalMs: 80, active: true })).toBeNull();
    }

    // Transient spike followed by recovery resets the streak
    for (let i = 0; i < 20; i++) expect(w.step({ dtSec: 0.05, frameIntervalMs: 70, active: true })).toBeNull();
    for (let i = 0; i < 30; i++) expect(w.step({ dtSec: 0.05, frameIntervalMs: 16.7, active: true })).toBeNull();

    // Inactive frames (e.g. 30fps power-save or hidden tab) are ignored completely
    for (let i = 0; i < 100; i++) expect(w.step({ dtSec: 0.05, frameIntervalMs: 100, active: false })).toBeNull();

    // Sustained ~15fps (~66ms) eventually fires exactly once
    let hit: { avgFps: number } | null = null;
    for (let i = 0; i < 120; i++) {
      const r = w.step({ dtSec: 0.05, frameIntervalMs: 66, active: true });
      if (r) {
        hit = r;
        break;
      }
    }
    expect(hit).not.toBeNull();
    expect(hit!.avgFps).toBeLessThanOrEqual(24);
    expect(w.hasTriggered).toBe(true);
    // Never fires a second time
    expect(w.step({ dtSec: 0.05, frameIntervalMs: 100, active: true })).toBeNull();
  });

  it('never fires after dismiss()', () => {
    const w = new LowFpsWatch({ warmupSec: 0, sustainedSec: 0.1 });
    w.dismiss();
    for (let i = 0; i < 30; i++) {
      expect(w.step({ dtSec: 0.05, frameIntervalMs: 100, active: true })).toBeNull();
    }
  });
});

describe('PerfWarningBanner DOM', () => {
  it('shows software WebGL guidance and wires apply-low / dismiss-forever buttons', () => {
    document.body.innerHTML = '';
    const onApplyLowQuality = vi.fn();
    const onDismissForever = vi.fn();
    const banner = new PerfWarningBanner({ onApplyLowQuality, onDismissForever });

    banner.showSoftwareWebGl(
      { isSoftware: true, majorPerformanceCaveat: true, renderer: 'Google SwiftShader', vendor: 'Google' },
      'high',
    );
    expect(banner.visible).toBe(true);
    const el = document.getElementById('perf-warning-banner')!;
    expect(el.textContent).toContain('chrome://settings/system');
    expect(el.textContent).toContain('Google SwiftShader');

    (el.querySelector('[data-action="apply-low"]') as HTMLButtonElement).click();
    expect(onApplyLowQuality).toHaveBeenCalledTimes(1);
    expect(banner.visible).toBe(false);

    // Re-open with quality already 'low' -> shows status tag instead of apply button
    banner.showSoftwareWebGl(
      { isSoftware: true, majorPerformanceCaveat: true, renderer: 'Google SwiftShader', vendor: 'Google' },
      'low',
    );
    expect(el.querySelector('[data-action="apply-low"]')).toBeNull();
    expect(el.textContent).toContain("그래픽 '낮음' 적용 중");

    (el.querySelector('[data-action="dismiss-forever"]') as HTMLButtonElement).click();
    expect(onDismissForever).toHaveBeenCalledTimes(1);
    expect(banner.visible).toBe(false);
  });

  it('shows low-FPS banner only when quality is above low', () => {
    document.body.innerHTML = '';
    const onApplyLowQuality = vi.fn();
    const banner = new PerfWarningBanner({ onApplyLowQuality, onDismissForever: vi.fn() });

    banner.showLowFps(16, 'low');
    expect(banner.visible).toBe(false);

    banner.showLowFps(16, 'high');
    expect(banner.visible).toBe(true);
    const el = document.getElementById('perf-warning-banner')!;
    expect(el.textContent).toContain('평균 16 FPS');
    (el.querySelector('[data-action="close"]') as HTMLButtonElement).click();
    expect(banner.visible).toBe(false);
  });
});
