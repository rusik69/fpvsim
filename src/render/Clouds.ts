import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp01, fbm2, hash2 } from './textureMath';

export type CloudStyle = 'fair' | 'cumulus' | 'overcast' | 'storm';

export const CLOUD_PUFF_RANGES: Record<CloudStyle, [number, number]> = {
  fair: [3, 5],
  cumulus: [5, 9],
  overcast: [8, 12],
  storm: [10, 16]
};

export function cloudPuffCount(style: CloudStyle, seed: number): number {
  const [min, max] = CLOUD_PUFF_RANGES[style];
  const t = hash2(seed | 0, 913, 4111);
  return min + Math.floor(t * (max - min + 1));
}

export function buildCloudTexture(seed: number, size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const s = Math.max(2, Math.floor(size));
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = (x / (s - 1)) * 2 - 1;
      const ny = (y / (s - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const mask = clamp01(1 - r);
      const soft = clamp01(mask * 1.4);
      const n = fbm2((x / s) * 4.2 + 1.7, (y / s) * 4.2 + 2.3, seed | 0, 5);
      const detail = fbm2((x / s) * 9.1, (y / s) * 9.1, (seed | 0) + 97, 3);
      const density = clamp01((n * 0.78 + detail * 0.22 - 0.3) * 1.85);
      const alpha = clamp01(Math.pow(density, 0.85) * soft);
      const i = (y * s + x) * 4;
      const shade = 232 + Math.round(detail * 23);
      data[i] = clamp01(shade / 255) * 255;
      data[i + 1] = clamp01((shade + 2) / 255) * 255;
      data[i + 2] = clamp01((shade + 5) / 255) * 255;
      data[i + 3] = Math.round(alpha * 255);
    }
  }
  const texture = new THREE.DataTexture(data, s, s, THREE.RGBAFormat);
  texture.name = `cloud-texture-${seed}`;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createCloudCluster(style: CloudStyle, seed: number): THREE.BufferGeometry {
  const puffs = cloudPuffCount(style, seed);
  const geoms: THREE.BufferGeometry[] = [];
  const styleScale =
    style === 'fair'
      ? 0.8
      : style === 'cumulus'
        ? 1
        : style === 'overcast'
          ? 1.35
          : 1.65;
  for (let i = 0; i < puffs; i++) {
    const hx = hash2(seed | 0, i * 17 + 1, 71);
    const hy = hash2(seed | 0, i * 17 + 2, 71);
    const hz = hash2(seed | 0, i * 17 + 3, 71);
    const hr = hash2(seed | 0, i * 17 + 4, 71);
    const radius = (0.72 + hr * 0.62) * styleScale;
    const g = new THREE.IcosahedronGeometry(radius, 1);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const vz = pos.getZ(v);
      const n = 0.82 + fbm2(vx * 1.9 + i * 0.73, vy * 1.5 + vz * 0.8, (seed | 0) + i * 37, 2) * 0.36;
      pos.setXYZ(v, vx * (0.86 + hx * 0.32) * n, vy * (0.5 + hy * 0.26) * n, vz * (0.82 + hz * 0.32) * n);
    }
    pos.needsUpdate = true;
    g.translate((hx - 0.5) * 2.75 * styleScale, (hy - 0.5) * 0.55 * styleScale, (hz - 0.5) * 1.75 * styleScale);
    g.computeVertexNormals();
    geoms.push(g);
  }
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  if (!merged) return new THREE.BufferGeometry();
  merged.computeBoundingBox();
  const box = merged.boundingBox ?? new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const minY = box.min.y;
  const spanY = Math.max(0.001, box.max.y - minY);
  const pos = merged.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const bottom = new THREE.Color('#b9c4cc');
  const top = new THREE.Color('#ffffff');
  const temp = new THREE.Color();
  for (let v = 0; v < pos.count; v++) {
    const t = clamp01((pos.getY(v) - minY) / spanY);
    temp.copy(bottom).lerp(top, t);
    colors[v * 3] = temp.r;
    colors[v * 3 + 1] = temp.g;
    colors[v * 3 + 2] = temp.b;
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export function wrapSigned(value: number, radius: number): number {
  const r = Math.abs(radius);
  if (!Number.isFinite(value) || r <= 0) return 0;
  const span = r * 2;
  return ((((value + r) % span) + span) % span) - r;
}

export function wrapUnitOffset(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return ((value % 1) + 1) % 1;
}

export function advanceCloudOffset(
  x: number,
  z: number,
  windX: number,
  windZ: number,
  dt: number,
  speed: number,
  wrapRadius: number
): { x: number; z: number; textureX: number; textureZ: number } {
  const len = Math.hypot(windX, windZ);
  const dirX = len > 1e-6 ? windX / len : 0;
  const dirZ = len > 1e-6 ? windZ / len : 0;
  const step = Math.max(0, dt) * speed;
  return {
    x: wrapSigned(x + dirX * step, wrapRadius),
    z: wrapSigned(z + dirZ * step, wrapRadius),
    textureX: wrapUnitOffset(dirX * step * 0.0008),
    textureZ: wrapUnitOffset(dirZ * step * 0.0008)
  };
}

export function createCloudDeckMaterial(texture: THREE.Texture): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    color: '#ffffff',
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide
  });
  material.name = 'cloud-deck';
  return material;
}
