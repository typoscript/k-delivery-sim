import type { LandmarkMarker } from '../types';

export const LANDMARK_STAMPS_KEY = 'k_delivery_landmark_stamps_v1';
export const LANDMARK_STAMP_BONUS = 2000;
export const LANDMARK_ALL_COMPLETE_BONUS = 10000;
export const LANDMARK_STAMP_RADIUS_M = 58;

export interface StampSpotSpec {
  id: string;
  /** Matches LandmarkMarker.shortLabel (or substring of LandmarkMarker.name) */
  match: string;
  title: string;
  icon: string;
  area: string;
}

/** 12 iconic Suwon landmarks for the open-world Rider Stamp Book (수원 명소 라이더 도감) */
export const SUWON_STAMP_SPOTS: readonly StampSpotSpec[] = [
  { id: 'paldalmun', match: '팔달문', title: '팔달문 (남문)', icon: '🏯', area: '행궁동' },
  { id: 'janganmun', match: '장안문', title: '장안문 (북문)', icon: '🏯', area: '화성 북문' },
  { id: 'hwaseomun', match: '화서문', title: '화서문 (서문)', icon: '🏯', area: '화성 서문' },
  { id: 'changnyongmun', match: '창룡문', title: '창룡문 (동문)', icon: '🏯', area: '화성 동문' },
  { id: 'haenggung', match: '화성행궁', title: '화성행궁', icon: '🏰', area: '행궁동' },
  { id: 'chicken_st', match: '통닭거리', title: '수원 통닭거리', icon: '🍗', area: '남문' },
  { id: 'suwon_stn', match: '수원역', title: '수원역', icon: '🚉', area: '매산로' },
  { id: 'city_hall', match: '수원시청역', title: '수원시청역', icon: '🚇', area: '인계동' },
  { id: 'gwanggyo_lake', match: '광교호수공원', title: '광교호수공원', icon: '🌊', area: '광교' },
  { id: 'worldcup', match: '수원월드컵경기장', title: '수원월드컵경기장', icon: '🏟️', area: '우만동' },
  { id: 'hwaseo_sf', match: '화서역', title: '화서역 · 스타필드', icon: '🛍️', area: '화서동' },
  { id: 'yeongtong', match: '영통역', title: '영통역', icon: '🚇', area: '영통동' },
];

export interface StampDiscovery {
  spot: StampSpotSpec;
  collected: number;
  total: number;
  bonus: number;
  completedAllBonus: number;
}

export interface StampStatus extends StampSpotSpec {
  stamped: boolean;
}

/**
 * Tracks visited Suwon landmark photo-spots across sessions (persisted in localStorage).
 * Visiting within 58m of any unvisited landmark automatically awards a stamp and bonus.
 */
export class LandmarkStampBook {
  private readonly stamped: Set<string>;

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null = defaultStorage()) {
    let raw: unknown = [];
    try {
      raw = JSON.parse(storage?.getItem(LANDMARK_STAMPS_KEY) ?? '[]');
    } catch {
      raw = [];
    }
    const validIds = new Set(SUWON_STAMP_SPOTS.map((s) => s.id));
    this.stamped = new Set(
      Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && validIds.has(id)) : [],
    );
  }

  public get count(): number {
    return this.stamped.size;
  }

  public get total(): number {
    return SUWON_STAMP_SPOTS.length;
  }

  public has(id: string): boolean {
    return this.stamped.has(id);
  }

  public getStatuses(): StampStatus[] {
    return SUWON_STAMP_SPOTS.map((s) => ({ ...s, stamped: this.stamped.has(s.id) }));
  }

  /** Checks whether (x, z) is within stamp radius of an unvisited Suwon landmark */
  public checkVisit(x: number, z: number, landmarks: readonly LandmarkMarker[]): StampDiscovery | null {
    for (const spot of SUWON_STAMP_SPOTS) {
      if (this.stamped.has(spot.id)) continue;
      const lm = landmarks.find((m) => m.shortLabel === spot.match || m.name.includes(spot.match));
      if (!lm) continue;
      if (Math.hypot(lm.x - x, lm.z - z) <= LANDMARK_STAMP_RADIUS_M) {
        this.stamped.add(spot.id);
        this.save();
        const completedAll = this.stamped.size === SUWON_STAMP_SPOTS.length;
        return {
          spot,
          collected: this.stamped.size,
          total: SUWON_STAMP_SPOTS.length,
          bonus: LANDMARK_STAMP_BONUS,
          completedAllBonus: completedAll ? LANDMARK_ALL_COMPLETE_BONUS : 0,
        };
      }
    }
    return null;
  }

  private save(): void {
    try {
      this.storage?.setItem(LANDMARK_STAMPS_KEY, JSON.stringify([...this.stamped]));
    } catch {
      // storage unavailable
    }
  }
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Shared singleton for UI rendering and outdoor visit detection */
export const landmarkStampBook = new LandmarkStampBook();
