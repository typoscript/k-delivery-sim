import { describe, expect, it } from 'vitest';
import { AdaptiveResolution } from './AdaptiveResolution';

const DT = 1 / 60;

/** Simulated GPU: cost scales with pixel count (ratio^2) */
function simulate(ctrl: AdaptiveResolution, costAtRatio1: number, seconds: number): void {
  for (let t = 0; t < seconds; t += DT) {
    // The controller is fed GPU time only: CPU cost does not change with resolution
    ctrl.update(costAtRatio1 * ctrl.current * ctrl.current, DT);
  }
}

describe('AdaptiveResolution', () => {
  it('stays at max resolution when there is plenty of headroom', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    simulate(c, 1.5, 20); // 6ms at 2x
    expect(c.current).toBe(2);
    expect(c.adjustments).toBe(0);
  });

  it('lowers resolution until the frame cost fits the budget', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    simulate(c, 5, 30); // 20ms at 2x -> must drop toward ~1.5x
    expect(c.current).toBeLessThan(2);
    expect(5 * c.current * c.current).toBeLessThanOrEqual(13.5 + 1);
    expect(c.current).toBeGreaterThanOrEqual(1);
  });

  it('never goes below the minimum even when hopelessly overloaded', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    simulate(c, 40, 20);
    expect(c.current).toBe(1);
  });

  it('raises resolution again after the load goes away', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    simulate(c, 6, 20); // heavy scene
    const low = c.current;
    expect(low).toBeLessThan(2);
    simulate(c, 1, 40); // light scene
    expect(c.current).toBe(2);
  });

  it('settles instead of oscillating around the budget', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    simulate(c, 4.2, 10); // converge first
    const before = c.adjustments;
    simulate(c, 4.2, 120); // 2 more minutes at the same load
    // backoff doubles the wait after a failed increase -> only a handful of changes
    expect(c.adjustments - before).toBeLessThanOrEqual(6);
    expect(4.2 * c.current * c.current).toBeLessThan(13.5 + 2);
  });

  it('clamps into a new range when the quality setting changes', () => {
    const c = new AdaptiveResolution({ min: 1, max: 2 });
    c.setRange(0.75, 1.35);
    expect(c.current).toBe(1.35);
    c.setRange(0.7, 1);
    expect(c.current).toBe(1);
  });
});

describe('GraphicsRuntime quality switching & resolution cap', () => {
  it('caps internal render height identically across FHD, QHD, 4K, Windows scaling and Retina', async () => {
    const { qualityProfile } = await import('./GraphicsRuntime');
    // FHD 1920x1080 @ 100% (dpr 1)
    const fhdHigh = qualityProfile('high', 1, 1080);
    expect(Math.round(1080 * fhdHigh.maxPixelRatio)).toBe(1080);
    expect(Math.round(1080 * fhdHigh.minPixelRatio)).toBe(720);

    // QHD 2560x1440 @ 100% (dpr 1): capped to 1080p and still allows adaptive downscale to 720p
    const qhdHigh = qualityProfile('high', 1, 1440);
    expect(qhdHigh.maxPixelRatio).toBe(0.75);
    expect(qhdHigh.minPixelRatio).toBe(0.5);
    expect(Math.round(1440 * qhdHigh.maxPixelRatio)).toBe(1080);
    expect(Math.round(1440 * qhdHigh.minPixelRatio)).toBe(720);

    // QHD @ 125% Windows scaling (innerHeight = 1152, dpr = 1.25)
    const qhd125 = qualityProfile('high', 1.25, 1152);
    expect(Math.round(1152 * qhd125.maxPixelRatio)).toBe(1080);

    // 4K 3840x2160 @ 100% (dpr 1) and @ 150% (innerHeight = 1440, dpr = 1.5)
    const uhd100 = qualityProfile('high', 1, 2160);
    expect(uhd100.maxPixelRatio).toBe(0.5);
    expect(Math.round(2160 * uhd100.maxPixelRatio)).toBe(1080);
    expect(Math.round(2160 * uhd100.minPixelRatio)).toBe(720);

    const uhd150 = qualityProfile('high', 1.5, 1440);
    expect(uhd150.maxPixelRatio).toBe(0.75);
    expect(Math.round(1440 * uhd150.maxPixelRatio)).toBe(1080);

    // Retina 1440x900 @ dpr 2 -> 1080p max, 720p min
    const retinaHigh = qualityProfile('high', 2, 900);
    expect(retinaHigh.maxPixelRatio).toBe(1.2);
    expect(retinaHigh.minPixelRatio).toBe(0.8);

    // Medium (900p / 600p) and low (720p / 540p) on QHD
    const qhdMed = qualityProfile('medium', 1, 1440);
    expect(Math.round(1440 * qhdMed.maxPixelRatio)).toBe(900);
    expect(Math.round(1440 * qhdMed.minPixelRatio)).toBe(600);

    const qhdLow = qualityProfile('low', 1, 1440);
    expect(Math.round(1440 * qhdLow.maxPixelRatio)).toBe(720);
    expect(Math.round(1440 * qhdLow.minPixelRatio)).toBe(540);

    // Small 720p window @ dpr 1 never supersamples above native 1x
    const small = qualityProfile('high', 1, 720);
    expect(small.maxPixelRatio).toBe(1);
    expect(small.minPixelRatio).toBe(1);
  });

  it('starts each newly selected quality level at its full capped resolution and adapts on resize', async () => {
    const { GraphicsRuntime } = await import('./GraphicsRuntime');
    let pr = 1;
    const renderer = {
      shadowMap: { enabled: true, autoUpdate: true, needsUpdate: false },
      setPixelRatio: (v: number) => (pr = v),
      getPixelRatio: () => pr,
    };
    const sun = { castShadow: true, shadow: { mapSize: { x: 2048, set: () => {} }, map: null } };
    (globalThis as unknown as { window: unknown }).window = { devicePixelRatio: 1, innerHeight: 1440 };
    const g = new GraphicsRuntime(renderer as never, sun as never);
    g.apply({ graphicsQuality: 'high', autoResolution: true });
    expect(pr).toBe(0.75); // 1080p on QHD
    g.apply({ graphicsQuality: 'low', autoResolution: true });
    expect(pr).toBe(0.5); // 720p on QHD
    expect(sun.castShadow).toBe(false);
    g.apply({ graphicsQuality: 'high', autoResolution: true });
    expect(pr).toBe(0.75);
    expect(sun.castShadow).toBe(true);

    // Moving/resizing window to 4K keeps 1080p internal height (pr = 0.5)
    g.onResize(2160, 1);
    expect(pr).toBe(0.5);
    // And moving to FHD restores pr = 1.0 (1080p)
    g.onResize(1080, 1);
    expect(pr).toBe(1);

    // shadow map refreshed every 2nd frame on high
    let refreshes = 0;
    for (let i = 0; i < 10; i++) {
      renderer.shadowMap.needsUpdate = false;
      g.frame(1 / 60, 3, 16.7);
      if (renderer.shadowMap.needsUpdate) refreshes++;
    }
    expect(refreshes).toBe(5);
    delete (globalThis as unknown as { window?: unknown }).window;
  });
});
