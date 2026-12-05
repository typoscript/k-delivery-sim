import { GARAGE_VISIT_COUNTER, garageLevel } from '../../delivery/repairCredit';
/** Cargo box, repair shop, convenience store, daily report and mission bonus modals */
import type { DayDrop, DayRouteSnapshot } from '../../game/dayRoute';
import { drawDayRouteMap } from './dayRouteMap';
import { DISTRICT_SHORT_LABELS } from '../../data/suwonDistricts';
import type { ModalUi } from '../ModalUi';
import { CARGO_SLOT_COUNT, ClockOutResult, DailyFinanceLedger, DeliveryManager } from '../../delivery/DeliveryManager';
import type { TrayBagOption } from '../../delivery/bagMixup';
import { BikeGarageSave, SCOOTER_MODELS } from '../../vehicle/ScooterModels';
import { getBikeWear } from '../../vehicle/bikeMaintenance';
import { RiderCareerSave } from '../../delivery/RiderCareer';
import {
  cargoHandBanner,
  cargoSlotCardsHtml,
  dailyReportHtml,
  garageBikeListHtml,
  garageConsumableListHtml,
  garagePaintGridHtml,
  garageUpgradeListHtml,
  pickupTrayBagsHtml,
  repairCostFor,
  repairDiagHtml,
} from './modalViews';

/** Opens or refreshes the Scooter Rear Cargo Box 3-Slot Interactive UI */
export function openCargoBoxModal(host: ModalUi, delivery: DeliveryManager, playerX: number, playerZ: number): void {
  if (host.activeModal !== 'cargo') {
    host.closeAll();
    host.activeModal = 'cargo';
    host.cargoBackdrop.classList.remove('hidden');
  }
  host.renderCargoBoxSlots(delivery, playerX, playerZ);
}

export function renderCargoBoxSlots(host: ModalUi, delivery: DeliveryManager, playerX: number, playerZ: number): void {
  host.cargoTitle.textContent = `📦 오토바이 배달통 (${delivery.getLoadedCargoCount()} / ${CARGO_SLOT_COUNT}칸 적재)`;
  const carrying = delivery.getCarryingMission();
  const banner = cargoHandBanner(carrying);
  host.cargoHandBanner.className = banner.className;
  host.cargoHandBanner.innerHTML = banner.html;
  host.cargoSlotsList.innerHTML = cargoSlotCardsHtml(
    (i) => delivery.getCargoSlotMission(i),
    carrying,
    playerX,
    playerZ,
  );
}

export function openPickupTrayModal(
  host: ModalUi,
  shopName: string,
  shopEmoji: string,
  myOrderNumbers: string[],
  bags: TrayBagOption[],
  hasPhone: boolean,
): void {
  host.closeAll();
  host.activeModal = 'tray';
  host.trayBags = [...bags];
  host.trayTitle.textContent = `${shopEmoji} ${shopName} 픽업대 (${bags.length}개 봉투 대기)`;
  host.trayOrderHint.className = hasPhone ? 'cargo-hand-banner free' : 'cargo-hand-banner carrying';
  host.trayOrderHint.innerHTML = hasPhone
    ? `<div class="chb-top"><span>📱 내 주문번호: <b>${myOrderNumbers.map((n) => `#${n}`).join(', ')}</b></span><span class="chb-tag">전표 대조 필수</span></div>`
    : `<div class="chb-top"><span>📵 휴대폰 거치대 장착 중</span><span class="chb-tag">기억한 주문번호 선택</span></div>`;
  host.trayError.classList.add('hidden');
  host.trayBagsList.innerHTML = pickupTrayBagsHtml(bags);
  host.trayBackdrop.classList.remove('hidden');
}

export function showPickupTrayError(host: ModalUi, message: string): void {
  host.trayError.textContent = message;
  host.trayError.classList.remove('hidden');
  host.trayCard.classList.remove('fail-shake');
  void host.trayCard.offsetWidth;
  host.trayCard.classList.add('fail-shake');
}

export function openRepairModal(
  host: ModalUi,
  damageLevel: number,
  crashCount: number,
  garage: BikeGarageSave,
  career: RiderCareerSave,
): void {
  host.closeAll();
  host.activeModal = 'repair';
  host.renderRepairGarageContent(damageLevel, crashCount, garage, career);
  host.repairBackdrop.classList.remove('hidden');
}

