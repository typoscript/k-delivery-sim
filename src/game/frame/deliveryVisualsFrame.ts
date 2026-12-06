/** Outdoors each frame: the delivery target marker, shop pickup trays, bench customers and the scooter (cargo slots, mounted phone) */
import type { GameContext } from '../GameContext';
import type { FrameState } from '../gameLoop';
import type { NavigationPlan } from '../../delivery/DeliveryManager';
import { SCHOOL_ZONE_M } from '../../world/openworld/ChunkMeshBuilder';
import { SCHOOL_ZONE_LIMIT_KMH } from '../specialLanes';
import { approachingSignalOf } from '../../world/traffic/groundSignalLeds';

export function stepDeliveryVisuals(ctx: GameContext, f: FrameState, navPlan: NavigationPlan): void {
  const { world, weather, delivery, scooterPhysics, scooterMesh, hud, handheldPhone3D } = ctx;
  const { dt, elapsed, inCorridor } = f;
  // Outdoor Entrance Ground Marker + Shop Pickup Trays + 3-Slot Scooter Visuals
  // (Navigation path is shown ONLY on the smartphone GPS screen, never on the 3D road!)
  if (!inCorridor) {
    world.updateBeacon(navPlan.target, navPlan.isPickupTarget, elapsed);

    const cookingShopIds = new Set<string>();
    const readyShopIds = new Set<string>();
    for (const m of delivery.activeMissions) {
      if (m.phase === 'cooking_wait') cookingShopIds.add(m.order.shop.id);
      else if (m.phase === 'pickup_ready') readyShopIds.add(m.order.shop.id);
    }
    world.syncShopPickupTrays(cookingShopIds, readyShopIds, elapsed, delivery.getMultiBagReadyShopIds());
    // 산책로 쉼터: the customer of a riverside order waits on the bench, stands to take the food, waves goodbye
    const benchWaiting = [];
    let carryingTo: string | null = null;
    for (const m of delivery.activeMissions) {
      if (m.order.customer.residenceKind !== 'riverside' || m.phase === 'corridor_exit') continue;
      benchWaiting.push(m.order.customer);
      if (m.phase === 'carrying_to_lobby') carryingTo = m.order.customer.id;
    }
    world.syncBenchCustomers(dt, ctx.playerCtrl.state.x, ctx.playerCtrl.state.z, benchWaiting, carryingTo);

    // Sync 3D handlebar LCD (speed limit 30/50, next turn arrow + dist, approaching signal countdown) & HUD pill
    const sp = scooterPhysics.state;
    const inSchool = world.schoolSpots().some((s) => Math.hypot(s.x - sp.x, s.z - sp.z) < SCHOOL_ZONE_M);
    const sigAhead = f.isRiding && !sp.crashed ? approachingSignalOf(sp.x, sp.z, sp.heading, ctx.traffic.signalState) : null;
    scooterMesh.setDashboardNav({
      speedLimitKmh: inSchool ? SCHOOL_ZONE_LIMIT_KMH : 50,
      turn: navPlan.guidance ? { direction: navPlan.guidance.direction, distanceM: navPlan.guidance.distanceToTurn } : null,
      signal: sigAhead ? { color: sigAhead.color, sec: sigAhead.sec } : null,
    });
    hud.setSignalCountdown(sigAhead);

    const rightHandBusy =
      hud.phoneMap.is3DHandActive || handheldPhone3D.isHoldingPhoneDuringMountAnim();
    scooterMesh.sync(scooterPhysics.state, elapsed, dt, world.isNight, weather.rainIntensity, rightHandBusy);
    scooterMesh.setCargoSlotsVisual(delivery.getCargoSlotOccupiedFlags());
    scooterMesh.setPhoneMounted(
      hud.phoneMap.placement === 'mounted' &&
        !hud.phoneMap.isZoomed &&
        !handheldPhone3D.isHoldingPhoneDuringMountAnim(),
    );
  }
}
