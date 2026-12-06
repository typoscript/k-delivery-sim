import * as THREE from 'three';
import { GameContext } from './GameContext';
import { setWeatherMode } from './clockSync';
import { BikeGarageSave } from '../vehicle/ScooterModels';
import type { InteractEnv } from './interact/interactEnv';
import { interactServiceStations } from './interact/serviceStations';
import { interactInCorridor } from './interact/corridorInteract';
import { interactOutdoors } from './interact/outdoorInteract';
import {
  enterElevatorToCorridor as enterCorridorFn,
  exitCorridorToStreet as exitCorridorFn,
  pickupWrongDoorBag,
  useEmergencyStairsUp as useEmergencyStairsUpFn,
} from './flow/corridorFlow';
import {
  finalizeCorridorSettlement as finalizeSettlementFn,
  handleRiversideHandoff as riversideHandoffFn,
  handleSettlementClose as settlementCloseFn,
  takeDeliveryPhoto,
} from './flow/settlementFlow';
import { handleCargoSlotAction as cargoSlotActionFn, selectTrayBag } from './flow/cargoFlow';

/** Mutable delivery-flow state shared with the game loop and modal callbacks */
export interface DeliveryFlowState {
  /** MEET_FACE: the customer NPC has taken the food bag from the rider's hand */
  npcTookFoodBag: boolean;
  /** Daily goal bonus popup shown once the settlement receipt is closed */
  pendingMissionBonusPopup: { title: string; bonus: number; totalWallet: number } | null;
  /** The open settlement is a riverside hand-over (outdoors: no corridor to walk out of) */
  riversideHandoff?: boolean;
}

export interface DeliveryFlowDeps {
  /** Saved scooter model / paint (shown at the repair shop) */
  bikeGarage: BikeGarageSave;
}

/**
 * Player-driven delivery flow handlers (facade over ./flow/* and ./interact/*):
 * context [E] interaction, corridor enter / exit, proof photo & settlement, cargo slots,
 * call offers, phone placement / zoom and manual weather cycling.
 */
