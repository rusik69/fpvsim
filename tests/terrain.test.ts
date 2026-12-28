import { describe, expect, it } from 'vitest';
import { MAP_DEFS } from '../src/content/maps';
import {
  createTerrain,
  mountainFeatureHeight,
  TERRAIN_RECIPES,
  terrainSeed,
  type MountainFeature
} from '../src/content/terrain';
import { ridgedFbm2 } from '../src/render/textureMath';
import { chunkGrid, terrainMeshGrid } from '../src/render/TerrainMaterial';
import { MAP_IDS } from '../src/data/schemas';
import { getAircraftSpec, getDefaultAircraftSpec } from '../src/content/aircraft';
import { Run } from '../src/game/Run';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT } from '../src/sim/flight';
import {
  WEATHER_PRESETS,
  weatherFogFactors,
  weatherLightingFactor,
  windVector
} from '../src/content/weather';

const IDLE = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

describe('terrain sampler', () => {
  it('samples every outdoor map and keeps water below its surface', () => {
    for (const id of MAP_IDS) {
      const map = MAP_DEFS[id];
      if (map.render.indoor) {
        expect(map.terrain ?? null, id).toBeNull();
        continue;
      }
      const terrain = map.terrain;
      expect(terrain, id).toBeTruthy();
      if (!terrain) continue;
      expect(Number.isFinite(terrain.heightAt(map.spawn.x, map.spawn.z)), id).toBe(true);
      expect(terrain.groundAt(map.spawn.x, map.spawn.z), id).toBeGreaterThanOrEqual(-10);
      expect(terrain.slopeRadAt(map.spawn.x, map.spawn.z), id).toBeGreaterThanOrEqual(0);
    }
    const park = MAP_DEFS['cedar-park'].terrain!;
    const water = park.waterAt(-40, -55);
    expect(water).not.toBeNull();
    expect(park.heightAt(-40, -55)).toBeLessThan(water!);
    expect(park.groundAt(-40, -55)).toBe(water!);
    expect(park.surfaceAt(-40, -55)).toBe('water');

    const alpine = MAP_DEFS['alpine-valley'].terrain!;
    expect(alpine.heightAt(0, 0)).toBeCloseTo(3, 5);
    expect(alpine.heightAt(-520, 0)).toBeGreaterThan(alpine.heightAt(0, 0));
  });

  it('covers the four 10 km plane maps with airfields, water and fixed-wing gating', () => {
    const expected = {
      'alpine-fjord': 12,
      'canyon-coast': 40,
      riverlands: 18,
      'granite-ridge': 360
    } as const;
    for (const id of ['alpine-fjord', 'canyon-coast', 'riverlands', 'granite-ridge'] as const) {
      const map = MAP_DEFS[id];
      expect(map.planeOnly, id).toBe(true);
      expect(map.terrain, id).toBeTruthy();
      expect(map.bounds.x, id).toBe(5000);
      expect(map.bounds.z, id).toBe(5000);
      expect(map.terrain!.heightAt(map.spawn.x, map.spawn.z), id).toBeCloseTo(expected[id], 1);
    }
    expect(MAP_DEFS['alpine-fjord'].terrain!.waterAt(-1400, -3000)).not.toBeNull();
    expect(MAP_DEFS['canyon-coast'].terrain!.waterAt(0, 3700)).not.toBeNull();
    expect(MAP_DEFS.riverlands.terrain!.waterAt(-900, -3200)).not.toBeNull();
    expect(MAP_DEFS.riverlands.terrain!.surfaceAt(800, -1600)).toBe('farm');
    const granite = MAP_DEFS['granite-ridge'].terrain!;
    expect(granite.waterAt(-420, 520)).toBe(360);
    expect(granite.heightAt(-420, 520)).toBeLessThan(360);
    expect(granite.heightAt(250, -950)).toBeGreaterThan(1800);
    expect(MAP_DEFS['granite-ridge'].render.paths).toHaveLength(9);
    let snow = 0;
    let rock = 0;
    let grass = 0;
    for (let ix = -4; ix <= 4; ix++) {
      for (let iz = -5; iz <= 5; iz++) {
        const x = ix * 420;
        const z = iz * 520 - 900;
        const surface = granite.surfaceAt(x, z);
        if (surface === 'snow') snow++;
        else if (surface === 'rock') rock++;
        else if (surface === 'grass') grass++;
        expect(granite.slopeRadAt(x, z)).toBeGreaterThanOrEqual(0);
      }
    }
    expect(snow).toBeGreaterThan(0);
    expect(rock).toBeGreaterThan(0);
    expect(grass).toBeGreaterThan(0);
  });

  it('assigns valid weather presets to every map and uses the wind vector convention', () => {
    for (const id of MAP_IDS) {
      const map = MAP_DEFS[id];
      const weather = map.render.weather;
      expect(weather, id).toBeTruthy();
      expect(WEATHER_PRESETS[weather!.preset], id).toBeTruthy();
      if (map.render.indoor) {
        expect(weather!.preset, id).toBe('calm');
      }
    }
    expect(MAP_DEFS['ruin-works'].render.weather).toEqual({ preset: 'storm', windDirDeg: 225 });
    expect(MAP_DEFS['granite-ridge'].render.weather).toEqual({ preset: 'mountain', windDirDeg: 270 });
    const east = windVector(90);
    expect(east.x).toBeCloseTo(1, 6);
    expect(east.z).toBeCloseTo(0, 6);
    const north = windVector(0);
    expect(north.x).toBeCloseTo(0, 6);
    expect(north.z).toBeCloseTo(-1, 6);
    const southWest = windVector(225);
    expect(southWest.x).toBeCloseTo(-Math.SQRT1_2, 6);
    expect(southWest.z).toBeCloseTo(Math.SQRT1_2, 6);
    const south = windVector(180);
    expect(south.x).toBeCloseTo(0, 6);
    expect(south.z).toBeCloseTo(1, 6);
    expect(Object.keys(WEATHER_PRESETS)).toContain('storm');
  });

  it('applies weather fog and exposure factors to storm and coastal maps', () => {
    expect(weatherLightingFactor('storm')).toBe(0.78);
    expect(weatherLightingFactor('overcast')).toBe(0.86);
    expect(weatherLightingFactor('snow')).toBe(0.92);
    expect(weatherLightingFactor('coastal')).toBe(1);
    expect(weatherFogFactors('storm')).toEqual({ near: 0.85, far: 0.72, horizonBlend: 0.35 });
    expect(weatherFogFactors('overcast').far).toBe(0.82);
    expect(weatherFogFactors('snow').far).toBe(0.82);
    expect(weatherFogFactors('coastal').far).toBe(1);
    const ruin = MAP_DEFS['ruin-works'].render;
    expect((ruin.exposure ?? 1.08) * weatherLightingFactor(ruin.weather!.preset)).toBeCloseTo(0.8424, 4);
    expect(ruin.fogNear * weatherFogFactors('storm').near).toBeCloseTo(ruin.fogNear * 0.85, 6);
    expect(ruin.fogFar * weatherFogFactors('storm').far).toBeCloseTo(ruin.fogFar * 0.72, 6);
    const harbor = MAP_DEFS['harbor-terminal'].render;
    expect(weatherLightingFactor(harbor.weather!.preset)).toBe(1);
    expect(harbor.fogFar * weatherFogFactors('coastal').far).toBeCloseTo(harbor.fogFar, 6);
    expect(harbor.fogNear * weatherFogFactors('coastal').near).toBeCloseTo(harbor.fogNear * 0.85, 6);
  });

  it('starts a run on the local terrain surface and reports zero altitude on the pad', () => {
    const map = MAP_DEFS['alpine-valley'];
    const terrain = map.terrain!;
    const spec = getDefaultAircraftSpec();
    const run = new Run({ kind: 'free', mapId: 'alpine-valley', drone: spec });
    const ground = terrain.groundAt(map.spawn.x, map.spawn.z);
    expect(run.flight.state.position.y).toBeCloseTo(ground + spec.groundClearanceM, 6);
    expect(run.telemetry.altitude).toBeCloseTo(0, 6);
    expect(run.getGroundCenterY()).toBeCloseTo(ground + spec.groundClearanceM, 6);
  });

  it('crashes into water instead of resting on the surface', () => {
    const run = new Run({ kind: 'free', mapId: 'cedar-park' });
    run.armed = true;
    const s = run.flight.state;
    s.position.x = -40;
    s.position.z = -55;
    s.position.y = -0.05 + run.drone.collisionRadiusM + 0.02;
    run.drainEvents();
    run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.drainEvents().some((e) => e.type === 'crash' && e.cause === 'water')).toBe(true);
    expect(run.armed).toBe(false);
    expect(run.flight.state.position.x).toBeCloseTo(0, 6);
    expect(run.flight.state.position.z).toBeCloseTo(0, 6);
  });
});

