import * as THREE from 'three';
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';
import { SUWON_OPEN_WORLD } from '../data/suwonUnified';
import { OsmServiceSpot } from '../data/suwonTypes';
import { CITY_WORLD_LIMIT, ObstacleBox, ServiceStationInfo } from '../types';
import {
  BuiltStationProp,
  buildDetailedConvenienceStore,
  buildDetailedGasStation,
  buildDetailedRepairShop,
} from './serviceStationBuilders';

/** What the station builder needs from CityWorld */
export interface WorldPropHost {
  addProp(obj: THREE.Object3D, x: number, z: number, radiusChunks?: number, keep?: (o: THREE.Object3D) => boolean): void;
  addLazyProp?(x: number, z: number, build: () => BuiltStationProp, radiusChunks?: number): void;
  createSignTexture(title: string, bg: string, fg?: string): THREE.CanvasTexture;
}

/**
 * Roadside service stations: K-오일 self-service gas station (fuel), 번개 오토바이 센터 (repair / garage) and the
 * K-24 convenience store, one set per district (unified open world) or one set (legacy map), plus the
 * "is the player / scooter at it" checks used by the [E] interaction.
 */
export class ServiceStations {
  constructor(
    private readonly host: WorldPropHost,
    private readonly stations: ServiceStationInfo[],
    private readonly obstacles: ObstacleBox[],
    private readonly unified: boolean
  ) {}

  /** Builds K-Oil Self-Service Gas Station & Lightning Motorcycle Repair Center in open roadside bays */
  public build(): void {
    // Unified open world: OSM / generic gas stations between the districts (gas only)
    for (const f of ACTIVE_MAP_DATA.fuelStations ?? []) {
      this.buildGas(f, `⛽ ${f.name}`, f.name);
    }
    if (!this.unified || !ACTIVE_MAP_DATA.serviceSpotList) {
      this.buildSet(ACTIVE_MAP_DATA.serviceSpots.gas, ACTIVE_MAP_DATA.serviceSpots.repair, '인계', ACTIVE_MAP_DATA.meta.scooterSpawn, this.obstacles);
      return;
    }
    const labels: Record<string, string> = {
      ingye: '인계',
      haenggung: '행궁',
      suwon_station: '수원역',
      gwanggyo: '광교',
      yeongtong: '영통',
      skku: '성대',
      jangan: '장안',
      homaesil: '호매실',
      seryu: '세류',
    };
    for (const set of ACTIVE_MAP_DATA.serviceSpotList) {
      const d = SUWON_OPEN_WORLD.legacyDistricts.find((x) => x.id === set.districtId);
      if (!d) {
        // work district: its repair bay (the gas station is one of the map's own, built above) and store
        const w = SUWON_OPEN_WORLD.workDistricts?.find((x) => x.id === set.districtId);
        if (w) this.buildSet(null, set.repair, labels[set.districtId] ?? '수원', w.scooterSpawn, [], w.serviceSpots.convenience);
        continue;
      }
      // Buildings stream in later, so keep the convenience store clear of the district's known footprints
      const legacyBoxes: ObstacleBox[] = d.buildingBoxes.map(([minX, maxX, minZ, maxZ]) => ({
        minX: minX + d.origin.x,
        maxX: maxX + d.origin.x,
        minZ: minZ + d.origin.z,
        maxZ: maxZ + d.origin.z,
      }));
      this.buildSet(set.gas, set.repair, labels[set.districtId] ?? '수원', d.scooterSpawn, legacyBoxes);
    }
  }

  /** Registers a detailed station lazily on the open world (or builds once on legacy maps) */
  private placeStation(x: number, z: number, build: () => BuiltStationProp): void {
    if (this.host.addLazyProp) {
      this.host.addLazyProp(x, z, build, 2);
    } else {
      const built = build();
      this.host.addProp(built.object, x, z, 3);
    }
  }

  /** Branded Korean self-service gas station (canopy, LED price totem, dual pumps, office) */
  private buildGas(gas: OsmServiceSpot, signTitle: string, stationName: string): void {
    this.placeStation(gas.x, gas.z, () =>
      buildDetailedGasStation(gas.x, gas.z, gas.facingHeading, signTitle, stationName, (t, bg, fg) =>
        this.host.createSignTexture(t, bg, fg),
      ),
    );

    this.stations.push({
      name: stationName,
      kind: 'gas',
      padMinX: gas.x - 5.2,
      padMaxX: gas.x + 5.2,
      padMinZ: gas.z - 5.2,
      padMaxZ: gas.z + 5.2,
      interactX: gas.x,
      interactZ: gas.z,
      interactRadius: 5.5,
    });
  }

