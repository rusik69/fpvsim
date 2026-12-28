import * as THREE from 'three';
import type { MaterialLibrary } from './MaterialLibrary';

export function terrainTileMeters(planeOnly: boolean): number {
  return planeOnly ? 60 : 12;
}

export function terrainWorldUv(x: number, z: number, tileM: number): [number, number] {
  const tile = tileM > 0 ? tileM : 12;
  return [x / tile, z / tile];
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
