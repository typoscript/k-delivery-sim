/** Parking enforcement each frame (game/parkingEnforcement): where the scooter stands while the rider is off it */
import type { GameContext } from '../GameContext';
import type { FrameState, LoopState } from '../gameLoop';
import { PARKING_FINE, classifyParkSpot, type ParkSpot } from '../parkingEnforcement';
import { activeRoadProximity } from '../../world/roadProximity';

/** Beside the call's own shop / customer counts as a delivery stop (a walk-in complex's gate included) */
const DELIVERY_STOP_M = 60;

const SPOT_WORDS: Record<ParkSpot, string> = {
  lot: '주차장',
  station: '주유소·정비소',
  delivery: '배달지 앞',
  road: '차도',
  sidewalk: '인도',
  other: '길가',
};

export function stepParking(ctx: GameContext, loop: LoopState, f: FrameState): void {
  const { world, roadHazards, delivery, scooterPhysics, audio, hud } = ctx;
  const watch = loop.parkingWatch;
  const sp = scooterPhysics.state;
  if (f.isRiding) {
    loop.hasRidden = true;
    watch.moved();
    loop.parkSpotAt = null;
    return;
  }
  // the scooter waits where the session starts (first steps, the tutorial): enforcement begins after the first ride
  if (!loop.hasRidden) return;
  // what kind of spot: worked out once per stop (the scooter stands still)
  if (!loop.parkSpotAt || Math.hypot(loop.parkSpotAt.x - sp.x, loop.parkSpotAt.z - sp.z) > 1) {
    if (loop.parkSpotAt) watch.moved();
    const atStop = delivery.activeMissions.some(
      (m) =>
        Math.hypot(m.order.shop.x - sp.x, m.order.shop.z - sp.z) < DELIVERY_STOP_M ||
        Math.hypot(m.order.customer.x - sp.x, m.order.customer.z - sp.z) < DELIVERY_STOP_M,
    );
    loop.parkSpotAt = {
      x: sp.x,
      z: sp.z,
      spot: classifyParkSpot({
        inLot: world.isInParkingLot(sp.x, sp.z),
        onStationPad: world.isOnServicePad(sp.x, sp.z),
        atDeliveryStop: atStop,
        curbOffset: activeRoadProximity().curbOffset(sp.x, sp.z),
      }),
    };
  }
  const spot = loop.parkSpotAt.spot;
  const ev = watch.step(f.dt, spot, roadHazards.patrolNear(sp.x, sp.z), Math.random, sp.hazard);
  if (!ev) return;
  if (ev.kind === 'warn') {
    const hazardHint = sp.hazard
      ? ' (⚠ 비상등 +60초 유예 적용 중)'
      : ' (🅿️ 주차장 또는 [X] 비상등 점등 시 +60초 유예)';
    hud.showToast(
      `🅿️ 오토바이를 ${SPOT_WORDS[spot]}에 ${spot === 'delivery' ? '오래 ' : ''}세워 뒀어요 · ${ev.secondsLeft}초 뒤부터 주정차 단속 대상이에요${hazardHint}`,
      4200,
    );
    return;
  }
  const fine = delivery.applyFine(PARKING_FINE, 'parking');
  audio.playPoliceSiren();
  delivery.messenger.post(
    'notice',
    { kind: 'notice', title: '민원 · 알림', icon: '📢' },
    {
      from: 'them',
      text: `🅿️ 주정차 위반 과태료 고지: ${SPOT_WORDS[spot]}에 세운 이륜차 (-₩${fine.toLocaleString()})`,
      time: ctx.clock.label,
    },
  );
  hud.showToast(`🅿️ 주정차 단속! ${SPOT_WORDS[spot]} 주차 과태료 -₩${fine.toLocaleString()} · 다음엔 🅿️ 주차장이나 배달지 바로 앞에 잠깐만`, 4600);
}
