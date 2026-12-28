import * as THREE from 'three';
import type { MapDef } from '../content/maps';
import type { TerrainSampler } from '../sim/terrain';
import type { MaterialLibrary } from './MaterialLibrary';

export type PathSurface = 'asphalt' | 'dirt' | 'gravel';

export interface GroundPathSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  yaw: number;
  color: string;
  surface?: PathSurface;
}

export interface PathRibbon {
  positions: number[];
  indices: number[];
  uvs: number[];
  vertexCount: number;
  segments: number;
}

export const PATH_SPACING_CLASSIC = 4;
export const PATH_SPACING_PLANE = 20;

export function defaultPathSurface(
  groundStyle: MapDef['render']['groundStyle']
): PathSurface {
  switch (groundStyle) {
    case 'industrial':
    case 'harbor':
    case 'city':
    case 'warehouse':
    case 'parking':
    case 'suburb':
    case 'wood':
    case 'carpet':
      return 'asphalt';
    case 'park':
    case 'ruins':
    case 'farm':
    case 'desert':
      return 'dirt';
    case 'alpine':
    case 'canyon':
    case 'riverlands':
      return 'gravel';
  }
}

export function buildPathRibbon(
  path: GroundPathSpec,
  terrain: TerrainSampler | null,
  planeOnly: boolean
): PathRibbon {
  const spacing = planeOnly ? PATH_SPACING_PLANE : PATH_SPACING_CLASSIC;
  const segments = Math.max(1, Math.ceil(path.depth / spacing));
  const angle = (path.yaw * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tile = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const lz = -path.depth / 2 + (path.depth * i) / segments;
    for (const side of [-1, 1]) {
      const lx = (side * path.width) / 2;
      const wx = path.x + lx * cos + lz * sin;
      const wz = path.z - lx * sin + lz * cos;
      const wy = (terrain ? terrain.heightAt(wx, wz) : 0) + 0.04;
      positions.push(wx, wy, wz);
      uvs.push(((side + 1) / 2) * (path.width / tile), (lz + path.depth / 2) / tile);
    }
  }
  for (let i = 0; i < segments; i++) {
    const o = i * 2;
    indices.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  return { positions, indices, uvs, vertexCount: positions.length / 3, segments };
}

export function buildGroundPaths(
  map: MapDef,
  terrain: TerrainSampler | null,
  materials: MaterialLibrary
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ground-paths';
  const paths = map.render.paths ?? [];
  if (paths.length === 0) return group;
  const planeOnly = map.planeOnly === true;
  const buckets = new Map<
    string,
    { surface: PathSurface; color: string; positions: number[]; indices: number[]; uvs: number[] }
  >();
  for (const rawPath of paths) {
    const path: GroundPathSpec = {
      ...rawPath,
      surface: rawPath.surface ?? defaultPathSurface(map.render.groundStyle)
    };
    const surface = path.surface ?? defaultPathSurface(map.render.groundStyle);
    const key = `${surface}|${path.color}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { surface, color: path.color, positions: [], indices: [], uvs: [] };
      buckets.set(key, bucket);
    }
    const ribbon = buildPathRibbon(path, terrain, planeOnly);
    const offset = bucket.positions.length / 3;
    for (const value of ribbon.positions) bucket.positions.push(value);
    for (const value of ribbon.indices) bucket.indices.push(value + offset);
    for (const value of ribbon.uvs) bucket.uvs.push(value);
  }
  let index = 0;
  for (const bucket of buckets.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uvs, 2));
    geo.setIndex(bucket.indices);
    geo.computeVertexNormals();
    const mat = materials.surfaceMaterial(bucket.surface, bucket.color);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `ground-path-${bucket.surface}-${index++}`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
