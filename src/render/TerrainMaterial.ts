import * as THREE from 'three';
import type { MaterialLibrary } from './MaterialLibrary';
import type { TerrainSurface } from '../sim/terrain';

export const SURFACE_COLORS: Record<TerrainSurface, string> = {
  grass: '#5b7b48',
  forest: '#3d5c38',
  rock: '#7c766b',
  snow: '#e4ebee',
  sand: '#c6a772',
  'red-rock': '#9f5b3e',
  canyon: '#b16d45',
  farm: '#7f8f4d',
  asphalt: '#6d7270',
  urban: '#686d70',
  dirt: '#8d7659',
  water: '#2a5663',
  indoor: '#777772'
};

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

export interface PlaneChunkGrid {
  totalW: number;
  totalD: number;
  chunks: number;
  cells: number;
  chunkW: number;
  chunkD: number;
  spacingX: number;
  spacingZ: number;
}

export function chunkGrid(
  bounds: { x: number; z: number },
  margin: number,
  chunks = 6,
  cells = 32
): PlaneChunkGrid {
  const count = Math.max(1, chunks | 0);
  const cellsPer = Math.max(1, cells | 0);
  const totalW = (bounds.x + margin) * 2;
  const totalD = (bounds.z + margin) * 2;
  return {
    totalW,
    totalD,
    chunks: count,
    cells: cellsPer,
    chunkW: totalW / count,
    chunkD: totalD / count,
    spacingX: totalW / (count * cellsPer),
    spacingZ: totalD / (count * cellsPer)
  };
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
