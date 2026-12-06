/**
 * Shared procedural city textures & building materials (barrel re-export).
 * Split into domain modules under ./textures/:
 *  - roadTextures: asphalt, sidewalk brick, bump & wet-puddle roughness maps
 *  - buildingFacades: apartment / villa / commercial / civic walls, roofs & night emissive windows
 *  - streetMarkTextures: shop signs, manholes, speed bumps & night lamp pools
 */

export {
  createAsphaltTexture,
  createAsphaltBumpTexture,
  createSidewalkTexture,
  createSidewalkBumpTexture,
  createPuddleRoughnessTexture,
} from './textures/roadTextures';

export {
  createFacadeTexture,
  createRoofTexture,
  createNightWindowEmissiveTexture,
  createBuildingMaterials,
  buildingWallCategory,
  type BuildingMaterialSet,
  type BuildingWallCategory,
} from './textures/buildingFacades';

export {
  createSignTexture,
  createManholeTexture,
  createSpeedBumpTexture,
  createLampPoolTexture,
} from './textures/streetMarkTextures';
