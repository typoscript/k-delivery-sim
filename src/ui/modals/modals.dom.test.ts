// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { loadGamePageDom } from '../../test/domFixture';
import { ModalUi, ModalCallbacks } from '../ModalUi';
import { DeliveryManager, REPAIR_COST_PER_DAMAGE_STAGE } from '../../delivery/DeliveryManager';
import { RIDER_UPGRADE_LIST, RiderCareerSave } from '../../delivery/RiderCareer';
import { BikeGarageSave, SCOOTER_MODEL_LIST } from '../../vehicle/ScooterModels';
import { OIL_CHANGE_COST, TIRE_REPLACE_COST } from '../../vehicle/bikeMaintenance';
import { modalCallbacks } from '../../game/app/modalCallbacks';
import type { AppRefs } from '../../game/app/appRefs';
import { DeliveryLocation } from '../../types';

/** Records every callback call as [name, ...args] */
function recordingCallbacks(log: unknown[][]): ModalCallbacks {
  return new Proxy({} as ModalCallbacks, {
    get:
      (_t, k) =>
      (...args: unknown[]) =>
        log.push([k, ...args]),
  });
}

const career = (wallet: number): RiderCareerSave => ({
  walletBalance: wallet,
  lifetimeCompleted: 0,
  riderRating: 5,
  upgrades: [],
  reviews: [],
  shopPickupCounts: {},
  customerDeliveryCounts: {},
  shopNames: {},
});
const garage = (wear?: BikeGarageSave['wear']): BikeGarageSave => ({
  modelId: SCOOTER_MODEL_LIST[0].id,
  paintId: 'mint' as never,
  ownedModels: [SCOOTER_MODEL_LIST[0].id],
  ownedPaints: [],
  ...(wear ? { wear } : {}),
});
const key = (k: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key: k, code: k === ' ' ? 'Space' : `Key${k.toUpperCase()}`, ...init });
const shown = (id: string) => !document.getElementById(id)!.classList.contains('hidden');

