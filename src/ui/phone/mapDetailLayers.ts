/**
 * Phone map details matching the 3D city: one-way arrows on the roads (zoomed in), neighbourhood names (동, zoomed
 * out), rail & subway station badges, 🅿️ parking lots, pickup shop names (zoomed in) and the destination area of a
 * cross-district long haul.
 */
import { ACTIVE_MAP_DATA, DISTRICT_SHORT_LABELS, IS_UNIFIED_MAP, districtIdAt } from '../../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../../data/suwonUnified';
import type { StationLineId } from '../../world/openworld/OpenWorldTypes';
import { edgeIndicesInBox } from '../../world/edgeGrid';
import type { MapFrame } from './mapFrame';

/** Zoom thresholds (effective zoom: 1 = the default view) */
export const ONE_WAY_ARROW_ZOOM = 1.3;
export const SHOP_LABEL_ZOOM = 1.6;
export const LOT_ZOOM = 1.1;
/** 동 names show at this zoom and below */
export const PLACE_LABEL_MAX_ZOOM = 1.25;
export const PLACE_SUBURB_ZOOM = 0.7;
/** Screen pixels between shop labels (skipped when crowded) */
const SHOP_LABEL_GAP_PX = 26;
const MAX_SHOP_LABELS = 40;

/** Korean subway line badge colours (1호선 · 수인분당선 · 신분당선) */
export const STATION_LINE_STYLE: Record<StationLineId, { bg: string; fg: string; tag: string }> = {
  '1': { bg: '#0052a4', fg: '#ffffff', tag: '1' },
  수인분당: { bg: '#f5a200', fg: '#0f172a', tag: '수' },
  신분당: { bg: '#d4003b', fg: '#ffffff', tag: '신' },
};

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

/** Neighbourhood names (동 / 신도시) on the overview map, spaced so labels stay readable even at full-city zoom */
export function drawPlaceNames(f: MapFrame): void {
  const places = IS_UNIFIED_MAP ? (SUWON_OPEN_WORLD.places ?? []) : [];
  if (places.length === 0 || f.effectiveZoom > PLACE_LABEL_MAX_ZOOM) return;
  const { ctx, toX, toY, inView, isNight, effectiveZoom } = f;
  const wide = effectiveZoom < PLACE_SUBURB_ZOOM;
  const gapX = wide ? 56 : 38;
  const gapY = wide ? 20 : 15;
  const placed: Array<[number, number]> = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Draw suburb-level names first so they win spacing when zoomed way out
  const ordered = wide ? [...places.filter((p) => p.k === 's'), ...places.filter((p) => p.k !== 's')] : places;
  for (const p of ordered) {
    if (!wide && p.k === 's') continue;
    if (!inView(p.x, p.x, p.z, p.z)) continue;
    const sx = toX(p.x);
    const sy = toY(p.z);
    if (placed.some(([px, py]) => Math.abs(px - sx) < gapX && Math.abs(py - sy) < gapY)) continue;
    placed.push([sx, sy]);
    const isSuburb = p.k === 's';
    upright(f, sx, sy, () => {
      ctx.font = isSuburb ? '900 11px sans-serif' : wide ? '800 9px sans-serif' : '800 10px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)';
      ctx.strokeText(p.n, 0, 0);
      ctx.fillStyle = isNight ? '#cbd5e1' : '#475569';
      ctx.fillText(p.n, 0, 0);
    });
  }
}

/** Suwon's 4 administrative districts (구) for full-city overview zoom (WORLD_ORIGIN projected metres) */
export const SUWON_GU_LABELS: ReadonlyArray<{ n: string; x: number; z: number }> = [
  { n: '장안구', x: 1670, z: 3260 },
  { n: '팔달구', x: 960, z: 33 },
  { n: '권선구', x: 4500, z: -2080 },
  { n: '영통구', x: -2935, z: -1080 },
];

/** Major Suwon streams (하천) labelled in blue italic on the navigation map */
export const SUWON_STREAM_LABELS: ReadonlyArray<{ n: string; x: number; z: number }> = [
  { n: '수원천', x: 1180, z: 200 },
  { n: '원천리천', x: -2200, z: -550 },
  { n: '서호천', x: 3450, z: 750 },
  { n: '황구지천', x: 6100, z: -1700 },
];

