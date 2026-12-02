/** Speed bumps with their warning signs */
import * as THREE from 'three';
import { ACTIVE_MAP_DATA } from '../data/suwonDistricts';
import { createSignTexture, createSpeedBumpTexture } from './cityTextures';
import type { CityWorld } from './CityWorld';
import { NEARBY_INSTANCES, buildInstanced, placeMatrix } from './instancing';
import { excludeFromMirrors, freezeStatic } from './renderLayers';

/** Bumps (and their signs) are drawn within this distance of the player */
const BUMP_DRAW_RADIUS_M = 220;

/**
 * Korean yellow/black striped rounded speed bumps on real Suwon residential / alley roads, each with a curbside
 * warning sign: 14 in a legacy district, about one per 0.05 km² of road network across the open world. Drawn as
 * three InstancedMeshes (hump, pole, sign board) showing only those around the player.
 */
export function buildSpeedBumps(host: CityWorld): void {
  const nodes = ACTIVE_MAP_DATA.nodes;
  const bumpMat = new THREE.MeshStandardMaterial({
    map: createSpeedBumpTexture(),
    roughness: 0.72,
    metalness: 0.08,
  });
  const signPoleMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.5, roughness: 0.5 });
  const signFaceMat = new THREE.MeshBasicMaterial({
    map: createSignTexture('⚠️ 과속방지턱', '#facc15', '#0f172a'),
  });

  // Pick up to 14 well-spaced residential / alley / secondary road segments!
  const candidates = ACTIVE_MAP_DATA.edges
    .filter((e) => !e.isMajor && e.dist >= 28 && e.width >= 7.0)
    .sort((a, b) => b.dist - a.dist);

  // Legacy district: 14 bumps; unified city: the same spacing over the whole road network (up to 600)
  const maxBumps = host.unified ? 600 : 14;
  const humps: THREE.Matrix4[] = [];
  const poles: THREE.Matrix4[] = [];
  const boards: THREE.Matrix4[] = [];
  for (const e of candidates) {
    if (host.speedBumps.length >= maxBumps) break;
    const na = nodes[e.a];
    const nb = nodes[e.b];
    const mx = (na.x + nb.x) * 0.5;
    const mz = (na.z + nb.z) * 0.5;
    if (host.speedBumps.some((b) => Math.hypot(b.x - mx, b.z - mz) < 62)) continue;

    const angle = Math.atan2(nb.x - na.x, nb.z - na.z); // travel direction heading (0 = +Z)
    const humpLength = e.width * 0.92;
    // the unit hump is stretched across the road to its width
    humps.push(placeMatrix(mx, 0.036, mz, angle, new THREE.Matrix4().makeScale(humpLength, 1, 1)));

    // Curbside warning signpost
    const rx = -Math.cos(angle);
    const rz = Math.sin(angle);
    const sx = mx + rx * (e.width * 0.5 + 0.9);
    const sz = mz + rz * (e.width * 0.5 + 0.9);
    poles.push(placeMatrix(sx, 1.0, sz));
    boards.push(placeMatrix(sx, 1.85, sz, angle));

    host.speedBumps.push({
      id: `bump-${host.speedBumps.length + 1}`,
      x: mx,
      z: mz,
      axis: Math.abs(Math.sin(angle)) > 0.7 ? 'ew' : 'ns',
      angle,
      halfLength: humpLength * 0.5,
      halfWidth: 1.25,
      label: e.name ? `${e.name} 과속방지턱` : '인계동 이면도로 과속방지턱',
    });
  }
  if (humps.length === 0) return;

  // arch bulging +Y, 1m long across the road (X), 6.8 x 0.15m deep along travel (Z)
  const humpGeo = new THREE.CylinderGeometry(0.15, 0.15, 1, 10, 1, false, 0, Math.PI);
  humpGeo.rotateZ(Math.PI / 2);
  humpGeo.scale(1, 1, 6.8);
  const hump = buildInstanced(humpGeo, bumpMat, humps);
  hump.receiveShadow = true;
  hump.castShadow = true;
  const pole = buildInstanced(new THREE.CylinderGeometry(0.04, 0.04, 2.0, 6), signPoleMat, poles);
  const board = buildInstanced(new THREE.BoxGeometry(0.9, 0.34, 0.05), signFaceMat, boards);
  for (const m of [hump, pole, board]) {
    NEARBY_INSTANCES.register(m, BUMP_DRAW_RADIUS_M);
    if (m !== hump) excludeFromMirrors(m);
    host.root.add(m);
    freezeStatic(m);
  }
}
