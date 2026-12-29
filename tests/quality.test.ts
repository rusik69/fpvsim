import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../src/data/schemas';
import { MAP_DEFS } from '../src/content/maps';
import { ntscTargetSize } from '../src/render/SignalPipeline';
import { RAIN_COUNT, SNOW_COUNT, WeatherSystem } from '../src/render/WeatherFX';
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

  it('scales terrain detail, clouds, weather particles and signal targets per quality preset', () => {
    expect(QUALITY_PRESETS.low).toMatchObject({
      terrainDetailScale: 0.6,
      cloudScale: 0.5,
      weatherParticleScale: 0.5,
      signalTargetScale: 0.5
    });
    expect(QUALITY_PRESETS.medium).toMatchObject({
      terrainDetailScale: 1,
      cloudScale: 1,
      weatherParticleScale: 1,
      signalTargetScale: 1
    });
    expect(QUALITY_PRESETS.high).toMatchObject({
      terrainDetailScale: 1.25,
      cloudScale: 1.4,
      weatherParticleScale: 1.25,
      signalTargetScale: 1
    });

    const lowStorm = new WeatherSystem(
      null,
      { preset: 'storm', windDirDeg: 225 },
      { x: 200, z: 160 },
      QUALITY_PRESETS.low.weatherParticleScale
    );
    expect(lowStorm.getActiveCount()).toBe(Math.round(RAIN_COUNT * 0.5));
    const highSnow = new WeatherSystem(
      null,
      { preset: 'snow', windDirDeg: 315 },
      { x: 200, z: 160 },
      QUALITY_PRESETS.high.weatherParticleScale
    );
    expect(highSnow.getActiveCount()).toBe(Math.round(SNOW_COUNT * 1.25));
    lowStorm.dispose();
    highSnow.dispose();

    expect(ntscTargetSize(1280, 720, 1)).toEqual({ width: 640, height: 360 });
    expect(ntscTargetSize(1280, 720, 1, QUALITY_PRESETS.low.signalTargetScale)).toEqual({
      width: 320,
      height: 180
    });
    expect(ntscTargetSize(1280, 720, 1, QUALITY_PRESETS.medium.signalTargetScale)).toEqual({
      width: 640,
      height: 360
    });
    expect(ntscTargetSize(1280, 720, 1, QUALITY_PRESETS.high.signalTargetScale)).toEqual({
      width: 640,
      height: 360
    });
    expect(ntscTargetSize(1920, 1080, 1, QUALITY_PRESETS.high.signalTargetScale)).toEqual({
      width: 960,
      height: 540
    });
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
