import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  fbm2,
  hash2,
  heightFieldToNormal,
  ridgedFbm2,
  surfacePixels,
  valueNoise2
} from '../src/render/textureMath';
import {
  buildSurfaceTextureSet,
  SURFACE_KINDS,
  type SurfaceKind
} from '../src/render/textures';

describe('textureMath', () => {
  it('produces deterministic bounded noise', () => {
    expect(hash2(12, -7, 99)).toBe(hash2(12, -7, 99));
    expect(hash2(12, -7, 99)).not.toBe(hash2(13, -7, 99));
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37 - 11.5;
      const z = i * -0.21 + 4.75;
      const v = valueNoise2(x, z, 7);
      const f = fbm2(x, z, 3, 4);
      const r = ridgedFbm2(x, z, 3, 4);
      expect(Number.isFinite(v)).toBe(true);
      expect(Number.isFinite(f)).toBe(true);
      expect(Number.isFinite(r)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
  });

  it('makes ridged noise higher contrast than fbm', () => {
    const size = 48;
    let fbmDiff = 0;
    let ridgedDiff = 0;
    let fbmVar = 0;
    let ridgedVar = 0;
    let fbmMean = 0;
    let ridgedMean = 0;
    const fbmVals: number[] = [];
    const ridgedVals: number[] = [];
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const f = fbm2(x * 0.11, z * 0.11, 5, 4);
        const r = ridgedFbm2(x * 0.11, z * 0.11, 5, 4);
        fbmVals.push(f);
        ridgedVals.push(r);
        fbmMean += f;
        ridgedMean += r;
        if (x > 0) {
          fbmDiff += Math.abs(f - fbm2((x - 1) * 0.11, z * 0.11, 5, 4));
          ridgedDiff += Math.abs(r - ridgedFbm2((x - 1) * 0.11, z * 0.11, 5, 4));
        }
      }
    }
    const n = size * size;
    fbmMean /= n;
    ridgedMean /= n;
    for (let i = 0; i < n; i++) {
      fbmVar += (fbmVals[i] - fbmMean) ** 2;
      ridgedVar += (ridgedVals[i] - ridgedMean) ** 2;
    }
    expect(ridgedDiff / n).toBeGreaterThan((fbmDiff / n) * 1.15);
    expect(Math.sqrt(ridgedVar / n)).toBeGreaterThan(Math.sqrt(fbmVar / n) * 0.9);
  });

  it('builds unit-length Sobel normals with canonical +Z facing at flat regions', () => {
    const size = 32;
    const heights = new Float32Array(size * size);
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        heights[z * size + x] = 0.5 + 0.12 * Math.sin(x * 0.3) + 0.08 * Math.cos(z * 0.23);
      }
    }
    const flat = new Float32Array(size * size).fill(0.4);
    const flatN = heightFieldToNormal(flat, size, size, 2);
    expect(flatN[0]).toBe(128);
    expect(flatN[1]).toBe(128);
    expect(flatN[2]).toBe(255);
    expect(flatN[3]).toBe(255);

    const n = heightFieldToNormal(heights, size, size, 2);
    for (let i = 0; i < n.length; i += 4) {
      const nx = (n[i] / 255) * 2 - 1;
      const ny = (n[i + 1] / 255) * 2 - 1;
      const nz = (n[i + 2] / 255) * 2 - 1;
      const len = Math.hypot(nx, ny, nz);
      expect(Number.isFinite(len)).toBe(true);
      expect(len).toBeCloseTo(1, 1);
      expect(nz).toBeGreaterThan(0);
    }
  });

  it('synthesises deterministic bounded surface pixel buffers', () => {
    const sample = (u: number, v: number) => {
      const n = fbm2(u * 8, v * 8, 11, 3);
      const r = ridgedFbm2(u * 6, v * 6, 17, 3);
      return {
        r: 80 + n * 120,
        g: 90 + n * 100,
        b: 70 + r * 90,
        roughness: 0.35 + n * 0.5,
        height: 0.5 + (n - 0.5) * 0.4 + (r - 0.5) * 0.2
      };
    };
    const a = surfacePixels(48, 48, sample, 2);
    const b = surfacePixels(48, 48, sample, 2);
    expect(a.albedo).toEqual(b.albedo);
    expect(a.normal).toEqual(b.normal);
    expect(a.roughness).toEqual(b.roughness);
    expect(a.albedo.length).toBe(48 * 48 * 4);
    expect(a.normal.length).toBe(48 * 48 * 4);
    expect(a.roughness.length).toBe(48 * 48);
    expect(a.heights.length).toBe(48 * 48);
    for (const v of a.albedo) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
    for (const v of a.roughness) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
    for (const v of a.heights) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    for (const v of a.normal) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
  });
});

