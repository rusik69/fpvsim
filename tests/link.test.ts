import { describe, expect, it } from 'vitest';
import {
  LINK_LOST_QUALITY,
  LINK_RECOVERY_QUALITY,
  LinkModel,
  segmentIntersectsBox,
  segmentIntersectsCylinder,
  type LinkOccluder
} from '../src/sim/link';
import { getMapDef } from '../src/content/maps';
import type { TerrainSampler } from '../src/sim/terrain';
import { Run } from '../src/game/Run';
import { getAircraftSpec, getDefaultAircraftSpec } from '../src/content/aircraft';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT } from '../src/sim/flight';

const IDLE = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

function flatTerrain(height: (x: number, z: number) => number = () => 0): TerrainSampler {
  return {
    heightAt: height,
    waterAt: () => null,
    groundAt: height,
    slopeRadAt: () => 0,
    surfaceAt: () => 'grass'
  };
}

describe('LinkModel', () => {
  it('reports full quality at home and zero at the range limit', () => {
    const link = new LinkModel(100);
    link.setHome(0, 0, 0);
    link.update(0, 0, 1.6, 0, null, true);
    expect(link.state.quality).toBeCloseTo(1, 6);
    expect(link.state.rssiDbm).toBe(-35);
    expect(link.state.status).toBe('strong');

    link.update(0, 50, 1.6, 0, null, true);
    expect(link.state.distanceM).toBeCloseTo(50, 6);
    expect(link.state.quality).toBeCloseTo(1 - Math.pow(0.5, 2.2), 6);
    expect(link.state.status).toBe('strong');

    link.update(0, 100, 1.6, 0, null, true);
    expect(link.state.quality).toBe(0);
    expect(link.state.rssiDbm).toBe(-120);
    expect(link.state.status).toBe('lost');
  });

  it('drops quality when terrain blocks the line of sight', () => {
    const link = new LinkModel(100);
    link.setHome(0, 0, 0);
    const clear = flatTerrain();
    link.update(0, 20, 2, 0, clear, true);
    const clearQuality = link.state.quality;
    expect(link.state.lineOfSight).toBe(true);

    const wall = flatTerrain((x) => (x >= 4 && x <= 6 ? 20 : 0));
    link.update(0, 20, 2, 0, wall, true);
    expect(link.state.lineOfSight).toBe(false);
    expect(link.state.quality).toBeCloseTo(clearQuality * 0.5, 6);
    expect(link.state.quality).toBeLessThan(clearQuality);
  });

  it('tests box and cylinder obstacle ray segments', () => {
    const wall = {
      kind: 'box' as const,
      x: 0,
      y: 0,
      z: 0,
      width: 2,
      depth: 10,
      height: 6,
      yaw: 0
    };
    expect(segmentIntersectsBox(-5, 3, 0, 5, 3, 0, wall)).toBe(true);
    expect(segmentIntersectsBox(-5, 3, 8, 5, 3, 8, wall)).toBe(false);
    expect(segmentIntersectsBox(-5, 7, 0, 5, 7, 0, wall)).toBe(false);
    const rotated = { ...wall, yaw: 90 };
    expect(segmentIntersectsBox(0, 3, -7, 0, 3, 7, rotated)).toBe(true);
    expect(segmentIntersectsBox(6, 3, 0, 9, 3, 0, rotated)).toBe(false);

    const pillar = { kind: 'cylinder' as const, x: 0, y: 0, z: 0, radius: 1.5, height: 5 };
    expect(segmentIntersectsCylinder(-6, 2, 0, 6, 2, 0, pillar)).toBe(true);
    expect(segmentIntersectsCylinder(-6, 2, 2.2, 6, 2, 2.2, pillar)).toBe(false);
    expect(segmentIntersectsCylinder(-6, 6, 0, 6, 6, 0, pillar)).toBe(false);
    expect(segmentIntersectsCylinder(0, 6, 0, 0, 2, 0, pillar)).toBe(true);
  });

  it('detects obstacle hits against map colliders and keeps occluder lists immutable', () => {
    const foundry = getMapDef('foundry-yard');
    const wall = foundry.colliders.find(
      (c) => c.kind === 'box' && c.id.startsWith('fy-wh-nw2-wall')
    );
    expect(wall).toBeTruthy();
    if (!wall || wall.kind !== 'box') return;
    const alongX = wall.width < wall.depth;
    const ox = alongX ? wall.width / 2 + 6 : 0;
    const oz = alongX ? 0 : wall.depth / 2 + 6;
    const link = new LinkModel(300);
    link.setHome(wall.x - ox, 0, wall.z - oz);
    const occluders = Object.freeze([wall] as LinkOccluder[]);
    link.setOccluders(occluders);
    expect(link.occluderCount).toBe(1);
    link.update(0, wall.x + ox, 1.6, wall.z + oz, null, true);
    expect(link.state.occluderHits).toBeGreaterThanOrEqual(1);
    expect(occluders).toHaveLength(1);
    expect(occluders[0]).toBe(wall);

    link.setHome(0, 0, 0);
    link.setOccluders(occluders);
    link.update(0, 5, 1.6, 0, flatTerrain(), true);
    expect(link.state.occluderHits).toBe(0);
  });

  it('attenuates link quality and reports obstruction behind obstacles', () => {
    const link = new LinkModel(300);
    link.setHome(0, 0, 0);
    link.update(0, 20, 2, 0, flatTerrain(), true);
    const clearQuality = link.state.quality;
    expect(link.state.occluderHits).toBe(0);
    expect(link.state.obstruction).toBe(0);
    expect(link.state.lineOfSight).toBe(true);
    const rssiClear = link.state.rssiDbm;

    const wall: LinkOccluder = {
      kind: 'box',
      x: 10,
      y: 0,
      z: 0,
      width: 2,
      depth: 8,
      height: 8,
      yaw: 0
    };
    link.setOccluders([wall]);
    link.update(0, 20, 2, 0, flatTerrain(), true);
    expect(link.state.occluderHits).toBe(1);
    expect(link.state.obstruction).toBeCloseTo(0.45, 6);
    expect(link.state.obstruction).toBeGreaterThan(0.4);
    expect(link.state.quality).toBeCloseTo(clearQuality * 0.55, 6);
    expect(link.state.quality).toBeLessThan(clearQuality * 0.6);
    expect(link.state.rssiDbm).toBeLessThan(rssiClear);
    expect(link.state.lineOfSight).toBe(false);

    link.setOccluders([wall, { ...wall, x: 14 }]);
    link.update(0, 20, 2, 0, flatTerrain(), true);
    expect(link.state.occluderHits).toBe(2);
    expect(link.state.obstruction).toBeCloseTo(0.55, 6);
    expect(link.state.quality).toBeCloseTo(clearQuality * 0.45, 6);
  });

  it('follows range changes and resets', () => {
    const link = new LinkModel(100);
    link.setHome(0, 0, 0);
    link.update(0, 60, 1.6, 0, null, true);
    expect(link.state.quality).toBeGreaterThan(0);
    link.setRange(50);
    link.update(0, 60, 1.6, 0, null, true);
    expect(link.state.status).toBe('lost');
    link.reset();
    expect(link.state.distanceM).toBe(0);
    expect(link.state.quality).toBe(1);
    expect(link.state.status).toBe('strong');
  });

  it('latches link loss until quality recovers above the hysteresis threshold', () => {
    const link = new LinkModel(100);
    link.setHome(0, 0, 0);
    link.update(0, 0, 1.6, 0, null, true);
    expect(link.state.status).toBe('strong');

    link.update(0, 100, 1.6, 0, null, true);
    expect(link.state.status).toBe('lost');
    expect(link.state.quality).toBeLessThanOrEqual(LINK_LOST_QUALITY);

    link.update(0, 99, 1.6, 0, null, true);
    expect(link.state.quality).toBeGreaterThan(LINK_LOST_QUALITY);
    expect(link.state.quality).toBeLessThan(LINK_RECOVERY_QUALITY);
    expect(link.state.status).toBe('lost');

    link.update(0, 96, 1.6, 0, null, true);
    expect(link.state.quality).toBeGreaterThanOrEqual(LINK_RECOVERY_QUALITY);
    expect(link.state.status).not.toBe('lost');

    link.reset();
    expect(link.state.status).toBe('strong');
    expect(link.state.quality).toBe(1);
  });
});

