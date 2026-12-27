import { describe, expect, it } from 'vitest';
import {
  fbm2,
  hash2,
  heightFieldToNormal,
  ridgedFbm2,
  surfacePixels,
  valueNoise2
} from '../src/render/textureMath';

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
