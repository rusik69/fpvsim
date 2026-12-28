import { describe, expect, it } from 'vitest';
import { WindField } from '../src/sim/wind';
import { CALM_ENVIRONMENT, type FlightEnvironment } from '../src/sim/aircraft';
import { WEATHER_PRESETS, type MapWeather } from '../src/content/weather';

const out = (): FlightEnvironment => ({ ...CALM_ENVIRONMENT });

describe('WindField', () => {
  it('keeps calm wind small and turbulence bounded by the preset', () => {
    const field = new WindField({ preset: 'calm', windDirDeg: 90 }, 123);
    const sample = out();
    for (let i = 0; i < 200; i++) {
      field.sample(i * 1.3, 10, -i * 0.7, i * 0.1, null, sample);
      expect(Number.isFinite(sample.windX)).toBe(true);
      expect(Number.isFinite(sample.windY)).toBe(true);
      expect(Number.isFinite(sample.windZ)).toBe(true);
      expect(Math.hypot(sample.windX, sample.windZ)).toBeLessThanOrEqual(0.78);
      expect(Math.abs(sample.turbulenceX)).toBeLessThanOrEqual(WEATHER_PRESETS.calm.turbulenceMps);
      expect(Math.abs(sample.turbulenceY)).toBeLessThanOrEqual(WEATHER_PRESETS.calm.turbulenceMps);
      expect(Math.abs(sample.turbulenceZ)).toBeLessThanOrEqual(WEATHER_PRESETS.calm.turbulenceMps);
    }
  });

  it('is deterministic for identical inputs and follows the wind direction convention', () => {
    const weather: MapWeather = { preset: 'breezy', windDirDeg: 90 };
    const a = new WindField(weather, 42);
    const b = new WindField(weather, 42);
    const sa = out();
    const sb = out();
    for (let i = 0; i < 100; i++) {
      a.sample(i * 4, i * 1.5, -i * 2, i * 0.08, null, sa);
      b.sample(i * 4, i * 1.5, -i * 2, i * 0.08, null, sb);
      expect(sa).toEqual(sb);
      expect(sa.windX).toBeGreaterThan(0);
      expect(Math.abs(sa.windZ)).toBeLessThan(1e-6);
    }
    const north = new WindField({ preset: 'breezy', windDirDeg: 0 }, 9);
    north.sample(0, 10, 0, 1, null, sa);
    expect(sa.windZ).toBeLessThan(0);
    expect(Math.abs(sa.windX)).toBeLessThan(1e-6);
  });

  it('bounds turbulence by preset noise envelope per component and magnitude', () => {
    for (const preset of ['calm', 'breezy', 'alpine', 'storm'] as const) {
      const presetDef = WEATHER_PRESETS[preset];
      const field = new WindField({ preset, windDirDeg: 45 }, 99);
      const sample = out();
      let maxMagnitude = 0;
      for (let i = 0; i < 500; i++) {
        field.sample(i * 2.7 - 400, 20 + (i % 50), i * -1.9, i * 0.05, null, sample);
        expect(Math.abs(sample.turbulenceX)).toBeLessThanOrEqual(presetDef.turbulenceMps + 1e-9);
        expect(Math.abs(sample.turbulenceY)).toBeLessThanOrEqual(presetDef.turbulenceMps + 1e-9);
        expect(Math.abs(sample.turbulenceZ)).toBeLessThanOrEqual(presetDef.turbulenceMps + 1e-9);
        maxMagnitude = Math.max(
          maxMagnitude,
          Math.hypot(sample.turbulenceX, sample.turbulenceY, sample.turbulenceZ)
        );
        expect(Number.isFinite(maxMagnitude)).toBe(true);
      }
      expect(maxMagnitude).toBeLessThanOrEqual(Math.sqrt(3) * presetDef.turbulenceMps + 1e-9);
    }
  });

  it('applies altitude shear and stays finite over many samples', () => {
    const field = new WindField({ preset: 'alpine', windDirDeg: 0 }, 7);
    const low = out();
    const high = out();
    field.sample(12, 0, -8, 1.5, null, low);
    field.sample(12, 240, -8, 1.5, null, high);
    expect(Math.hypot(high.windX, high.windZ)).toBeGreaterThan(
      Math.hypot(low.windX, low.windZ) * 1.25
    );
    for (let i = 0; i < 1000; i++) {
      const sample = field.sample(i * 7.1 - 3000, i * 1.7, i * -3.3, i * 0.03, null, out());
      for (const value of Object.values(sample)) {
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });
});
