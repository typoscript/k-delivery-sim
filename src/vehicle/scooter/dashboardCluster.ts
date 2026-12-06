import { ScooterState } from '../ScooterPhysics';
import { SCOOTER_MODELS } from '../ScooterModels';
import { WEAR_WARN_PCT } from '../bikeMaintenance';
import type { TurnDirection } from '../../world/RoadNavigator';

export interface DashboardNavInfo {
  /** Current road speed limit (30 in school zone, 50 regular) */
  speedLimitKmh: number;
  /** Next turn guidance from active route (null when idle) */
  turn?: { direction: TurnDirection; distanceM: number } | null;
  /** Approaching signalized intersection countdown (null when none ahead) */
  signal?: { color: 'green' | 'yellow' | 'red'; sec: number } | null;
}

export function turnArrowFor(dir: TurnDirection): string {
  switch (dir) {
    case 'left':
      return '↰';
    case 'right':
      return '↱';
    case 'uturn':
      return '↺';
    case 'arrive':
      return '🏁';
    default:
      return '↑';
  }
}

/** Handlebar instrument cluster: speed, speed limit, turn guidance, signal countdown, fuel/battery gauge */
export function drawDashboardCluster(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: ScooterState,
  elapsedTime: number,
  nav?: DashboardNavInfo | null,
): void {
  const spec = SCOOTER_MODELS[state.modelId];

  ctx.fillStyle = spec.isElectric ? '#051520' : '#090f1a';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = state.lowFuelWarning ? '#ef4444' : spec.isElectric ? '#06b6d4' : '#1e3a5f';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Top row: Speed + Speed Limit Circle + Model/Nav + Fuel/Battery %
  const kmh = Math.round(Math.abs(state.speed) * 3.6);
  const limit = nav?.speedLimitKmh ?? 50;
  const overspeed = kmh > limit + 5;
  ctx.fillStyle = overspeed && Math.floor(elapsedTime * 5) % 2 === 0 ? '#f87171' : '#f8fafc';
  ctx.font = kmh >= 100 ? 'bold 21px monospace' : 'bold 28px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${String(kmh).padStart(2, '0')}`, 8, 26, 40);

  // Korean round road speed-limit sign (30 school zone / 50 urban)
  const signX = 63;
  const signY = 26;
  ctx.beginPath();
  ctx.arc(signX, signY, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = limit <= 30 || overspeed ? '#ef4444' : '#dc2626';
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(limit), signX, signY + 0.5);

  const tireH = state.tireHealth ?? 100;
  const oilH = state.oilHealth ?? 100;
  const centerX = w * 0.56;
  if (nav?.turn) {
    const dist = Math.max(0, Math.round(nav.turn.distanceM));
    const distLabel = dist >= 1000 ? `${(dist / 1000).toFixed(1)}km` : `${dist}m`;
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${turnArrowFor(nav.turn.direction)} ${distLabel}`, centerX, 22);
  } else if (state.damageLevel > 0) {
    ctx.fillStyle = '#fb923c';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`🔧 -${state.damageLevel * 10}%`, centerX, 22);
  } else if (tireH <= WEAR_WARN_PCT || oilH <= WEAR_WARN_PCT) {
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tireH <= oilH ? `🛞 ${Math.round(tireH)}%` : `${spec.isElectric ? '⚙️' : '🛢️'} ${Math.round(oilH)}%`, centerX, 22);
  } else {
    ctx.fillStyle = spec.isElectric ? '#22d3ee' : state.modelId === 'cub' ? '#fde68a' : '#94a3b8';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(spec.shortBadge, centerX, 22);
  }

  // Second line in center: approaching signal countdown OR odometer
  if (nav?.signal) {
    const sigColor =
      nav.signal.color === 'green' ? '#22c55e' : nav.signal.color === 'yellow' ? '#facc15' : '#ef4444';
    const sigLabel = nav.signal.color === 'green' ? '진행' : nav.signal.color === 'yellow' ? '주의' : '정지';
    ctx.fillStyle = sigColor;
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`● ${sigLabel} ${Math.max(1, Math.ceil(nav.signal.sec))}s`, centerX, 40);
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`ODO ${((state.odometerM ?? 0) / 1000).toFixed(1)}km`, centerX, 40);
  }

  const fuelPct = Math.round(state.fuel);
  const lowBlink = state.lowFuelWarning && Math.floor(elapsedTime * 4) % 2 === 0;
  ctx.fillStyle =
    state.outOfFuel || lowBlink
      ? '#ef4444'
      : state.lowFuelWarning
        ? '#fca5a5'
        : spec.isElectric
          ? '#22d3ee'
          : '#34d399';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'right';
  const energyIcon = spec.isElectric ? '⚡' : '⛽';
  ctx.fillText(state.outOfFuel ? 'EMPTY!' : `${energyIcon}${fuelPct}%`, w - 12, 28);

  // Bottom row: 10-segment 3D Fuel/Battery Bar Gauge (E [||||||||..] F)
  ctx.fillStyle = '#ef4444';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('E', 14, 68);
  ctx.fillStyle = spec.isElectric ? '#22d3ee' : '#38bdf8';
  ctx.textAlign = 'right';
  ctx.fillText('F', w - 14, 68);

  const segs = 10;
  const barX = 34;
  const barW = w - 68;
  const segW = (barW - (segs - 1) * 4) / segs;
  const filled = Math.ceil((state.fuel / 100) * segs);

  for (let i = 0; i < segs; i++) {
    const sx = barX + i * (segW + 4);
    const active = i < filled && state.fuel > 0.01;
    if (active) {
      ctx.fillStyle =
        state.lowFuelWarning
          ? lowBlink
            ? '#ef4444'
            : '#7f1d1d'
          : i < 2
            ? '#f59e0b'
            : spec.isElectric
              ? '#06b6d4'
              : '#22c55e';
    } else {
      ctx.fillStyle = '#1e293b';
    }
    ctx.fillRect(sx, 54, segW, 24);
  }

}
