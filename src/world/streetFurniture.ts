/** Bus stops and street lamps (with their night light pools) */
import * as THREE from 'three';
import { excludeFromMirrors, freezeStatic } from './renderLayers';
import { buildInstanced, mergeStaticByMaterial, placeMatrix, NEARBY_INSTANCES } from './instancing';
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';
import { createSignTexture, createLampPoolTexture } from './cityTextures';
import { activeRoadProximity } from './roadProximity';
import type { CityWorld } from './CityWorld';

function createBitDisplayTexture(stopName: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 192, 256);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, 192, 46);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('수원 버스 도착안내', 96, 22);
  ctx.font = 'bold 13px sans-serif';
  ctx.fillStyle = '#bfdbfe';
  ctx.fillText(stopName.slice(0, 11), 96, 40);

  // Classic Korean amber/green LED bus arrival lines
  const rows = [
    { num: '13-1', eta: '곧 도착', col: '#ef4444' },
    { num: '92', eta: '3분 (2정거장)', col: '#facc15' },
    { num: '7-2', eta: '6분 (4정거장)', col: '#4ade80' },
    { num: '3000', eta: '9분 · 여유', col: '#38bdf8' },
  ];
  rows.forEach((r, idx) => {
    const y = 78 + idx * 42;
    ctx.fillStyle = '#111827';
    ctx.fillRect(8, y - 20, 176, 34);
    ctx.fillStyle = r.col;
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(r.num, 16, y + 3);
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(r.eta, 178, y + 2);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds real Suwon bus stop shelters with glowing Korean BIT arrival displays */
export function buildBusStops(host: CityWorld): void {
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.42,
    roughness: 0.15,
  });
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.65 });
  const bitFrameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.55, roughness: 0.35 });

  for (const bs of ACTIVE_MAP_DATA.busStops) {
    host.busStops.push({
      name: bs.name,
      x: bs.x,
      z: bs.z,
      shelterX: bs.shelterX,
      shelterZ: bs.shelterZ,
      facingHeading: bs.facingHeading,
      edgeIndex: bs.edgeIndex,
    });

    const buildShelter = () => {
    const g = new THREE.Group();
    g.position.set(bs.shelterX, 0.16, bs.shelterZ);
    g.rotation.y = bs.facingHeading;

    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 1.6), steelMat);
    roof.position.set(0, 2.55, 0);
    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.0, 0.08), glassMat);
    backGlass.position.set(0, 1.35, -0.65);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 0.48), benchMat);
    bench.position.set(0, 0.5, -0.3);

    const signMat = new THREE.MeshBasicMaterial({
      map: createSignTexture(`🚌 ${bs.name.slice(0, 12)}`, '#1d4ed8', '#ffffff'),
    });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.55, 0.12), signMat);
    signBoard.position.set(0, 2.95, 0.65);

    // Korean Bus Information Terminal (BIT LED arrival screen) standing beside the shelter
    const bitPole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.35, 0.16), bitFrameMat);
    bitPole.position.set(2.45, 1.175, 0.2);
    const bitCabinet = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.92, 0.2), bitFrameMat);
    bitCabinet.position.set(2.45, 1.92, 0.2);
    const bitTex = createBitDisplayTexture(bs.name);
    const bitScreenMat = bitTex ? new THREE.MeshBasicMaterial({ map: bitTex }) : null;
    const bitScreen = bitScreenMat
      ? new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.78), bitScreenMat)
      : null;
    if (bitScreen) bitScreen.position.set(2.45, 1.92, 0.31);

    g.add(roof, backGlass, bench, signBoard, bitPole, bitCabinet);
    if (bitScreen) g.add(bitScreen);
    const dispose = () => {
      for (const m of [roof, backGlass, bench, signBoard, bitPole, bitCabinet]) m.geometry.dispose();
      bitScreen?.geometry.dispose();
      // geometries created by the per-material merge
      g.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
      signMat.map?.dispose();
      signMat.dispose();
      bitScreenMat?.map?.dispose();
      bitScreenMat?.dispose();
    };
    return { object: g, dispose };
    };
    if (host.culler) {
      // 228 city-wide stops: build (and texture) each shelter only when the player gets close
      host.culler.registerLazy(host.root, bs.shelterX, bs.shelterZ, () => {
        const built = buildShelter();
        mergeStaticByMaterial(built.object);
        excludeFromMirrors(built.object);
        freezeStatic(built.object);
        return built;
      });
    } else {
      host.root.add(buildShelter().object);
    }
  }
}

export function buildStreetLamps(host: CityWorld): void {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 });
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 6.2, 6);
  const lampGeo = new THREE.BoxGeometry(0.52, 0.14, 0.26);

  const lampPositions: Array<[number, number]> = [];
  const prox = activeRoadProximity();
  for (const n of ACTIVE_MAP_DATA.nodes) {
    if (!n.isSignal) continue;
    for (const sign of [1, -1]) {
      for (let step = 0; step < 7; step++) {
        const d = 8.0 + step * 1.4;
        const lx = n.x + sign * d;
        const lz = n.z + sign * d;
        if (prox.curbOffset(lx, lz) >= 0.45) {
          lampPositions.push([lx, lz]);
          break;
        }
      }
    }
  }
  const poolMat = new THREE.MeshBasicMaterial({
    map: createLampPoolTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  host.lampPoolMat = poolMat;
  const poolGeo = new THREE.PlaneGeometry(14, 14);
  poolGeo.rotateX(-Math.PI / 2);

  // All lamp poles / heads / night light pools city-wide: 3 InstancedMeshes (was 3 meshes per lamp)
  const poles = buildInstanced(poleGeo, poleMat, lampPositions.map(([lx, lz]) => placeMatrix(lx, 3.15, lz)));
  const heads = buildInstanced(lampGeo, host.lampGlowMat, lampPositions.map(([lx, lz]) => placeMatrix(lx, 6.25, lz)));
  // Warm golden streetlamp light pools projected onto asphalt at night (zero PointLight cost!)
  const pools = buildInstanced(poolGeo, poolMat, lampPositions.map(([lx, lz]) => placeMatrix(lx, 0.072, lz)));
  poles.castShadow = true;
  // ~940 lamps city-wide: draw only those around the player
  for (const m of [poles, heads, pools]) NEARBY_INSTANCES.register(m, 300);
  for (const m of [poles, heads]) {
    excludeFromMirrors(m);
    host.root.add(m);
    freezeStatic(m);
  }
  excludeFromMirrors(pools);
  host.streetLampPoolGroup.add(pools);
  freezeStatic(pools);
  host.streetLampPoolGroup.visible = false;
  host.root.add(host.streetLampPoolGroup);
}
