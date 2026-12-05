// Shared configuration for the unified Suwon open-world map pipeline.
//
// Coordinate system (matches the game, see CLAUDE.md): metres from WORLD_ORIGIN,
//   +Z = north, +X = WEST (heading 0 faces +Z, +X is the left of travel).
//   x = -(lon - originLon) * M_PER_DEG_LON,  z = (lat - originLat) * M_PER_DEG_LAT

/** The 4 hand-tuned legacy districts (their data files use these local origins) */
export const LEGACY_DISTRICTS = [
  { id: 'ingye', file: 'suwonIngyeData.ts', originLat: 37.262, originLon: 127.031 },
  { id: 'haenggung', file: 'suwonHaenggungData.ts', originLat: 37.281, originLon: 127.0157 },
  { id: 'suwon_station', file: 'suwonStationData.ts', originLat: 37.2665, originLon: 127.0019 },
  { id: 'gwanggyo', file: 'suwonGwanggyoData.ts', originLat: 37.2874, originLon: 127.0558 },
];

/** Legacy districts span +-410m around their origin; keep a 300m margin around the union */
const LEGACY_HALF_SIZE_M = 410;
const MARGIN_M = 300;

export const M_PER_DEG_LAT = 111_320;
/** Uses the latitude of the play-area centre (cos(37.2747 deg)) like a local equirectangular projection */
export const M_PER_DEG_LON = 111_320 * Math.cos((37.2747 * Math.PI) / 180);

const lats = LEGACY_DISTRICTS.map((d) => d.originLat);
const lons = LEGACY_DISTRICTS.map((d) => d.originLon);
const padLat = (LEGACY_HALF_SIZE_M + MARGIN_M) / M_PER_DEG_LAT;
const padLon = (LEGACY_HALF_SIZE_M + MARGIN_M) / M_PER_DEG_LON;

/**
 * The whole city of Suwon (수원시 administrative boundary, OSM relation, admin_level 6) plus a 300m margin; the
 * build clips features to the boundary itself (cache/suwon-boundary.json).
 */
const CITY = { south: 37.22453, north: 37.35105, west: 126.92697, east: 127.08987 };
const padLatCity = MARGIN_M / M_PER_DEG_LAT;
const padLonCity = MARGIN_M / M_PER_DEG_LON;
export const SUWON_BBOX = {
  south: +(CITY.south - padLatCity).toFixed(5),
  north: +(CITY.north + padLatCity).toFixed(5),
  west: +(CITY.west - padLonCity).toFixed(5),
  east: +(CITY.east + padLonCity).toFixed(5),
};

/**
 * Single world origin for the merged map. Fixed at the centre of the first (4-district) map so world coordinates,
 * spawns and saved positions did not move when the map grew to the whole city.
 */
export const WORLD_ORIGIN = { lat: 37.2747, lon: 127.02885 };

/** The legacy districts' union box (the first open-world map), kept for reference / tests */
export const DISTRICTS_BBOX = {
  south: +(Math.min(...lats) - padLat).toFixed(5),
  north: +(Math.max(...lats) + padLat).toFixed(5),
  west: +(Math.min(...lons) - padLon).toFixed(5),
  east: +(Math.max(...lons) + padLon).toFixed(5),
};

/**
 * Work districts of the whole-city map beyond the four hand-tuned ones (출근 구역): anchored on a real station /
 * landmark (OSM coordinates). The build gives each a spawn on a nearby road, the nearest gas station and a repair
 * shop; their names / descriptions for the [P] list live in src/data/suwonDistricts.ts.
 */
export const WORK_DISTRICTS = [
  { id: 'yeongtong', shortName: '영통 · 영통역', badgeLabel: '🎓 수원 영통 ▾', station: '영통역 (수인분당선)', lat: 37.25135, lon: 127.07128 },
  { id: 'skku', shortName: '율전동 · 성균관대역', badgeLabel: '🏫 성균관대 ▾', station: '성균관대역 (1호선)', lat: 37.30029, lon: 126.97118 },
  { id: 'jangan', shortName: '정자동 · 장안구청', badgeLabel: '🌳 북수원 장안 ▾', station: '장안구청', lat: 37.30333, lon: 127.00619 },
  { id: 'homaesil', shortName: '호매실 · 금곡동', badgeLabel: '🏘️ 수원 호매실 ▾', station: '호매실', lat: 37.27422, lon: 126.95408 },
  { id: 'seryu', shortName: '세류 · 권선', badgeLabel: '🚌 세류 · 권선 ▾', station: '세류역 (1호선)', lat: 37.24411, lon: 127.01372 },
  { id: 'mangpo', shortName: '망포 · 망포역', badgeLabel: '🚉 수원 망포 ▾', station: '망포역 (수인분당선)', lat: 37.24561, lon: 127.05689 },
  { id: 'hwaseo', shortName: '화서 · 스타필드 수원', badgeLabel: '⭐ 화서 · 스타필드 ▾', station: '화서역 (1호선)', lat: 37.28391, lon: 126.98961 },
  { id: 'worldcup', shortName: '우만 · 수원월드컵경기장', badgeLabel: '⚽ 월드컵경기장 ▾', station: '수원월드컵경기장', lat: 37.28642, lon: 127.03688 },
];

/**
 * Extra open-world 3D landmarks placed on clear sidewalk bays (remaining 6 Suwon subway stations + 3 Hwaseong
 * Fortress gates beyond 팔달문). Every single operating Suwon station now has a 3D entrance.
 */
export const EXTRA_LANDMARKS = [
  { id: 'st_cheongmyeong', kind: 'subway', name: '청명역', sub: '수인분당선 · K239', line: '수인분당', lat: 37.25996, lon: 127.07951 },
  { id: 'st_maetan', kind: 'subway', name: '매탄권선역', sub: '수인분당선 · K242', line: '수인분당', lat: 37.25301, lon: 127.04038 },
  { id: 'st_maegyo', kind: 'subway', name: '매교역', sub: '수인분당선 · K244', line: '수인분당', lat: 37.26548, lon: 127.01569 },
  { id: 'st_gosaek', kind: 'subway', name: '고색역', sub: '수인분당선 · K246', line: '수인분당', lat: 37.24969, lon: 126.98046 },
  { id: 'st_omokcheon', kind: 'subway', name: '오목천역', sub: '수인분당선 · K247', line: '수인분당', lat: 37.24331, lon: 126.96374 },
  { id: 'st_gwanggyo', kind: 'subway', name: '광교역', sub: '신분당선 · D19', line: '신분당', lat: 37.30211, lon: 127.04428 },
  { id: 'gate_janganmun', kind: 'gate', name: '장안문', sub: '長安門 · 수원화성 북문', lat: 37.29017, lon: 127.01341 },
  { id: 'gate_hwaseomun', kind: 'gate', name: '화서문', sub: '華西門 · 수원화성 서문', lat: 37.28562, lon: 127.00912 },
  { id: 'gate_changnyongmun', kind: 'gate', name: '창룡문', sub: '蒼龍門 · 수원화성 동문', lat: 37.28775, lon: 127.02495 },
];

/** Streaming chunk edge length in metres */
export const CHUNK_SIZE_M = 200;

export function project(lat, lon, origin = WORLD_ORIGIN) {
  return {
    x: -(lon - origin.lon) * M_PER_DEG_LON,
    z: (lat - origin.lat) * M_PER_DEG_LAT,
  };
}
