// Shared OpenStreetMap dataset interfaces for Suwon-si Multi-District Delivery Map Engine
// Attribution: © OpenStreetMap contributors (ODbL)

/** The four hand-tuned districts (also the separate ?map=legacy maps) */
export type LegacyDistrictId = 'ingye' | 'haenggung' | 'suwon_station' | 'gwanggyo';
/** Work districts of the whole-city open world only (generated spawn / service bays, no legacy map) */
export type WorkDistrictId = 'yeongtong' | 'skku' | 'jangan' | 'homaesil' | 'seryu' | 'mangpo' | 'hwaseo' | 'worldcup';
export type SuwonDistrictId = LegacyDistrictId | WorkDistrictId;

export interface OsmGraphNode {
  id: number;
  x: number;
  z: number;
  isSignal: boolean;
}

export interface OsmGraphEdge {
  a: number;
  b: number;
  dist: number;
  width: number;
  highway: string;
  name: string;
  isMajor: boolean;
  /** On a bridge / in an underpass (OSM bridge / tunnel tags; open world only) */
  bridge?: boolean;
  tunnel?: boolean;
  /** One-way street, driven a -> b only (OSM oneway; open world only) */
  oneway?: boolean;
  /** OSM lane count (total, or of this carriageway on a one-way road) when tagged */
  lanes?: number;
}

export interface OsmBuildingData {
  name: string;
  kind: 'shop' | 'residential' | 'public';
  height: number;
  area: number;
  cx: number;
  cz: number;
  w: number;
  d: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: Array<[number, number]>;
}

export interface OsmParkData {
  name: string;
  pts: Array<[number, number]>;
}

export interface OsmPlazaData {
  name: string;
  width: number;
  pts: Array<[number, number]>;
}

export interface OsmBusStopData {
  name: string;
  x: number;
  z: number;
  shelterX: number;
  shelterZ: number;
  facingHeading: number;
  edgeIndex: number;
}

export interface OsmServiceSpot {
  x: number;
  z: number;
  roadX: number;
  roadZ: number;
  facingHeading: number;
}

export interface OsmDeliverySpot {
  id: string;
  name: string;
  x: number;
  z: number;
  type: 'shop' | 'residential';
  residenceKind?: 'apartment' | 'walkup_villa' | 'officetel' | 'riverside';
  emoji: string;
  facingHeading: number;
  menus?: string[];
}

export interface SuwonMapDataset {
  meta: {
    id?: SuwonDistrictId;
    name: string;
    shortName?: string;
    badgeLabel?: string;
    originLat: number;
    originLon: number;
    worldLimit: number;
    station: { name: string; x: number; z: number; badgeChar?: string };
    scooterSpawn: { x: number; z: number; heading: number };
    playerSpawn: { x: number; z: number; heading: number };
    /** True for the unified Suwon open world (buildings/parks/waters stream in per chunk instead) */
    unified?: boolean;
  };
  nodes: OsmGraphNode[];
  edges: OsmGraphEdge[];
  pedestrianPlazas: OsmPlazaData[];
  buildings: OsmBuildingData[];
  parks: OsmParkData[];
  waters?: OsmParkData[];
  shops: OsmDeliverySpot[];
  residences: OsmDeliverySpot[];
  busStops: OsmBusStopData[];
  /** Unified open world only: marked crossings away from signalized junctions (painted like the signal ones) */
  crossings?: Array<{ x: number; z: number; h: number; w: number; sig?: boolean }>;
  serviceSpots: { gas: OsmServiceSpot; repair: OsmServiceSpot };
  /** Unified open world only: every district's gas station & repair shop (serviceSpots = spawn district's) */
  serviceSpotList?: Array<{ districtId: SuwonDistrictId; gas: OsmServiceSpot; repair: OsmServiceSpot }>;
  /** Unified open world only: extra gas stations across the city (OSM + generic) */
  fuelStations?: Array<OsmServiceSpot & { id: string; name: string }>;
}
