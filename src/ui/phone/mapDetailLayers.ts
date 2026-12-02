/**
 * Phone map details matching the 3D city: one-way arrows on the roads (zoomed in), neighbourhood names (동, zoomed
 * out), 🅿️ parking lots, pickup shop names (zoomed in) and the destination area of a cross-district long haul.
 */
import { ACTIVE_MAP_DATA, DISTRICT_SHORT_LABELS, IS_UNIFIED_MAP, districtIdAt } from '../../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../../data/suwonUnified';
import { edgeIndicesInBox } from '../../world/edgeGrid';
import type { MapFrame } from './mapFrame';

/** Zoom thresholds (effective zoom: 1 = the default view) */
export const ONE_WAY_ARROW_ZOOM = 1.3;
export const SHOP_LABEL_ZOOM = 1.6;
export const LOT_ZOOM = 1.1;
/** 동 names show at this zoom and below (구 names below PLACE_SUBURB_ZOOM) */
export const PLACE_LABEL_MAX_ZOOM = 1.25;
export const PLACE_SUBURB_ZOOM = 0.7;
/** Screen pixels between shop labels (skipped when crowded) */
const SHOP_LABEL_GAP_PX = 26;
const MAX_SHOP_LABELS = 40;

const nearEdges: number[] = [];

/** Upright text at (x, y) on the (possibly heading-up rotated) map */
function upright(f: MapFrame, x: number, y: number, draw: () => void): void {
  const { ctx } = f;
  ctx.save();
  ctx.translate(x, y);
  if (f.rotateHeadingUp) ctx.rotate(-f.player.heading);
  draw();
  ctx.restore();
}

/** Chevrons along one-way streets pointing the legal way (a -> b), zoomed in */
export function drawOneWayArrows(f: MapFrame): void {
  if (f.effectiveZoom < ONE_WAY_ARROW_ZOOM) return;
  const { ctx, toX, toY, viewCamX, viewCamZ, viewR, scale, isNight } = f;
  const { nodes, edges } = ACTIVE_MAP_DATA;
  // dark on the light road fill by day, light on the dark one at night
  ctx.strokeStyle = isNight ? 'rgba(226, 232, 240, 0.85)' : 'rgba(71, 85, 105, 0.9)';
  ctx.lineWidth = 1.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const i of edgeIndicesInBox(viewCamX - viewR, viewCamX + viewR, viewCamZ - viewR, viewCamZ + viewR, nearEdges)) {
    const e = edges[i];
    if (!e.oneway) continue;
    const a = nodes[e.a];
    const b = nodes[e.b];
    const lenPx = Math.hypot(b.x - a.x, b.z - a.z) * scale;
    if (lenPx < 30) continue;
    const mx = toX((a.x + b.x) / 2);
    const my = toY((a.z + b.z) / 2);
    // screen direction of a -> b
    const dx = toX(b.x) - toX(a.x);
    const dy = toY(b.z) - toY(a.z);
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l;
    const uy = dy / l;
    const s = 4;
    ctx.moveTo(mx - ux * s - uy * s, my - uy * s + ux * s);
    ctx.lineTo(mx + ux * s, my + uy * s);
    ctx.lineTo(mx - ux * s + uy * s, my - uy * s - ux * s);
  }
  ctx.stroke();
}

/** 🅿️ markers on the parking lots of the streamed chunks */
export function drawParkingLots(f: MapFrame): void {
  const lots = f.mapInfo.areaLots;
  if (!lots || f.effectiveZoom < LOT_ZOOM) return;
  const { ctx, toX, toY, inView } = f;
  for (const l of lots) {
    if (!inView(l.x, l.x, l.z, l.z)) continue;
    upright(f, toX(l.x), toY(l.z), () => {
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.roundRect(-6, -6, 12, 12, 3);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', 0, 0.5);
    });
  }
}

/** Neighbourhood names (동, and 구 further out) on the overview map */
export function drawPlaceNames(f: MapFrame): void {
  const places = IS_UNIFIED_MAP ? (SUWON_OPEN_WORLD.places ?? []) : [];
  if (places.length === 0 || f.effectiveZoom > PLACE_LABEL_MAX_ZOOM) return;
  const { ctx, toX, toY, inView, isNight } = f;
  const suburbs = f.effectiveZoom < PLACE_SUBURB_ZOOM;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of places) {
    if ((p.k === 's') !== suburbs || !inView(p.x, p.x, p.z, p.z)) continue;
    upright(f, toX(p.x), toY(p.z), () => {
      ctx.font = suburbs ? '900 12px sans-serif' : '800 10px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)';
      ctx.strokeText(p.n, 0, 0);
      ctx.fillStyle = isNight ? '#cbd5e1' : '#475569';
      ctx.fillText(p.n, 0, 0);
    });
  }
}

/** Pickup shop names (emoji + name) when zoomed in, skipping ones that would overlap */
export function drawShopNames(f: MapFrame): void {
  if (f.effectiveZoom < SHOP_LABEL_ZOOM) return;
  const { ctx, toX, toY, inView, isNight } = f;
  const placed: Array<[number, number]> = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 8.5px sans-serif';
  for (const s of ACTIVE_MAP_DATA.shops) {
    if (placed.length >= MAX_SHOP_LABELS) break;
    if (!inView(s.x, s.x, s.z, s.z)) continue;
    const x = toX(s.x);
    const y = toY(s.z);
    if (placed.some(([px, py]) => Math.abs(px - x) < SHOP_LABEL_GAP_PX * 2 && Math.abs(py - y) < SHOP_LABEL_GAP_PX / 2)) continue;
    placed.push([x, y]);
    const text = `${s.emoji} ${s.name.length > 10 ? `${s.name.slice(0, 10)}…` : s.name}`;
    upright(f, x, y, () => {
      const tw = ctx.measureText(text).width + 6;
      ctx.fillStyle = isNight ? 'rgba(30, 41, 59, 0.85)' : 'rgba(255, 247, 237, 0.92)';
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -12, tw, 11, 3);
      ctx.fill();
      ctx.fillStyle = isNight ? '#fdba74' : '#9a3412';
      ctx.fillText(text, 0, -6.3);
    });
  }
}

/** Destination area of a cross-district long haul: a dashed ring and "🚚 영통 방면" at the customer */
export function drawLongHaulTarget(f: MapFrame): void {
  const m = f.navPlan.focusMission;
  if (!m || m.order.special !== 'longhaul') return;
  const c = m.order.customer;
  const { ctx, toX, toY, scale } = f;
  // about 160m around the customer, kept readable at any zoom
  const r = Math.min(70, Math.max(14, 160 * scale));
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = 'rgba(234, 88, 12, 0.9)';
  ctx.fillStyle = 'rgba(251, 146, 60, 0.12)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(toX(c.x), toY(c.z), r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  const label = `🚚 ${DISTRICT_SHORT_LABELS[districtIdAt(c.x, c.z)]} 방면`;
  upright(f, toX(c.x), toY(c.z) - r - 9, () => {
    ctx.font = '900 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = 'rgba(234, 88, 12, 0.95)';
    ctx.beginPath();
    ctx.roundRect(-tw / 2, -8, tw, 16, 5);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 0, 0.5);
  });
}
