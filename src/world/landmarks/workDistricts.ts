/**
 * Landmarks of the open-world work districts (영통역 · 성균관대역 · 세류역 subway entrances, 장안구청 civic sign,
 * 호매실 gateway with a clock tower). Built in the landmark's local space: the group stands on the sidewalk bay the
 * map build chose (origin), its +Z facing the road.
 */
import * as THREE from 'three';
import type { SuwonLandmarksBuilder } from '../SuwonLandmarks';
import { createRichBannerTexture } from './landmarkParts';

type SubwaySpec = { kind: 'subway'; title: string; sub: string; line: string; lineHex: number; lineCss: string; mapName: string };
type CivicSpec = { kind: 'civic'; title: string; sub: string; mapName: string };
type GatewaySpec = { kind: 'gateway'; title: string; sub: string; mapName: string };
export type WorkLandmarkSpec = SubwaySpec | CivicSpec | GatewaySpec;

export const WORK_LANDMARKS: Record<string, WorkLandmarkSpec> = {
  yeongtong: {
    kind: 'subway',
    title: 'K247  영통역',
    sub: '수인·분당선 · 1번 출구 · 영통 먹자골목',
    line: '🚇 수인분당선',
    lineHex: 0xf59e0b,
    lineCss: '#f59e0b',
    mapName: '영통역 (수인분당선)',
  },
  skku: {
    kind: 'subway',
    title: 'P155  성균관대역',
    sub: '1호선 · 1번 출구 · 성균관대 자연과학캠퍼스',
    line: '🚇 1호선',
    lineHex: 0x1d4ed8,
    lineCss: '#1d4ed8',
    mapName: '성균관대역 (1호선)',
  },
  seryu: {
    kind: 'subway',
    title: 'P156  세류역',
    sub: '1호선 · 2번 출구 · 수원버스터미널 방면',
    line: '🚇 1호선',
    lineHex: 0x1d4ed8,
    lineCss: '#1d4ed8',
    mapName: '세류역 (1호선)',
  },
  jangan: { kind: 'civic', title: '수원시 장안구청', sub: 'JANGAN-GU OFFICE · 정자동', mapName: '장안구청' },
  homaesil: { kind: 'gateway', title: '호매실', sub: '살기 좋은 호매실 택지지구', mapName: '호매실 택지지구' },
};

/** Footprint (local metres, half sizes) a landmark blocks: riders go around it */
export const WORK_LANDMARK_HALF = { subway: [3.8, 2.4], civic: [4.4, 1.6], gateway: [4.6, 1.2] } as const;

export function buildWorkDistrictLandmark(host: SuwonLandmarksBuilder, spec: WorkLandmarkSpec): void {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.3 });
  if (spec.kind === 'subway') buildSubwayEntrance(host, g, spec, steelMat);
  else if (spec.kind === 'civic') buildCivicSign(host, g, spec, steelMat);
  else buildGateway(host, g, spec, steelMat);
  host.ctx.root.add(g);
  const icon = spec.kind === 'subway' ? '🚇' : spec.kind === 'civic' ? '🏛️' : '🏘️';
  const color = spec.kind === 'subway' ? spec.lineCss : spec.kind === 'civic' ? '#0ea5e9' : '#16a34a';
  host.registerLandmark(spec.mapName, spec.mapName.replace(/ \(.*\)$/, ''), icon, 0, 0, color);
}

