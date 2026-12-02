import {
  ACTIVE_DISTRICT,
  IS_UNIFIED_MAP,
  SELECTABLE_DISTRICTS,
  SUWON_DISTRICTS,
  SuwonDistrictId,
  SuwonMapDataset,
  rememberSuwonDistrict,
  switchSuwonDistrict,
} from '../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../data/suwonUnified';

export interface DistrictSelectorOptions {
  /** Unified open world: move the rider to that district in place (no reload, missions kept) */
  onTeleport?: (id: SuwonDistrictId) => void;
  /** Unified open world: district the rider is currently in / nearest to */
  getCurrentId?: () => SuwonDistrictId;
}

/**
 * Interactive Suwon-si Multi-District Selector Modal & Top HUD Badge Pill.
 * Allows switching between real OpenStreetMap Suwon districts:
 *  - 팔달구 인계동 (수원시청역 · 나혜석거리)
 *  - 팔달구 행궁동 (수원 통닭거리 · 화성행궁 · 팔달문)
 *  - 팔달구 매산동 (수원역 로데오거리 · AK/타임빌라스)
 */
export class DistrictSelectorUi {
  public isOpen = false;

  private readonly badgeBtn = document.getElementById('district-badge-btn')!;
  private readonly modalBackdrop = document.getElementById('district-modal')!;
  private readonly listEl = document.getElementById('district-list')!;
  private readonly areaEl = document.getElementById('phone-area-name');

  private currentId: SuwonDistrictId = ACTIVE_DISTRICT.id;

  constructor(private readonly opts: DistrictSelectorOptions = {}) {
    this.badgeBtn.textContent = ACTIVE_DISTRICT.badgeLabel;
    if (this.areaEl) {
      this.areaEl.textContent = ACTIVE_DISTRICT.shortName;
    }
    document.title = `K-Delivery Sim — ${ACTIVE_DISTRICT.shortName}`;

    this.renderDistrictList();

    this.badgeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });

    this.modalBackdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === this.modalBackdrop) {
        this.close();
        return;
      }
      const btn = target.closest('button') as HTMLButtonElement | null;
      if (!btn) return;
      if (btn.dataset.action === 'close') {
        this.close();
        return;
      }
      const distId = btn.dataset.district as SuwonDistrictId | undefined;
      if (distId) {
        if (IS_UNIFIED_MAP && this.opts.onTeleport) {
          this.close();
          rememberSuwonDistrict(distId);
          this.opts.onTeleport(distId);
          this.refreshCurrent();
        } else if (distId === ACTIVE_DISTRICT.id) {
          this.close();
        } else {
          switchSuwonDistrict(distId);
        }
      }
    });
  }

  private renderDistrictList(): void {
    this.listEl.innerHTML = SELECTABLE_DISTRICTS.map((d) => {
      const isCurrent = d.id === this.currentId;
      const stats = IS_UNIFIED_MAP ? unifiedDistrictStats(d.id) : legacyDistrictStats(d.data);
      const chips = d.highlights.map((h) => `<span class="di-stat-chip">${h}</span>`).join('');
      return `
        <button class="district-item ${isCurrent ? 'active' : ''}" data-district="${d.id}">
          <div class="di-top">
            <span class="di-name">${d.icon} ${d.fullTitle}</span>
            <span class="di-badge">${
              IS_UNIFIED_MAP ? (isCurrent ? '📍 현재 위치' : '바로 이동 →') : isCurrent ? '✓ 현재 출근 중' : '출근하기 →'
            }</span>
          </div>
          <div class="di-desc">${d.description}</div>
          <div class="di-stats">
            ${chips}
            <span>${stats}</span>
          </div>
        </button>
      `;
    }).join('');
  }

  /** Unified map: updates the HUD badge / phone area name to the district the rider is in */
  public refreshCurrent(): void {
    if (!IS_UNIFIED_MAP || !this.opts.getCurrentId) return;
    const id = this.opts.getCurrentId();
    if (id === this.currentId) return;
    this.currentId = id;
    const meta = SUWON_DISTRICTS.find((d) => d.id === id);
    if (!meta) return;
    this.badgeBtn.textContent = meta.badgeLabel;
    if (this.areaEl) this.areaEl.textContent = meta.shortName;
    document.title = `K-Delivery Sim — 수원 오픈월드 · ${meta.shortName}`;
    this.renderDistrictList();
  }

  public open(): void {
    this.refreshCurrent();
    this.isOpen = true;
    this.modalBackdrop.classList.remove('hidden');
  }

  public close(): void {
    this.isOpen = false;
    this.modalBackdrop.classList.add('hidden');
  }

  public toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }
}

function legacyDistrictStats(data: SuwonMapDataset): string {
  const villas = data.residences.filter((r) => r.residenceKind === 'walkup_villa').length;
  return `도로 ${data.edges.length}구간 · 건물 ${data.buildings.length}동 · 빌라 ${villas}곳`;
}

/** Open world: the district's hand-tuned pickup shops and delivery spots (calls also come from all around it) */
function unifiedDistrictStats(id: SuwonDistrictId): string {
  const d = SUWON_OPEN_WORLD.legacyDistricts.find((x) => x.id === id);
  if (d) {
    const villas = d.residences.filter((r) => r.residenceKind === 'walkup_villa').length;
    return `대표 매장 ${d.shops.length}곳 · 배달지 ${d.residences.length}곳 · 빌라 ${villas}곳`;
  }
  // work district: the OSM shops / customers within 1km of its station
  const w = SUWON_OPEN_WORLD.workDistricts?.find((x) => x.id === id);
  if (!w) return '';
  const near = (p: { x: number; z: number }) => Math.hypot(p.x - w.station.x, p.z - w.station.z) < WORK_DISTRICT_STATS_M;
  const shops = (SUWON_OPEN_WORLD.generatedShops ?? []).filter(near).length;
  const res = (SUWON_OPEN_WORLD.generatedResidences ?? []).filter(near);
  const villas = res.filter((r) => r.residenceKind === 'walkup_villa').length;
  return `1km 안 가게 ${shops}곳 · 배달지 ${res.length}곳 · 빌라 ${villas}곳`;
}

/** Work district stats count the shops / customers this close to its station */
const WORK_DISTRICT_STATS_M = 1000;
