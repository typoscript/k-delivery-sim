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
];

/** Streaming chunk edge length in metres */
export const CHUNK_SIZE_M = 200;

export function project(lat, lon, origin = WORLD_ORIGIN) {
  return {
    x: -(lon - origin.lon) * M_PER_DEG_LON,
    z: (lat - origin.lat) * M_PER_DEG_LAT,
  };
}