describe('service modals (DOM)', () => {
  let log: unknown[][];
  let ui: ModalUi;
  beforeEach(() => {
    loadGamePageDom();
    log = [];
    ui = new ModalUi(recordingCallbacks(log));
  });

  it('repair shop: shows the damage price, the confirm button pays it and closes; nothing to fix hides it', () => {
    ui.openRepairModal(2, 3, garage(), career(50_000));
    expect(ui.activeModal).toBe('repair');
    expect(shown('repair-modal')).toBe(true);
    expect(ui.repairCostEl.textContent).toBe(`₩${(2 * REPAIR_COST_PER_DAMAGE_STAGE).toLocaleString()}`);
    expect(ui.repairWalletChip.textContent).toContain('50,000');
    ui.repairConfirmBtn.click();
    expect(log).toEqual([['onRepairConfirm', 2 * REPAIR_COST_PER_DAMAGE_STAGE]]);
    expect(ui.activeModal).toBe('none');
    expect(ui.repairBackdrop.classList.contains('hidden')).toBe(true);

    ui.openRepairModal(0, 0, garage(), career(50_000));
    expect(ui.repairConfirmBtn.classList.contains('hidden')).toBe(true);
    // Enter does not charge a repair when there is nothing to repair
    ui.handleKeyDown(key('Enter'));
    expect(log).toHaveLength(1);
  });

  it('repair shop: upgrade and bike buttons pass their price; the modal stays open', () => {
    ui.openRepairModal(0, 0, garage(), career(0));
    const upg = ui.repairUpgradeList.querySelector<HTMLButtonElement>(
      `[data-upgrade-id="${RIDER_UPGRADE_LIST[0].id}"]`,
    )!;
    upg.click();
    expect(log[0]).toEqual(['onBuyUpgrade', RIDER_UPGRADE_LIST[0].id, RIDER_UPGRADE_LIST[0].price]);
    const bike = ui.repairBikeList.querySelector<HTMLButtonElement>(`[data-bike-model="${SCOOTER_MODEL_LIST[1].id}"]`)!;
    bike.click();
    expect(log[1]).toEqual(['onSelectBikeModel', SCOOTER_MODEL_LIST[1].id, Number(bike.dataset.cost)]);
    const tires = ui.repairConsumableList.querySelector<HTMLButtonElement>('[data-consumable="tires"]')!;
    const oil = ui.repairConsumableList.querySelector<HTMLButtonElement>('[data-consumable="oil"]')!;
    tires.click();
    oil.click();
    expect(log[2]).toEqual(['onReplaceConsumable', 'tires', TIRE_REPLACE_COST]);
    expect(log[3]).toEqual(['onReplaceConsumable', 'oil', OIL_CHANGE_COST]);
    expect(ui.activeModal).toBe('repair');
  });

  it('convenience store: item buttons and number keys buy at the same prices; Esc closes', () => {
    ui.openConvenienceModal(40, 70);
    expect(ui.cvsStatusBar.textContent).toContain('체력 40%');
    const buttons = [...ui.cvsBackdrop.querySelectorAll<HTMLButtonElement>('button[data-item]')];
    const priceOf = Object.fromEntries(buttons.map((b) => [b.dataset.item!, Number(b.dataset.cost)]));
    expect(Object.keys(priceOf).sort()).toEqual(['energy_drink', 'iced_coffee', 'ion_drink', 'power_bank']);

    buttons.find((b) => b.dataset.item === 'iced_coffee')!.click();
    expect(log.pop()).toEqual(['onConvenienceBuy', 'iced_coffee', priceOf.iced_coffee]);
    expect(ui.activeModal).toBe('none');

    // keys 1-4 charge exactly what the buttons show
    const keyItems = ['energy_drink', 'iced_coffee', 'power_bank', 'ion_drink'];
    keyItems.forEach((item, i) => {
      ui.openConvenienceModal(40, 70);
      expect(ui.handleKeyDown(key(String(i + 1)))).toBe(true);
      expect(log.pop()).toEqual(['onConvenienceBuy', item, priceOf[item]]);
    });

    ui.openConvenienceModal(40, 70);
    ui.handleKeyDown(key('Escape'));
    expect(ui.activeModal).toBe('none');
    expect(log).toHaveLength(0);
  });

  it('a held key (auto-repeat) never buys or closes', () => {
    ui.openConvenienceModal(40, 70);
    expect(ui.handleKeyDown(key('1', { repeat: true }))).toBe(true);
    expect(ui.handleKeyDown(key('Escape', { repeat: true }))).toBe(true);
    expect(ui.activeModal).toBe('convenience');
    expect(log).toHaveLength(0);
  });

  it('settlement: shows the earnings, confirm (button or Enter) closes and returns to the corridor', () => {
    const loc = (id: string, x: number, type: 'shop' | 'residential'): DeliveryLocation => ({
      id,
      name: id,
      x,
      z: 0,
      type,
      emoji: '',
      menus: type === 'shop' ? ['제육볶음 정식'] : undefined,
    });
    const dm = new DeliveryManager([loc('s1', 0, 'shop'), loc('s2', 40, 'shop'), loc('r1', 300, 'residential')]);
    const o = dm.availableOrders[0];
    dm.acceptOrder(o.id);
    dm.completePosPickup(o.id, false);
    dm.loadFoodIntoCargoSlot(0);
    dm.unloadFoodFromCargoSlot(0);
    dm.unlockLobbyDoor(o.id);
    dm.enterCorridor(o.id);
    dm.placeFoodAtDoor();
    const result = dm.completePhotoSettlement()!;

    ui.showSettlement(result, 'data:image/png;base64,');
    expect(ui.activeModal).toBe('settlement');
    expect(ui.isBlockingMovement()).toBe(true);
    expect(ui.settlementTotal.textContent).toBe(`+₩${result.earned.toLocaleString()}`);
    expect(ui.settlementRoute.textContent).toContain(`#${result.order.orderNumber}`);
    document.getElementById('settlement-ok-btn')!.click();
    expect(log).toEqual([['onSettlementClose']]);
    expect(ui.activeModal).toBe('none');

    ui.showSettlement(result, 'data:image/png;base64,');
    ui.handleKeyDown(key('Enter', { repeat: true })); // held from the shutter: ignored
    expect(ui.activeModal).toBe('settlement');
    ui.handleKeyDown(key('Enter'));
    expect(log).toEqual([['onSettlementClose'], ['onSettlementClose']]);
  });

  it('pickup tray & camera wrong-bag UI: selects receipt bags by key/click and recovers wrong doorstep bag', () => {
    const bags = [
      { bagId: 'decoy:0', orderNumber: 'K-48', menuName: '김치찌개', isMine: false, missionId: null },
      { bagId: 'ord-1', orderNumber: 'A-12', menuName: '제육볶음', isMine: true, missionId: 'ord-1' },
    ];
    ui.openPickupTrayModal('황금식당', '🍱', ['A-12'], bags, true);
    expect(ui.activeModal).toBe('tray');
    expect(ui.trayOrderHint.textContent).toContain('#A-12');
    ui.handleKeyDown(key('1'));
    expect(log.pop()).toEqual(['onSelectTrayBag', bags[0]]);
    ui.showPickupTrayError('다른 기사님 봉투입니다!');
    expect(ui.trayError.classList.contains('hidden')).toBe(false);

    ui.trayBagsList.querySelectorAll<HTMLButtonElement>('button[data-tray-idx]')[1].click();
    expect(log.pop()).toEqual(['onSelectTrayBag', bags[1]]);

    // Camera viewfinder wrong-bag chip & recovery button / key
    const loc = (id: string, x: number, type: 'shop' | 'residential'): DeliveryLocation => ({
      id,
      name: id,
      x,
      z: 0,
      type,
      emoji: '',
      menus: type === 'shop' ? ['제육볶음 정식'] : undefined,
    });
    const dm = new DeliveryManager([loc('s1', 0, 'shop'), loc('s2', 40, 'shop'), loc('r1', 300, 'residential')]);
    ui.openCameraViewfinder(dm.availableOrders[0]);
    ui.updateCameraProofStatus({
      valid: false,
      food: { inFrustum: true, inCenterZone: true, valid: true, ndcX: 0, ndcY: 0 },
      plate: { inFrustum: true, inCenterZone: true, valid: true, ndcX: 0, ndcY: 0 },
      reason: '오배달 봉투 감지',
      wrongBag: { placedOrderNumber: 'B-07', expectedOrderNumber: 'A-12' },
    });
    expect(ui.vfChkFood.textContent).toContain('#B-07');
    expect(ui.cameraPickupWrongBtn.classList.contains('hidden')).toBe(false);
    ui.handleKeyDown(key('Escape'));
    expect(log.pop()).toEqual(['onPickupWrongDoorBag']);
  });
});

