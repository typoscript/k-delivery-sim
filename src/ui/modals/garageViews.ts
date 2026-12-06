/** HTML builders for the repair shop & custom bike garage modal */
import { REPAIR_COST_PER_DAMAGE_STAGE } from '../../delivery/DeliveryManager';
import { BikeGarageSave, SCOOTER_MODELS, SCOOTER_MODEL_LIST, SCOOTER_PAINT_LIST } from '../../vehicle/ScooterModels';
import {
  ConsumableKind,
  WEAR_PLATEAU_PCT,
  WEAR_WARN_PCT,
  computeWearEffects,
  consumableHealthPct,
  consumableMeta,
  getBikeWear,
  needsConsumableService,
  oilHealthPct,
  tireHealthPct,
} from '../../vehicle/bikeMaintenance';
import { RIDER_UPGRADE_LIST, RiderCareerSave } from '../../delivery/RiderCareer';

export function repairCostFor(damageLevel: number): number {
  return damageLevel * REPAIR_COST_PER_DAMAGE_STAGE;
}

export function repairDiagHtml(damageLevel: number, crashCount: number): string {
  if (damageLevel > 0) {
    return `
        <div class="svc-meter-row">
          <span>차량 파손 단계</span>
          <strong style="color:#fb923c">${damageLevel}단계 / 3 (누적 전도 ${crashCount}회)</strong>
        </div>
        <div class="svc-status-text">• 사이드미러 축 틀어짐 및 가속력 <b>-${damageLevel * 10}%</b> 저하 중</div>
      `;
  }
  return `
        <div class="svc-meter-row">
          <span>차량 정비 상태</span>
          <strong style="color:#34d399">양호 ✓ (파손 없음)</strong>
        </div>
        <div class="svc-status-text">아래에서 오토바이 기종을 변경하거나 커스텀 도색을 적용할 수 있습니다!</div>
      `;
}

export function garageConsumableListHtml(garage: BikeGarageSave, career: RiderCareerSave): string {
  const wear = getBikeWear(garage);
  const isElectric = SCOOTER_MODELS[garage.modelId].isElectric;
  const fx = computeWearEffects(tireHealthPct(wear), oilHealthPct(wear));
  const kinds: ConsumableKind[] = ['tires', 'oil'];

  return kinds
    .map((kind) => {
      const meta = consumableMeta(kind, isElectric);
      const pct = Math.round(consumableHealthPct(wear, kind));
      const distKm = ((kind === 'tires' ? wear.tireDistM : wear.oilDistM) / 1000).toFixed(1);
      const needs = needsConsumableService(wear, kind);
      const canAfford = career.walletBalance >= meta.cost;
      const barColor = pct <= WEAR_WARN_PCT ? '#ef4444' : pct < WEAR_PLATEAU_PCT ? '#f59e0b' : '#22c55e';

      let statusText: string;
      if (kind === 'tires') {
        if (pct >= WEAR_PLATEAU_PCT) {
          statusText = `트레드 양호 · 접지력 100% 정상 (주기 ${meta.lifeKm}km · 주행 ${distKm}km)`;
        } else {
          const wetDrop = Math.round((1 - fx.wetGripMul) * 100);
          const dryDrop = Math.round((1 - fx.dryGripMul) * 100);
          statusText = `트레드 마모 · 빗길·눈길 접지 -${wetDrop}% / 마른 노면 -${dryDrop}% (주행 ${distKm}km)`;
        }
      } else if (pct >= WEAR_PLATEAU_PCT) {
        statusText = isElectric
          ? `구동계·패드 양호 · 출력·전비 100% 정상 (주기 ${meta.lifeKm}km · 주행 ${distKm}km)`
          : `오일 점도 양호 · 가속·연비 100% 정상 (주기 ${meta.lifeKm}km · 주행 ${distKm}km)`;
      } else {
        const accelDrop = Math.round((1 - fx.accelMul) * 100);
        const fuelExtra = Math.round((fx.fuelBurnMul - 1) * 100);
        statusText = `노후 진행 · 가속 -${accelDrop}% / ${isElectric ? '배터리' : '연료'} 소모 +${fuelExtra}% (주행 ${distKm}km)`;
      }

      const cls = !needs ? 'upg-owned' : canAfford ? '' : 'upg-locked';
      const tagClass = !needs ? 'active' : canAfford ? 'owned' : '';
      const tagText = !needs ? `✓ 새 ${meta.shortName}` : `${meta.actionLabel} ₩${meta.cost.toLocaleString()}`;

      return `
        <button class="garage-bike-btn ${cls}" data-consumable="${kind}" data-cost="${meta.cost}">
          <div class="gb-info" style="flex:1">
            <div class="gb-name">${meta.icon} ${meta.name} <span class="gb-stat-pill" style="color:${barColor}">수명 ${pct}%</span></div>
            <div class="gb-desc">${statusText}</div>
            <div class="consumable-bar-track">
              <div class="consumable-bar-fill" style="width:${pct}%;background:${barColor}"></div>
            </div>
          </div>
          <span class="gb-price-tag ${tagClass}">${tagText}</span>
        </button>
      `;
    })
    .join('');
}

