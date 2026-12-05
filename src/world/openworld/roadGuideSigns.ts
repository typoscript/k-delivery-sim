/**
 * Korean arterial overhead road guide signs (교차로 초록 방면 이정표): placed ahead of major signalized
 * intersections across Suwon, computing real Left / Straight / Right destinations (districts, stations,
 * Hwaseong gates) from each approach direction. Registered lazily with ProximityCuller (1 chunk radius,
 * disposed on unload, excluded from mirrors, skipped on "낮음" graphics quality).
 */
import * as THREE from 'three';
import type { OsmGraphEdge, OsmGraphNode } from '../../data/suwonTypes';
import type { MapDetail } from './ChunkMeshBuilder';
import type { ProximityCuller } from './ProximityCuller';
import { excludeFromMirrors, freezeStatic } from '../renderLayers';

export interface GuideTarget {
  name: string;
  x: number;
  z: number;
}

export interface RoadGuideSignPlacement {
  /** Pole base position on the right sidewalk (world x, z) */
  x: number;
  z: number;
  /** Direction drivers are travelling as they face the sign (rad: fx = sin(h), fz = cos(h)) */
  heading: number;
  /** Offset of the overhead sign board to the left of the pole (over the right lane) */
  armLen: number;
  left: string;
  straight: string;
  right: string;
}

/** Minimum distance between two guide-sign junctions across the city (m) */
const JUNCTION_SPACING_M = 340;
/** Minimum distance from the junction to a named destination shown on its board (m) */
const MIN_TARGET_DIST_M = 450;

/**
 * Picks the best destination name in a directional sector (dot with desired unit direction > 0.55),
 * preferring closer well-aligned landmarks/districts.
 */
function pickTargetInDir(
  jx: number,
  jz: number,
  ux: number,
  uz: number,
  targets: readonly GuideTarget[],
  exclude: ReadonlySet<string>
): string {
  let best = '';
  let bestScore = Infinity;
  for (const t of targets) {
    if (exclude.has(t.name)) continue;
    const dx = t.x - jx;
    const dz = t.z - jz;
    const d = Math.hypot(dx, dz);
    if (d < MIN_TARGET_DIST_M || d > 9500) continue;
    const align = (dx * ux + dz * uz) / d;
    if (align < 0.58) continue;
    // Favour close, well-aligned targets
    const score = d / (align * align);
    if (score < bestScore) {
      bestScore = score;
      best = t.name;
    }
  }
  return best;
}

/**
 * Plans Korean green directional guide signs at well-spaced major signalized intersections.
 * Pure deterministic function, unit tested.
 */
export function planRoadGuideSigns(
  nodes: readonly OsmGraphNode[],
  edges: readonly OsmGraphEdge[],
  targets: readonly GuideTarget[],
  curbOffset: (x: number, z: number) => number
): RoadGuideSignPlacement[] {
  if (targets.length === 0) return [];
  const majorByNode = new Map<number, OsmGraphEdge[]>();
  for (const e of edges) {
    if (!e.isMajor || e.dist < 24) continue;
    const a = majorByNode.get(e.a);
    if (a) a.push(e);
    else majorByNode.set(e.a, [e]);
    const b = majorByNode.get(e.b);
    if (b) b.push(e);
    else majorByNode.set(e.b, [e]);
  }

  const out: RoadGuideSignPlacement[] = [];
  const placed: Array<[number, number]> = [];
  for (const n of nodes) {
    if (!n.isSignal) continue;
    const list = majorByNode.get(n.id);
    if (!list || list.length < 3) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - n.x, pz - n.z) < JUNCTION_SPACING_M)) continue;

    // Pick the widest / longest approaching arm
    const bestEdge = [...list].sort((p, q) => q.width - p.width || q.dist - p.dist)[0];
    const otherId = bestEdge.a === n.id ? bestEdge.b : bestEdge.a;
    const from = nodes[otherId];
    const dx = n.x - from.x;
    const dz = n.z - from.z;
    const len = Math.hypot(dx, dz);
    if (len < 28) continue;
    const fx = dx / len;
    const fz = dz / len;
    // Right of travel = forward x up = (-fz, 0, fx); Left = (fz, 0, -fx)
    const rx = -fz;
    const rz = fx;
    const lx = fz;
    const lz = -fx;

    const backM = Math.min(len * 0.45, 19);
    const px = n.x - fx * backM + rx * (bestEdge.width / 2 + 0.9);
    const pz = n.z - fz * backM + rz * (bestEdge.width / 2 + 0.9);
    if (curbOffset(px, pz) < 0.35) continue;

    const used = new Set<string>();
    const straight = pickTargetInDir(n.x, n.z, fx, fz, targets, used);
    if (straight) used.add(straight);
    const left = pickTargetInDir(n.x, n.z, lx, lz, targets, used);
    if (left) used.add(left);
    const right = pickTargetInDir(n.x, n.z, rx, rz, targets, used);
    if (!straight && !left && !right) continue;

    placed.push([n.x, n.z]);
    out.push({
      x: px,
      z: pz,
      heading: Math.atan2(fx, fz),
      armLen: Math.min(3.4, bestEdge.width * 0.25 + 1.0),
      left,
      straight,
      right,
    });
  }
  return out;
}

