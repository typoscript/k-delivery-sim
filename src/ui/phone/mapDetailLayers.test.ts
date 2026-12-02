import { describe, expect, it } from 'vitest';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../../data/suwonUnified';
import {
  ONE_WAY_ARROW_ZOOM,
  PLACE_LABEL_MAX_ZOOM,
  SHOP_LABEL_ZOOM,
  drawLongHaulTarget,
  drawOneWayArrows,
  drawParkingLots,
  drawPlaceNames,
  drawShopNames,
} from './mapDetailLayers';
import type { MapFrame } from './mapFrame';

/** A canvas context that records the calls and the text drawn */
function recorder() {
  const calls: string[] = [];
  const texts: string[] = [];
  const ctx = new Proxy({ measureText: (t: string) => ({ width: t.length * 6 }) } as Record<string, unknown>, {
    get(target, k: string) {
      if (k in target) return target[k];
      return (...args: unknown[]) => {
        calls.push(k);
        if (k === 'fillText') texts.push(String(args[0]));
      };
    },
    set(target, k: string, v) {
      target[k] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, texts };
}

function frameAt(x: number, z: number, zoom: number, extra: Partial<MapFrame> = {}) {
  const r = recorder();
  const scale = (400 / 285) * zoom;
  const viewR = Math.hypot(400, 700) / scale;
  const f = {
    ctx: r.ctx,
    effectiveZoom: zoom,
    scale,
    viewCamX: x,
    viewCamZ: z,
    viewR,
    toX: (wx: number) => -(wx - x) * scale,
    toY: (wz: number) => -(wz - z) * scale,
    inView: (a: number, b: number, c: number, d: number) => b >= x - viewR && a <= x + viewR && d >= z - viewR && c <= z + viewR,
    rotateHeadingUp: false,
    player: { heading: 0 },
    isNight: false,
    mapInfo: { areaLots: [{ x, z }] },
    navPlan: { focusMission: null },
    ...extra,
  } as unknown as MapFrame;
  return { f, ...r };
}

describe('phone map details', () => {
  const oneWay = ACTIVE_MAP_DATA.edges.find((e) => e.oneway && e.dist > 60)!;
  const a = ACTIVE_MAP_DATA.nodes[oneWay.a];

  it('one-way arrows only zoomed in', () => {
    const far = frameAt(a.x, a.z, ONE_WAY_ARROW_ZOOM - 0.1);
    drawOneWayArrows(far.f);
    expect(far.calls).not.toContain('lineTo');
    const near = frameAt(a.x, a.z, ONE_WAY_ARROW_ZOOM + 0.5);
    drawOneWayArrows(near.f);
    expect(near.calls.filter((c) => c === 'lineTo').length).toBeGreaterThan(0);
  });

  it('동 names on the overview, shop names and 🅿️ zoomed in', () => {
    const p = SUWON_OPEN_WORLD.places!.find((q) => q.k === 'q')!;
    const over = frameAt(p.x, p.z, PLACE_LABEL_MAX_ZOOM - 0.2);
    drawPlaceNames(over.f);
    expect(over.texts).toContain(p.n);
    const close = frameAt(p.x, p.z, PLACE_LABEL_MAX_ZOOM + 0.5);
    drawPlaceNames(close.f);
    expect(close.texts).toHaveLength(0);
    const shop = ACTIVE_MAP_DATA.shops[0];
    const shops = frameAt(shop.x, shop.z, SHOP_LABEL_ZOOM + 0.2);
    drawShopNames(shops.f);
    expect(shops.texts.some((t) => t.includes(shop.emoji))).toBe(true);
    drawParkingLots(shops.f);
    expect(shops.texts).toContain('P');
  });

  it('a long haul marks its destination area', () => {
    const w = SUWON_OPEN_WORLD.workDistricts!.find((d) => d.id === 'yeongtong')!;
    const customer = { x: w.station.x, z: w.station.z };
    const lh = frameAt(customer.x, customer.z, 1, { navPlan: { focusMission: { order: { special: 'longhaul', customer } } } } as never);
    drawLongHaulTarget(lh.f);
    expect(lh.texts).toContain('🚚 영통 방면');
    const plain = frameAt(customer.x, customer.z, 1, { navPlan: { focusMission: { order: { customer } } } } as never);
    drawLongHaulTarget(plain.f);
    expect(plain.texts).toHaveLength(0);
  });
});