  private buildSet(
    gas: OsmServiceSpot | null,
    rep: OsmServiceSpot,
    label: string,
    spawn: { x: number; z: number },
    buildingBoxes: ObstacleBox[],
    /** A store bay already placed by the map build (work districts); else searched around the spawn */
    store?: OsmServiceSpot
  ): void {

    // 1. K-오일 셀프주유소 (a work district uses one of the map's own stations, built with the others)
    if (gas) this.buildGas(gas, `⛽ ${label} K-오일 셀프주유소`, `${label} K-오일 셀프주유소`);

    // 2. <district> 번개 오토바이 센터 (open shutter workshop bay, lift, tool cabinet, tire rack)
    this.placeStation(rep.x, rep.z, () =>
      buildDetailedRepairShop(rep.x, rep.z, rep.facingHeading, label, (t, bg, fg) =>
        this.host.createSignTexture(t, bg, fg),
      ),
    );

    this.stations.push({
      name: '번개 오토바이 센터',
      kind: 'repair',
      padMinX: rep.x - 5.2,
      padMaxX: rep.x + 5.2,
      padMinZ: rep.z - 5.2,
      padMaxZ: rep.z + 5.2,
      interactX: rep.x,
      interactZ: rep.z,
      interactRadius: 5.5,
    });

    // 3. 24시 한국 편의점 (K-24 편의점 — 스태미나 음료 & 보조배터리 급속 충전!)
    const nodes = ACTIVE_MAP_DATA.nodes;
    let cvsX = spawn.x + 32;
    let cvsZ = spawn.z + 18;
    let cvsHeading = 0;
    let bestScore = Infinity;

    if (store) {
      cvsX = store.x;
      cvsZ = store.z;
      cvsHeading = store.facingHeading;
    }
    for (const e of store ? [] : ACTIVE_MAP_DATA.edges) {
      if (e.dist < 16) continue;
      const na = nodes[e.a];
      const nb = nodes[e.b];
      const mx = (na.x + nb.x) * 0.5;
      const mz = (na.z + nb.z) * 0.5;
      const dx = nb.x - na.x;
      const dz = nb.z - na.z;
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len;
      const nz = dx / len;
      for (const side of [1, -1]) {
        const px = mx + nx * side * (e.width * 0.5 + 2.4);
        const pz = mz + nz * side * (e.width * 0.5 + 2.4);
        if (Math.abs(px) > CITY_WORLD_LIMIT - 35 || Math.abs(pz) > CITY_WORLD_LIMIT - 35) continue;
        const dSpawn = Math.hypot(px - spawn.x, pz - spawn.z);
        if (dSpawn < 24 || dSpawn > 135) continue;
        if (gas && Math.hypot(px - gas.x, pz - gas.z) < 28) continue;
        if (Math.hypot(px - rep.x, pz - rep.z) < 28) continue;
        const hitsBldg = buildingBoxes.some(
          (o) => px + 2.2 > o.minX && px - 2.2 < o.maxX && pz + 2.2 > o.minZ && pz - 2.2 < o.maxZ
        );
        if (hitsBldg) continue;
        const sc = Math.abs(dSpawn - 52);
        if (sc < bestScore) {
          bestScore = sc;
          cvsX = px;
          cvsZ = pz;
          cvsHeading = Math.atan2(mx - px, mz - pz);
        }
      }
    }

    this.placeStation(cvsX, cvsZ, () =>
      buildDetailedConvenienceStore(cvsX, cvsZ, cvsHeading, (t, bg, fg) =>
        this.host.createSignTexture(t, bg, fg),
      ),
    );

    this.stations.push({
      name: 'K-24 편의점 (24시)',
      kind: 'convenience',
      padMinX: cvsX - 4.8,
      padMaxX: cvsX + 4.8,
      padMinZ: cvsZ - 4.8,
      padMaxZ: cvsZ + 4.8,
      interactX: cvsX,
      interactZ: cvsZ,
      interactRadius: 5.4,
    });
  }

  public isPlayerNearConvenienceStore(px: number, pz: number): boolean {
    return this.stations.some(
      (st) => st.kind === 'convenience' && Math.hypot(px - st.interactX, pz - st.interactZ) <= st.interactRadius
    );
  }

  public isScooterOnGasPad(sx: number, sz: number): boolean {
    return this.stations.some(
      (st) => st.kind === 'gas' && sx >= st.padMinX && sx <= st.padMaxX && sz >= st.padMinZ && sz <= st.padMaxZ
    );
  }

  public isPlayerNearGasPump(px: number, pz: number): boolean {
    return this.stations.some(
      (st) => st.kind === 'gas' && Math.hypot(px - st.interactX, pz - st.interactZ) <= st.interactRadius
    );
  }

  public isScooterOnRepairPad(sx: number, sz: number): boolean {
    return this.stations.some(
      (st) => st.kind === 'repair' && sx >= st.padMinX && sx <= st.padMaxX && sz >= st.padMinZ && sz <= st.padMaxZ
    );
  }

  public isPlayerNearRepairShop(px: number, pz: number): boolean {
    return this.stations.some(
      (st) => st.kind === 'repair' && Math.hypot(px - st.interactX, pz - st.interactZ) <= st.interactRadius
    );
  }

  /** Nearest gas station to a position (any kind of station set) */
  public nearestGas(x: number, z: number): { name: string; dist: number } | null {
    let best: { name: string; dist: number } | null = null;
    for (const st of this.stations) {
      if (st.kind !== 'gas') continue;
      const d = Math.hypot(st.interactX - x, st.interactZ - z);
      if (!best || d < best.dist) best = { name: st.name, dist: d };
    }
    return best;
  }
}