describe('terrain detail', () => {
  it('leaves heights unchanged for zero detail and adds ridged relief with warp', () => {
    const recipe = TERRAIN_RECIPES['foundry-yard']!;
    const original = recipe.detail;
    try {
      delete recipe.detail;
      const base = createTerrain('foundry-yard', [])!;
      const points: [number, number][] = [];
      for (let x = -120; x <= 120; x += 24) {
        for (let z = 60; z <= 132; z += 12) points.push([x, z]);
      }
      const baseHeights = points.map(([x, z]) => base.heightAt(x, z));
      for (const h of baseHeights) expect(Number.isFinite(h)).toBe(true);

      recipe.detail = { amp: 0, wavelength: 30, octaves: 3, ridged: true, warp: 0.25 };
      const zero = createTerrain('foundry-yard', [])!;
      points.forEach(([x, z], i) => {
        expect(zero.heightAt(x, z)).toBeCloseTo(baseHeights[i], 8);
      });

      recipe.detail = { amp: 2.5, wavelength: 30, octaves: 3, ridged: true, warp: 0.25 };
      const ridged = createTerrain('foundry-yard', [])!;
      const diffs = points.map(([x, z], i) => ridged.heightAt(x, z) - baseHeights[i]);
      const relief = Math.max(...diffs) - Math.min(...diffs);
      expect(relief).toBeGreaterThan(0.4 * 2.5);
      for (const h of diffs) expect(Number.isFinite(h)).toBe(true);

      const px = 37.3;
      const pz = 72.1;
      const eps = 1e-4;
      const h0 = ridged.heightAt(px, pz);
      const hx = ridged.heightAt(px + eps, pz);
      const hz = ridged.heightAt(px, pz + eps);
      expect(Math.abs(hx - h0)).toBeLessThan(0.02);
      expect(Math.abs(hz - h0)).toBeLessThan(0.02);
    } finally {
      if (original === undefined) delete recipe.detail;
      else recipe.detail = original;
    }
  });
});

