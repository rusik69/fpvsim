import { describe, expect, it } from 'vitest';
import { boxFaceUv, scaleBoxUv, tileMetersForTag } from '../src/render/uvMath';
import type { MapTag } from '../src/content/structureKit';

describe('meter-based box UVs', () => {
  it('maps tag tile sizes with wall, container, facade, roof and rock rules', () => {
    expect(tileMetersForTag('warehouse')).toBe(3);
    expect(tileMetersForTag('container')).toBe(2.5);
    expect(tileMetersForTag('city-building')).toBe(4);
    expect(tileMetersForTag('roof')).toBe(3);
    expect(tileMetersForTag('rock')).toBe(6);
    expect(tileMetersForTag('car')).toBe(2);
    expect(tileMetersForTag('bollard' as MapTag)).toBe(2);
  });

  it('scales each face UV extent by the matching world dimensions', () => {
    expect(boxFaceUv(0, 10, 6, 8, 2, 1, 1)).toEqual([4, 3]);
    expect(boxFaceUv(1, 10, 6, 8, 2, 1, 1)).toEqual([4, 3]);
    expect(boxFaceUv(2, 10, 6, 8, 2, 1, 1)).toEqual([5, 4]);
    expect(boxFaceUv(3, 10, 6, 8, 2, 1, 1)).toEqual([5, 4]);
    expect(boxFaceUv(4, 10, 6, 8, 2, 1, 1)).toEqual([5, 3]);
    expect(boxFaceUv(5, 10, 6, 8, 2, 1, 1)).toEqual([5, 3]);
  });

  it('rescales a BoxGeometry UV array proportionally to width, height and depth', () => {
    const uvs = new Float32Array(48);
    for (let face = 0; face < 6; face++) {
      const o = face * 8;
      uvs[o] = 0;
      uvs[o + 1] = 0;
      uvs[o + 2] = 1;
      uvs[o + 3] = 0;
      uvs[o + 4] = 0;
      uvs[o + 5] = 1;
      uvs[o + 6] = 1;
      uvs[o + 7] = 1;
    }
    const scaled = scaleBoxUv(uvs, 10, 6, 8, 2);
    expect(scaled.length).toBe(48);
    expect(scaled[6]).toBeCloseTo(4, 6);
    expect(scaled[7]).toBeCloseTo(3, 6);
    expect(scaled[38]).toBeCloseTo(5, 6);
    expect(scaled[39]).toBeCloseTo(3, 6);
    const wide = scaleBoxUv(uvs, 20, 6, 8, 2);
    expect(wide[38]).toBeCloseTo(10, 6);
    expect(wide[39]).toBeCloseTo(3, 6);
    const tall = scaleBoxUv(uvs, 10, 12, 8, 2);
    expect(tall[38]).toBeCloseTo(5, 6);
    expect(tall[39]).toBeCloseTo(6, 6);
    const deep = scaleBoxUv(uvs, 10, 6, 16, 2);
    expect(deep[2]).toBeCloseTo(8, 6);
    for (const v of scaled) expect(Number.isFinite(v)).toBe(true);
  });
});