const hardSurfaceKinds: SurfaceKind[] = ['concrete', 'brick', 'plaster', 'asphalt', 'runway', 'gravel'];

describe('surface texture sets', () => {
  it('builds deterministic RGBA DataTextures with expected settings', () => {
    for (const kind of hardSurfaceKinds) {
      expect(SURFACE_KINDS).toContain(kind);
      const a = buildSurfaceTextureSet(kind, 64, 7);
      const b = buildSurfaceTextureSet(kind, 64, 7);
      expect(a.map).toBeInstanceOf(THREE.DataTexture);
      expect(a.normalMap).toBeInstanceOf(THREE.DataTexture);
      expect(a.roughnessMap).toBeInstanceOf(THREE.DataTexture);
      for (const tex of [a.map, a.normalMap, a.roughnessMap]) {
        expect(tex.image.width).toBe(64);
        expect(tex.image.height).toBe(64);
        expect(tex.wrapS).toBe(THREE.RepeatWrapping);
        expect(tex.wrapT).toBe(THREE.RepeatWrapping);
        expect(tex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        expect(tex.generateMipmaps).toBe(true);
      }
      expect(a.map.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(a.normalMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(a.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(a.map.image.data).toEqual(b.map.image.data);
      expect(a.normalMap.image.data).toEqual(b.normalMap.image.data);
      expect(a.roughnessMap.image.data).toEqual(b.roughnessMap.image.data);
      a.map.dispose();
      a.normalMap.dispose();
      a.roughnessMap.dispose();
      b.map.dispose();
      b.normalMap.dispose();
      b.roughnessMap.dispose();
    }
  });

  it('produces varied albedo and non-zero tangential normal variance', () => {
    for (const kind of hardSurfaceKinds) {
      const set = buildSurfaceTextureSet(kind, 96, 3);
      const albedo = set.map.image.data as Uint8Array;
      const levels = new Set<number>();
      for (let i = 0; i < albedo.length; i += 4) {
        levels.add(Math.round(albedo[i] * 0.299 + albedo[i + 1] * 0.587 + albedo[i + 2] * 0.114));
      }
      expect(levels.size).toBeGreaterThan(4);

      const normals = set.normalMap.image.data as Uint8Array;
      let sumX = 0;
      let sumY = 0;
      let sumX2 = 0;
      let sumY2 = 0;
      const count = normals.length / 4;
      for (let i = 0; i < normals.length; i += 4) {
        const nx = normals[i] / 255 - 0.5;
        const ny = normals[i + 1] / 255 - 0.5;
        sumX += nx;
        sumY += ny;
        sumX2 += nx * nx;
        sumY2 += ny * ny;
      }
      const varX = sumX2 / count - (sumX / count) ** 2;
      const varY = sumY2 / count - (sumY / count) ** 2;
      expect(varX + varY).toBeGreaterThan(0.0002);
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    }
  });
});

const metalKinds: SurfaceKind[] = [
  'corrugated',
  'painted-metal',
  'rust',
  'container',
  'ship-hull',
  'car-paint'
];

describe('metal and container texture sets', () => {
  it('builds deterministic sets for every metal kind', () => {
    for (const kind of metalKinds) {
      expect(SURFACE_KINDS).toContain(kind);
      const a = buildSurfaceTextureSet(kind, 64, 5);
      const b = buildSurfaceTextureSet(kind, 64, 5);
      expect(a.map.image.data).toEqual(b.map.image.data);
      expect(a.normalMap.image.data).toEqual(b.normalMap.image.data);
      expect(a.roughnessMap.image.data).toEqual(b.roughnessMap.image.data);
      expect(a.map.colorSpace).toBe(THREE.SRGBColorSpace);
      for (const tex of [a.map, a.normalMap, a.roughnessMap]) {
        expect(tex.image.width).toBe(64);
        expect(tex.wrapS).toBe(THREE.RepeatWrapping);
        tex.dispose();
      }
      b.map.dispose();
      b.normalMap.dispose();
      b.roughnessMap.dispose();
    }
  });

  it('gives corrugated sheets at least eight horizontal rib peaks per 256px', () => {
    const set = buildSurfaceTextureSet('corrugated', 256, 1);
    const normals = set.normalMap.image.data as Uint8Array;
    const row = 128;
    const values: number[] = [];
    for (let x = 0; x < 256; x++) values.push(normals[(row * 256 + x) * 4]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    let peaks = 0;
    for (let x = 1; x < 255; x++) {
      if (values[x] > values[x - 1] && values[x] >= values[x + 1] && values[x] > mean) peaks++;
    }
    expect(peaks).toBeGreaterThanOrEqual(8);
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
  });

  it('makes rust rougher than painted metal', () => {
    const paint = buildSurfaceTextureSet('painted-metal', 128, 2);
    const rust = buildSurfaceTextureSet('rust', 128, 2);
    const avg = (data: Uint8Array): number => {
      let sum = 0;
      let n = 0;
      for (let i = 1; i < data.length; i += 4) {
        sum += data[i];
        n++;
      }
      return sum / n;
    };
    expect(avg(rust.roughnessMap.image.data as Uint8Array)).toBeGreaterThan(
      avg(paint.roughnessMap.image.data as Uint8Array) + 0.2 * 255
    );
    paint.map.dispose();
    paint.normalMap.dispose();
    paint.roughnessMap.dispose();
    rust.map.dispose();
    rust.normalMap.dispose();
    rust.roughnessMap.dispose();
  });
});

const timberKinds: SurfaceKind[] = [
  'wood-planks',
  'siding',
  'shingle',
  'roof-tile',
  'carpet',
  'indoor-wall',
  'fabric'
];

function darkRowBands(data: Uint8Array, size: number): number {
  const means: number[] = [];
  for (let y = 0; y < size; y++) {
    let sum = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    }
    means.push(sum / size);
  }
  const overall = means.reduce((a, b) => a + b, 0) / size;
  let bands = 0;
  let inBand = false;
  for (const m of means) {
    const dark = m < overall - 16;
    if (dark && !inBand) bands++;
    inBand = dark;
  }
  return bands;
}

describe('timber, roofing, and interior texture sets', () => {
  it('builds every kind with bounded roughness and clamps large dimensions to 512', () => {
    for (const kind of timberKinds) {
      expect(SURFACE_KINDS).toContain(kind);
      const set = buildSurfaceTextureSet(kind, 64, 2);
      const rough = set.roughnessMap.image.data as Uint8Array;
      let sum = 0;
      let n = 0;
      for (let i = 1; i < rough.length; i += 4) {
        sum += rough[i];
        n++;
      }
      const mean = sum / n / 255;
      expect(Number.isFinite(mean)).toBe(true);
      expect(mean).toBeGreaterThanOrEqual(0.15);
      expect(mean).toBeLessThanOrEqual(0.98);
      expect(set.map.image.width).toBe(64);
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    }
    const carpet = buildSurfaceTextureSet('carpet', 64, 2);
    const rough = carpet.roughnessMap.image.data as Uint8Array;
    let sum = 0;
    let n = 0;
    for (let i = 1; i < rough.length; i += 4) {
      sum += rough[i];
      n++;
    }
    expect(sum / n / 255).toBeGreaterThan(0.75);
    carpet.map.dispose();
    carpet.normalMap.dispose();
    carpet.roughnessMap.dispose();

    const huge = buildSurfaceTextureSet('concrete', 1024, 1);
    expect(huge.map.image.width).toBeLessThanOrEqual(512);
    expect(huge.map.image.height).toBeLessThanOrEqual(512);
    huge.map.dispose();
    huge.normalMap.dispose();
    huge.roughnessMap.dispose();
  });

  it('renders plank seams and shingle rows as dark row bands', () => {
    const planks = buildSurfaceTextureSet('wood-planks', 256, 4);
    expect(darkRowBands(planks.map.image.data as Uint8Array, 256)).toBeGreaterThanOrEqual(6);
    planks.map.dispose();
    planks.normalMap.dispose();
    planks.roughnessMap.dispose();

    const shingles = buildSurfaceTextureSet('shingle', 256, 4);
    expect(darkRowBands(shingles.map.image.data as Uint8Array, 256)).toBeGreaterThanOrEqual(8);
    shingles.map.dispose();
    shingles.normalMap.dispose();
    shingles.roughnessMap.dispose();
  });
});

const naturalKinds: SurfaceKind[] = [
  'grass',
  'farmland',
  'sand',
  'dirt',
  'rock',
  'cliff',
  'snow',
  'bark',
  'foliage',
  'water-normal'
];

function normalVariance(data: Uint8Array): number {
  const count = data.length / 4;
  let sx = 0;
  let sy = 0;
  let sx2 = 0;
  let sy2 = 0;
  for (let i = 0; i < data.length; i += 4) {
    const nx = data[i] / 255 - 0.5;
    const ny = data[i + 1] / 255 - 0.5;
    sx += nx;
    sy += ny;
    sx2 += nx * nx;
    sy2 += ny * ny;
  }
  return sx2 / count - (sx / count) ** 2 + sy2 / count - (sy / count) ** 2;
}

function meanRoughness(data: Uint8Array): number {
  let sum = 0;
  let n = 0;
  for (let i = 1; i < data.length; i += 4) {
    sum += data[i];
    n++;
  }
  return sum / n / 255;
}

describe('natural surface texture sets', () => {
  it('builds every natural kind deterministically with bounded output', () => {
    for (const kind of naturalKinds) {
      expect(SURFACE_KINDS).toContain(kind);
      const a = buildSurfaceTextureSet(kind, 64, 9);
      const b = buildSurfaceTextureSet(kind, 64, 9);
      expect(a.map.image.data).toEqual(b.map.image.data);
      expect(a.normalMap.image.data).toEqual(b.normalMap.image.data);
      expect(a.roughnessMap.image.data).toEqual(b.roughnessMap.image.data);
      for (const tex of [a.map, a.normalMap, a.roughnessMap]) {
        expect(tex.image.width).toBe(64);
        expect(tex.image.height).toBe(64);
      }
      for (const v of a.map.image.data as Uint8Array) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(255);
      }
      a.map.dispose();
      a.normalMap.dispose();
      a.roughnessMap.dispose();
      b.map.dispose();
      b.normalMap.dispose();
      b.roughnessMap.dispose();
    }
  });

  it('gives rock and cliff higher normal relief and rougher surfaces than grass and snow', () => {
    const build = (kind: SurfaceKind) => buildSurfaceTextureSet(kind, 96, 2);
    const rock = build('rock');
    const cliff = build('cliff');
    const grass = build('grass');
    const snow = build('snow');
    const rockN = normalVariance(rock.normalMap.image.data as Uint8Array);
    const cliffN = normalVariance(cliff.normalMap.image.data as Uint8Array);
    const grassN = normalVariance(grass.normalMap.image.data as Uint8Array);
    const snowN = normalVariance(snow.normalMap.image.data as Uint8Array);
    expect(rockN).toBeGreaterThan(grassN * 1.5);
    expect(cliffN).toBeGreaterThan(snowN * 1.5);
    expect(rockN).toBeGreaterThan(snowN * 1.5);
    const rockR = meanRoughness(rock.roughnessMap.image.data as Uint8Array);
    const cliffR = meanRoughness(cliff.roughnessMap.image.data as Uint8Array);
    const snowR = meanRoughness(snow.roughnessMap.image.data as Uint8Array);
    const grassR = meanRoughness(grass.roughnessMap.image.data as Uint8Array);
    expect(rockR).toBeGreaterThan(snowR + 0.1);
    expect(cliffR).toBeGreaterThan(snowR + 0.1);
    expect(grassR).toBeLessThan(cliffR);
    for (const set of [rock, cliff, grass, snow]) {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    }
  });
});
