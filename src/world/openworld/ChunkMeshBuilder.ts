import * as THREE from 'three';
import { addChunkGrounds } from './chunkGrounds';
import { ObstacleBox } from '../../types';
import { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import { BuildingWallCategory, buildingWallCategory } from '../cityTextures';
import { ChunkData } from './OpenWorldTypes';
import { freezeStatic } from '../renderLayers';
import { GeoBuffer, addDisc, addFlatPolygon, addRibbon } from './geoBuffer';
import { FAR_WALL_COLORS, addBuilding, addRooftop, addStorefronts, wallTintOf } from './chunkBuildings';
import {
  CENTRE_LINE_COLOR,
  ROAD_UV_SCALE,
  ROAD_Y_MAJOR,
  ROAD_Y_MINOR,
  SCHOOL_ZONE_M,
  addBridgeRailings,
  addOneWayArrows,
  addRaisedSidewalk,
  addRoadEdges,
  addRoadWords,
  addSchoolZonePaving,
  addSecondarySidewalkCurb,
} from './chunkRoads';
import { addChunkStreamBanks } from './chunkStreams';

// Re-export the split chunk-geometry helpers so existing imports stay intact
export { GeoBuffer, addFlatPolygon, addQuad, addRibbon } from './geoBuffer';
export { addBuilding, addRooftop, addStorefronts, wallTintOf } from './chunkBuildings';
export {
  BUS_LANE_MIN_WIDTH,
  ROAD_TEXT_ROWS,
  SCHOOL_ZONE_M,
  addBridgeRailings,
  addOneWayArrows,
  addRoadEdges,
  addRoadText,
  addRoadWords,
  addSchoolZonePaving,
  laneDividerOffsets,
} from './chunkRoads';
export type { RoadTextWord } from './chunkRoads';
export { EMBANKMENT_M, bridgeWaterCrossings } from './chunkStreams';

/**
 * Builds the render meshes + colliders for ONE streaming chunk.
 *
 * Everything of the same material is merged into a single BufferGeometry, so a chunk costs a fixed
 * handful of draw calls (~10) no matter whether it holds 5 or 165 buildings. Materials are shared and
 * injected (never disposed per chunk); only the chunk's own geometries are disposed on unload.
 *
 * Geometry emitters live in sibling modules: `geoBuffer`, `chunkBuildings`, `chunkRoads`, `chunkStreams`,
 * and `chunkGrounds`.
 */

export interface ChunkMaterials {
  walls: Record<BuildingWallCategory, THREE.Material>;
  roof: THREE.Material;
  road: THREE.Material;
  roadLine: THREE.Material;
  park: THREE.Material;
  water: THREE.Material;
  plaza: THREE.Material;
  /** Far LOD: untextured vertex-coloured buildings (one mesh per chunk) */
  farBuildings: THREE.Material;
  /**
   * Vertex-coloured material for ALL road paint and curbs of a chunk (yellow centre dashes, white edge lines and
   * lane dividers, raised curbs) in one draw call; without it only the yellow dashes are drawn with `roadLine`
   */
  roadMarkings?: THREE.Material;
  /** Road text atlas (버스전용 / 천천히 / 어린이보호구역 rows); none when omitted */
  roadText?: THREE.Material;
  /** Vertex-coloured material for ground-floor shopfronts (glass + signboards in one draw call); none when omitted */
  storefront?: THREE.Material;
  /** Running water of streams (its texture scrolls along the flow); streams use `water` when omitted */
  stream?: THREE.Material;
  /** Raised textured Korean interlocking sidewalk apron along curbed streets (1 draw call per chunk) */
  sidewalk?: THREE.Material;
}

/** Chunks whose centre is farther than this from the camera draw the single-mesh far LOD */
export const BUILDING_LOD_DISTANCE = 300;

/** Roads that belong to this chunk (edges bucketed by midpoint, junction discs by node position) */
export interface ChunkRoads {
  nodes: readonly OsmGraphNode[];
  edges: readonly OsmGraphEdge[];
  discNodeIds: readonly number[];
  nodeMaxWidth: Float32Array;
  /** Metres from a point to the nearest road edge (street-facing walls get shopfronts); none when omitted */
  curbOffset?: (x: number, z: number) => number;
  /** Bridges of this chunk and the chunks around it (streams of this chunk get a shade where one crosses) */
  bridges?: readonly OsmGraphEdge[];
}

export interface ChunkBuildResult {
  group: THREE.Group;
  obstacles: ObstacleBox[];
  buildingCount: number;
  triangleCount: number;
  drawCalls: number;
  dispose: () => void;
}

/** Buildings at/above this height cast shadows (same threshold CityWorld uses) */
const SHADOW_HEIGHT_M = 18;

/**
 * Map detail per graphics quality. 'medium' (보통): rooftop parapets without the structures on them; 'low' (낮음): no
 * rooftops, shopfronts or painted road words - plain walls / roofs, lane lines and curbs only
 */
export type MapDetail = 'high' | 'medium' | 'low';

export function buildChunkMeshes(
  chunk: ChunkData,
  roads: ChunkRoads,
  mats: ChunkMaterials,
  detail: MapDetail = 'high'
): ChunkBuildResult {
  const lowDetail = detail === 'low';
  const group = new THREE.Group();
  group.name = `chunk_${chunk.ix}_${chunk.iz}`;
  const geometries: THREE.BufferGeometry[] = [];
  let triangleCount = 0;

  let drawCalls = 0;
  const addMesh = (
    buf: GeoBuffer,
    mat: THREE.Material,
    opts: { cast?: boolean; receive?: boolean; order?: number; parent?: THREE.Object3D; countDraw?: boolean }
  ) => {
    const geo = buf.toGeometry();
    if (!geo) return;
    geometries.push(geo);
    if (opts.countDraw !== false) {
      triangleCount += buf.triangles;
      drawCalls++;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !!opts.cast;
    mesh.receiveShadow = opts.receive ?? true;
    if (opts.order !== undefined) mesh.renderOrder = opts.order;
    mesh.matrixAutoUpdate = false; // static world geometry
    mesh.updateMatrix();
    (opts.parent ?? group).add(mesh);
  };

  // --- Buildings: one merged wall mesh per (facade category x shadow caster), one shared roof mesh pair
  const wallBufs = new Map<string, GeoBuffer>();
  const roofTall = new GeoBuffer();
  const roofLow = new GeoBuffer();
  const farBuf = new GeoBuffer(true);
  const shopfronts = new GeoBuffer(true);
  const withStorefronts = !lowDetail && !!(roads.curbOffset && mats.storefront);
  const obstacles: ObstacleBox[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of chunk.buildings) {
    const tall = b.height >= SHADOW_HEIGHT_M;
    const cat = buildingWallCategory(b.kind, b.height);
    const key = `${cat}|${tall ? 'T' : 'L'}`;
    let wb = wallBufs.get(key);
    if (!wb) wallBufs.set(key, (wb = new GeoBuffer(true)));
    farBuf.color.copy(FAR_WALL_COLORS[cat]);
    wb.color.copy(wallTintOf(cat, b));
    addBuilding(wb, tall ? roofTall : roofLow, b, farBuf);
    if (!lowDetail) addRooftop(tall ? roofTall : roofLow, b, detail === 'high');
    if (withStorefronts) addStorefronts(shopfronts, shopfronts, b, roads.curbOffset!, detail === 'high');
    obstacles.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ, pts: b.pts });
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
  }
  if (chunk.buildings.length > 0) {
    // Building LOD: textured per-category meshes nearby, one untextured vertex-coloured mesh far away.
    // Vertices stay in world space; the LOD node sits at the chunk centre so distance is measured
    // from there and its levels are offset back.
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const lod = new THREE.LOD();
    lod.position.set(cx, 0, cz);
    const near = new THREE.Group();
    near.position.set(-cx, 0, -cz);
    const far = new THREE.Group();
    far.position.set(-cx, 0, -cz);
    for (const [key, buf] of wallBufs) {
      const [cat, tall] = key.split('|') as [BuildingWallCategory, string];
      addMesh(buf, mats.walls[cat], { cast: tall === 'T', parent: near });
    }
    addMesh(roofTall, mats.roof, { cast: true, parent: near });
    addMesh(roofLow, mats.roof, { parent: near });
    if (withStorefronts) {
      addMesh(shopfronts, mats.storefront!, { parent: near });
    }
    addMesh(farBuf, mats.farBuildings, { parent: far, countDraw: false });
    lod.addLevel(near, 0);
    lod.addLevel(far, BUILDING_LOD_DISTANCE);
    group.add(lod);
  }

  // --- Roads: merged ribbons + junction discs + yellow centre dashes on arterials
  const road = new GeoBuffer();
  // With roadMarkings every bit of paint and curb shares one vertex-coloured mesh
  const lines = new GeoBuffer(!!mats.roadMarkings);
  const edges = mats.roadMarkings ? lines : null;
  const sidewalkBuf = mats.sidewalk && !lowDetail ? new GeoBuffer() : null;
  // markings / curbs stop short of junction discs, and of crosswalks + stop lines at signals
  const trimAt = (id: number) => Math.max(roads.nodeMaxWidth[id] * 0.55 + 0.5, roads.nodes[id].isSignal ? 11.5 : 0);
  const text = mats.roadText && !lowDetail ? new GeoBuffer() : null;
  // schools / kindergartens / daycare centres of this chunk: roads near them are children's protection zones
  const schools = text
    ? chunk.buildings.filter((b) => /초등학교|유치원|어린이집/.test(b.name)).map((b) => [b.cx, b.cz] as const)
    : [];
  for (const e of roads.edges) {
    const a = roads.nodes[e.a];
    const b = roads.nodes[e.b];
    const y = e.isMajor ? ROAD_Y_MAJOR : ROAD_Y_MINOR;
    addRibbon(road, [[a.x, a.z], [b.x, b.z]], e.width, y, ROAD_UV_SCALE);
    const marked = e.isMajor || (e.lanes ?? 0) >= 4;
    if (marked && e.width >= 8 && edges)
      addRoadEdges(edges, edges, a.x, a.z, b.x, b.z, e.width, y, trimAt(e.a), trimAt(e.b), e.lanes ?? 0, !!e.oneway);
    else if (!lowDetail && e.width >= 6.5 && edges)
      addSecondarySidewalkCurb(edges, a.x, a.z, b.x, b.z, e.width, y, trimAt(e.a), trimAt(e.b));
    if (sidewalkBuf && e.width >= 6.5) {
      const blockedByRoad = (x: number, z: number) =>
        roads.edges.some((o) => {
          if (o === e) return false;
          const oa = roads.nodes[o.a];
          const ob = roads.nodes[o.b];
          const ox = ob.x - oa.x;
          const oz = ob.z - oa.z;
          const l2 = ox * ox + oz * oz || 1;
          const t = Math.max(0, Math.min(1, ((x - oa.x) * ox + (z - oa.z) * oz) / l2));
          return Math.hypot(oa.x + ox * t - x, oa.z + oz * t - z) < o.width / 2 + 1.1;
        });
      addRaisedSidewalk(sidewalkBuf, a.x, a.z, b.x, b.z, e.width, trimAt(e.a), trimAt(e.b), blockedByRoad);
    }
    if (text) addRoadWords(text, a, b, e, y, trimAt(e.a), trimAt(e.b), schools);
    if (edges && !lowDetail && !e.isMajor && schools.length > 0) {
      const midX = (a.x + b.x) / 2;
      const midZ = (a.z + b.z) / 2;
      if (schools.some(([sx, sz]) => Math.hypot(sx - midX, sz - midZ) < SCHOOL_ZONE_M)) {
        addSchoolZonePaving(edges, a, b, e.width, y, trimAt(e.a), trimAt(e.b));
      }
    }
    if (e.oneway && edges && !lowDetail) addOneWayArrows(edges, a, b, e.width, e.lanes ?? 0, y, trimAt(e.a), trimAt(e.b));
    if (e.bridge && edges && !lowDetail) {
      // no parapet where another road of the chunk runs through it (a road under the bridge, drawn at the same height)
      const blocked = (x: number, z: number) =>
        roads.edges.some((o) => {
          if (o === e || o.bridge) return false;
          const oa = roads.nodes[o.a];
          const ob = roads.nodes[o.b];
          const ox = ob.x - oa.x;
          const oz = ob.z - oa.z;
          const l2 = ox * ox + oz * oz || 1;
          const t = Math.max(0, Math.min(1, ((x - oa.x) * ox + (z - oa.z) * oz) / l2));
          return Math.hypot(oa.x + ox * t - x, oa.z + oz * t - z) < o.width / 2 + 1;
        });
      addBridgeRailings(edges, a.x, a.z, b.x, b.z, e.width, trimAt(e.a), trimAt(e.b), blocked);
    }
    // one-way streets have no centre line (white lane dividers only)
    if (marked && e.dist >= 10 && !e.oneway) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const count = Math.floor((e.dist - 4) / 9);
      if (lines.col) lines.color.copy(CENTRE_LINE_COLOR);
      for (let i = 0; i < count; i++) {
        const f0 = (i + 0.5) / count - 2 / e.dist;
        const f1 = (i + 0.5) / count + 2 / e.dist;
        addRibbon(lines, [[a.x + dx * f0, a.z + dz * f0], [a.x + dx * f1, a.z + dz * f1]], 0.22, y + 0.012, 0);
      }
    }
  }
  for (const id of roads.discNodeIds) {
    const n = roads.nodes[id];
    const w = roads.nodeMaxWidth[id];
    if (w > 0) addDisc(road, n.x, n.z, w * 0.51, w >= 11 ? ROAD_Y_MAJOR + 0.001 : ROAD_Y_MINOR + 0.001, ROAD_UV_SCALE);
  }
  // Streams: a stone embankment strip along both banks (under the water ribbon) and the shade of every bridge
  // over it, in the vertex-coloured markings mesh (no extra draw call)
  if (edges) {
    addChunkStreamBanks(edges, chunk.waterLines, roads.nodes, roads.bridges, roads.curbOffset);
  }
  // parking lots, pitches / school fields and walls ride along in the road and paint meshes
  addChunkGrounds(chunk, road, edges, obstacles);
  addMesh(road, mats.road, {});
  if (sidewalkBuf) addMesh(sidewalkBuf, mats.sidewalk!, {});
  addMesh(lines, mats.roadMarkings ?? mats.roadLine, { receive: !!mats.roadMarkings });
  if (text) addMesh(text, mats.roadText!, { receive: false, order: 1 });

  // --- Ground cover: parks, water bodies, rivers/streams, pedestrian streets
  const park = new GeoBuffer();
  for (const p of chunk.parks) addFlatPolygon(park, p.pts, 0.02, 0.1);
  addMesh(park, mats.park, {});

  const water = new GeoBuffer();
  for (const w of chunk.waters) addFlatPolygon(water, w.pts, 0.015, 0.05);
  // streams flow along their OSM direction: their own mesh when a flowing material is given (one draw call more,
  // only in chunks with a stream), else together with the still water
  const stream = mats.stream ? new GeoBuffer() : water;
  for (const wl of chunk.waterLines) addRibbon(stream, wl.pts, wl.width, 0.016, 0.05);
  addMesh(water, mats.water, {});
  if (stream !== water) addMesh(stream, mats.stream!, {});

  const plaza = new GeoBuffer();
  for (const pz of chunk.pedestrianPlazas) addRibbon(plaza, pz.pts, pz.width, 0.025, 0.25);
  addMesh(plaza, mats.plaza, {});

  // Static chunk: compute world matrices once, skip the subtree in per-frame scene updates
  freezeStatic(group);

  return {
    group,
    obstacles,
    buildingCount: chunk.buildings.length,
    triangleCount,
    // Near-level draw calls (the far level replaces all building meshes with one)
    drawCalls,
    dispose: () => {
      for (const g of geometries) g.dispose();
      geometries.length = 0;
      group.removeFromParent();
      group.clear();
    },
  };
}
