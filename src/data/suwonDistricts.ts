import { SuwonDistrictId, SuwonMapDataset } from './suwonTypes';
import { buildUnifiedSuwonDataset, nearestDistrictId } from './suwonUnified';
import { requireLegacyDistrict } from './mapSources';

export type { SuwonDistrictId, SuwonMapDataset };

const DISTRICT_STORAGE_KEY = 'k_delivery_suwon_district_v1';

export interface SuwonDistrictMeta {
  id: SuwonDistrictId;
  icon: string;
  shortName: string;
  badgeLabel: string;
  fullTitle: string;
  description: string;
  highlights: string[];
  /** One of the hand-tuned four (it also has a separate ?map=legacy map); false for the open-world work districts */
  legacy: boolean;
  /** The old separate 820m district map (loaded only in ?map=legacy mode) */
  readonly data: SuwonMapDataset;
}

/** `data` is read lazily: the legacy district maps are only downloaded for ?map=legacy */
function withLegacyData(meta: Omit<SuwonDistrictMeta, 'data' | 'legacy'>): SuwonDistrictMeta {
  return {
    ...meta,
    legacy: true,
    get data() {
      return requireLegacyDistrict(meta.id);
    },
  };
}

/** A work district of the whole-city open world: no separate legacy map */
function workDistrict(meta: Omit<SuwonDistrictMeta, 'data' | 'legacy'>): SuwonDistrictMeta {
  return {
    ...meta,
    legacy: false,
    get data(): SuwonMapDataset {
      throw new Error(`${meta.id} has no legacy district map (open world only)`);
    },
  };
}

