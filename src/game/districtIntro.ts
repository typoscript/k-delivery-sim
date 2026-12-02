/**
 * First visit to a district (구역 첫 방문 안내): the first time the rider enters a district a short card tells what
 * kind of neighbourhood it is, its local rush and where the nearest gas station / repair shop are. Visited districts
 * are remembered in localStorage (the district the session starts in counts as visited without a card).
 * Pure logic + a small storage wrapper, unit tested.
 */
import type { SuwonDistrictId } from '../data/suwonTypes';
import { SUWON_DISTRICTS } from '../data/suwonDistricts';
import { AREA_OF_DISTRICT, AREA_SPECS } from '../delivery/areaCharacter';
import { DEMAND_EVENTS } from '../delivery/demandEvents';
import type { ServiceStationInfo } from '../types';

export const VISITED_DISTRICTS_KEY = 'k_delivery_visited_districts_v1';

export interface DistrictIntro {
  id: SuwonDistrictId;
  title: string;
  area: string;
  description: string;
  highlights: string[];
  rush: string;
  nearby: string[];
}

/** Compass word for a direction in world metres (+Z north, +X west) */
export function compassWord(dx: number, dz: number): string {
  // heading 0 = north, clockwise toward east (-X)
  const deg = ((Math.atan2(-dx, dz) * 180) / Math.PI + 360) % 360;
  const words = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'];
  return words[Math.round(deg / 45) % 8];
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** The card's content for a district, with the nearest stations seen from (x, z) */
export function districtIntro(id: SuwonDistrictId, x: number, z: number, stations: readonly ServiceStationInfo[]): DistrictIntro | null {
  const meta = SUWON_DISTRICTS.find((d) => d.id === id);
  if (!meta) return null;
  const areaKind = AREA_OF_DISTRICT[id];
  const area = AREA_SPECS[areaKind];
  const rushEv = Object.values(DEMAND_EVENTS).find((e) => e.area === areaKind && e.hours);
  const rush = rushEv
    ? `${rushEv.icon} ${rushEv.label} ${hhmm(rushEv.hours![0])}~${hhmm(rushEv.hours![1])} · ${rushEv.conditionText.replace(/^[^)]*\) /, '')} +₩${rushEv.bonus.toLocaleString()}`
    : '';
  const nearby: string[] = [];
  for (const kind of ['gas', 'repair'] as const) {
    let best: ServiceStationInfo | null = null;
    let bestD = Infinity;
    for (const s of stations) {
      if (s.kind !== kind) continue;
      const d = Math.hypot(s.interactX - x, s.interactZ - z);
      if (d < bestD) (bestD = d), (best = s);
    }
    if (best) {
      const icon = kind === 'gas' ? '⛽' : '🔧';
      const dist = bestD >= 1000 ? `${(bestD / 1000).toFixed(1)}km` : `${Math.round(bestD / 10) * 10}m`;
      nearby.push(`${icon} ${best.name} · ${compassWord(best.interactX - x, best.interactZ - z)} ${dist}`);
    }
  }
  return {
    id,
    title: `${meta.icon} ${meta.fullTitle}`,
    area: `${area.icon} ${area.label}`,
    description: meta.description,
    highlights: meta.highlights,
    rush,
    nearby,
  };
}

/** Which districts the rider has been to; `enter` says whether this is the first time */
export class VisitedDistricts {
  private readonly seen: Set<string>;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {
    let list: unknown = [];
    try {
      list = JSON.parse(storage?.getItem(VISITED_DISTRICTS_KEY) ?? '[]');
    } catch {
      list = [];
    }
    this.seen = new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }

  /** Marks the district visited; true when it was the first visit */
  enter(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    try {
      this.storage?.setItem(VISITED_DISTRICTS_KEY, JSON.stringify([...this.seen]));
    } catch {
      // storage blocked: the card may show again next session
    }
    return true;
  }
}
