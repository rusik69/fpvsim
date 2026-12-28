import * as THREE from 'three';
import type { TerrainSampler } from '../sim/terrain';
import type { TerrainPatchRegion } from '../content/terrain';
import { SURFACE_COLORS, terrainWorldUv } from './TerrainMaterial';

export interface TerrainPatchMesh extends THREE.Mesh {
  dispose(): void;
}

export function buildTerrainPatch(
  terrain: TerrainSampler,
  region: TerrainPatchRegion,
  material: THREE.MeshStandardMaterial,
  tileMeters: number
): TerrainPatchMesh {
  const width = region.maxX - region.minX;
  const depth = region.maxZ - region.minZ;
  const cols = Math.max(1, Math.ceil(width / region.cellSize));
  const rows = Math.max(1, Math.ceil(depth / region.cellSize));
  const count = (cols + 1) * (rows + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();

  let vi = 0;
  for (let iz = 0; iz <= rows; iz++) {
    const z = region.minZ + (depth * iz) / rows;
    for (let ix = 0; ix <= cols; ix++) {
      const x = region.minX + (width * ix) / cols;
      const y = terrain.heightAt(x, z);
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = y;
      positions[vi * 3 + 2] = z;
      const [u, v] = terrainWorldUv(x, z, tileMeters);
      uvs[vi * 2] = u;
      uvs[vi * 2 + 1] = v;
      const surface = terrain.surfaceAt(x, z);
      color.set(SURFACE_COLORS[surface]);
      const slope = terrain.slopeRadAt(x, z);
      const shade =
        (0.88 + 0.12 * Math.max(0, Math.min(1, 1 - slope / 1.4))) *
        (surface === 'snow' ? 1.06 : 1);
      colors[vi * 3] = color.r * shade;
      colors[vi * 3 + 1] = color.g * shade;
      colors[vi * 3 + 2] = color.b * shade;
      vi++;
    }
  }

  const indexCount = cols * rows * 6;
  const indices = indexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let ii = 0;
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const a = iz * (cols + 1) + ix;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices[ii++] = a;
      indices[ii++] = c;
      indices[ii++] = b;
      indices[ii++] = b;
      indices[ii++] = c;
      indices[ii++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const patchMaterial = material.clone();
  patchMaterial.polygonOffset = true;
  patchMaterial.polygonOffsetFactor = -2;
  patchMaterial.polygonOffsetUnits = -2;
  patchMaterial.needsUpdate = true;

  const mesh = new THREE.Mesh(geometry, patchMaterial) as unknown as TerrainPatchMesh;
  mesh.position.y = region.offsetY;
  mesh.receiveShadow = true;
  mesh.dispose = () => {
    geometry.dispose();
    patchMaterial.dispose();
  };
  return mesh;
}