export const SUWON_DISTRICTS: SuwonDistrictMeta[] = [
  withLegacyData({
    id: 'ingye',
    icon: '📍',
    shortName: '수원 인계동 · 수원시청역',
    badgeLabel: '📍 수원 인계동 ▾',
    fullTitle: '팔달구 인계동 (수원시청역 · 나혜석거리)',
    description: '효원로·권광로 대형 상권, 효원공원, 고층 오피스텔과 인계동 아파트 단지가 조화된 대표 배달 상권',
    highlights: ['수원시청역', '나혜석거리', '효원공원', '유치회관·교동짬뽕'],
  }),
  withLegacyData({
    id: 'haenggung',
    icon: '🏰',
    shortName: '수원 행궁동 · 통닭거리',
    badgeLabel: '🏰 수원 행궁동 ▾',
    fullTitle: '팔달구 행궁동 (수원 통닭거리 · 화성행궁)',
    description: '정조로·수원천로 옛 골목과 진미·남문·용성통닭이 밀집한 로컬 성지! 엘리베이터 없는 구축 빌라 비중↑',
    highlights: ['화성행궁', '수원 통닭거리', '팔달문', '구축 빌라 6곳'],
  }),
  withLegacyData({
    id: 'suwon_station',
    icon: '🚉',
    shortName: '수원역 · 매산로 로데오',
    badgeLabel: '🚉 수원역 로데오 ▾',
    fullTitle: '팔달구 매산동 (수원역 로데오 · AK/롯데몰)',
    description: '덕영대로·매산로 번화가와 수원역 환승센터, 로데오거리 24시 식당·카페가 몰린 초고밀도 역세권',
    highlights: ['수원역(KTX·1호선)', '로데오거리', 'AK·타임빌라스', '뼈나라감자탕·한신포차'],
  }),
  withLegacyData({
    id: 'gwanggyo',
    icon: '🌊',
    shortName: '수원 광교 · 호수공원',
    badgeLabel: '🌊 수원 광교 ▾',
    fullTitle: '영통구 광교신도시 (광교중앙역 · 광교호수공원)',
    description: '광교호수공원(원천호수) 수변과 넓은 도청로·센트럴타운로 대로, 갤러리아 백화점과 초고층 신축 아파트 대단지 상권',
    highlights: ['광교중앙역(신분당선)', '광교 호수공원', '갤러리아 광교', '초고층 대단지'],
  }),
  workDistrict({
    id: 'yeongtong',
    icon: '🎓',
    shortName: '영통 · 영통역',
    badgeLabel: '🎓 수원 영통 ▾',
    fullTitle: '영통구 영통동 (영통역 · 경희대 앞)',
    description: '영통역 먹자골목과 원룸·오피스텔이 빽빽한 대학가, 야식·카페 콜이 끊이지 않는 동네',
    highlights: ['영통역(수인분당선)', '영통 먹자골목', '원룸·오피스텔'],
  }),
  workDistrict({
    id: 'skku',
    icon: '🏫',
    shortName: '율전동 · 성균관대역',
    badgeLabel: '🏫 성균관대 ▾',
    fullTitle: '장안구 율전동 (성균관대역 · 자연과학캠퍼스)',
    description: '성균관대 자연과학캠퍼스 앞 하숙촌·원룸가와 역 앞 상가, 늦은 밤 분식·치킨 주문이 많은 북서쪽 끝 동네',
    highlights: ['성균관대역(1호선)', '대학가 원룸', '역 앞 상가'],
  }),
  workDistrict({
    id: 'jangan',
    icon: '🌳',
    shortName: '정자동 · 장안구청',
    badgeLabel: '🌳 북수원 장안 ▾',
    fullTitle: '장안구 정자동 (장안구청 · 북수원)',
    description: '장안구청 주변 오래된 아파트 단지와 빌라 골목, 만석공원이 있는 북수원 주거지',
    highlights: ['장안구청', '만석공원', '아파트·빌라 단지'],
  }),
  workDistrict({
    id: 'homaesil',
    icon: '🏘️',
    shortName: '호매실 · 금곡동',
    badgeLabel: '🏘️ 수원 호매실 ▾',
    fullTitle: '권선구 호매실동 (호매실 택지지구)',
    description: '서쪽 끝 호매실 택지지구의 신축 아파트 대단지, 넓은 대로와 단지 상가 위주의 가족 배달 상권',
    highlights: ['신축 아파트 대단지', '단지 상가', '칠보산 자락'],
  }),
  workDistrict({
    id: 'seryu',
    icon: '🚌',
    shortName: '세류 · 권선',
    badgeLabel: '🚌 세류 · 권선 ▾',
    fullTitle: '권선구 세류동 (세류역 · 수원버스터미널)',
    description: '세류역과 수원종합버스터미널 사이 오래된 상가·빌라 골목, 계단 많은 구축 빌라가 많은 남쪽 동네',
    highlights: ['세류역(1호선)', '수원버스터미널', '구축 빌라 골목'],
  }),
  workDistrict({
    id: 'mangpo',
    icon: '🚉',
    shortName: '망포 · 망포역',
    badgeLabel: '🚉 수원 망포 ▾',
    fullTitle: '영통구 망포동 (망포역 · 영통구청 방면)',
    description: '수인분당선 망포역 사거리 중심의 신축 아파트 대단지와 학원가·상권이 밀집한 남동쪽 주거지',
    highlights: ['망포역(수인분당선)', '신축 아파트 대단지', '역세권 상가'],
  }),
  workDistrict({
    id: 'hwaseo',
    icon: '⭐',
    shortName: '화서 · 스타필드 수원',
    badgeLabel: '⭐ 화서 · 스타필드 ▾',
    fullTitle: '팔달구 화서동 (화서역 · 스타필드 수원)',
    description: '1호선 화서역과 대형 복합쇼핑몰 스타필드 수원, 신축 주상복합과 서호공원이 맞닿은 신흥 핫플 상권',
    highlights: ['화서역(1호선)', '스타필드 수원', '서호공원'],
  }),
  workDistrict({
    id: 'worldcup',
    icon: '⚽',
    shortName: '우만 · 수원월드컵경기장',
    badgeLabel: '⚽ 월드컵경기장 ▾',
    fullTitle: '팔달구 우만동 (수원월드컵경기장 · 아주대 방면)',
    description: '빅버드 수원월드컵경기장과 아주대병원·우만동 상권이 만나는 수원 동북부 핵심 교차 거점',
    highlights: ['수원월드컵경기장', '아주대 상권', '창룡대로'],
  }),
];

