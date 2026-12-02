// Entry: the loading screen in index.html shows at once; the open-world data (public/map/suwon/world.json) is
// downloaded and provided first, then the game (app.ts) is imported dynamically (its chunks - game code and three.js -
// are cached separately). The old per-district maps are only downloaded for ?map=legacy.
import './style.css';
import { loadLegacyDistricts } from './data/mapSources';
import { loadOpenWorld } from './data/suwonUnified';

const status = document.getElementById('boot-status');

async function boot(): Promise<void> {
  // the world data (roads, delivery spots: ~4MB, ~0.6MB gzipped) starts downloading at once; the game modules
  // read it when they load, so the game is imported only after it is provided
  const world = loadOpenWorld(__WORLD_VERSION__);
  if (new URLSearchParams(window.location.search).get('map') === 'legacy') {
    if (status) status.textContent = '구역별 지도 불러오는 중…';
    await loadLegacyDistricts();
  }
  if (status) status.textContent = '수원 오픈월드 불러오는 중…';
  await world;
  await import('./app');
  document.getElementById('boot-loading')?.remove();
}

boot().catch((err) => {
  console.error(err);
  if (status) status.textContent = '불러오기에 실패했어요. 새로고침해 주세요.';
});