export function garageBikeListHtml(garage: BikeGarageSave): string {
  return SCOOTER_MODEL_LIST.map((m) => {
    const isCurrent = garage.modelId === m.id;
    const isOwned = garage.ownedModels.includes(m.id);
    const cost = isOwned ? 0 : m.price;
    const badgeClass = isCurrent ? 'active' : isOwned ? 'owned' : '';
    const badgeText = isCurrent ? '✓ 탑승 중' : isOwned ? '무료 교체' : `₩${m.price.toLocaleString()}`;
    const fuelText = m.isElectric ? '⚡ EV 정숙모터' : m.fuelBurnMul < 0.7 ? '⛽ 초고연비' : '⛽ 표준 연비';
    return `
        <button class="garage-bike-btn ${isCurrent ? 'active' : ''}" data-bike-model="${m.id}" data-cost="${cost}">
          <div class="gb-info">
            <div class="gb-name">${m.icon} ${m.name}</div>
            <div class="gb-desc">${m.tagline}</div>
            <div class="gb-stats">
              <span class="gb-stat-pill">최고 ${m.maxKmh}km/h</span>
              <span class="gb-stat-pill">가속 ${Math.round(m.accelMul * 100)}%</span>
              <span class="gb-stat-pill">${fuelText}</span>
            </div>
          </div>
          <span class="gb-price-tag ${badgeClass}">${badgeText}</span>
        </button>
      `;
  }).join('');
}

export function garagePaintGridHtml(garage: BikeGarageSave): string {
  return SCOOTER_PAINT_LIST.map((p) => {
    const isCurrent = garage.paintId === p.id;
    const isOwned = garage.ownedPaints.includes(p.id);
    const cost = isOwned ? 0 : p.price;
    const priceTxt = isCurrent ? '적용 중' : isOwned ? '무료' : `₩${p.price.toLocaleString()}`;
    return `
        <button class="garage-paint-btn ${isCurrent ? 'active' : ''}" data-bike-paint="${p.id}" data-cost="${cost}">
          <span class="gp-swatch" style="background:${p.swatchHex}"></span>
          <span class="gp-meta">
            <span>${p.name}</span>
            <span class="gp-price">${priceTxt}</span>
          </span>
        </button>
      `;
  }).join('');
}

export function garageUpgradeListHtml(career: RiderCareerSave): string {
  return RIDER_UPGRADE_LIST.map((u) => {
    const owned = career.upgrades.includes(u.id);
    const canAfford = career.walletBalance >= u.price;
    const cls = owned ? 'upg-owned' : canAfford ? '' : 'upg-locked';
    const tagClass = owned ? 'active' : canAfford ? 'owned' : '';
    const tagText = owned ? '✓ 장착 완료' : `₩${u.price.toLocaleString()}`;
    return `
        <button class="garage-bike-btn ${cls}" data-upgrade-id="${u.id}" data-cost="${u.price}">
          <div class="gb-info">
            <div class="gb-name">${u.icon} ${u.name}</div>
            <div class="gb-desc">${u.shortDesc}</div>
            <div class="gb-stats">
              <span class="gb-stat-pill">${u.statBadge}</span>
            </div>
          </div>
          <span class="gb-price-tag ${tagClass}">${tagText}</span>
        </button>
      `;
  }).join('');
}