export function createDeliveryFlow(ctx: GameContext, deps: DeliveryFlowDeps) {
  const { weather, delivery, dispatch, scooterMesh, playerCtrl, audio, hud, modalUi, handheldPhone3D } = ctx;
  const { bikeGarage } = deps;
  const state: DeliveryFlowState = { npcTookFoodBag: false, pendingMissionBonusPopup: null };

  const tmpCargoPos = new THREE.Vector3();

  const isPlayerNearCargoBox = (): boolean => {
    if (playerCtrl.state.inCorridor || playerCtrl.state.mode !== 'on_foot') return false;
    scooterMesh.getCargoBoxWorldPosition(tmpCargoPos);
    return Math.hypot(playerCtrl.state.x - tmpCargoPos.x, playerCtrl.state.z - tmpCargoPos.z) <= 2.4;
  };

  const playerHasPhonePhysically = (): boolean => {
    return hud.phoneMap.placement !== 'mounted' || playerCtrl.state.mode === 'riding';
  };

  const enterElevatorToCorridor = (missionId: string) => enterCorridorFn(ctx, missionId);
  const useEmergencyStairsUp = () => useEmergencyStairsUpFn(ctx);
  const exitCorridorToStreet = (viaEmergencyStairs = false) => exitCorridorFn(ctx, viaEmergencyStairs);
  const finalizeCorridorSettlement = () => finalizeSettlementFn(ctx, state);
  const handleTakeDeliveryPhoto = () => takeDeliveryPhoto(ctx, state);
  const handlePickupWrongDoorBag = () => pickupWrongDoorBag(ctx);
  const handleSelectTrayBag = (bag: { orderNumber: string; menuName: string; isMine: boolean; missionId: string | null }) =>
    selectTrayBag(ctx, bag);
  const handleCargoSlotAction = (slotIndex: number) => cargoSlotActionFn(ctx, slotIndex);
  const handleRiversideHandoff = (missionId: string) => riversideHandoffFn(ctx, state, missionId);
  const handleSettlementClose = () => settlementCloseFn(ctx, state);

  const env: InteractEnv = {
    ctx,
    state,
    bikeGarage,
    isPlayerNearCargoBox,
    playerHasPhonePhysically,
    enterElevatorToCorridor,
    useEmergencyStairsUp,
    exitCorridorToStreet,
    finalizeCorridorSettlement,
    handleTakeDeliveryPhoto,
    handleRiversideHandoff,
  };

  /** The context [E] key: service stations, then (with deliveries) the corridor or the outdoor spots */
  const handleContextInteract = () => {
    if (interactServiceStations(env)) return;
    if (delivery.activeMissions.length === 0) {
      hud.showToast('진행 중인 배달이 없습니다 ([Tab] → [V]로 최대 3건 콜 수락)');
      return;
    }
    if (playerCtrl.state.inCorridor) interactInCorridor(env);
    else interactOutdoors(env);
  };

  const tryAcceptIncomingOffer = (fromDirect3DTouch = false): boolean => {
    if (!dispatch.activeOffer) return false;
    // Touch-only smartphone interaction: accept ONLY via zoomed screen click OR direct 3D phone screen UV touch!
    if (!hud.phoneMap.isZoomed && !fromDirect3DTouch) return false;

    const accepted = dispatch.acceptCurrentOffer(delivery);
    if (!accepted) return false;

    audio.playChime('accept');
    if (accepted.type === 'SINGLE') {
      const o = accepted.orders[0];
      hud.showToast(
        `🚀 한집배달 수락! ${o.shop.emoji} ${o.shop.name} [#${o.orderNumber}] · ₩${accepted.totalFee.toLocaleString()} (제한 300초)`,
        4200,
      );
    } else {
      const codes = accepted.orders.map((o) => `#${o.orderNumber}`).join(', ');
      hud.showToast(
        `🛵 알뜰배달 2건 수락! [${codes}] · ₩${accepted.totalFee.toLocaleString()} (탑박스 2슬롯 분할 · 500초)`,
        4400,
      );
    }
    return true;
  };

  const handleRejectIncomingOffer = () => {
    const rejected = dispatch.rejectCurrentOffer();
    if (rejected) {
      audio.playDispatchExpiredSound();
      hud.showToast('신규 콜을 거절했습니다 (10초 쿨다운 후 새 콜 배정)', 3000);
    }
  };

  const handleTogglePhone = () => {
    if (playerCtrl.state.mode === 'knockdown' || modalUi.activeModal !== 'none') return;

    const isRiding = playerCtrl.state.mode === 'riding';
    const nearScooter = !playerCtrl.state.inCorridor && playerCtrl.state.canMountScooter;
    const res = hud.togglePhonePlacement(isRiding, nearScooter);

    if (res.anim === 'mount') {
      handheldPhone3D.startMountAnimation();
    } else if (res.anim === 'unmount') {
      scooterMesh.setPhoneMounted(false);
      handheldPhone3D.startUnmountAnimation();
    }
    hud.showToast(res.message, 2600);
  };

  const handleTogglePhoneZoom = () => {
    if (playerCtrl.state.mode === 'knockdown' || modalUi.activeModal !== 'none') return;

    const res = hud.togglePhoneZoom(playerCtrl.state.mode === 'riding');
    hud.showToast(res.message, 2400);
  };

  const handleCycleWeather = () => {
    const order = ['clear', 'cloudy', 'rain', 'snow'] as const;
    setWeatherMode(ctx, order[(order.indexOf(weather.mode) + 1) % order.length], 'manual');
  };

  return {
    state,
    isPlayerNearCargoBox,
    playerHasPhonePhysically,
    enterElevatorToCorridor,
    useEmergencyStairsUp,
    exitCorridorToStreet,
    finalizeCorridorSettlement,
    handleTakeDeliveryPhoto,
    handlePickupWrongDoorBag,
    handleSelectTrayBag,
    handleCargoSlotAction,
    handleContextInteract,
    tryAcceptIncomingOffer,
    handleRejectIncomingOffer,
    handleTogglePhone,
    handleTogglePhoneZoom,
    handleCycleWeather,
    handleSettlementClose,
  };
}

export type DeliveryFlow = ReturnType<typeof createDeliveryFlow>;
