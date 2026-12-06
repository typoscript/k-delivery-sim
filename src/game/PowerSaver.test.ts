import { describe, expect, it } from 'vitest';
import { ACTIVE_FPS, FramePacer, IDLE_SECONDS, POWER_SAVE_FPS, PowerSaveInputs, targetFps } from './PowerSaver';

const base: PowerSaveInputs = {
  enabled: true,
  photoMode: false,
  menuOpen: false,
  phoneZoomed: false,
  moving: false,
  secondsSinceInput: 0,
};

describe('power saving frame rate', () => {
  it('runs at 60fps while the player is active', () => {
    expect(targetFps(base)).toBe(ACTIVE_FPS);
    expect(targetFps({ ...base, moving: true, secondsSinceInput: 100 })).toBe(ACTIVE_FPS);
  });

  it('drops to 30fps after a few idle seconds without movement', () => {
    expect(targetFps({ ...base, secondsSinceInput: IDLE_SECONDS - 0.1 })).toBe(ACTIVE_FPS);
    expect(targetFps({ ...base, secondsSinceInput: IDLE_SECONDS })).toBe(POWER_SAVE_FPS);
  });

  it('drops to 30fps in menus even right after input', () => {
    expect(targetFps({ ...base, menuOpen: true })).toBe(POWER_SAVE_FPS);
  });

  it('drops to 30fps with the phone zoomed while standing, but not while riding', () => {
    expect(targetFps({ ...base, phoneZoomed: true })).toBe(POWER_SAVE_FPS);
    expect(targetFps({ ...base, phoneZoomed: true, moving: true })).toBe(ACTIVE_FPS);
  });

  it('keeps 60fps in photo mode and when the setting is off', () => {
    expect(targetFps({ ...base, photoMode: true, menuOpen: true, secondsSinceInput: 99 })).toBe(ACTIVE_FPS);
    expect(targetFps({ ...base, enabled: false, menuOpen: true, secondsSinceInput: 99 })).toBe(ACTIVE_FPS);
  });
});

function measureFps(displayHz: number, capFps: number, seconds = 2): number {
  const pacer = new FramePacer();
  const totalTicks = Math.round(displayHz * seconds);
  let rendered = 0;
  for (let i = 0; i < totalTicks; i++) {
    const now = (i * 1000) / displayHz;
    if (pacer.shouldRender(now, capFps)) rendered++;
  }
  return rendered / seconds;
}

describe('FramePacer across display refresh rates', () => {
  it.each([60, 59.94, 60.2, 75, 100, 120, 144, 165, 240])(
    'maintains ~60fps on a %sHz display (no 48fps/37.5fps drop)',
    (hz) => {
      const fps = measureFps(hz, ACTIVE_FPS);
      expect(fps).toBeGreaterThanOrEqual(59);
      expect(fps).toBeLessThanOrEqual(61);
    },
  );

  it.each([60, 75, 120, 144, 165, 240])('maintains ~30fps power-save pace on a %sHz display', (hz) => {
    const fps = measureFps(hz, POWER_SAVE_FPS);
    expect(fps).toBeGreaterThanOrEqual(29.5);
    expect(fps).toBeLessThanOrEqual(30.5);
  });

  it('wakes up immediately when switching from 30fps back to 60fps', () => {
    const pacer = new FramePacer();
    expect(pacer.shouldRender(0, 30)).toBe(true);
    // 17ms later, user input restores 60fps -> renders right away without waiting for 33.3ms
    expect(pacer.shouldRender(17, 60)).toBe(true);
  });

  it('does not burst frames after a background tab pause', () => {
    const pacer = new FramePacer();
    expect(pacer.shouldRender(0, 60)).toBe(true);
    // Tab hidden for 5 seconds
    expect(pacer.shouldRender(5000, 60)).toBe(true);
    // Next 144Hz tick 6.94ms later must be skipped, not burst
    expect(pacer.shouldRender(5006.94, 60)).toBe(false);
  });
});