/** Sloped glass canopy over stairs down, line-coloured header band with the station banner, pole totem */
function buildSubwayEntrance(host: SuwonLandmarksBuilder, g: THREE.Group, spec: SubwaySpec, steelMat: THREE.Material): void {
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.44, roughness: 0.14, metalness: 0.25 });
  const lineMat = host.createGlowMat(spec.lineHex, spec.lineHex, 0.45, 1.9);
  const curb = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.9, 4.2), new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75 }));
  curb.position.set(0, 0.45, -0.3);
  const pit = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 3.0), new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.95 }));
  pit.position.set(0, 0.08, -0.1);
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x334155 });
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 0.45), stepMat);
    step.position.set(0, 0.16 - i * 0.02, 0.9 - i * 0.55);
    g.add(step);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.22, 4.8), glassMat);
  roof.position.set(0, 3.45, -0.1);
  roof.rotation.x = 0.16;
  for (const rx of [-3.5, -1.2, 1.2, 3.5]) {
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.3, 0.18), steelMat);
    back.position.set(rx, 1.65, -2.1);
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.8, 0.18), steelMat);
    front.position.set(rx, 1.9, 1.85);
    g.add(back, front);
  }
  const band = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.55, 0.42), lineMat);
  band.position.set(0, 3.92, 1.92);
  const banner = new THREE.Mesh(
    new THREE.BoxGeometry(7.4, 1.25, 0.26),
    new THREE.MeshBasicMaterial({ map: createRichBannerTexture(spec.title, spec.sub, '#0f172a', spec.lineCss, '#f8fafc', '#e2e8f0') }),
  );
  banner.position.set(0, 4.72, 1.92);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.2, 10), steelMat);
  pole.position.set(4.6, 3.1, 1.6);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.25, 20), lineMat);
  disc.rotation.x = Math.PI / 2;
  disc.position.set(4.6, 6.2, 1.6);
  const label = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.72, 0.2),
    new THREE.MeshBasicMaterial({ map: host.ctx.createSignTexture(spec.line, spec.lineCss, '#ffffff') }),
  );
  label.position.set(4.6, 5.1, 1.6);
  g.add(curb, pit, roof, band, banner, pole, disc, label);
}

/** Stone plinth with the office name, three flagpoles behind it */
function buildCivicSign(host: SuwonLandmarksBuilder, g: THREE.Group, spec: CivicSpec, steelMat: THREE.Material): void {
  const stone = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85 });
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.6, 1.2), stone);
  plinth.position.set(0, 0.8, 0.2);
  const face = new THREE.Mesh(
    new THREE.BoxGeometry(7.4, 1.1, 0.1),
    new THREE.MeshBasicMaterial({ map: createRichBannerTexture(spec.title, spec.sub, '#1e3a5f', '#93c5fd', '#ffffff', '#bfdbfe') }),
  );
  face.position.set(0, 0.95, 0.83);
  const glow = host.createGlowMat(0xe0f2fe, 0x7dd3fc, 0.1, 1.4);
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.12, 0.12), glow);
  lightBar.position.set(0, 0.12, 0.9);
  g.add(plinth, face, lightBar);
  const flagColors = [0xffffff, 0x2563eb, 0x16a34a];
  [-2.6, 0, 2.6].forEach((x, i) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 9, 8), steelMat);
    pole.position.set(x, 4.5, -1.0);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 0.03), new THREE.MeshStandardMaterial({ color: flagColors[i], roughness: 0.8 }));
    flag.position.set(x + 0.8, 8.3, -1.0);
    g.add(pole, flag);
  });
}

/** Wide stone gateway sign of the housing district with a small clock tower beside it */
function buildGateway(host: SuwonLandmarksBuilder, g: THREE.Group, spec: GatewaySpec, steelMat: THREE.Material): void {
  const stone = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.8 });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.2, 0.9), stone);
  wall.position.set(-1.2, 1.1, 0);
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(5.8, 1.4, 0.08),
    new THREE.MeshBasicMaterial({ map: createRichBannerTexture(spec.title, spec.sub, '#14532d', '#86efac', '#ffffff', '#dcfce7') }),
  );
  sign.position.set(-1.2, 1.25, 0.5);
  const planter = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.5, 1.4), new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.9 }));
  planter.position.set(-1.2, 0.25, 0.9);
  g.add(wall, sign, planter);
  // clock tower
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.1, 6.4, 1.1), new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.7 }));
  shaft.position.set(3.6, 3.2, 0);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), steelMat);
  head.position.set(3.6, 7.1, 0);
  const faceMat = host.createGlowMat(0xfefce8, 0xfef08a, 0.15, 1.6);
  for (const side of [1, -1]) {
    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.58, 20), faceMat);
    clock.position.set(3.6, 7.1, side * 0.76);
    if (side < 0) clock.rotation.y = Math.PI;
    g.add(clock);
  }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.1, 1.2, 4), new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.6 }));
  cap.position.set(3.6, 8.45, 0);
  cap.rotation.y = Math.PI / 4;
  g.add(shaft, head, cap);
}
