import { describe, expect, it } from 'vitest';
import {
  CLOUD_PUFF_RANGES,
  advanceCloudOffset,
  buildCloudTexture,
  cloudPuffCount,
  createCloudCluster,
  createCloudDeckMaterial,
  wrapSigned,
  wrapUnitOffset
} from '../src/render/Clouds';

describe('cloud generators', () => {
  it('builds deterministic RGBA alpha textures with soft circular masks', () => {
    const a = buildCloudTexture(17, 64);
    const b = buildCloudTexture(17, 64);
    const c = buildCloudTexture(18, 64);
    expect(a.image.width).toBe(64);
    expect(a.image.height).toBe(64);
    const dataA = a.image.data as Uint8Array;
    const dataB = b.image.data as Uint8Array;
    const dataC = c.image.data as Uint8Array;
    expect(Array.from(dataA)).toEqual(Array.from(dataB));
    expect(Array.from(dataA)).not.toEqual(Array.from(dataC));
    let minAlpha = 255;
    let maxAlpha = 0;
    const alphas = new Set<number>();
    for (let i = 3; i < dataA.length; i += 4) {
      const alpha = dataA[i];
      expect(Number.isFinite(alpha)).toBe(true);
      if (alpha < minAlpha) minAlpha = alpha;
      if (alpha > maxAlpha) maxAlpha = alpha;
      alphas.add(alpha);
    }
    expect(minAlpha).toBe(0);
    expect(maxAlpha).toBeGreaterThan(80);
    expect(alphas.size).toBeGreaterThan(8);
    expect(dataA[3]).toBe(0);
    expect(dataA[(63 * 64 + 63) * 4 + 3]).toBe(0);
    a.dispose();
    b.dispose();
    c.dispose();
  });

  it('creates deterministic displaced clusters with species puff ranges and vertex colors', () => {
    for (const style of ['fair', 'cumulus', 'overcast', 'storm'] as const) {
      const count = cloudPuffCount(style, 42);
      const [min, max] = CLOUD_PUFF_RANGES[style];
      expect(count).toBeGreaterThanOrEqual(min);
      expect(count).toBeLessThanOrEqual(max);
      const geo = createCloudCluster(style, 42);
      const pos = geo.attributes.position;
      const color = geo.attributes.color;
      expect(pos.count).toBeGreaterThan(0);
      expect(color.count).toBe(pos.count);
      let maxSum = 0;
      let minSum = 3;
      for (let i = 0; i < pos.count; i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
        for (const c of [color.getX(i), color.getY(i), color.getZ(i)]) {
          expect(c).toBeGreaterThanOrEqual(0.45);
          expect(c).toBeLessThanOrEqual(1);
        }
        const sum = color.getX(i) + color.getY(i) + color.getZ(i);
        if (sum > maxSum) maxSum = sum;
        if (sum < minSum) minSum = sum;
      }
      expect(maxSum).toBeGreaterThan(2.8);
      expect(maxSum).toBeGreaterThan(minSum);
      const box = geo.boundingBox!;
      expect(box.max.x).toBeGreaterThan(box.min.x);
      expect(box.max.y).toBeGreaterThan(box.min.y);
      expect(box.max.z).toBeGreaterThan(box.min.z);
      const again = createCloudCluster(style, 42);
      expect(Array.from(again.attributes.position.array as Float32Array)).toEqual(
        Array.from(pos.array as Float32Array)
      );
      geo.dispose();
      again.dispose();
    }
  });

  it('advances cloud offsets deterministically and wraps them at the radius', () => {
    expect(wrapSigned(15, 10)).toBeCloseTo(-5, 6);
    expect(wrapSigned(-15, 10)).toBeCloseTo(5, 6);
    expect(wrapUnitOffset(1.25)).toBeCloseTo(0.25, 6);
    expect(wrapUnitOffset(-0.25)).toBeCloseTo(0.75, 6);
    const still = advanceCloudOffset(2, 3, 0, 0, 1, 6, 10);
    expect(still.x).toBe(2);
    expect(still.z).toBe(3);
    const east = advanceCloudOffset(8, 0, 1, 0, 1, 6, 10);
    expect(east.x).toBeCloseTo(-6, 6);
    expect(east.z).toBe(0);
    expect(east.textureX).toBeGreaterThan(0);
    const again = advanceCloudOffset(8, 0, 1, 0, 1, 6, 10);
    expect(again).toEqual(east);
    const north = advanceCloudOffset(0, 0, 0, -2, 2, 3, 5);
    expect(north.x).toBe(0);
    expect(north.z).toBeCloseTo(4, 6);
    expect(wrapSigned(5, 5)).toBeCloseTo(-5, 6);
  });

  it('creates a transparent double-sided cloud deck material', () => {
    const texture = buildCloudTexture(5, 32);
    const material = createCloudDeckMaterial(texture);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.map).toBe(texture);
    expect(material.opacity).toBeGreaterThan(0);
    expect(material.opacity).toBeLessThan(1);
    material.dispose();
    texture.dispose();
  });
});
