/**
 * Progress of a cross-district long haul (구역 간 특급) on its delivery leg: the road distance left, an arrival
 * estimate against the time left (green / amber / red on the handlebar phone) and the halfway point (a one-time
 * voice line). Pure logic, unit tested.
 */
import type { ActiveMission } from './deliveryTypes';
import { TRIP_SPEED_MPS } from './callDistance';

/** Parking and the walk to the door on top of the riding */
export const ARRIVAL_HANDLING_SEC = 30;

export type LongHaulPace = 'ok' | 'tight' | 'late';

export interface LongHaulStatus {
  remainingM: number;
  etaSec: number;
  timeLeftSec: number;
  pace: LongHaulPace;
  /** Half of the delivery leg is behind the rider */
  pastHalfway: boolean;
}

/** Status of a long haul being delivered (picked up), or null for any other mission */
export function longHaulStatus(m: ActiveMission, routeRemainingM: number): LongHaulStatus | null {
  if (m.order.special !== 'longhaul' || !m.pickedUp) return null;
  const etaSec = Math.round(routeRemainingM / TRIP_SPEED_MPS + ARRIVAL_HANDLING_SEC);
  const timeLeftSec = Math.max(0, Math.round(m.remainingTimeSec));
  const pace: LongHaulPace = etaSec <= timeLeftSec * 0.8 ? 'ok' : etaSec <= timeLeftSec ? 'tight' : 'late';
  return { remainingM: Math.round(routeRemainingM), etaSec, timeLeftSec, pace, pastHalfway: routeRemainingM <= m.order.distanceMeters / 2 };
}

/** "4분 10초" */
export function formatMinSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}분 ${s % 60}초` : `${s}초`;
}

/** "2.3km" / "850m" */
export function formatDistance(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)}km` : `${Math.round(m)}m`;
}

/** Announces the halfway point once per order */
export class HalfwayTracker {
  private readonly done = new Set<string>();

  /** The voice line when this order just passed its halfway point, else null */
  step(orderId: string, status: LongHaulStatus | null): string | null {
    if (!status || !status.pastHalfway || this.done.has(orderId)) return null;
    this.done.add(orderId);
    const pace =
      status.pace === 'ok' ? '여유 있게 도착할 수 있어요' : status.pace === 'tight' ? '시간이 빠듯해요' : '이대로면 늦어요. 서두르세요';
    return `구역 간 특급, 절반 왔어요. 남은 거리 ${formatDistance(status.remainingM).replace('km', '킬로미터').replace('m', '미터')}, ${pace}.`;
  }
}
