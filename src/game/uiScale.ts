/**
 * Viewport-aware UI scaling so HUD panels, modals and the zoomed smartphone keep the same visual
 * proportion on QHD (2560x1440) and 4K (3840x2160) displays as on 1080p, while composing cleanly
 * with the accessibility "글씨 크게" toggle.
 */

export type UiScaleMode = 'auto' | '100' | '115' | '130';

/** Reference desktop viewport where UI scale = 1.0 */
export const UI_REF_WIDTH = 1920;
export const UI_REF_HEIGHT = 1080;
/** Extra factor applied when accessibility "글씨 크게" is enabled */
export const LARGE_TEXT_FACTOR = 1.18;

const MANUAL_SCALE: Record<Exclude<UiScaleMode, 'auto'>, number> = {
  '100': 1.0,
  '115': 1.15,
  '130': 1.3,
};

export function parseUiScaleMode(raw: unknown): UiScaleMode {
  return raw === 'auto' || raw === '100' || raw === '115' || raw === '130' ? raw : 'auto';
}

/**
 * Computes the effective CSS zoom factor for the current viewport and settings:
 *  - 'auto': 1.0 on FHD/laptops, scales proportionally up to 2.0 on QHD (1.33x) / 4K (2.0x)
 *  - '100' / '115' / '130': fixed user multiplier
 *  - Composes multiplicatively with `largeText` (1.18x), clamped to [1.0, 2.2]
 */
export function computeUiScale(
  mode: UiScaleMode,
  viewportWidth: number,
  viewportHeight: number,
  largeText = false,
): number {
  const w = Math.max(1, viewportWidth || UI_REF_WIDTH);
  const h = Math.max(1, viewportHeight || UI_REF_HEIGHT);
  let base: number;
  if (mode === 'auto') {
    const fit = Math.min(w / UI_REF_WIDTH, h / UI_REF_HEIGHT);
    base = Math.max(1.0, Math.min(2.0, fit));
  } else {
    base = MANUAL_SCALE[mode];
  }
  const combined = base * (largeText ? LARGE_TEXT_FACTOR : 1.0);
  return Math.round(Math.max(1.0, Math.min(2.2, combined)) * 100) / 100;
}

/** Writes `--ui-scale` and toggles `.ui-scaled` on the document */
export function applyUiScale(scale: number): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--ui-scale', String(scale));
  document.body.classList.toggle('ui-scaled', Math.abs(scale - 1) > 0.005);
}