/** Draws Suwon's 4 Gu names (at full-city overview zoom) and major stream names (at overview/mid zoom) */
export function drawGuAndStreamNames(f: MapFrame): void {
  if (!IS_UNIFIED_MAP) return;
  const { ctx, toX, toY, inView, isNight, effectiveZoom } = f;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Stream names (수원천 · 원천리천 · 서호천 · 황구지천)
  if (effectiveZoom <= PLACE_LABEL_MAX_ZOOM) {
    for (const s of SUWON_STREAM_LABELS) {
      if (!inView(s.x, s.x, s.z, s.z)) continue;
      upright(f, toX(s.x), toY(s.z), () => {
        ctx.font = 'italic 800 9.5px sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.9)';
        ctx.strokeText(s.n, 0, 0);
        ctx.fillStyle = isNight ? '#38bdf8' : '#0284c7';
        ctx.fillText(s.n, 0, 0);
      });
    }
  }

  // 4 administrative district (구) watermarks on wide city overview
  if (effectiveZoom < 0.24) {
    for (const g of SUWON_GU_LABELS) {
      if (!inView(g.x, g.x, g.z, g.z)) continue;
      upright(f, toX(g.x), toY(g.z), () => {
        ctx.font = '900 13px sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = isNight ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)';
        ctx.strokeText(g.n, 0, 0);
        ctx.fillStyle = isNight ? 'rgba(148, 163, 184, 0.95)' : 'rgba(51, 65, 85, 0.88)';
        ctx.fillText(g.n, 0, 0);
      });
    }
  }
}

/** Rail & subway stations (1호선 · 수인분당선 · 신분당선) with line badges and names at every zoom level */
export function drawStations(f: MapFrame): void {
  const stations = IS_UNIFIED_MAP ? (SUWON_OPEN_WORLD.stations ?? []) : [];
  if (stations.length === 0) return;
  const { ctx, toX, toY, inView, isNight, effectiveZoom } = f;
  const compact = effectiveZoom < 0.14;
  const dotR = compact ? 5 : 6.2;
  const dotStep = dotR * 2 + 1.5;
  const pillH = compact ? 15 : 18;
  const font = compact ? '800 8.5px sans-serif' : '800 9.5px sans-serif';
  const badgeFont = compact ? '900 7.5px sans-serif' : '900 8.5px sans-serif';
  const placedLabels: Array<[number, number]> = [];
  // Transfer stations (e.g. 수원역) first so their label always wins spacing at city overview zoom
  const ordered = [...stations].sort((a, b) => b.lines.length - a.lines.length);

  ctx.textBaseline = 'middle';
  for (const st of ordered) {
    if (!inView(st.x, st.x, st.z, st.z)) continue;
    const x = toX(st.x);
    const y = toY(st.z);
    const showLabel = !compact || !placedLabels.some(([px, py]) => Math.abs(px - x) < 48 && Math.abs(py - y) < 15);
    if (showLabel) placedLabels.push([x, y]);
    const primaryStyle = STATION_LINE_STYLE[st.lines[0]] ?? STATION_LINE_STYLE['1'];

    upright(f, x, y, () => {
      if (!showLabel) {
        // Ultra-crowded fallback: draw just the coloured line dot(s)
        const totalW = (st.lines.length - 1) * dotStep;
        for (let i = 0; i < st.lines.length; i++) {
          const ls = STATION_LINE_STYLE[st.lines[i]] ?? STATION_LINE_STYLE['1'];
          const cx = -totalW / 2 + i * dotStep;
          ctx.fillStyle = ls.bg;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(cx, 0, dotR, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ls.fg;
          ctx.font = badgeFont;
          ctx.textAlign = 'center';
          ctx.fillText(ls.tag, cx, 0.5);
        }
        return;
      }

      ctx.font = font;
      const textW = ctx.measureText(st.n).width;
      const badgesW = st.lines.length * dotStep - 1.5;
      const padL = 3;
      const padR = 5;
      const gap = 3.5;
      const pillW = padL + badgesW + gap + textW + padR;
      const left = -pillW / 2;

      ctx.fillStyle = isNight ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = primaryStyle.bg;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(left, -pillH / 2, pillW, pillH, pillH / 2);
      ctx.fill();
      ctx.stroke();

      for (let i = 0; i < st.lines.length; i++) {
        const ls = STATION_LINE_STYLE[st.lines[i]] ?? STATION_LINE_STYLE['1'];
        const cx = left + padL + dotR + i * dotStep;
        ctx.fillStyle = ls.bg;
        ctx.beginPath();
        ctx.arc(cx, 0, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = ls.fg;
        ctx.font = badgeFont;
        ctx.textAlign = 'center';
        ctx.fillText(ls.tag, cx, 0.5);
      }

      ctx.fillStyle = isNight ? '#f8fafc' : '#0f172a';
      ctx.font = font;
      ctx.textAlign = 'left';
      ctx.fillText(st.n, left + padL + badgesW + gap, 0.5);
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
