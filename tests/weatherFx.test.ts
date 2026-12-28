import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import {
  RAIN_COUNT,
  SNOW_COUNT,
  WEATHER_BOX,
  WeatherSystem,
  stepWeatherParticle,
  type WeatherParticleState
} from '../src/render/WeatherFX';
import { MAP_DEFS } from '../src/content/maps';

describe('weather particle system', () => {
  it('steps particles deterministically in place and wraps around the box', () => {
    const state: WeatherParticleState = {
      x: 58,
      y: -39,
      z: 0,
      speed: 16,
      drift: 0.5,
      length: 1.2,
      phase: 0.3
    };
    const result = stepWeatherParticle(state, 0.25, { x: 4, z: 0 }, WEATHER_BOX);
    expect(result).toBe(state);
    expect(Number.isFinite(state.x)).toBe(true);
    expect(state.x).toBeGreaterThanOrEqual(-WEATHER_BOX.halfX);
    expect(state.x).toBeLessThanOrEqual(WEATHER_BOX.halfX);
    expect(state.y).toBeGreaterThanOrEqual(-WEATHER_BOX.halfY);
    expect(state.y).toBeLessThanOrEqual(WEATHER_BOX.halfY);
    expect(state.y).toBeCloseTo(37, 6);
    const clone = { ...state };
    stepWeatherParticle(clone, 0.25, { x: 4, z: 0 }, WEATHER_BOX);
    expect(clone).not.toEqual(state);
    const a: WeatherParticleState = { x: 0, y: 0, z: 0, speed: 1.2, drift: 0.4, length: 0, phase: 1 };
    const b: WeatherParticleState = { ...a };
    stepWeatherParticle(a, 0.5, { x: 3, z: -2 }, WEATHER_BOX);
    stepWeatherParticle(b, 0.5, { x: 3, z: -2 }, WEATHER_BOX);
    expect(a).toEqual(b);
  });

  it('builds deterministic rain and snow layers and updates finite positions', () => {
    const storm = new WeatherSystem(null, { preset: 'storm', windDirDeg: 225 }, { x: 200, z: 160 });
      expect(storm.getActiveCount()).toBe(RAIN_COUNT);
      expect(storm.group.children.length).toBe(2);
    storm.update(0.1, { x: 0, y: 10, z: 0 }, 4, -2);
    const geometry = (storm.group.children[0] as THREE.LineSegments).geometry;
    const rainPositions = geometry.attributes.position.array as Float32Array;
    expect(rainPositions.length).toBe(RAIN_COUNT * 6);
    for (let i = 0; i < rainPositions.length; i += 97) {
      expect(Number.isFinite(rainPositions[i])).toBe(true);
    }
    expect(storm.group.position.x).toBe(0);
    expect(storm.group.position.y).toBe(10);
    const stormAgain = new WeatherSystem(null, { preset: 'storm', windDirDeg: 225 }, { x: 200, z: 160 });
    stormAgain.update(0.1, { x: 0, y: 10, z: 0 }, 4, -2);
    const geometryAgain = (stormAgain.group.children[0] as THREE.LineSegments).geometry;
    const againPositions = geometryAgain.attributes.position.array as Float32Array;
    expect(Array.from(againPositions)).toEqual(Array.from(rainPositions));

    const snow = new WeatherSystem(MAP_DEFS['alpine-fjord'].terrain ?? null, { preset: 'snow', windDirDeg: 315 }, { x: 5000, z: 5000 });
    expect(snow.getActiveCount()).toBe(SNOW_COUNT);
    expect(snow.group.children.length).toBe(1);
    snow.update(0.5, { x: 100, y: 40, z: -50 }, 2, 1);
    expect(snow.group.position.z).toBe(-50);
    snow.dispose();
    storm.dispose();
    stormAgain.dispose();
  });

  it('has no active particles for clear presets and exposes bounded lightning flashes', () => {
    const clear = new WeatherSystem(null, { preset: 'calm', windDirDeg: 90 }, { x: 200, z: 160 });
    expect(clear.getActiveCount()).toBe(0);
    expect(clear.group.children.length).toBe(0);
    clear.update(1, { x: 0, y: 5, z: 0 }, 0, 0);
    expect(clear.lightningFlash).toBe(0);
      const storm = new WeatherSystem(null, { preset: 'storm', windDirDeg: 225 }, { x: 200, z: 160 });
      const stormAgain = new WeatherSystem(null, { preset: 'storm', windDirDeg: 225 }, { x: 200, z: 160 });
      let maxFlash = 0;
      for (let i = 0; i < 600; i++) {
        storm.update(1 / 60, { x: 0, y: 10, z: 0 }, 4, 2);
        stormAgain.update(1 / 60, { x: 0, y: 10, z: 0 }, 4, 2);
        expect(storm.lightningFlash).toBeGreaterThanOrEqual(0);
        expect(storm.lightningFlash).toBeLessThanOrEqual(1);
        expect(storm.lightningFlash).toBe(stormAgain.lightningFlash);
        maxFlash = Math.max(maxFlash, storm.lightningFlash);
      }
      expect(maxFlash).toBeGreaterThan(0.2);
      clear.dispose();
      storm.dispose();
      stormAgain.dispose();
  });
});
