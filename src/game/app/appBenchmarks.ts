/**
 * Worst-case benchmark suite harness (`?bench=suite` / `window.__benchSuite()` / `window.__benchBaseline()`).
 * Dynamically imports BenchmarkSuite and benchBaseline only when invoked so regular gameplay doesn't pay for them
 * in the main app bundle.
 */
import type { GameContext } from '../GameContext';
import type { GraphicsRuntime } from '../GraphicsRuntime';
import type { PerfMonitor } from '../PerfMonitor';
import type { SuwonDistrictId } from '../../data/suwonDistricts';
import type { GameSettings } from '../../types';
import { districtSpawnOf } from '../../data/suwonUnified';
import { applyGameClock } from '../clockSync';

export interface BenchmarkHarnessDeps {
  ctx: GameContext;
  graphics: GraphicsRuntime;
  antialias: boolean;
  isUnifiedMap: boolean;
  teleportToDistrict: (id: SuwonDistrictId) => void;
  restoreSettings: () => void;
  getSettings?: () => GameSettings;
}

export function installBenchmarkHarness(deps: BenchmarkHarnessDeps): void {
  const { ctx, graphics, antialias, isUnifiedMap, teleportToDistrict, restoreSettings } = deps;
  const { world, traffic, pedestrians, weather, delivery, roadNavigator, scooterPhysics, playerCtrl, camController } = ctx;

  let benchRuns: Array<Array<{ scenario: string; drawCalls: number; triangles: number }>> = [];

  const runSuite = async () => {
    const [{ runBenchmarkSuite }, { checkAgainstBaseline, formatDelta }] = await Promise.all([
      import('../BenchmarkSuite'),
      import('../perf/benchBaseline'),
    ]);
    const perf = (window as unknown as { __perf: PerfMonitor }).__perf;
    perf.toggleOverlay(true);
    const rows = await runBenchmarkSuite(
      {
        perf,
        teleport: (id) => teleportToDistrict(id),
        isRiding: () => playerCtrl.state.mode === 'riding',
        toggleMount: () => {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF' }));
        },
        setNight: (on) => {
          if (ctx.clock.isNight !== on) ctx.clock.toggleDayNight();
          applyGameClock(ctx, false);
        },
        setWeather: (mode) => {
          // Benchmark scenes pin the weather: keep the automatic schedule from changing it mid-run
          ctx.weatherSchedule.override(mode);
          ctx.weatherSchedule.remainingMin = Number.POSITIVE_INFINITY;
          weather.setMode(mode);
          world.setWeather(mode);
          delivery.setWeatherPrecipitation(mode === 'rain' || mode === 'snow' ? mode : null);
          traffic.setWeather(mode);
          pedestrians.setWeather(mode);
        },
        setMapDetail: (detail) => world.setMapDetail(detail),
        setSnowCover: (full) => world.updateSnowCover(1000, full),
        restoreSettings,
        turnView: (dy) => {
          camController.onFootYaw += dy;
        },
        pathTo: (x, z) => roadNavigator.findShortestPath(scooterPhysics.state.x, scooterPhysics.state.z, x, z).points,
        placeScooter: (x, z, heading) => {
          const st = scooterPhysics.state;
          st.x = x;
          st.z = z;
          st.heading = heading;
          st.speed = 0;
        },
        districtSpawn: (id) => districtSpawnOf(id)?.playerSpawn ?? { x: 0, z: 0 },
        graphicsInfo: () => ({ pixelRatio: graphics.pixelRatio, antialias }),
      },
      (msg) => (perf.statusLine = msg),
    );
    // regression watch: scene cost against the committed baseline (draw calls / triangles)
    const checks = checkAgainstBaseline(rows);
    perf.lastSuite = rows.map((r, i) => ({
      ...r,
      'Δ드로우': formatDelta(checks[i].drawCallsDelta),
      'Δ삼각형': formatDelta(checks[i].trianglesDelta),
      '회귀': checks[i].regressed ? '⚠️' : '',
    })) as unknown as Array<Record<string, string | number | null>>;
    const regressed = checks.filter((c) => c.regressed);
    perf.statusLine = `벤치마크 완료 · MSAA ${antialias ? 'ON' : 'OFF'} · DPR ${window.devicePixelRatio}${
      regressed.length > 0 ? ` · ⚠️ 기준보다 크게 늘어난 장면 ${regressed.length}개` : ' · 기준 대비 회귀 없음'
    }`;
    if (regressed.length > 0) console.warn('[bench] 기준보다 드로우콜/삼각형이 크게 늘어난 장면:', regressed);
    benchRuns = [...benchRuns, rows];
    (window as unknown as { __benchResult: unknown }).__benchResult = {
      antialias,
      dpr: window.devicePixelRatio,
      rows,
      checks,
    };
    return rows;
  };

  (window as unknown as { __benchBaseline: unknown }).__benchBaseline = async () => {
    const { baselineFromRuns } = await import('../perf/benchBaseline');
    return JSON.stringify(baselineFromRuns(benchRuns), null, 2);
  };
  (window as unknown as { __benchSuite: unknown }).__benchSuite = runSuite;
  if (isUnifiedMap && new URLSearchParams(window.location.search).get('bench') === 'suite') {
    window.setTimeout(() => void runSuite(), 5000);
  }
}