function createGuideSignTexture(s: RoadGuideSignPlacement): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 224;
  const g = c.getContext('2d')!;
  // Authentic Korean highway / arterial road guide sign green (#006b4f)
  g.fillStyle = '#006b4f';
  g.fillRect(0, 0, 512, 224);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 8;
  g.strokeRect(10, 10, 492, 204);

  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Top straight destination (↑)
  if (s.straight) {
    g.font = '900 40px sans-serif';
    g.fillText(`↑  ${s.straight}`, 256, 68, 460);
  }
  // Divider line
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.fillRect(28, 114, 456, 3);

  // Bottom left (←) & right (→) destinations
  g.fillStyle = '#ffffff';
  g.font = '800 32px sans-serif';
  if (s.left) {
    g.textAlign = 'left';
    g.fillText(`← ${s.left}`, 30, 166, 215);
  }
  if (s.right) {
    g.textAlign = 'right';
    g.fillText(`${s.right} →`, 482, 166, 215);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const POLE_MAT = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.55, metalness: 0.45 });
const BACK_MAT = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 });

function buildGuideSignObject(s: RoadGuideSignPlacement): { object: THREE.Object3D; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'road_guide_sign';
  group.position.set(s.x, 0, s.z);
  // Local +Z faces the travel direction (drivers approach along +Z, so the sign face looks toward -Z!)
  group.rotation.y = s.heading;

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.14, 6.2, 8);
  const pole = new THREE.Mesh(poleGeo, POLE_MAT);
  pole.position.set(0, 3.1, 0);

  // Arm reaches left (+X in local coords since heading=0 faces +Z and +X is left!) over the right lane
  const armGeo = new THREE.BoxGeometry(s.armLen + 1.2, 0.14, 0.14);
  const arm = new THREE.Mesh(armGeo, POLE_MAT);
  arm.position.set((s.armLen + 1.2) / 2, 5.7, 0);

  const tex = createGuideSignTexture(s);
  const faceMat = new THREE.MeshBasicMaterial({ map: tex });
  const boardGeo = new THREE.BoxGeometry(3.8, 1.65, 0.12);
  // BoxGeometry material order: +x, -x, +y, -y, +z (away from driver), -z (facing approaching driver!)
  const board = new THREE.Mesh(boardGeo, [BACK_MAT, BACK_MAT, BACK_MAT, BACK_MAT, BACK_MAT, faceMat]);
  board.position.set(s.armLen, 5.45, 0);

  group.add(pole, arm, board);
  excludeFromMirrors(group);
  freezeStatic(group);

  return {
    object: group,
    dispose: () => {
      poleGeo.dispose();
      armGeo.dispose();
      boardGeo.dispose();
      faceMat.dispose();
      tex.dispose();
    },
  };
}

/** Registers every planned intersection guide sign lazily with ProximityCuller */
export function registerRoadGuideSigns(
  culler: ProximityCuller,
  parent: THREE.Object3D,
  signs: readonly RoadGuideSignPlacement[],
  detail: () => MapDetail = () => 'high'
): number {
  for (const s of signs) {
    culler.registerLazy(
      parent,
      s.x,
      s.z,
      () => {
        if (detail() === 'low') return { object: new THREE.Group(), dispose: () => {} };
        return buildGuideSignObject(s);
      },
      1,
      2,
    );
  }
  return signs.length;
}
