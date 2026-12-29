import { describe, expect, it } from 'vitest';
import { MAP_DEFS } from '../src/content/maps';
import { MAP_IDS } from '../src/data/schemas';
import {
  TERRAIN_RECIPES,
  mountainFeatureHeight,
  terrainSeed,
  type MountainFeature
} from '../src/content/terrain';
import { WEATHER_PRESETS } from '../src/content/weather';
import { WindField } from '../src/sim/wind';
import { CALM_ENVIRONMENT, type FlightEnvironment } from '../src/sim/aircraft';
import { signalDegradation, signalVisualState } from '../src/render/signalMath';
import {
  LinkModel,
  segmentIntersectsBox,
  segmentIntersectsCylinder
} from '../src/sim/link';
import * as structureKit from '../src/content/structureKit';
import type { MapColliderDef } from '../src/content/structureKit';

const BUILDER_NAMES = [
  'house',
  'chalet',
  'adobe',
  'barn',
  'warehouse',
  'shed',
  'pavilion',
  'cityBlock',
  'ruinShell',
  'silo',
  'waterTower',
  'watchtower',
  'crane',
  'pylon',
  'fenceRun',
  'crate',
  'barrel',
  'car',
  'tree',
  'rock',
  'pole',
  'sign',
  'hedge'
] as const;