export function renderRepairGarageContent(
  host: ModalUi,
  damageLevel: number,
  crashCount: number,
  garage: BikeGarageSave,
  career: RiderCareerSave,
): void {
  host.repairCost = repairCostFor(damageLevel);
  host.repairDiagBox.innerHTML = repairDiagHtml(damageLevel, crashCount);
  const needsRepair = damageLevel > 0;
  host.repairCostWrap.classList.toggle('hidden', !needsRepair);
  host.repairConfirmBtn.classList.toggle('hidden', !needsRepair);
  const debt = career.repairDebt ?? 0;
  if (needsRepair) {
    host.repairCostEl.textContent = `₩${host.repairCost.toLocaleString()}`;
    host.repairConfirmBtn.disabled = false;
    // short of money: the shop fixes it on credit (paid back from the next settlements) unless a debt is still open
    const short = career.walletBalance < host.repairCost;
    const level = garageLevel(career.lifetimeCounters?.[GARAGE_VISIT_COUNTER] ?? 0);
    const owed = host.repairCost - Math.max(0, Math.floor(career.walletBalance / 100) * 100);
    host.repairConfirmBtn.textContent = !short
      ? '🔧 수리 및 결제 완료 (E / Enter)'
      : debt > 0
        ? `💳 잔액 부족 · 외상 ₩${debt.toLocaleString()}을 먼저 갚아야 해요`
        : owed > level.limit
          ? `💳 잔액 부족 · 외상 한도 ₩${level.limit.toLocaleString()} 초과 (${level.label})`
          : `🧾 외상으로 수리 (지갑 ₩${Math.max(0, career.walletBalance).toLocaleString()} + 외상, Enter)`;
  }
  const wear = getBikeWear(garage);
  const spec = SCOOTER_MODELS[garage.modelId];
  host.repairOdometerChip.textContent = `${spec.shortBadge} 누적 ${(wear.odometerM / 1000).toFixed(1)}km`;
  host.repairConsumableList.innerHTML = garageConsumableListHtml(garage, career);
  host.repairBikeList.innerHTML = garageBikeListHtml(garage);
  host.repairPaintGrid.innerHTML = garagePaintGridHtml(garage);
  const lv = garageLevel(career.lifetimeCounters?.[GARAGE_VISIT_COUNTER] ?? 0);
  host.repairWalletChip.textContent = `지갑 ₩${career.walletBalance.toLocaleString()}${debt > 0 ? ` · 외상 ₩${debt.toLocaleString()}` : ''} · ${lv.label} (외상 한도 ₩${lv.limit.toLocaleString()})`;
  host.repairUpgradeList.innerHTML = garageUpgradeListHtml(career);
}

export function openConvenienceModal(host: ModalUi, staminaPct: number, batteryPct: number): void {
  host.closeAll();
  host.activeModal = 'convenience';
  host.cvsStatusBar.textContent = `현재 체력 ${Math.round(staminaPct)}% · 스마트폰 배터리 ${Math.round(batteryPct)}%`;
  host.cvsBackdrop.classList.remove('hidden');
}

/**
 * Daily settlement report. With `clockOut` it is the end-of-shift receipt: today's goals and the
 * clock-out bonus are listed and the button starts the next working day.
 */
/** The day's route and drops for the clock-out statement map */
export interface DayMap {
  route: DayRouteSnapshot;
  drops: DayDrop[];
}

export function openDailyReportModal(host: ModalUi, ledger: DailyFinanceLedger, clockOut?: ClockOutResult, dayMap?: DayMap): void {
  host.closeAll();
  host.activeModal = 'daily_report';
  host.reportOkBtn.textContent = clockOut ? `🌅 ${clockOut.nextDay}일차 출근하기` : '확인 (Esc)';
  host.reportTitleEl.textContent = clockOut
    ? `🏁 ${clockOut.day}일차 퇴근 정산 명세서`
    : `🧾 배민커넥트 ${ledger.shiftDay}일차 정산 명세서`;
  host.reportBody.innerHTML = dailyReportHtml(ledger, clockOut) + (clockOut && dayMap ? dayRouteSectionHtml(dayMap) : '');
  const canvas = host.reportBody.querySelector<HTMLCanvasElement>('#rep-route-map');
  if (canvas && dayMap && !drawDayRouteMap(canvas, dayMap.route, dayMap.drops)) canvas.closest('.rep-route')?.remove();

  host.reportBackdrop.classList.remove('hidden');
}

export function showMissionBonusPopup(
  host: ModalUi,
  goalTitle: string,
  bonusAmount: number,
  totalWallet: number,
): void {
  host.closeAll();
  host.activeModal = 'mission_bonus';
  host.mbTitleEl.textContent = goalTitle;
  host.mbAmountEl.textContent = `+₩${bonusAmount.toLocaleString()} 보너스 지급!`;
  host.mbWalletEl.textContent = `지갑 잔고에 즉시 반영되었습니다 (현재 ₩${totalWallet.toLocaleString()})`;
  host.missionBonusBackdrop.classList.remove('hidden');
}

/** "🗺️ 오늘 다닌 길" section: the canvas (drawn after insertion) and the day's distance / drops / districts */
export function dayRouteSectionHtml(map: DayMap): string {
  const km = (map.route.distanceM / 1000).toFixed(1);
  const names = map.route.districts.map((d) => DISTRICT_SHORT_LABELS[d as keyof typeof DISTRICT_SHORT_LABELS] ?? d);
  return `
      <div class="rep-section rep-route">
        <div class="rep-sec-title">🗺️ 오늘 다닌 길</div>
        <canvas id="rep-route-map" width="440" height="260"></canvas>
        <div class="rep-line"><span>🛵 이동 거리</span><span>${km}km</span></div>
        <div class="rep-line"><span>📦 배달한 곳</span><span>${map.drops.length}곳 (지도의 번호 순서)</span></div>
        <div class="rep-line"><span>📍 들른 구역</span><span>${names.length}곳${names.length ? ` · ${names.join(' · ')}` : ''}</span></div>
      </div>`;
}
