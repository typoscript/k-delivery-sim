import * as THREE from 'three';
import type { DeliveryLocation } from '../types';
import { mergeColoredParts, placeMatrix } from './instancing';
import { withPrivateRandom } from './PedestrianFactory';

const POOL_SIZE = 6;
const ACTIVATE_RADIUS_M = 95;
const STALL_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });

type StallKind = 'pojangmacha' | 'bungeoppang';

function createStallBannerTexture(kind: StallKind): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  if (kind === 'pojangmacha') {
    ctx.fillStyle = '#c2410c';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#fef9c3';
    ctx.font = '900 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('포장마차 · 어묵 · 떡볶이', 128, 41);
  } else {
    ctx.fillStyle = '#b45309';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#fffbeb';
    ctx.font = '900 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('황금 붕어빵 · 호떡 · 오뎅', 128, 41);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a compact 3-draw-call Korean night street-food stall (orange tent + glowing bulb + banner) */
function buildStallGroup(kind: StallKind, bannerTex: THREE.CanvasTexture | null): {
  group: THREE.Group;
  glowMat: THREE.MeshBasicMaterial;
  washMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const isPocha = kind === 'pojangmacha';
  const tentColor = isPocha ? 0xea580c : 0xd97706;
  const w = isPocha ? 2.8 : 2.1;
  const d = isPocha ? 1.65 : 1.25;
  const h = 2.25;

  const parts = [
    // Steel frame legs (4 corners)
    { geometry: new THREE.BoxGeometry(0.08, h, 0.08), matrix: placeMatrix(-w * 0.48, h * 0.5, -d * 0.45), color: 0x64748b },
    { geometry: new THREE.BoxGeometry(0.08, h, 0.08), matrix: placeMatrix(w * 0.48, h * 0.5, -d * 0.45), color: 0x64748b },
    { geometry: new THREE.BoxGeometry(0.08, h, 0.08), matrix: placeMatrix(-w * 0.48, h * 0.5, d * 0.45), color: 0x64748b },
    { geometry: new THREE.BoxGeometry(0.08, h, 0.08), matrix: placeMatrix(w * 0.48, h * 0.5, d * 0.45), color: 0x64748b },
    // Iconic orange vinyl roof canopy + side flaps
    { geometry: new THREE.BoxGeometry(w + 0.16, 0.18, d + 0.16), matrix: placeMatrix(0, h + 0.06, 0), color: tentColor },
    { geometry: new THREE.BoxGeometry(w + 0.12, 0.34, 0.06), matrix: placeMatrix(0, h - 0.16, d * 0.52), color: 0xf97316 },
    { geometry: new THREE.BoxGeometry(0.06, h * 0.72, d), matrix: placeMatrix(-w * 0.5, h * 0.62, 0), color: tentColor },
    { geometry: new THREE.BoxGeometry(0.06, h * 0.72, d), matrix: placeMatrix(w * 0.5, h * 0.62, 0), color: tentColor },
    // Serving counter + stainless oden/tteokbokki tray
    { geometry: new THREE.BoxGeometry(w * 0.88, 0.86, 0.62), matrix: placeMatrix(0, 0.43, 0.12), color: 0x78350f },
    { geometry: new THREE.BoxGeometry(w * 0.74, 0.12, 0.44), matrix: placeMatrix(0, 0.92, 0.12), color: 0xcbd5e1 },
    // Red plastic Korean pojangmacha stools in front
    { geometry: new THREE.BoxGeometry(0.32, 0.44, 0.32), matrix: placeMatrix(-0.55, 0.22, d * 0.62), color: 0xdc2626 },
    { geometry: new THREE.BoxGeometry(0.32, 0.44, 0.32), matrix: placeMatrix(0.55, 0.22, d * 0.62), color: 0xdc2626 },
  ];

  const body = new THREE.Mesh(mergeColoredParts(parts), STALL_MAT);
  body.castShadow = true;
  group.add(body);

  // Warm hanging tungsten bulb inside the vinyl tent
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), glowMat);
  bulb.position.set(0, h - 0.25, 0.05);
  group.add(bulb);

  // Soft warm amber light pool on the sidewalk pavement
  const washMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const washGeo = new THREE.CircleGeometry(2.5, 14);
  washGeo.rotateX(-Math.PI / 2);
  const wash = new THREE.Mesh(washGeo, washMat);
  wash.position.set(0, 0.06, 0.35);
  group.add(wash);

  if (bannerTex) {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.86, 0.36, 0.05),
      new THREE.MeshBasicMaterial({ map: bannerTex }),
    );
    sign.position.set(0, h - 0.14, d * 0.55);
    group.add(sign);
  }

  return { group, glowMat, washMat };
}

