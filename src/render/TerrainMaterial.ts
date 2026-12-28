import * as THREE from 'three';
import type { MaterialLibrary } from './MaterialLibrary';

export function terrainTileMeters(planeOnly: boolean): number {
  return planeOnly ? 60 : 12;
}

export function terrainWorldUv(x: number, z: number, tileM: number): [number, number] {
  const tile = tileM > 0 ? tileM : 12;
  return [x / tile, z / tile];
}

export interface TerrainMeshGrid {
  width: number;
  depth: number;
  segX: number;
  segZ: number;
}

export function terrainMeshGrid(
  bounds: { x: number; z: number },
  margin: number,
  maxSpacing: number,
  cap: { x: number; z: number } = { x: 240, z: 190 }
): TerrainMeshGrid {
  const width = (bounds.x + margin) * 2;
  const depth = (bounds.z + margin) * 2;
  const spacing = maxSpacing > 0 ? maxSpacing : 3;
  const segX = Math.min(cap.x, Math.max(1, Math.ceil(width / spacing)));
  const segZ = Math.min(cap.z, Math.max(1, Math.ceil(depth / spacing)));
  return { width, depth, segX, segZ };
}

export function createTerrainMaterial(
  materials: MaterialLibrary,
  options: { tileMeters?: number } = {}
): THREE.MeshStandardMaterial {
  const tileMeters = options.tileMeters ?? 12;
  const grass = materials.surfaceTextureSet('grass');
  const rock = materials.surfaceTextureSet('rock');
  const material = materials.createStandardMaterial({
    color: 0xffffff,
    map: grass.map,
    normalMap: rock.normalMap,
    roughnessMap: grass.roughnessMap,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    normalScale: new THREE.Vector2(0.65, 0.65)
  });
  material.name = 'terrain';
  material.userData.tileMeters = tileMeters;
  return material;
}
