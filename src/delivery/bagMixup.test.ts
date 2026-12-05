import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DeliveryManager } from './DeliveryManager';
import { MIXUP_CLAIM_DEDUCTION } from './bagMixup';
import { demandPhaseAt } from '../game/GameClock';
import { DeliveryLocation } from '../types';
import { validateDeliveryPhotoFrame } from '../camera/PhotoProofValidator';
import { ledgerExpenseLines, ledgerIncomeLines, settlementLines } from '../ui/receiptLines';

const loc = (
  id: string,
  x: number,
  z: number,
  type: 'shop' | 'residential',
  extra: Partial<DeliveryLocation> = {},
): DeliveryLocation => ({
  id,
  name: id,
  x,
  z,
  type,
  emoji: type === 'shop' ? '🍗' : '🏢',
  menus: type === 'shop' ? ['후라이드 치킨', '양념 치킨', '간장 치킨'] : undefined,
  ...extra,
});

const LOCATIONS = [
  loc('shop1', 0, 0, 'shop'),
  loc('shop2', 40, 0, 'shop'),
  loc('aptA', 300, 0, 'residential', { name: '광교 아이파크' }),
  loc('aptB', 0, 400, 'residential', { name: '인계 래미안' }),
];

describe('store pickup multi-bag tray verification', () => {
  it('spawns 3 deterministic receipt bags (mine + decoys) during peak rush and tracks multi-bag shops', () => {
    const dm = new DeliveryManager(LOCATIONS);
    dm.setDemandPhase(demandPhaseAt(12 * 60)); // lunch peak
    const order = dm.availableOrders[0];
    dm.acceptOrder(order.id);
    const res = dm.completePosPickup(order.id, true)!;
    expect(res.status).toBe('cooking');
    dm.stepTimers(res.waitSec + 1);

    const bags = dm.getPickupTrayBags(order.shop.id);
    expect(bags).toHaveLength(3);
    // Deterministic across repeated opens
    expect(dm.getPickupTrayBags(order.shop.id)).toEqual(bags);
    expect(bags.filter((b) => b.isMine)).toHaveLength(1);
    expect(bags.find((b) => b.isMine)!.missionId).toBe(order.id);
    expect(bags.filter((b) => !b.isMine)).toHaveLength(2);
    // All order numbers on the tray are distinct
    expect(new Set(bags.map((b) => b.orderNumber)).size).toBe(3);
    expect(dm.getMultiBagReadyShopIds().has(order.shop.id)).toBe(true);
  });

  it('includes both of the rider’s ready orders when 2 orders finish cooking at the same shop', () => {
    const dm = new DeliveryManager(LOCATIONS);
    // Force two orders from shop1
    const o1 = { ...dm.availableOrders[0], id: 'ord-1', orderNumber: 'A-11', shop: LOCATIONS[0], customer: LOCATIONS[2] };
    const o2 = { ...dm.availableOrders[1], id: 'ord-2', orderNumber: 'B-22', shop: LOCATIONS[0], customer: LOCATIONS[3] };
    dm.acceptDispatchedOffer([o1, o2]);
    const r1 = dm.completePosPickup(o1.id, true)!;
    const r2 = dm.completePosPickup(o2.id, true)!;
    dm.stepTimers(Math.max(r1.waitSec, r2.waitSec) + 1);

    const bags = dm.getPickupTrayBags(LOCATIONS[0].id);
    expect(bags.filter((b) => b.isMine).map((b) => b.orderNumber).sort()).toEqual(['A-11', 'B-22']);
    expect(bags.length).toBeGreaterThanOrEqual(2);
  });
});

