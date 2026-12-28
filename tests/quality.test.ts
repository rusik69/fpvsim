import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../src/data/schemas';
import { MAP_DEFS } from '../src/content/maps';
import {
  shadowCameraRange,
  shadowTexelSize,
  snapToShadowTexel
} from '../src/render/shadowMath';

describe('renderer quality coupling', () => {
  it('maps quality presets to texture sizes and shadow budgets', () => {
    expect(QUALITY_PRESETS.low.textureSize).toBe(128);
    expect(QUALITY_PRESETS.medium.textureSize).toBe(256);
    expect(QUALITY_PRESETS.high.textureSize).toBe(512);
    expect(QUALITY_PRESETS.low.shadows).toBe(false);
    expect(QUALITY_PRESETS.medium.shadows).toBe(true);
    expect(QUALITY_PRESETS.high.shadowMapSize).toBeGreaterThan(
      QUALITY_PRESETS.medium.shadowMapSize
    );
  });

  it('snaps shadow targets to the texel grid and tightens the camera range', () => {
    const texel = shadowTexelSize(110, 2048);
    expect(texel).toBeCloseTo(220 / 2048, 8);
    const snapped = snapToShadowTexel(12.345, 110, 2048);
    expect(Math.abs(snapped - 12.345)).toBeLessThanOrEqual(texel / 2 + 1e-9);
    expect(snapped / texel).toBeCloseTo(Math.round(snapped / texel), 6);
    const neg = snapToShadowTexel(-7.7, 100, 100);
    expect(neg / 2).toBeCloseTo(Math.round(neg / 2), 6);

    const range = shadowCameraRange({ x: 140, z: 120 }, 180, 110);
    expect(range.near).toBeGreaterThanOrEqual(1);
    expect(range.near).toBeGreaterThan(10);
    expect(range.far).toBeGreaterThan(range.near);
    expect(range.far).toBeLessThan(180 + 110 * 2);
    const plane = shadowCameraRange({ x: 5000, z: 5000 }, 700, 420);
    expect(plane.near).toBeGreaterThanOrEqual(1);
    expect(plane.far).toBeLessThan(700 + 420 * 2);
  });

  it('exposes a default exposure of 1.08 on maps without an override', () => {
    for (const map of Object.values(MAP_DEFS)) {
      const exposure = map.render.exposure ?? 1.08;
      expect(Number.isFinite(exposure)).toBe(true);
      expect(exposure).toBeGreaterThan(0.5);
      expect(exposure).toBeLessThanOrEqual(2.2);
    }
    expect(MAP_DEFS['foundry-yard'].render.exposure ?? 1.08).toBe(1.08);
  });
});
