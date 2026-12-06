/** Multi-bag pickup tray slip check & 3-slot scooter cargo box loading / unloading */
import { GameContext } from '../GameContext';

export function selectTrayBag(
  ctx: GameContext,
  bag: { orderNumber: string; menuName: string; isMine: boolean; missionId: string | null },
): void {
  const { delivery, audio, hud, modalUi } = ctx;
  if (!bag.isMine || !bag.missionId) {
    audio.playKeypadBeep(false);
    modalUi.showPickupTrayError(
      `🚨 사장님: "잠깐만요 기사님! #${bag.orderNumber} (${bag.menuName}) 봉투는 다른 기사님 콜이에요! 전표 번호 다시 확인해 주세요!"`,
    );
    return;
  }
  const collected = delivery.collectReadyPickup(bag.missionId);
  if (collected) {
    modalUi.closeAll();
    audio.playChime('pickup');
    hud.showToast(
      `🛍️ 영수증 확인 완료! [#${collected.order.orderNumber}] 수령 완료 — 오토바이 뒤편 배달통 [E]로 적재하세요`,
      3800,
    );
  }
}

export function handleCargoSlotAction(ctx: GameContext, slotIndex: number): void {
  const { delivery, scooterMesh, audio, hud, modalUi } = ctx;
  const carrying = delivery.getCarryingMission();
  const slotMission = delivery.getCargoSlotMission(slotIndex);

  if (slotMission === null) {
    if (!carrying) {
      hud.showToast(`슬롯 ${slotIndex + 1}은 비어 있습니다`);
      return;
    }
    const loaded = delivery.loadFoodIntoCargoSlot(slotIndex);
    if (loaded) {
      scooterMesh.triggerCargoBoxOpen();
      audio.playCargoBoxSound();
      modalUi.closeAll();
      hud.showToast(
        `📦 슬롯 ${slotIndex + 1}에 [#${loaded.order.orderNumber}] 적재 완료! (${loaded.order.customer.name} ${loaded.order.unitNumber})`,
        3600,
      );
    }
    return;
  }

  // Slot is occupied -> unload if hands are free
  if (carrying) {
    hud.showToast(
      `🚫 이미 [#${carrying.order.orderNumber}] 음식을 들고 있습니다! 빈 슬롯에 먼저 적재하세요`,
      3000,
    );
    return;
  }

  const unloaded = delivery.unloadFoodFromCargoSlot(slotIndex);
  if (unloaded) {
    scooterMesh.triggerCargoBoxOpen();
    audio.playCargoBoxSound();
    modalUi.closeAll();
    hud.showToast(
      `🛍️ 슬롯 ${slotIndex + 1}에서 [#${unloaded.order.orderNumber}] 꺼냄 → ${unloaded.order.customer.name} ${unloaded.order.unitNumber} (PIN ${unloaded.order.doorPin})`,
      3800,
    );
  }
}