interface StallSlot {
  group: THREE.Group;
  washMat: THREE.MeshBasicMaterial;
  anchorId: string | null;
}

/**
 * Korean evening/night street food stalls (포장마차 · 붕어빵/어묵 노점) along lively commercial streets.
 * Built lazily on first evening/night outdoor update (0 spawn meshes/verts -> zero scene-budget cost).
 * Automatically opens at dusk/night (nightness >= 0.25) and packs away during bright daytime.
 */
export class StreetFoodStalls {
  public readonly root = new THREE.Group();
  private readonly anchors: readonly DeliveryLocation[];
  private readonly slots: StallSlot[] = [];
  private built = false;
  private refreshTimer = 0;

  constructor(parent: THREE.Group, shops: readonly DeliveryLocation[]) {
    this.anchors = shops;
    this.root.name = 'korean_night_stalls';
    parent.add(this.root);
  }

  public get activeCount(): number {
    return this.slots.filter((s) => s.anchorId !== null && s.group.visible).length;
  }

  private ensurePool(): void {
    if (this.built) return;
    this.built = true;
    withPrivateRandom(() => {
      const pochaTex = createStallBannerTexture('pojangmacha');
      const bungTex = createStallBannerTexture('bungeoppang');
      for (let i = 0; i < POOL_SIZE; i++) {
        const kind: StallKind = i % 2 === 0 ? 'pojangmacha' : 'bungeoppang';
        const { group, washMat } = buildStallGroup(kind, kind === 'pojangmacha' ? pochaTex : bungTex);
        group.visible = false;
        this.root.add(group);
        this.slots.push({ group, washMat, anchorId: null });
      }
    });
  }

  private reassign(playerX: number, playerZ: number): void {
    const nearby: Array<{ shop: DeliveryLocation; dist: number }> = [];
    for (let i = 0; i < this.anchors.length; i++) {
      // Deterministic ~30% subset of street shops host a night pojangmacha/bungeoppang stall beside them
      if ((i * 11 + 3) % 3 !== 0) continue;
      const s = this.anchors[i];
      const d = Math.hypot(s.x - playerX, s.z - playerZ);
      if (d <= ACTIVATE_RADIUS_M) nearby.push({ shop: s, dist: d });
    }
    nearby.sort((a, b) => a.dist - b.dist);
    const chosen = nearby.slice(0, POOL_SIZE);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      const pick = chosen[i];
      if (!pick) {
        slot.anchorId = null;
        slot.group.visible = false;
        continue;
      }
      slot.anchorId = pick.shop.id;
      slot.group.visible = true;
      // Offset neatly beside the shop sidewalk bay so it never obstructs the pickup counter or road
      const h = pick.shop.facingHeading ?? 0;
      const rightX = -Math.cos(h);
      const rightZ = Math.sin(h);
      const side = i % 2 === 0 ? 4.2 : -4.2;
      slot.group.position.set(pick.shop.x + rightX * side, 0, pick.shop.z + rightZ * side);
      slot.group.rotation.y = h;
    }
  }

  public update(dt: number, nightness: number, playerX: number, playerZ: number, inCorridor: boolean): void {
    const open = !inCorridor && nightness >= 0.25 && this.anchors.length > 0;
    this.root.visible = open;
    if (!open) return;
    this.ensurePool();

    this.refreshTimer -= dt;
    if (this.refreshTimer <= 0) {
      this.refreshTimer = 2.0;
      this.reassign(playerX, playerZ);
    }
    const glow = Math.min(1, (nightness - 0.2) / 0.6);
    for (const slot of this.slots) {
      if (slot.anchorId) slot.washMat.opacity = 0.26 * glow;
    }
  }
}
