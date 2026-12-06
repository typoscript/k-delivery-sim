import { describe, expect, it } from 'vitest';
import { computeUiScale, parseUiScaleMode } from './uiScale';

describe('UI scaling (uiScale)', () => {
  it('keeps 1.0x on FHD and smaller laptop screens in auto mode', () => {
    expect(computeUiScale('auto', 1920, 1080)).toBe(1);
    expect(computeUiScale('auto', 1440, 900)).toBe(1);
    expect(computeUiScale('auto', 1366, 768)).toBe(1);
  });

  it('scales proportionally on QHD, 4K, Windows display scaling and ultrawide', () => {
    expect(computeUiScale('auto', 2560, 1440)).toBe(1.33);
    expect(computeUiScale('auto', 2048, 1152)).toBe(1.07); // QHD @ 125%
    expect(computeUiScale('auto', 3840, 2160)).toBe(2);
    expect(computeUiScale('auto', 3440, 1440)).toBe(1.33); // ultrawide fits height
    expect(computeUiScale('auto', 5120, 2880)).toBe(2); // capped at 2.0x base
  });

  it('respects manual presets and composes with accessibility largeText', () => {
    expect(computeUiScale('100', 3840, 2160)).toBe(1);
    expect(computeUiScale('115', 1920, 1080)).toBe(1.15);
    expect(computeUiScale('130', 1920, 1080)).toBe(1.3);
    expect(computeUiScale('auto', 1920, 1080, true)).toBe(1.18);
    expect(computeUiScale('auto', 2560, 1440, true)).toBe(1.57);
    expect(computeUiScale('auto', 3840, 2160, true)).toBe(2.2); // clamped ceiling
  });

  it('parses unknown / missing saved values safely to auto', () => {
    expect(parseUiScaleMode(undefined)).toBe('auto');
    expect(parseUiScaleMode('999')).toBe('auto');
    expect(parseUiScaleMode('115')).toBe('115');
  });
});
