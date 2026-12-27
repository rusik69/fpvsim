import * as THREE from 'three';
import { fbm2, hash2, mix, ridgedFbm2, surfacePixels, toByte, type SurfaceSample } from './textureMath';

export type SurfaceKind =
  | 'concrete'
  | 'brick'
  | 'plaster'
  | 'asphalt'
  | 'runway'
  | 'gravel';

export interface SurfaceTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

export const SURFACE_KINDS: readonly SurfaceKind[] = [
  'concrete',
  'brick',
  'plaster',
  'asphalt',
  'runway',
  'gravel'
];

function gray(value: number): [number, number, number] {
  const b = toByte(value);
  return [b, b, b];
}

function surfaceSample(kind: SurfaceKind, u: number, v: number, x: number, y: number, size: number, seed: number): SurfaceSample {
  const px = x / size;
  const py = y / size;
  switch (kind) {
    case 'concrete': {
      const n = fbm2(u * 7, v * 7, seed, 4);
      const fine = hash2(x, y, seed + 17);
      const crack = ridgedFbm2(u * 5 + 1.3, v * 5 - 0.7, seed + 31, 3);
      const crackLine = crack > 0.82 ? (crack - 0.82) * 3.2 : 0;
      const pore = fine < 0.035 ? 1 : 0;
      const base = 144 + (n - 0.5) * 34 + (fine - 0.5) * 10 - crackLine * 28 - pore * 34;
      const [r, g, b] = gray(base);
      return {
        r,
        g,
        b,
        roughness: 0.72 + n * 0.18 + fine * 0.05,
        height: 0.55 + (n - 0.5) * 0.18 + (fine - 0.5) * 0.05 - crackLine * 0.25 - pore * 0.12
      };
    }
    case 'brick': {
      const rows = 10;
      const cols = 5;
      const row = Math.floor(v * rows);
      const offset = row % 2 === 0 ? 0 : 0.5;
      const col = Math.floor(u * cols + offset);
      const cu = ((u * cols + offset) % 1 + 1) % 1;
      const cv = ((v * rows) % 1 + 1) % 1;
      const mortarW = 0.055;
      const mortarH = 0.14;
      const isMortar = cu < mortarW || cv < mortarH;
      const variation = hash2(col, row, seed) - 0.5;
      const n = fbm2(px * 11, py * 11, seed + 5, 3);
      if (isMortar) {
        const m = 168 + n * 28;
        return {
          r: toByte(m),
          g: toByte(m * 0.98),
          b: toByte(m * 0.93),
          roughness: 0.9,
          height: 0.26 + n * 0.08
        };
      }
      const r = 138 + variation * 34 + (n - 0.5) * 22;
      const g = 72 + variation * 22 + (n - 0.5) * 16;
      const b = 56 + variation * 16 + (n - 0.5) * 12;
      return {
        r: toByte(r),
        g: toByte(g),
        b: toByte(b),
        roughness: 0.68 + n * 0.2,
        height: 0.55 + variation * 0.12 + (n - 0.5) * 0.1
      };
    }
    case 'plaster': {
      const n = fbm2(u * 5, v * 5, seed, 4);
      const blotch = fbm2(u * 2.2 + 4, v * 2.2 - 3, seed + 21, 2);
      const fine = hash2(x, y, seed + 9);
      const stain = blotch > 0.62 ? (blotch - 0.62) * 80 : 0;
      const base = 194 + (n - 0.5) * 22 + (fine - 0.5) * 6 - stain;
      return {
        r: toByte(base),
        g: toByte(base * 0.985),
        b: toByte(base * 0.94),
        roughness: 0.8 + n * 0.15,
        height: 0.5 + (n - 0.5) * 0.12 + (fine - 0.5) * 0.04
      };
    }
    case 'asphalt': {
      const n = fbm2(u * 8, v * 8, seed, 3);
      const speck = hash2(x, y, seed + 71);
      const crack = ridgedFbm2(u * 3.5 + 2.1, v * 3.5 + 0.4, seed + 13, 2);
      const crackLine = crack > 0.86 ? (crack - 0.86) * 5 : 0;
      const base = 68 + (n - 0.5) * 20 + (speck - 0.5) * 24 - crackLine * 20;
      return {
        r: toByte(base),
        g: toByte(base * 1.01),
        b: toByte(base * 1.04),
        roughness: 0.78 + n * 0.16,
        height: 0.5 + (n - 0.5) * 0.18 + (speck - 0.5) * 0.18 - crackLine * 0.2
      };
    }
    case 'runway': {
      const n = fbm2(u * 6 + 7, v * 6, seed, 3);
      const speck = hash2(x, y, seed + 41);
      const streak = fbm2(u * 3, v * 16, seed + 19, 2);
      const center = Math.abs(u - 0.5);
      const dash = v > 0.08 && v < 0.3;
      const line = center < 0.012 && dash ? 1 : 0;
      let base = 58 + (n - 0.5) * 16 + (speck - 0.5) * 15 - Math.max(0, streak - 0.55) * 26;
      if (line > 0) base = 206 + (speck - 0.5) * 14;
      return {
        r: toByte(base),
        g: toByte(base * 1.005),
        b: toByte(base * 1.02),
        roughness: line > 0 ? 0.55 : 0.74 + n * 0.14,
        height: line > 0 ? 0.62 : 0.48 + (n - 0.5) * 0.12 + (speck - 0.5) * 0.12
      };
    }
    case 'gravel': {
      const cell = valueCell(px * 18, py * 18, seed);
      const n = fbm2(u * 10, v * 10, seed + 3, 3);
      const speck = hash2(x, y, seed + 53);
      const tone = 102 + cell * 54 + (n - 0.5) * 16 + (speck - 0.5) * 18;
      return {
        r: toByte(tone * 1.01),
        g: toByte(tone),
        b: toByte(tone * 0.96),
        roughness: 0.84 + cell * 0.12,
        height: 0.35 + cell * 0.4 + (n - 0.5) * 0.12
      };
    }
  }
}

function valueCell(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const jitter = 0.35;
  const h = hash2(ix, iy, seed);
  const hx = h * jitter;
  const hy = hash2(ix, iy, seed + 9) * jitter;
  const d = Math.hypot(fx - 0.5 - hx * 0.4, fy - 0.5 - hy * 0.4);
  return Math.max(0, 1 - d * 1.7);
}

function makeTexture(
  data: Uint8Array,
  width: number,
  height: number,
  colorSpace: THREE.ColorSpace,
  name: string
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

function expandRoughness(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

export function buildSurfaceTextureSet(
  kind: SurfaceKind,
  size = 256,
  seed = 1
): SurfaceTextureSet {
  const dim = Math.max(16, Math.min(512, Math.round(size)));
  const pixels = surfacePixels(
    dim,
    dim,
    (u, v, x, y) => surfaceSample(kind, u, v, x, y, dim, seed),
    2.6
  );
  return {
    map: makeTexture(pixels.albedo, dim, dim, THREE.SRGBColorSpace, `surface-${kind}-albedo`),
    normalMap: makeTexture(pixels.normal, dim, dim, THREE.NoColorSpace, `surface-${kind}-normal`),
    roughnessMap: makeTexture(
      expandRoughness(pixels.roughness),
      dim,
      dim,
      THREE.NoColorSpace,
      `surface-${kind}-roughness`
    )
  };
}

export { mix };
