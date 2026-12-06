import { describe, expect, it } from 'vitest';
import { createMapViewState, panMapByScreenDelta, stepMapCamera } from './mapView';
import { hitRecenter3D, recenter3DRect } from './screen3D';
import type { PlayerState } from '../../player/PlayerController';

describe('3D phone map pan & recenter', () => {
  it('pans north-up map directly by screen delta divided by scale', () => {
    const view = createMapViewState();
    view.camX = 0;
    view.camZ = 0;
    view.zoomLevel = 1.0;

    const { worldDx, worldDz } = panMapByScreenDelta(view, 50, -30, 360, 680, false, 0);
    expect(worldDx).toBeGreaterThan(0);
    expect(worldDz).toBeLessThan(0);
    expect(view.camX).toBeCloseTo(worldDx);
    expect(view.camZ).toBeCloseTo(worldDz);
    expect(view.panVelX).toBeCloseTo(worldDx * 0.72);
    expect(view.panVelZ).toBeCloseTo(worldDz * 0.72);
  });

  it('rotates screen drag into world space for heading-up mounted handlebar navigation', () => {
    // Facing West (+X, heading = +90 deg):
    // Pulling the map DOWN (+dyPx) should move camera AHEAD (+X); pulling RIGHT (+dxPx) moves LEFT (-Z).
    const view = createMapViewState();
    view.camX = 0;
    view.camZ = 0;
    view.navZoomLevel = 1.85;

    const pullDown = panMapByScreenDelta(view, 0, 40, 360, 680, true, Math.PI / 2);
    expect(pullDown.worldDx).toBeGreaterThan(10);
    expect(Math.abs(pullDown.worldDz)).toBeLessThan(1e-6);

    view.camX = 0;
    view.camZ = 0;
    const pullRight = panMapByScreenDelta(view, 40, 0, 360, 680, true, Math.PI / 2);
    expect(Math.abs(pullRight.worldDx)).toBeLessThan(1e-6);
    expect(pullRight.worldDz).toBeLessThan(-10);
  });

  it('keeps panned camera position & flick inertia in 3D unzoomed mode while followPlayer is false', () => {
    const view = createMapViewState();
    view.camX = 120;
    view.camZ = -80;
    view.followPlayer = false;
    view.isMapDragging = false;
    view.panVelX = 10;
    view.panVelZ = -5;

    const player = { x: 0, z: 0 } as PlayerState;
    // Unzoomed 3D handlebar phone must NOT snap back to player when followPlayer is false
    stepMapCamera(view, player, false);
    expect(view.camX).toBeCloseTo(130);
    expect(view.camZ).toBeCloseTo(-85);
    expect(view.panVelX).toBeCloseTo(8.6);

    // Re-enabling followPlayer smoothly pulls camera back toward player
    view.followPlayer = true;
    stepMapCamera(view, player, false);
    expect(view.camX).toBeLessThan(130);
    expect(view.camZ).toBeGreaterThan(-85);
  });

  it('hit-tests the 3D floating recenter button accurately', () => {
    const w = 360;
    const h = 680;
    const r = recenter3DRect(w, h);
    expect(hitRecenter3D((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, w, h)).toBe(true);
    expect(hitRecenter3D(20, 200, w, h)).toBe(false);
    expect(hitRecenter3D(w - 40, h - 10, w, h)).toBe(false); // dock area
  });
});
