/** Phone map base layers: parks / water / plazas, roads, buildings and landmark pins */
import { edgeIndicesInBox } from '../../world/edgeGrid';
import type { MapFrame } from './mapFrame';
import { clamp } from '../../types';
import { ACTIVE_MAP_DATA, IS_UNIFIED_MAP } from '../../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../../data/suwonUnified';

/** Parks, water bodies and pedestrian plazas */
export function drawAreaOverlays(f: MapFrame): void {
  const { ctx, isNight, mapInfo, theme, scale, toX, toY, ptsInView } = f;
  // Unified open world: park / water / pedestrian-street overlays come from the streamed chunks
  const parks = mapInfo.areaParks ?? ACTIVE_MAP_DATA.parks;
  const waters = mapInfo.areaWaters ?? ACTIVE_MAP_DATA.waters ?? [];
  const plazas = mapInfo.areaPlazas ?? ACTIVE_MAP_DATA.pedestrianPlazas;

  // 1. Real Suwon Ingye-dong Parks (효원공원 etc.)
  for (const park of parks) {
    if (park.pts.length < 3 || !ptsInView(park.pts)) continue;
    ctx.fillStyle = theme.park;
    ctx.beginPath();
    ctx.moveTo(toX(park.pts[0][0]), toY(park.pts[0][1]));
    for (let i = 1; i < park.pts.length; i++) {
      ctx.lineTo(toX(park.pts[i][0]), toY(park.pts[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

  // 1.2. Real OSM Water Bodies (광교 원천호수 등)
  if (waters.length > 0) {
    for (const wt of waters) {
      if (wt.pts.length < 3 || !ptsInView(wt.pts)) continue;
      ctx.fillStyle = theme.water;
      ctx.beginPath();
      ctx.moveTo(toX(wt.pts[0][0]), toY(wt.pts[0][1]));
      for (let i = 1; i < wt.pts.length; i++) {
        ctx.lineTo(toX(wt.pts[i][0]), toY(wt.pts[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  drawStreams(f);

  // 1.5. Pedestrian Plazas (나혜석거리)
  ctx.lineCap = 'round';
  ctx.strokeStyle = isNight ? '#3d332a' : '#e9d8c8';
  for (const pl of plazas) {
    if (pl.pts.length < 2 || !ptsInView(pl.pts)) continue;
    ctx.lineWidth = Math.max(2.5, pl.width * scale);
    ctx.beginPath();
    ctx.moveTo(toX(pl.pts[0][0]), toY(pl.pts[0][1]));
    for (let i = 1; i < pl.pts.length; i++) {
      ctx.lineTo(toX(pl.pts[i][0]), toY(pl.pts[i][1]));
    }
    ctx.stroke();
  }
}

const nearEdgeIdx: number[] = [];

/** Below this zoom, roads switch to batched overview strokes (arterials only below OVERVIEW_MAJOR_ONLY_ZOOM) */
const ROAD_OVERVIEW_ZOOM = 0.42;
const ROAD_MAJOR_ONLY_ZOOM = 0.16;

/** Road network: outlines, fills and the yellow centre lines of major roads */
export function drawRoads(f: MapFrame): void {
  const { ctx, theme, effectiveZoom, scale, toX, toY, inView } = f;
  // 2. Real Suwon Ingye-dong OSM Road Network (218 segments!)
  const osmNodes = ACTIVE_MAP_DATA.nodes;
  // only the edges around the view (the city has tens of thousands), in map order
  const allEdges = ACTIVE_MAP_DATA.edges;
  const osmEdges = edgeIndicesInBox(f.viewCamX - f.viewR, f.viewCamX + f.viewR, f.viewCamZ - f.viewR, f.viewCamZ + f.viewR, nearEdgeIdx)
    .map((i) => allEdges[i])
    .filter((e) => {
      if (effectiveZoom < ROAD_MAJOR_ONLY_ZOOM && !e.isMajor) return false;
      const na = osmNodes[e.a];
      const nb = osmNodes[e.b];
      return inView(Math.min(na.x, nb.x), Math.max(na.x, nb.x), Math.min(na.z, nb.z), Math.max(na.z, nb.z));
    });
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Wide / full-city overview: batch strokes by road tier so 15km Suwon renders crisp and fast
  if (effectiveZoom < ROAD_OVERVIEW_ZOOM) {
    if (effectiveZoom >= ROAD_MAJOR_ONLY_ZOOM) {
      ctx.strokeStyle = theme.roadOutline;
      ctx.lineWidth = Math.max(0.7, 7.5 * scale);
      ctx.beginPath();
      for (const e of osmEdges) {
        if (e.isMajor) continue;
        const na = osmNodes[e.a];
        const nb = osmNodes[e.b];
        ctx.moveTo(toX(na.x), toY(na.z));
        ctx.lineTo(toX(nb.x), toY(nb.z));
      }
      ctx.stroke();
    }

    const majorFillW = Math.max(0.95, 13 * scale);
    ctx.strokeStyle = theme.roadOutline;
    ctx.lineWidth = majorFillW + 1.4;
    ctx.beginPath();
    for (const e of osmEdges) {
      if (!e.isMajor) continue;
      const na = osmNodes[e.a];
      const nb = osmNodes[e.b];
      ctx.moveTo(toX(na.x), toY(na.z));
      ctx.lineTo(toX(nb.x), toY(nb.z));
    }
    ctx.stroke();

    ctx.strokeStyle = theme.roadFill;
    ctx.lineWidth = majorFillW;
    ctx.stroke();
    return;
  }

  // Bridges: a wide dark deck band under the road (OSM bridge tags)
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.95)';
  for (const e of osmEdges) {
    if (!e.bridge) continue;
    const na = osmNodes[e.a];
    const nb = osmNodes[e.b];
    ctx.lineWidth = Math.max(4, e.width * scale + 6);
    ctx.beginPath();
    ctx.moveTo(toX(na.x), toY(na.z));
    ctx.lineTo(toX(nb.x), toY(nb.z));
    ctx.stroke();
  }

  // Road outlines
  ctx.strokeStyle = theme.roadOutline;
  for (const e of osmEdges) {
    const na = osmNodes[e.a];
    const nb = osmNodes[e.b];
    ctx.lineWidth = Math.max(2.5, e.width * scale + 2.0);
    ctx.beginPath();
    ctx.moveTo(toX(na.x), toY(na.z));
    ctx.lineTo(toX(nb.x), toY(nb.z));
    ctx.stroke();
  }

  // Road fills
  ctx.strokeStyle = theme.roadFill;
  for (const e of osmEdges) {
    const na = osmNodes[e.a];
    const nb = osmNodes[e.b];
    ctx.lineWidth = Math.max(1.8, e.width * scale);
    ctx.beginPath();
    ctx.moveTo(toX(na.x), toY(na.z));
    ctx.lineTo(toX(nb.x), toY(nb.z));
    ctx.stroke();
  }

  // Underpasses (지하차도): dashed grey cover over the road (OSM tunnel tags)
  for (const e of osmEdges) {
    if (!e.tunnel) continue;
    const na = osmNodes[e.a];
    const nb = osmNodes[e.b];
    ctx.save();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.55)';
    ctx.lineWidth = Math.max(2, e.width * scale);
    ctx.setLineDash([3 * effectiveZoom, 3 * effectiveZoom]);
    ctx.beginPath();
    ctx.moveTo(toX(na.x), toY(na.z));
    ctx.lineTo(toX(nb.x), toY(nb.z));
    ctx.stroke();
    ctx.restore();
  }

  // Yellow center lines on major Suwon boulevards (효원로, 권광로, 경수대로, 권선로)
  ctx.save();
  ctx.strokeStyle = theme.roadCenter;
  ctx.lineWidth = Math.max(1, 1.0 * effectiveZoom);
  ctx.setLineDash([4 * effectiveZoom, 5 * effectiveZoom]);
  ctx.beginPath();
  for (const e of osmEdges) {
    // one-way carriageways have no centre line (arrows instead, mapDetailLayers)
    if (!e.isMajor || e.oneway) continue;
    const na = osmNodes[e.a];
    const nb = osmNodes[e.b];
    ctx.moveTo(toX(na.x), toY(na.z));
    ctx.lineTo(toX(nb.x), toY(nb.z));
  }
  ctx.stroke();
  ctx.restore();
}

/** Building footprints and the district landmark pins */
export function drawBuildingsAndLandmarks(f: MapFrame): void {
  const { ctx, player, isNight, mapInfo, rotateHeadingUp, theme, effectiveZoom, scale, toX, toY, inView } = f;
  // 3. Real Suwon Building Polygon Footprints (skip sub-pixel specks when zoomed way out)
  if (effectiveZoom >= 0.3) {
    for (const b of mapInfo.buildings) {
      if (!inView(b.x - b.w, b.x + b.w, b.z - b.d, b.z + b.d)) continue;
      ctx.fillStyle = b.kind === 'shop' ? theme.bldgShop : b.kind === 'residential' ? theme.bldgRes : theme.bldgPublic;
      ctx.strokeStyle = theme.bldgStroke;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      if (b.pts && b.pts.length >= 3) {
        ctx.moveTo(toX(b.pts[0][0]), toY(b.pts[0][1]));
        for (let i = 1; i < b.pts.length; i++) {
          ctx.lineTo(toX(b.pts[i][0]), toY(b.pts[i][1]));
        }
        ctx.closePath();
      } else {
        const rw = b.w * scale;
        const rd = b.d * scale;
        ctx.roundRect(toX(b.x) - rw / 2, toY(b.z) - rd / 2, rw, rd, 2);
      }
      ctx.fill();
      ctx.stroke();

      if (b.label && !rotateHeadingUp && effectiveZoom >= 1.1 && b.w * scale > 10) {
        ctx.font = `700 ${Math.round(clamp(9.5 * Math.sqrt(effectiveZoom), 9, 12))}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = theme.labelText;
        ctx.fillText(b.label, toX(b.x), toY(b.z));
      }
    }
  }

  // 3.2. Suwon Signature Landmark Pins (station landmarks are superseded by drawStations in open-world mode)
  const hasStationsLayer = IS_UNIFIED_MAP && (SUWON_OPEN_WORLD.stations?.length ?? 0) > 0;
  if (mapInfo.landmarks && mapInfo.landmarks.length > 0) {
    if (effectiveZoom < 0.25) return;
    for (const lm of mapInfo.landmarks) {
      if (hasStationsLayer && (lm.icon === '🚇' || lm.icon === '🚉')) continue;
      if (!inView(lm.x, lm.x, lm.z, lm.z)) continue;
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      ctx.fillStyle = lm.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.arc(lx, ly, 8.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(lx, ly);
      if (rotateHeadingUp) ctx.rotate(-player.heading);
      ctx.font = 'bold 9.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lm.icon, 0, 0.5);

      if (!rotateHeadingUp && effectiveZoom >= 0.85) {
        ctx.font = '800 9.5px sans-serif';
        const tw = ctx.measureText(lm.shortLabel).width + 8;
        ctx.fillStyle = isNight ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.roundRect(-tw / 2, 10, tw, 13, 4);
        ctx.fill();
        ctx.fillStyle = isNight ? '#f8fafc' : '#0f172a';
        ctx.fillText(lm.shortLabel, 0, 16.8);
      }
      ctx.restore();
    }
  } else {
    const st = ACTIVE_MAP_DATA.meta.station;
    const sx = toX(st.x);
    const sy = toY(st.z);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(sx, sy);
    if (rotateHeadingUp) ctx.rotate(-player.heading);
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.badgeChar ?? '역', 0, 0.5);
    ctx.restore();
  }
}


/** Walkway colour by day / night */
const WALKWAY = { day: '#d9c9a3', night: '#4a4234' };
const WALKWAY_CENTRE_M = 0.9;

/**
 * Streams: the water, the walkways on both banks (in water colour while flooded), the stepping-stone rows as dashed
 * lines across and the 🌿 benches (zoomed in)
 */
function drawStreams(f: MapFrame): void {
  const { ctx, isNight, mapInfo, theme, scale, toX, toY, ptsInView, inView } = f;
  const streams = mapInfo.areaStreams ?? [];
  if (streams.length === 0) return;
  const flooded = !!mapInfo.streamsFlooded;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const wl of streams) {
    if (wl.pts.length < 2 || !ptsInView(wl.pts)) continue;
    // walkways first (under the water's edge): offset lines on both banks
    const off = wl.width / 2 + WALKWAY_CENTRE_M;
    if (off * scale > 1.5) {
      ctx.strokeStyle = flooded ? theme.water : isNight ? WALKWAY.night : WALKWAY.day;
      ctx.lineWidth = Math.max(1.2, 1.8 * scale);
      for (const side of [1, -1]) {
        ctx.beginPath();
        for (let i = 1; i < wl.pts.length; i++) {
          const [px, pz] = wl.pts[i - 1];
          const [qx, qz] = wl.pts[i];
          const len = Math.hypot(qx - px, qz - pz) || 1;
          const lx = ((qz - pz) / len) * off * side;
          const lz = (-(qx - px) / len) * off * side;
          if (i === 1) ctx.moveTo(toX(px + lx), toY(pz + lz));
          ctx.lineTo(toX(qx + lx), toY(qz + lz));
        }
        ctx.stroke();
      }
    }
    ctx.strokeStyle = theme.water;
    ctx.lineWidth = Math.max(1.8, wl.width * scale);
    ctx.beginPath();
    ctx.moveTo(toX(wl.pts[0][0]), toY(wl.pts[0][1]));
    for (let i = 1; i < wl.pts.length; i++) ctx.lineTo(toX(wl.pts[i][0]), toY(wl.pts[i][1]));
    ctx.stroke();
  }
  // stepping stones (not while under water)
  if (!flooded && scale > 0.35) {
    ctx.strokeStyle = isNight ? '#cbd5e1' : '#64748b';
    ctx.lineWidth = Math.max(1.2, 0.7 * scale);
    ctx.setLineDash([Math.max(1.5, 0.7 * scale), Math.max(1.5, 0.3 * scale)]);
    for (const [ax, az, bx, bz] of mapInfo.streamStoneRows ?? []) {
      if (!inView(Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz))) continue;
      ctx.beginPath();
      ctx.moveTo(toX(ax), toY(az));
      ctx.lineTo(toX(bx), toY(bz));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // benches
  if (scale > 0.5) {
    ctx.font = `${Math.round(Math.min(16, 9 + scale * 3))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const b of mapInfo.streamBenches ?? []) {
      if (!inView(b.x, b.x, b.z, b.z)) continue;
      ctx.fillText(flooded ? '🌊' : '🌿', toX(b.x), toY(b.z));
    }
  }
  ctx.restore();
}
