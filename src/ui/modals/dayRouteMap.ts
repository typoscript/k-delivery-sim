/** Draws the day's route map on the clock-out statement (game/dayRoute): roads, the route, numbered drops */
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { edgeIndicesInBox } from '../../world/edgeGrid';
import { type DayDrop, type DayRouteSnapshot, routeBounds } from '../../game/dayRoute';

export function drawDayRouteMap(canvas: HTMLCanvasElement, route: DayRouteSnapshot, drops: readonly DayDrop[]): boolean {
  const ctx = canvas.getContext('2d');
  const b = routeBounds(route, drops);
  if (!ctx || !b) return false;
  const w = canvas.width;
  const h = canvas.height;
  const s = Math.min(w, h) / (b.maxX - b.minX);
  // +X is west: west on the left, north up
  const ox = (w - (b.maxX - b.minX) * s) / 2;
  const oy = (h - (b.maxZ - b.minZ) * s) / 2;
  const toX = (x: number) => ox + (b.maxX - x) * s;
  const toY = (z: number) => oy + (b.maxZ - z) * s;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  // roads for context
  const { nodes, edges } = ACTIVE_MAP_DATA;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineCap = 'round';
  for (const i of edgeIndicesInBox(b.minX, b.maxX, b.minZ, b.maxZ)) {
    const e = edges[i];
    ctx.lineWidth = Math.max(0.6, e.width * s * 0.5);
    ctx.beginPath();
    ctx.moveTo(toX(nodes[e.a].x), toY(nodes[e.a].z));
    ctx.lineTo(toX(nodes[e.b].x), toY(nodes[e.b].z));
    ctx.stroke();
  }
  // the route
  ctx.strokeStyle = '#fb923c';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  for (const l of route.lines) {
    if (l.length < 4) continue;
    ctx.beginPath();
    ctx.moveTo(toX(l[0]), toY(l[1]));
    for (let i = 2; i < l.length; i += 2) ctx.lineTo(toX(l[i]), toY(l[i + 1]));
    ctx.stroke();
  }
  // start of the day
  const first = route.lines[0];
  if (first) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(toX(first[0]), toY(first[1]), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  // drops, numbered in order
  ctx.font = '900 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drops.forEach((d, i) => {
    const x = toX(d.x);
    const y = toY(d.z);
    ctx.fillStyle = '#22c55e';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(i + 1), x, y + 0.5);
  });
  return true;
}