describe('mountain features', () => {
  it('adds a ridged radial peak with exact center height and zero beyond radius', () => {
    const original = TERRAIN_RECIPES['foundry-yard'];
    const feature: MountainFeature = {
      kind: 'mountain',
      x: 10,
      z: -20,
      rx: 100,
      rz: 80,
      height: 80,
      sharpness: 1.5,
      erosion: 0.3
    };
    try {
      TERRAIN_RECIPES['foundry-yard'] = {
        base: 0,
        macro: { amp: 0, wavelength: 100, octaves: 1 },
        features: [feature],
        pads: [],
        surface: { default: 'rock' }
      };
      const sampler = createTerrain('foundry-yard', [])!;
      const seed = terrainSeed('foundry-yard');
      const ridge =
        ridgedFbm2(
          feature.x / (feature.rx * 0.22),
          feature.z / (feature.rz * 0.22),
          seed,
          3
        ) *
          2 -
        1;
      const expectedCenter = feature.height * (1 + feature.erosion * ridge);
      expect(mountainFeatureHeight(feature, feature.x, feature.z, seed, 0)).toBeCloseTo(
        expectedCenter,
        8
      );
      expect(sampler.heightAt(feature.x, feature.z)).toBeCloseTo(expectedCenter, 6);
      expect(sampler.heightAt(feature.x + 120, feature.z)).toBeCloseTo(0, 9);
      expect(sampler.heightAt(feature.x + 100, feature.z)).toBeCloseTo(0, 9);
      const inside = sampler.heightAt(feature.x + 99.9, feature.z);
      const outside = sampler.heightAt(feature.x + 100.1, feature.z);
      expect(Number.isFinite(inside)).toBe(true);
      expect(Math.abs(inside - outside)).toBeLessThan(0.05);
    } finally {
      TERRAIN_RECIPES['foundry-yard'] = original;
    }
  });
});

