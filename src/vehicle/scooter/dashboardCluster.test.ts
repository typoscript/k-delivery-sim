import { describe, expect, it, vi } from 'vitest';
import { drawDashboardCluster, turnArrowFor } from './dashboardCluster';
import type { ScooterState } from '../ScooterPhysics';

function makeStubCtx() {
  const texts: string[] = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn((t: string) => texts.push(t)),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, texts };
}

describe('drawDashboardCluster (3D 핸들바 계기판 내비·제한속도·신호)', () => {
  it('maps TurnDirection to crisp handlebar arrows', () => {
    expect(turnArrowFor('left')).toBe('↰');
    expect(turnArrowFor('right')).toBe('↱');
    expect(turnArrowFor('uturn')).toBe('↺');
    expect(turnArrowFor('arrive')).toBe('🏁');
    expect(turnArrowFor('straight')).toBe('↑');
  });

  it('draws speed limit (30/50), next turn distance, and approaching signal countdown on the 3D LCD', () => {
    const { ctx, texts } = makeStubCtx();
    const state = {
      modelId: 'pcx',
      speed: 10, // 36 km/h
      fuel: 80,
      lowFuelWarning: false,
      outOfFuel: false,
      damageLevel: 0,
      tireHealth: 100,
      oilHealth: 100,
      odometerM: 2500,
    } as ScooterState;

    drawDashboardCluster(ctx, 256, 96, state, 1.0, {
      speedLimitKmh: 30,
      turn: { direction: 'right', distanceM: 85 },
      signal: { color: 'green', sec: 6.2 },
    });

    expect(texts).toContain('30');
    expect(texts).toContain('↱ 85m');
    expect(texts).toContain('● 진행 7s');
  });
});
