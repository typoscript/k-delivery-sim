/** School zones (30 km/h, the zone's camera) and bus-only lanes in the commuting hours, while riding outdoors */
import type { GameContext } from '../GameContext';
import type { FrameState, LoopState } from '../gameLoop';
import { ACTIVE_MAP_DATA } from '../../data/suwonDistricts';
import { BUS_LANE_MIN_WIDTH, SCHOOL_ZONE_M } from '../../world/openworld/ChunkMeshBuilder';
import {
  BUS_LANE_FINE,
  SCHOOL_ZONE_FINE,
  SCHOOL_ZONE_LIMIT_KMH,
  inBusLane,
  isBusLaneHour,
} from '../specialLanes';

/** Where each school zone's camera stands (the road point nearest the school), worked out once per school */
const cameraAt = new Map<string, { x: number; z: number }>();

export function stepSpecialLanes(ctx: GameContext, loop: LoopState, f: FrameState): void {
  const { world, roadNavigator, roadHazards, delivery, scooterPhysics, audio, hud } = ctx;
  if (!f.isRiding || f.inCorridor) return;
  const sp = scooterPhysics.state;
  const kmh = Math.abs(sp.speed) * 3.6;

  // --- 어린이보호구역: the nearest school within reach
  let zone: { id: string; x: number; z: number } | null = null;
  let zoneD = SCHOOL_ZONE_M;
  for (const s of world.schoolSpots()) {
    const d = Math.hypot(s.x - sp.x, s.z - sp.z);
    if (d < zoneD) (zoneD = d), (zone = s);
  }
  let camD = Infinity;
  if (zone) {
    let cam = cameraAt.get(zone.id);
    if (!cam) {
      const p = roadNavigator.projectToRoad(zone.x, zone.z);
      cam = { x: p.x, z: p.z };
      cameraAt.set(zone.id, cam);
    }
    camD = Math.hypot(cam.x - sp.x, cam.z - sp.z);
  }
  const school = loop.schoolZoneWatch.step(zone?.id ?? null, camD, kmh);
  if (school?.kind === 'enter_school') {
    hud.showToast(`🏫 어린이보호구역 · 제한속도 ${SCHOOL_ZONE_LIMIT_KMH}km/h (단속 카메라 과태료 2배)`, 3200);
    audio.playCameraApproachBeep(kmh > SCHOOL_ZONE_LIMIT_KMH);
  } else if (school?.kind === 'school_ticket') {
    const fine = delivery.applyFine(SCHOOL_ZONE_FINE, 'speeding');
    audio.playSpeedCameraFlash();
    hud.triggerSpeedCameraFlash();
    hud.showToast(
      `📸 어린이보호구역 과속 단속! ${school.kmh}km/h (제한 ${SCHOOL_ZONE_LIMIT_KMH}km/h) 과태료 2배 -₩${fine.toLocaleString()}`,
      4600,
    );
  }

  // --- 버스전용차로: the outer lane of the widest two-way roads, 07~09 · 17~20
  const hours = isBusLaneHour(ctx.clock.minute);
  let lane = false;
  if (hours && kmh >= 5) {
    const p = roadNavigator.projectToRoad(sp.x, sp.z);
    const e = ACTIVE_MAP_DATA.edges[p.edgeIdx];
    if (e && e.width >= BUS_LANE_MIN_WIDTH && !e.oneway) {
      const a = ACTIVE_MAP_DATA.nodes[e.a];
      const b = ACTIVE_MAP_DATA.nodes[e.b];
      const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      let ux = (b.x - a.x) / len;
      let uz = (b.z - a.z) / len;
      // the rider's own direction along the road
      if (ux * Math.sin(sp.heading) + uz * Math.cos(sp.heading) < 0) (ux = -ux), (uz = -uz);
      // right of travel = forward x up = (-fz, fx)
      const right = (sp.x - p.x) * -uz + (sp.z - p.z) * ux;
      lane = inBusLane(right, e.width / 2);
    }
  }
  const bus = loop.busLaneWatch.step(f.dt, lane, hours, kmh, roadHazards.patrolNear(sp.x, sp.z));
  if (bus?.kind === 'enter_bus') {
    hud.showToast('🚌 버스전용차로예요 (07~09시 · 17~20시 단속) · 안쪽 차로로 옮기세요', 3200);
  } else if (bus?.kind === 'bus_ticket') {
    const fine = delivery.applyFine(BUS_LANE_FINE, 'buslane');
    audio.playSpeedCameraFlash();
    hud.triggerSpeedCameraFlash();
    hud.showToast(`📸 버스전용차로 위반 단속! 과태료 -₩${fine.toLocaleString()}`, 4200);
  }
}