describe('multi-order wrong-bag mix-up & recovery flow', () => {
  function setupTwoLoadedOrders() {
    const dm = new DeliveryManager(LOCATIONS);
    const oA = {
      ...dm.availableOrders[0],
      id: 'ord-A',
      orderNumber: 'A-12',
      shop: LOCATIONS[0],
      customer: LOCATIONS[2],
      unitNumber: '1402호',
      deliveryInstruction: 'PHOTO_DOOR' as const,
    };
    const oB = {
      ...dm.availableOrders[1],
      id: 'ord-B',
      orderNumber: 'B-07',
      shop: LOCATIONS[1],
      customer: LOCATIONS[3],
      unitNumber: '503호',
      deliveryInstruction: 'MEET_FACE' as const,
    };
    dm.acceptDispatchedOffer([oA, oB]);
    dm.completePosPickup(oA.id, false);
    dm.loadFoodIntoCargoSlot(0);
    dm.completePosPickup(oB.id, false);
    dm.loadFoodIntoCargoSlot(1);
    return { dm, oA, oB };
  }

  it('lets the rider enter A’s building with B’s bag, blocks photo settlement, and recovers cleanly via cargo swap', () => {
    const { dm, oA, oB } = setupTwoLoadedOrders();
    // Rider accidentally unloads slot 1 (Order B) while parked outside Customer A!
    const unloadedB = dm.unloadFoodFromCargoSlot(1)!;
    expect(unloadedB.order.id).toBe(oB.id);

    const visit = dm.getCustomerLobbyVisit(oA.customer.x, oA.customer.z);
    expect(visit?.kind).toBe('wrong_bag');
    expect(visit?.carried.order.id).toBe(oB.id);
    expect(visit?.target.order.id).toBe(oA.id);

    // Unlock Customer A's lobby and ride up to A's corridor while holding B's bag
    expect(dm.unlockLobbyDoor(oA.id)?.order.id).toBe(oA.id);
    expect(dm.getMissionById(oA.id)!.phase).toBe('cargo_loaded'); // A is still safely in slot 0!
    expect(dm.enterCorridor(oA.id)?.order.id).toBe(oB.id);
    expect(dm.getCorridorMission()?.order.id).toBe(oB.id);
    expect(dm.getCorridorTargetMission()?.order.id).toBe(oA.id);

    // Cannot cancel A while inside A's building with B
    expect(dm.cancelMission(oA.id)).toBeNull();

    // Place B's bag at A's door -> PhotoProofValidator flags the wrong bag slip even when framed centered!
    dm.placeFoodAtDoor();
    const cam = new THREE.PerspectiveCamera(68, 1, 0.1, 100);
    cam.position.set(0, 1.4, 2.2);
    cam.lookAt(0, 1.0, 0);
    const bagMesh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25));
    bagMesh.position.set(0, 0.5, 0);
    const plateMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.05));
    plateMesh.position.set(0, 1.45, 0);

    const okFrame = validateDeliveryPhotoFrame(cam, bagMesh, plateMesh);
    expect(okFrame.valid).toBe(true);
    const badSlip = validateDeliveryPhotoFrame(cam, bagMesh, plateMesh, {
      placedOrderNumber: oB.orderNumber,
      expectedOrderNumber: oA.orderNumber,
    });
    expect(badSlip.valid).toBe(false);
    expect(badSlip.wrongBag).toEqual({ placedOrderNumber: 'B-07', expectedOrderNumber: 'A-12' });
    // Domain settlement also refuses a wrong-bag corridor mission
    expect(dm.completePhotoSettlement()).toBeNull();

    // Pick B's bag back up and ride down the elevator to 1F
    expect(dm.returnWrongBagFromCorridor()?.order.id).toBe(oB.id);
    expect(dm.isCarryingFood()).toBe(true); // 3D bag stays in hand on the elevator down
    dm.finishAfterCorridorExit();

    // B is NOT deleted — back on 1F in `carrying_to_lobby`, ready to re-load into cargo slot 1!
    const bAfter = dm.getMissionById(oB.id)!;
    expect(bAfter.phase).toBe('carrying_to_lobby');
    expect(bAfter.wrongTargetId).toBeUndefined();
    expect(dm.loadFoodIntoCargoSlot(1)?.order.id).toBe(oB.id);

    // Now unload A from slot 0 and complete A properly (PHOTO_DOOR caught it before customer claim -> ₩0 deduction)
    dm.unloadFoodFromCargoSlot(0);
    dm.unlockLobbyDoor(oA.id);
    dm.enterCorridor(oA.id);
    dm.placeFoodAtDoor();
    const settledA = dm.completePhotoSettlement()!;
    expect(settledA.order.id).toBe(oA.id);
    expect(settledA.mixupDeduction).toBeUndefined();
    dm.finishAfterCorridorExit();
  });

  it('records a customer messenger claim (-₩1,000 + review tag) when a wrong bag is shown in KNOCK/MEET/riverside', () => {
    const { dm, oA, oB } = setupTwoLoadedOrders();
    const mA = dm.getMissionById(oA.id)!;
    const mB = dm.getMissionById(oB.id)!;

    expect(dm.recordMixupClaim(mA, mB)).toBe(true);
    expect(dm.recordMixupClaim(mA, mB)).toBe(false); // idempotent once claimed
    const thread = dm.messenger.get(`c:${oA.id}`)!;
    expect(thread.messages.at(-1)!.text).toContain('#B-07');
    expect(thread.messages.at(-1)!.text).toContain('#A-12');

    // Deliver A after swapping to the right bag -> settlement deducts MIXUP_CLAIM_DEDUCTION and sums match ledger
    dm.unloadFoodFromCargoSlot(0);
    dm.unlockLobbyDoor(oA.id);
    dm.enterCorridor(oA.id);
    dm.placeFoodAtDoor();
    const r = dm.completePhotoSettlement()!;
    expect(r.mixupDeduction).toBe(MIXUP_CLAIM_DEDUCTION);
    expect(r.review.tags).toContain('#봉투혼동주의');
    expect(r.review.stars).toBeLessThanOrEqual(3);

    const sum = (lines: { amount: number }[]) => lines.reduce((s, l) => s + l.amount, 0);
    expect(sum(settlementLines(r))).toBe(r.earned);
    const ledger = dm.getDailyLedger();
    expect(sum(ledgerIncomeLines(ledger)) + sum(ledgerExpenseLines(ledger))).toBe(ledger.netProfit);
  });
});