describe('terrain surface rules', () => {
  it('classifies steep faces as rock, flat high shelves as snow and low shores as sand', () => {
    const original = TERRAIN_RECIPES['foundry-yard'];
    try {
      TERRAIN_RECIPES['foundry-yard'] = {
        base: 102,
        macro: { amp: 0, wavelength: 100, octaves: 1 },
        features: [
          { kind: 'hill', x: -200, z: -200, rx: 60, rz: 60, height: 120, sharpness: 1 },
          {
            kind: 'mountain',
            x: 0,
            z: 0,
            rx: 40,
            rz: 40,
            height: 120,
            sharpness: 1.2,
            erosion: 0
          }
        ],
        pads: [],
        waters: [{ kind: 'ellipse', x: 300, z: 300, rx: 50, rz: 50, level: 100, bedDepth: 5 }],
        surface: {
          default: 'grass',
          rockSlopeRad: 0.52,
          rockSurface: 'rock',
          snowline: 150,
          beachBand: 10
        }
      };
      const sampler = createTerrain('foundry-yard', [])!;
      expect(sampler.heightAt(-200, -200)).toBeGreaterThan(150);
      expect(sampler.slopeRadAt(-200, -200)).toBeLessThan(0.58);
      expect(sampler.surfaceAt(-200, -200)).toBe('snow');

      expect(sampler.heightAt(20, 0)).toBeGreaterThan(150);
      expect(sampler.slopeRadAt(20, 0)).toBeGreaterThan(0.58);
      expect(sampler.surfaceAt(20, 0)).toBe('rock');

      expect(sampler.waterAt(352, 300)).toBeNull();
      expect(sampler.heightAt(352, 300)).toBeCloseTo(102, 5);
      expect(sampler.surfaceAt(352, 300)).toBe('sand');
    } finally {
      TERRAIN_RECIPES['foundry-yard'] = original;
    }
  });
});

describe('terrain mesh grid', () => {
  it('uses at most 3 m spacing and caps segments at 240 x 190', () => {
    const grid = terrainMeshGrid({ x: 140, z: 120 }, 25, 3, { x: 240, z: 190 });
    expect(grid.width).toBe(330);
    expect(grid.depth).toBe(290);
    expect(grid.segX).toBe(Math.ceil(330 / 3));
    expect(grid.segZ).toBe(Math.ceil(290 / 3));
    expect(grid.width / grid.segX).toBeLessThanOrEqual(3);
    expect(grid.depth / grid.segZ).toBeLessThanOrEqual(3);

    const huge = terrainMeshGrid({ x: 5000, z: 5000 }, 350, 3, { x: 240, z: 190 });
    expect(huge.segX).toBe(240);
    expect(huge.segZ).toBe(190);
    const tiny = terrainMeshGrid({ x: 0.1, z: 0.1 }, 0, 3, { x: 240, z: 190 });
    expect(tiny.segX).toBe(1);
    expect(tiny.segZ).toBe(1);
  });
});

describe('plane chunk grid', () => {
  it('covers plane bounds with 6x6 chunks of 32 cells and ~56 m spacing', () => {
    const grid = chunkGrid({ x: 5000, z: 5000 }, 350, 6, 32);
    expect(grid.totalW).toBe(10700);
    expect(grid.totalD).toBe(10700);
    expect(grid.chunks).toBe(6);
    expect(grid.cells).toBe(32);
    expect(grid.chunkW).toBeCloseTo(10700 / 6, 6);
    expect(grid.chunkD).toBeCloseTo(10700 / 6, 6);
    expect(grid.chunks * grid.chunkW).toBeCloseTo(grid.totalW, 6);
    expect(grid.chunks * grid.chunkD).toBeCloseTo(grid.totalD, 6);
    expect(grid.spacingX).toBeCloseTo(10700 / (6 * 32), 6);
    expect(grid.spacingZ).toBeCloseTo(10700 / (6 * 32), 6);
    expect(grid.spacingX).toBeLessThan(60);
  });
});

describe('tiny whoop collisions', () => {
  it('bounces off geometry without resetting or disarming', () => {
    const whoop = getAircraftSpec('betafpv-meteor75-pro-2-o4');
    const run = new Run({ kind: 'free', mapId: 'foundry-yard', drone: whoop });
    run.armed = true;
    run.flight.state.position.x = 1.99;
    run.flight.state.velocity.x = 6;
    run.setCollisionSweep((_px, _py, _pz, nx) => nx > 2.0);
    run.drainEvents();
    run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    const ev = run.drainEvents();
    expect(ev.some((e) => e.type === 'crash')).toBe(false);
    expect(run.armed).toBe(true);
    expect(run.crashFadeRemaining).toBe(0);
    expect(run.flight.state.position.x).toBeLessThanOrEqual(2.0);
    expect(run.flight.state.position.x).toBeGreaterThan(1.5);
    expect(run.flight.state.velocity.x).toBeLessThan(0);
  });

  it('still resets an ordinary multirotor on the same collision', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.armed = true;
    run.flight.state.position.x = 1.99;
    run.flight.state.velocity.x = 6;
    run.setCollisionSweep((_px, _py, _pz, nx) => nx > 2.0);
    run.drainEvents();
    run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.drainEvents().some((e) => e.type === 'crash' && e.cause === 'collision')).toBe(true);
    expect(run.flight.state.position.x).toBeCloseTo(0, 6);
  });
});