describe('deterministic property regression suite', () => {
  it('keeps terrain height, ground, slope and water finite on an 11x11 grid for every map', () => {
    for (const id of MAP_IDS) {
      const map = MAP_DEFS[id];
      if (map.render.indoor) {
        expect(map.terrain ?? null, id).toBeNull();
        continue;
      }
      const terrain = map.terrain;
      expect(terrain, id).toBeTruthy();
      if (!terrain) continue;
      for (let ix = 0; ix < 11; ix++) {
        for (let iz = 0; iz < 11; iz++) {
          const x = (ix / 5 - 1) * map.bounds.x * 0.9;
          const z = (iz / 5 - 1) * map.bounds.z * 0.9;
          const h = terrain.heightAt(x, z);
          const g = terrain.groundAt(x, z);
          const slope = terrain.slopeRadAt(x, z);
          const water = terrain.waterAt(x, z);
          expect(Number.isFinite(h), `${id} ${x},${z} height`).toBe(true);
          expect(Number.isFinite(g), `${id} ${x},${z} ground`).toBe(true);
          expect(Number.isFinite(slope), `${id} ${x},${z} slope`).toBe(true);
          expect(slope, `${id} ${x},${z} slope`).toBeGreaterThanOrEqual(0);
          expect(slope, `${id} ${x},${z} slope`).toBeLessThanOrEqual(Math.PI / 2 + 1e-3);
          if (water !== null) {
            expect(Number.isFinite(water), `${id} ${x},${z} water`).toBe(true);
          }
          expect(Number.isFinite(terrain.heightAt(x, z)), id).toBe(true);
        }
      }
    }
  });

  it('keeps mountain features finite and continuous across every terrain recipe', () => {
    let mountainCount = 0;
    for (const id of MAP_IDS) {
      const recipe = TERRAIN_RECIPES[id];
      if (!recipe) continue;
      const seed = terrainSeed(id);
      recipe.features.forEach((feature, index) => {
        if (feature.kind !== 'mountain') return;
        const mountain = feature as MountainFeature;
        mountainCount++;
        const center = mountainFeatureHeight(mountain, mountain.x, mountain.z, seed, index);
        expect(Number.isFinite(center), id).toBe(true);
        expect(center, id).toBeGreaterThanOrEqual(0);
        for (let ix = -2; ix <= 2; ix++) {
          for (let iz = -2; iz <= 2; iz++) {
            const x = mountain.x + (ix / 2.5) * mountain.rx;
            const z = mountain.z + (iz / 2.5) * mountain.rz;
            const h = mountainFeatureHeight(mountain, x, z, seed, index);
            const hStep = mountainFeatureHeight(mountain, x + 0.01, z, seed, index);
            expect(Number.isFinite(h), id).toBe(true);
            expect(Number.isFinite(hStep), id).toBe(true);
            expect(h, id).toBeGreaterThanOrEqual(0);
            expect(Math.abs(hStep - h), id).toBeLessThan(1);
          }
        }
      });
    }
    expect(mountainCount).toBeGreaterThan(0);
  });

  it('bounds and deterministically samples wind and turbulence across presets', () => {
    const out = (): FlightEnvironment => ({ ...CALM_ENVIRONMENT });
    for (const preset of ['calm', 'breezy', 'alpine', 'storm'] as const) {
      const weather = { preset, windDirDeg: 135 };
      const a = new WindField(weather, 1234);
      const b = new WindField(weather, 1234);
      const sa = out();
      const sb = out();
      for (let i = 0; i < 200; i++) {
        const x = i * 11.3 - 500;
        const y = (i % 20) * 8;
        const z = i * -7.1 + 300;
        const t = i * 0.04;
        a.sample(x, y, z, t, null, sa);
        b.sample(x, y, z, t, null, sb);
        expect(sa).toEqual(sb);
        const speed = Math.hypot(sa.windX, sa.windY, sa.windZ);
        const presetDef = WEATHER_PRESETS[preset];
        expect(Number.isFinite(speed)).toBe(true);
        expect(speed).toBeLessThanOrEqual(presetDef.windSpeedMps + presetDef.gustMps + 1e-6);
        expect(sa.windY).toBeCloseTo(0, 12);
        for (const component of [sa.turbulenceX, sa.turbulenceY, sa.turbulenceZ]) {
          expect(Number.isFinite(component)).toBe(true);
          expect(Math.abs(component)).toBeLessThanOrEqual(presetDef.turbulenceMps + 1e-6);
        }
      }
    }
  });

  it('keeps signal degradation bounded and monotonic with bounded visual states', () => {
    const base = { quality: 1, distanceRatio: 0, obstruction: 0, linkLost: false };
    const baseDeg = signalDegradation(base);
    expect(baseDeg).toBeGreaterThanOrEqual(0);
    expect(baseDeg).toBeLessThanOrEqual(1);
    expect(signalDegradation({ ...base, quality: 0.5 })).toBeGreaterThan(baseDeg);
    expect(signalDegradation({ ...base, distanceRatio: 0.5 })).toBeGreaterThan(baseDeg);
    expect(signalDegradation({ ...base, obstruction: 0.5 })).toBeGreaterThan(baseDeg);
    expect(signalDegradation({ ...base, linkLost: true })).toBe(1);

    for (const mode of ['digital', 'ntsc'] as const) {
      for (const input of [
        { ...base, quality: 0.75, distanceRatio: 0.2, obstruction: 0.1 },
        { ...base, quality: 0.1, distanceRatio: 0.9, obstruction: 0.8, linkLost: true }
      ]) {
        const visual = signalVisualState(input, mode);
        for (const value of [
          visual.noise,
          visual.scanline,
          visual.chroma,
          visual.dropout
        ]) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(1);
        }
        expect(visual.lowRes).toBe(mode === 'ntsc');
        if (input.linkLost) {
          expect(visual.lost).toBe(true);
          expect(visual.noise).toBe(1);
          expect(visual.dropout).toBe(1);
        } else {
          expect(visual.lost).toBe(false);
          if (mode === 'digital') {
            expect(visual.scanline).toBe(0);
            expect(visual.chroma).toBe(0);
          } else {
            expect(visual.scanline).toBeGreaterThan(0);
            expect(visual.chroma).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('keeps obstacle ray tests symmetric and preserves clear vs blocked link rays', () => {
    const box = {
      kind: 'box' as const,
      x: 0,
      y: 0,
      z: 0,
      width: 2,
      depth: 8,
      height: 5,
      yaw: 35
    };
    expect(segmentIntersectsBox(-5, 2.5, 0, 5, 2.5, 0, box)).toBe(true);
    expect(segmentIntersectsBox(5, 2.5, 0, -5, 2.5, 0, box)).toBe(true);
    expect(segmentIntersectsBox(-5, 8, 0, 5, 8, 0, box)).toBe(false);
    expect(segmentIntersectsBox(5, 8, 0, -5, 8, 0, box)).toBe(false);

    const cylinder = {
      kind: 'cylinder' as const,
      x: 0,
      y: 0,
      z: 0,
      radius: 1.2,
      height: 4
    };
    expect(segmentIntersectsCylinder(-5, 2, 0, 5, 2, 0, cylinder)).toBe(true);
    expect(segmentIntersectsCylinder(5, 2, 0, -5, 2, 0, cylinder)).toBe(true);
    expect(segmentIntersectsCylinder(-5, 6, 0, 5, 6, 0, cylinder)).toBe(false);
    expect(segmentIntersectsCylinder(5, 6, 0, -5, 6, 0, cylinder)).toBe(false);

    const link = new LinkModel(100);
    link.setHome(0, 0, 0);
    const wall = { ...box, x: 10, y: 0, width: 4, depth: 8, height: 6, yaw: 0 };
    link.setOccluders([wall]);
    link.update(0, 5, 1.6, 0, null, true);
    expect(link.state.lineOfSight).toBe(true);
    expect(link.state.occluderHits).toBe(0);
    expect(link.state.obstruction).toBe(0);
    link.update(0, 20, 1.6, 0, null, true);
    expect(link.state.lineOfSight).toBe(false);
    expect(link.state.occluderHits).toBeGreaterThan(0);
    expect(link.state.obstruction).toBeGreaterThan(0);
  });

  it('keeps every structureKit builder finite and every map definition valid', () => {
    for (const name of BUILDER_NAMES) {
      const builder = (structureKit as unknown as Record<string, unknown>)[name] as (
        prefix: string,
        x: number,
        z: number,
        yaw?: number,
        scale?: number
      ) => MapColliderDef[];
      expect(typeof builder, name).toBe('function');
      const colliders = builder(`prop-${name}`, 12, -18, 37, 1.5);
      expect(colliders.length, name).toBeGreaterThan(0);
      for (const collider of colliders) {
        expect(Number.isFinite(collider.x), name).toBe(true);
        expect(Number.isFinite(collider.y), name).toBe(true);
        expect(Number.isFinite(collider.z), name).toBe(true);
        expect(Number.isFinite(collider.height), name).toBe(true);
        expect(collider.height, name).toBeGreaterThan(0);
        if (collider.kind === 'box') {
          expect(Number.isFinite(collider.width), name).toBe(true);
          expect(Number.isFinite(collider.depth), name).toBe(true);
          expect(collider.width).toBeGreaterThan(0);
          expect(collider.depth).toBeGreaterThan(0);
        } else {
          expect(Number.isFinite(collider.radius), name).toBe(true);
          expect(collider.radius).toBeGreaterThan(0);
        }
      }
    }

    expect(MAP_IDS).toHaveLength(16);
    expect(Object.keys(MAP_DEFS)).toHaveLength(16);
    for (const id of MAP_IDS) {
      const map = MAP_DEFS[id];
      expect(map.id, id).toBe(id);
      expect(map.name.length, id).toBeGreaterThan(0);
      expect(map.bounds.x, id).toBeGreaterThan(0);
      expect(map.bounds.z, id).toBeGreaterThan(0);
      for (const value of [map.spawn.x, map.spawn.yaw, map.spawn.z]) {
        expect(Number.isFinite(value), id).toBe(true);
      }
      expect(Array.isArray(map.colliders), id).toBe(true);
      expect(map.colliders.length, id).toBeGreaterThan(0);
      for (const collider of map.colliders) {
        expect(Number.isFinite(collider.x), `${id}:${collider.id}`).toBe(true);
        expect(Number.isFinite(collider.y), `${id}:${collider.id}`).toBe(true);
        expect(Number.isFinite(collider.z), `${id}:${collider.id}`).toBe(true);
        expect(Number.isFinite(collider.height), `${id}:${collider.id}`).toBe(true);
      }
      expect(WEATHER_PRESETS[map.render.weather?.preset ?? 'calm'], id).toBeTruthy();
      expect(Number.isFinite(map.render.fogNear), id).toBe(true);
      expect(Number.isFinite(map.render.fogFar), id).toBe(true);
      expect(map.render.fogFar, id).toBeGreaterThan(map.render.fogNear);
      expect(map.render.sunPos).toHaveLength(3);
      for (const value of map.render.sunPos) expect(Number.isFinite(value), id).toBe(true);
      if (!map.render.indoor) expect(map.terrain, id).toBeTruthy();
    }
  });
});
