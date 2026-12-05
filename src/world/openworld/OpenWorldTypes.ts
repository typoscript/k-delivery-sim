import {
  OsmBuildingData,
  OsmBusStopData,
  OsmDeliverySpot,
  OsmGraphEdge,
  OsmGraphNode,
  OsmParkData,
  OsmPlazaData,
  OsmServiceSpot,
} from '../../data/suwonTypes';

/** Spec of the streaming chunk grid (world metres, +X = west, +Z = north) */
export interface ChunkGridSpec {
  originX: number;
  originZ: number;
  cols: number;
  rows: number;
  size: number;
}

export interface ChunkIndexEntry {
  key: string;
  ix: number;
  iz: number;
  buildings: number;
  bytes: number;
}

export interface WaterLineData {
  name: string;
  width: number;
  pts: Array<[number, number]>;
}

/** Heavy per-chunk geometry (public/map/suwon/chunks/c_<ix>_<iz>.json) */
export interface ChunkData {
  ix: number;
  iz: number;
  buildings: OsmBuildingData[];
  parks: OsmParkData[];
  waters: OsmParkData[];
  waterLines: WaterLineData[];
  pedestrianPlazas: OsmPlazaData[];
  /** Storefront signs with real names (OSM shops / services): name, centre on the wall, facing heading, width */
  signs?: StoreSignData[];
  /** Surface parking lots: outline and stalls [x, z, heading of the car, car colour index or -1 = empty] */
  lots?: ParkingLotData[];
  /** Sports pitches / school fields: outline, surface kind and (rectangular ones) [cx, cz, heading, length, width] */
  pitches?: PitchData[];
  /** Walls / fences (w = wall, f = fence, r = retaining wall), height in metres, polyline */
  walls?: WallData[];
}

export interface ParkingLotData {
  pts: Array<[number, number]>;
  stalls: Array<[number, number, number, number]>;
}

export interface PitchData {
  pts: Array<[number, number]>;
  k: 'field' | 'tennis' | 'court';
  r?: [number, number, number, number, number];
}

export interface WallData {
  k: 'w' | 'f' | 'r';
  h: number;
  pts: Array<[number, number]>;
}

export interface StoreSignData {
  n: string;
  x: number;
  z: number;
  h: number;
  w: number;
}

export interface WorkDistrictData {
  id: string;
  shortName: string;
  badgeLabel: string;
  station: { name: string; x: number; z: number };
  scooterSpawn: { x: number; z: number; heading: number };
  playerSpawn: { x: number; z: number; heading: number };
  /** gas: the nearest of the map's stations; repair / convenience: bays placed for this district */
  serviceSpots: { gas: OsmServiceSpot; repair: OsmServiceSpot; convenience: OsmServiceSpot };
  /** Sidewalk bay of the district's landmark near its station (facingHeading: toward the road) */
  landmark: OsmServiceSpot;
}

export interface LegacyDistrictData {
  id: string;
  name: string;
  shortName: string;
  badgeLabel: string;
  origin: { x: number; z: number; lat: number; lon: number };
  halfSize: number;
  station: { name: string; x: number; z: number; badgeChar?: string };
  /** Station in district-local coordinates (landmarks are authored around it) */
  localStation: { name: string; x: number; z: number; badgeChar?: string };
  /** Named buildings of the hand-tuned district map (district-local), for landmark placement */
  namedBuildings: OsmBuildingData[];
  /** All building footprints of the hand-tuned district map as [minX, maxX, minZ, maxZ] (district-local) */
  buildingBoxes: Array<[number, number, number, number]>;
  scooterSpawn: { x: number; z: number; heading: number };
  playerSpawn: { x: number; z: number; heading: number };
  shops: OsmDeliverySpot[];
  residences: OsmDeliverySpot[];
  serviceSpots: { gas: OsmServiceSpot; repair: OsmServiceSpot };
}

export interface ExtraLandmarkData {
  id: string;
  kind: 'subway' | 'gate';
  name: string;
  sub: string;
  line?: StationLineId;
  spot: OsmServiceSpot;
}

/** Always-loaded open-world data (public/map/suwon/world.json) */
export interface OpenWorldData {
  meta: {
    name: string;
    attribution: string;
    osmTimestamp: string;
    origin: { lat: number; lon: number };
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
    chunkSize: number;
    chunkGrid: { originX: number; originZ: number; cols: number; rows: number };
  };
  nodes: OsmGraphNode[];
  edges: OsmGraphEdge[];
  busStops: OsmBusStopData[];
  /** Marked pedestrian crossings away from the signalized junctions (OSM), snapped onto their road */
  crossings?: CrossingData[];
  legacyDistricts: LegacyDistrictData[];
  /** Work districts beyond the hand-tuned four (영통·성균관대·장안·호매실·세류·망포·화서·월드컵경기장): spawn, station and service bays */
  workDistricts?: WorkDistrictData[];
  /** Extra open-world 3D landmarks (remaining subway stations + 3 Hwaseong fortress gates) */
  extraLandmarks?: ExtraLandmarkData[];
  /** Neighbourhood names (OSM place = quarter / neighbourhood: 동, suburb: 구) for area names outside the districts */
  places?: Array<{ n: string; x: number; z: number; k: 'q' | 's' }>;
  /** Rail & subway stations inside Suwon (OSM railway=station) for the navigation map */
  stations?: StationData[];
  /** Curbside shops generated from OSM food places across the whole map (outside the legacy districts) */
  generatedShops?: OsmDeliverySpot[];
  /** Customer lobbies generated from OSM residential buildings across the whole map */
  generatedResidences?: OsmDeliverySpot[];
  /** Gas stations from OSM (amenity=fuel) plus generic ones on arterials, outside the legacy districts */
  generatedFuelStations?: Array<OsmServiceSpot & { id: string; name: string }>;
  chunks: ChunkIndexEntry[];
}

export function gridSpecOf(world: OpenWorldData): ChunkGridSpec {
  return { ...world.meta.chunkGrid, size: world.meta.chunkSize };
}

/** A painted crosswalk across a road: centre, the road's heading and width, signalized (mid-block lights) or not */
export interface CrossingData {
  x: number;
  z: number;
  h: number;
  w: number;
  sig?: boolean;
}

/** A Suwon rail / subway station on the phone navigation map */
export type StationLineId = '1' | '수인분당' | '신분당';
export interface StationData {
  n: string;
  x: number;
  z: number;
  lines: StationLineId[];
}