describe('Run link telemetry', () => {
  it('integrates link quality, maps, telemetry and aircraft swaps', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard', drone: getDefaultAircraftSpec() });
    expect(run.link.range).toBe(26000);
    expect(run.telemetry.linkQuality).toBe(1);
    expect(run.telemetry.linkStatus).toBe('strong');

    run.link.setRange(2600);
    run.armed = true;
    run.flight.state.position.x = 199.5;
    run.flight.state.position.z = 60;
    run.flight.state.position.y = 4;
    for (let i = 0; i < 8; i++) run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    const t = run.telemetry;
    expect(t.linkDistanceM).toBeGreaterThan(180);
    expect(t.linkQuality).toBeLessThan(0.3);
    expect(t.linkStatus).toBe('weak');
    expect(t.linkRssiDbm).toBeLessThan(-60);
    expect(t.linkLineOfSight).toBe(false);

    run.flight.state.position.x = 150;
    run.flight.state.position.z = 0;
    run.flight.state.position.y = 80;
    const mojito = getAircraftSpec('tbs-mojito');
    expect(mojito.linkRangeM).toBe(2400);
    run.swapAircraft(mojito);
    expect(run.link.range).toBe(240000);
    expect(run.telemetry.linkStatus).toBe('strong');
    expect(run.telemetry.linkQuality).toBeGreaterThan(0.9);
  });

  it('scales Run link range hundredfold and keeps the Granite Ridge summit in range', () => {
    const free = new Run({ kind: 'free', mapId: 'foundry-yard' });
    expect(free.link.range).toBe(26000);

    const chupito = getAircraftSpec('tbs-chupito');
    const run = new Run({ kind: 'free', mapId: 'granite-ridge', drone: chupito });
    expect(run.link.range).toBe(120000);
    const terrain = getMapDef('granite-ridge').terrain;
    expect(terrain).toBeTruthy();
    if (!terrain) return;
    const summitX = 250;
    const summitZ = -950;
    const summitY = terrain.groundAt(summitX, summitZ) + 30;
    run.link.update(0, summitX, summitY, summitZ, terrain, true);
    expect(run.link.state.status).not.toBe('lost');
    expect(run.link.state.quality).toBeGreaterThan(LINK_LOST_QUALITY);

    run.swapAircraft(getAircraftSpec('tbs-mojito'));
    expect(run.link.range).toBe(240000);
  });

  it('reports obstacle telemetry through Run and prefers obstacle FPV warnings', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.armed = true;
    const pos = run.flight.state.position;
    pos.x = -140;
    pos.z = 112;
    pos.y = 4;
    for (let i = 0; i < 8; i++) run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    const t = run.telemetry;
    expect(t.linkOccluderHits).toBeGreaterThan(0);
    expect(t.linkObstruction).toBeGreaterThan(0);
    expect(t.linkDistanceRatio).toBeCloseTo(t.linkDistanceM / run.link.range, 6);
    expect(t.linkDistanceRatio).toBeGreaterThan(0);
    expect(t.failsafe).toBe(false);
  });

  it('keeps pilot control enabled during link loss while failsafe is disabled', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.armed = true;
    const s = run.flight.state;
    s.position.x = 120;
    s.position.y = 80;
    s.position.z = 0;
    s.grounded = false;
    run.link.setRange(100);
    const pilot = { throttle: 1, roll: 1, pitch: 1, yaw: 0.5 };
    run.step(FIXED_DT, pilot, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.telemetry.failsafe).toBe(false);
    expect(run.telemetry.returningHome).toBe(false);
    expect(run.telemetry.linkStatus).toBe('lost');
    expect(run.armed).toBe(true);
    expect(run.telemetry.throttle).toBe(1);
    const startX = s.position.x;

    for (let i = 0; i < 6; i++) run.step(FIXED_DT, pilot, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.telemetry.failsafe).toBe(false);
    expect(run.telemetry.returningHome).toBe(false);
    expect(s.position.x).toBeGreaterThan(startX);
    expect(Number.isFinite(s.position.y)).toBe(true);

    run.link.setRange(26000);
    s.position.x = 0;
    s.position.y = 8;
    s.position.z = 0;
    run.step(FIXED_DT, pilot, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.telemetry.linkStatus).not.toBe('lost');
    expect(run.telemetry.failsafe).toBe(false);
    expect(run.telemetry.returningHome).toBe(false);
    expect(run.telemetry.throttle).toBe(1);
  });

  it('keeps a zero-distance full link after a safe reset to spawn', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.flight.state.position.x = 120;
    for (let i = 0; i < 8; i++) run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.telemetry.linkDistanceM).toBeGreaterThan(100);
    run.safeReset('manual');
    expect(run.telemetry.linkDistanceM).toBe(0);
    expect(run.telemetry.linkQuality).toBe(1);
    expect(run.telemetry.linkStatus).toBe('strong');
  });
});