/** A district id this map mode can start in (work districts exist only in the open world) */
function isValidDistrictId(v: string | null): v is SuwonDistrictId {
  const d = SUWON_DISTRICTS.find((x) => x.id === v);
  return !!d && (d.legacy || resolveMapMode() === 'unified');
}

function resolveInitialDistrictId(): SuwonDistrictId {
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('district');
      if (isValidDistrictId(q)) {
        window.localStorage.setItem(DISTRICT_STORAGE_KEY, q);
        return q;
      }
      const saved = window.localStorage.getItem(DISTRICT_STORAGE_KEY);
      if (isValidDistrictId(saved)) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
  }
  return 'ingye';
}

export type SuwonMapMode = 'unified' | 'legacy';

/**
 * 'unified' (default): one seamless Suwon open world (all 4 districts + the land between) with chunk streaming;
 *   the selected district is only the spawn point.
 * 'legacy' (?map=legacy): the old separate 820m district maps, switching reloads the page.
 */
function resolveMapMode(): SuwonMapMode {
  if (typeof window === 'undefined') return 'unified';
  try {
    return new URLSearchParams(window.location.search).get('map') === 'legacy' ? 'legacy' : 'unified';
  } catch {
    return 'unified';
  }
}

export const MAP_MODE: SuwonMapMode = resolveMapMode();
export const IS_UNIFIED_MAP = MAP_MODE === 'unified';
/** Districts of the [P] list: all of them in the open world, the hand-tuned four on the legacy maps */
export const SELECTABLE_DISTRICTS: SuwonDistrictMeta[] = SUWON_DISTRICTS.filter((d) => IS_UNIFIED_MAP || d.legacy);
export const ACTIVE_DISTRICT_ID: SuwonDistrictId = resolveInitialDistrictId();
export const ACTIVE_DISTRICT: SuwonDistrictMeta =
  SUWON_DISTRICTS.find((d) => d.id === ACTIVE_DISTRICT_ID) ?? SUWON_DISTRICTS[0];
export const ACTIVE_MAP_DATA: SuwonMapDataset = IS_UNIFIED_MAP
  ? buildUnifiedSuwonDataset(ACTIVE_DISTRICT_ID)
  : ACTIVE_DISTRICT.data;

/** Remembers the chosen district as the next spawn point (unified map: no reload needed) */
export function rememberSuwonDistrict(nextId: SuwonDistrictId): void {
  try {
    window.localStorage.setItem(DISTRICT_STORAGE_KEY, nextId);
  } catch {
    // ignore
  }
}

/** Legacy map mode: saves the selected Suwon district and cleanly reloads the 3D OSM world into that area */
export function switchSuwonDistrict(nextId: SuwonDistrictId): void {
  if (nextId === ACTIVE_DISTRICT_ID) return;
  try {
    window.localStorage.setItem(DISTRICT_STORAGE_KEY, nextId);
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  url.searchParams.set('district', nextId);
  if (!IS_UNIFIED_MAP) url.searchParams.set('map', 'legacy');
  window.location.href = url.toString();
}

/** Short district names for goals and labels */
export const DISTRICT_SHORT_LABELS: Record<SuwonDistrictId, string> = {
  ingye: '인계동',
  haenggung: '행궁동',
  suwon_station: '수원역',
  gwanggyo: '광교',
  yeongtong: '영통',
  skku: '성균관대',
  jangan: '장안',
  homaesil: '호매실',
  seryu: '세류',
  mangpo: '망포',
  hwaseo: '화서',
  worldcup: '월드컵경기장',
};

/** District a world position belongs to (open world: the nearest district centre; legacy map: the active one) */
export function districtIdAt(x: number, z: number): SuwonDistrictId {
  return IS_UNIFIED_MAP ? nearestDistrictId(x, z) : ACTIVE_DISTRICT_ID;
}

/** Districts the rider can deliver in (district goals): all of them in the open world, the active one on a legacy map */
export function deliverableDistricts(): Array<{ id: SuwonDistrictId; label: string }> {
  const ids: SuwonDistrictId[] = IS_UNIFIED_MAP ? SUWON_DISTRICTS.map((d) => d.id) : [ACTIVE_DISTRICT_ID];
  return ids.map((id) => ({ id, label: DISTRICT_SHORT_LABELS[id] }));
}
