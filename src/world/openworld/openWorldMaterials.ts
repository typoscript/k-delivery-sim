import * as THREE from 'three';
import {
  createAsphaltBumpTexture,
  createAsphaltTexture,
  createBuildingMaterials,
  createSidewalkBumpTexture,
  createSidewalkTexture,
} from '../cityTextures';
import { withPrivateRandom } from '../PedestrianFactory';
import { ChunkMaterials, ROAD_TEXT_ROWS } from './ChunkMeshBuilder';
import { createStorefrontSignAtlas } from './storefrontSignAtlas';

/** Shared (never per-chunk) materials for streamed open-world chunks — same facades as CityWorld */
export function createOpenWorldMaterials(): ChunkMaterials {
  const b = createBuildingMaterials();
  for (const m of [b.shopWallMat, b.aptWallMat, b.villaWallMat, b.publicWallMat]) m.vertexColors = true;
  const asphalt = createAsphaltTexture();
  // Chunk road UVs are already in tiles (1 per 10m), so don't double the repeat
  asphalt.repeat.set(1, 1);
  const asphaltBump = withPrivateRandom(() => {
    const bTex = createAsphaltBumpTexture();
    bTex.repeat.set(1, 1);
    return bTex;
  });
  const sidewalk = withPrivateRandom(() => {
    const sTex = createSidewalkTexture();
    sTex.repeat.set(0.32, 0.32);
    return sTex;
  });
  const sidewalkBump = withPrivateRandom(() => {
    const sbTex = createSidewalkBumpTexture();
    sbTex.repeat.set(0.32, 0.32);
    return sbTex;
  });
  return {
    walls: { shop: b.shopWallMat, apt: b.aptWallMat, villa: b.villaWallMat, public: b.publicWallMat },
    roof: b.roofMat,
    road: new THREE.MeshStandardMaterial({
      map: asphalt,
      bumpMap: asphaltBump,
      bumpScale: 0.036,
      roughness: 0.9,
      metalness: 0.04,
    }),
    sidewalk: new THREE.MeshStandardMaterial({
      map: sidewalk,
      bumpMap: sidewalkBump,
      bumpScale: 0.045,
      roughness: 0.88,
    }),
    roadLine: new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    park: new THREE.MeshStandardMaterial({ color: 0x4d7c4f, roughness: 0.95 }),
    water: new THREE.MeshStandardMaterial({ color: 0x3b82c4, roughness: 0.25, metalness: 0.1 }),
    plaza: new THREE.MeshStandardMaterial({ color: 0xc29e83, roughness: 0.84 }),
    farBuildings: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
    ...createStorefrontMaterials(),
    ...createRoadEdgeMaterials(),
    ...createRoadTextMaterial(),
  };
}

/** Road paint (yellow / white) and concrete curbs of chunk roads: one vertex-coloured material */
export function createRoadEdgeMaterials(): { roadMarkings: THREE.Material } {
  return { roadMarkings: new THREE.MeshLambertMaterial({ vertexColors: true }) };
}

/** Warm light of a lit shop interior seen through the glass at night */
const SHOP_INTERIOR_LIGHT = new THREE.Color(1.0, 0.62, 0.28);

/**
 * Ground-floor shopfronts (glass + Korean signboard atlas): lit colours & crisp Korean signs by day; at night
 * (`setStorefrontNightGlow`) the textured signboards & vertical blades light up like backlit LED signs and the
 * dark glass glows with warm interior light — all in one shared material / one draw call per chunk.
 */
export function createStorefrontMaterials(): { storefront: THREE.Material } {
  const atlas = createStorefrontSignAtlas();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: atlas });
  const uniforms = { uSignGlow: { value: 0 }, uInteriorLight: { value: new THREE.Color(0, 0, 0) } };
  mat.userData.nightGlow = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShopPos;\nvarying vec2 vSignUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShopPos = position;\nvSignUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSignGlow;\nuniform vec3 uInteriorLight;\nvarying vec3 vShopPos;\nvarying vec2 vSignUv;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          // Textured Korean signboards (vSignUv.y >= 0.035) glow cleanly in their atlas colour at night;
          // untextured glass (vSignUv.y < 0.035, dark vertex colour) shows mullions, ceiling lamps & warm interior glow.
          float isTexturedSign = step(0.035, vSignUv.y);
          vec3 signBase = mix(vColor.rgb, diffuseColor.rgb, isTexturedSign);
          float shopLum = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float maxC = max(signBase.r, max(signBase.g, signBase.b));
          float minC = min(signBase.r, min(signBase.g, signBase.b));
          float chroma = maxC - minC;
          float neonBoost = mix(0.65 + 1.45 * smoothstep(0.06, 0.35, chroma), 0.95 + 0.55 * smoothstep(0.08, 0.4, chroma), isTexturedSign);
          float isGlass = (1.0 - isTexturedSign) * (1.0 - smoothstep(0.02, 0.08, shopLum));
          float uAlong = vShopPos.x + vShopPos.z;
          float mullionV = step(0.93, fract(uAlong * 0.68));
          float transomH = step(abs(vShopPos.y - 2.28), 0.045);
          float frameMask = max(mullionV, transomH);
          float shopSeed = fract(sin(floor(uAlong * 0.18) * 12.9898) * 43758.5453);
          float ceilBand = smoothstep(2.45, 2.72, vShopPos.y) * (1.0 - smoothstep(2.86, 3.05, vShopPos.y));
          float counterBand = smoothstep(0.65, 1.05, vShopPos.y) * (1.0 - smoothstep(1.45, 1.9, vShopPos.y));
          vec3 interiorTint = mix(vec3(1.0, 0.78, 0.48), vec3(0.84, 0.94, 1.0), step(0.55, shopSeed));
          float interiorPattern = (0.55 + 0.75 * ceilBand + 0.35 * counterBand) * (1.0 - 0.78 * frameMask);
          // Subtle daytime showroom reflection & mullion depth
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.32, 0.37, 0.44), isGlass * frameMask * 0.55);
          diffuseColor.rgb += isGlass * (1.0 - frameMask) * interiorTint * (0.045 + 0.06 * ceilBand);
          totalEmissiveRadiance += signBase * uSignGlow * neonBoost + uInteriorLight * interiorTint * interiorPattern * isGlass;
        #endif`
      );
  };
  mat.customProgramCacheKey = () => 'storefront-night-glow-atlas';
  return { storefront: mat };
}

/** Night glow of the storefront material: 0 = day (plain lit colours) .. 1 = night (signs and windows lit) */
export function setStorefrontNightGlow(mat: THREE.Material, nightness: number): void {
  const u = mat.userData.nightGlow as
    | { uSignGlow: { value: number }; uInteriorLight: { value: THREE.Color } }
    | undefined;
  if (!u) return;
  const k = Math.max(0, Math.min(1, nightness));
  u.uSignGlow.value = 0.78 * k;
  u.uInteriorLight.value.copy(SHOP_INTERIOR_LIGHT).multiplyScalar(0.32 * k);
}

/** Road lettering atlas: one row per word (see ROAD_TEXT_ROWS), white paint on transparent */
export function createRoadTextMaterial(): { roadText: THREE.Material } {
  const words = ROAD_TEXT_ROWS;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128 * words.length;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    words.forEach((w, i) => {
      ctx.fillStyle = w === '어린이보호구역' ? '#f8fafc' : '#f1f5f9';
      ctx.font = `900 ${w.length > 4 ? 64 : 92}px sans-serif`;
      ctx.fillText(w, 256, 128 * i + 66, 500);
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return {
    roadText: new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  };
}