describe('purchases check the wallet (modal callbacks)', () => {
  /** AppRefs stand-in: every system method is recorded; the wallet holds `wallet`, an open repair debt `debt` */
  function refs(wallet: number, calls: string[], debt = 0, customGarage?: BikeGarageSave): AppRefs {
    const g = customGarage ?? garage();
    const sys = (name: string): unknown =>
      new Proxy(() => {}, {
        get: (_t, k) => {
          if (k === 'state') return { damageLevel: 0, crashCount: 0 };
          if (name === 'delivery' && k === 'totalEarnings') return wallet;
          if (name === 'delivery' && k === 'repairDebt') return debt;
          return sys(`${name}.${String(k)}`);
        },
        apply: () => {
          calls.push(name);
          return name.endsWith('hasUpgrade') ? false : name.endsWith('repairOnCredit') ? 'ok' : true;
        },
      });
    return new Proxy({} as AppRefs, {
      get: (_t, k) => {
        if (k === 'rejectIfInsufficientFunds')
          return (cost: number) => {
            calls.push(`reject?${cost}`);
            return cost > wallet;
          };
        if (k === 'bikeGarage') return g;
        return sys(String(k));
      },
    });
  }
  const charged = (calls: string[]) =>
    calls.filter((c) =>
      /record\w*Expense|buyUpgrade|repairVehicle|repairOnCredit|replaceConsumable|applyConvenienceDrink|rechargeBatteryFull/.test(c),
    );

  it('short of money: convenience store, upgrades, consumables and bikes are refused without charging', () => {
    const calls: string[] = [];
    const wornGarage = garage({ pcx: { odometerM: 20_000, tireDistM: 20_000, oilDistM: 15_000 } });
    const cb = modalCallbacks(refs(500, calls, 0, wornGarage));
    cb.onConvenienceBuy('energy_drink', 1500);
    cb.onBuyUpgrade(RIDER_UPGRADE_LIST[0].id, RIDER_UPGRADE_LIST[0].price);
    cb.onReplaceConsumable('tires', TIRE_REPLACE_COST);
    cb.onReplaceConsumable('oil', OIL_CHANGE_COST);
    cb.onSelectBikeModel(SCOOTER_MODEL_LIST[1].id, 90_000);
    expect(charged(calls)).toEqual([]);
    expect(calls.filter((c) => c.startsWith('reject?'))).toHaveLength(5);
  });

  it('consumables: skips fresh parts without charging, charges and replaces worn parts when funded', () => {
    const freshCalls: string[] = [];
    modalCallbacks(refs(100_000, freshCalls)).onReplaceConsumable('tires', TIRE_REPLACE_COST);
    expect(charged(freshCalls)).toEqual([]);

    const wornCalls: string[] = [];
    const wornGarage = garage({ pcx: { odometerM: 18_000, tireDistM: 18_000, oilDistM: 12_000 } });
    modalCallbacks(refs(100_000, wornCalls, 0, wornGarage)).onReplaceConsumable('oil', OIL_CHANGE_COST);
    expect(charged(wornCalls)).toEqual(['delivery.recordRepairExpense', 'scooterPhysics.replaceConsumable']);
    expect(wornGarage.wear?.pcx?.oilDistM).toBe(0);
    expect(wornGarage.wear?.pcx?.tireDistM).toBe(18_000);
  });

  it('short of money the repair goes on credit (외상), but not while a debt is still open', () => {
    const calls: string[] = [];
    modalCallbacks(refs(500, calls)).onRepairConfirm(2 * REPAIR_COST_PER_DAMAGE_STAGE);
    expect(charged(calls)).toEqual(['delivery.repairOnCredit', 'scooterPhysics.repairVehicle']);
    const owing: string[] = [];
    modalCallbacks(refs(500, owing, 9_000)).onRepairConfirm(2 * REPAIR_COST_PER_DAMAGE_STAGE);
    expect(charged(owing)).toEqual([]);
    expect(owing).toContain(`reject?${2 * REPAIR_COST_PER_DAMAGE_STAGE}`);
  });

  it('with enough money the purchase goes through', () => {
    const calls: string[] = [];
    const cb = modalCallbacks(refs(1_000_000, calls));
    cb.onRepairConfirm(2 * REPAIR_COST_PER_DAMAGE_STAGE);
    cb.onConvenienceBuy('power_bank', 2000);
    expect(charged(calls)).toEqual([
      'scooterPhysics.repairVehicle',
      'delivery.recordRepairExpense',
      'delivery.recordConvenienceExpense',
      'hud.phoneMap.rechargeBatteryFull',
    ]);
  });

  it('repair shop: short of money the button offers credit, an open debt shows on the wallet chip', () => {
    loadGamePageDom();
    const ui = new ModalUi(recordingCallbacks([]));
    ui.openRepairModal(2, 3, garage(), career(3_000));
    expect(ui.repairConfirmBtn.textContent).toContain('외상으로 수리');
    ui.openRepairModal(2, 3, garage(), { ...career(3_000), repairDebt: 7_000 });
    expect(ui.repairWalletChip.textContent).toContain('외상 ₩7,000');
    expect(ui.repairConfirmBtn.textContent).toContain('먼저 갚아야');
    ui.openRepairModal(2, 3, garage(), career(1_000_000));
    expect(ui.repairConfirmBtn.textContent).toContain('수리 및 결제');
  });
});
