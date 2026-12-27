import { describe, expect, it } from 'vitest';
import { LinkModel } from '../src/sim/link';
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
});

describe('Run link telemetry', () => {
  it('integrates link quality, maps, telemetry and aircraft swaps', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard', drone: getDefaultAircraftSpec() });
    expect(run.link.range).toBe(260);
    expect(run.telemetry.linkQuality).toBe(1);
    expect(run.telemetry.linkStatus).toBe('strong');

    run.armed = true;
    run.flight.state.position.x = 199.5;
    run.flight.state.position.z = 60;
    run.flight.state.position.y = 4;
    for (let i = 0; i < 8; i++) run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    const t = run.telemetry;
    expect(t.linkDistanceM).toBeGreaterThan(180);
    expect(t.linkQuality).toBeLessThan(0.2);
    expect(t.linkStatus).toBe('critical');
    expect(t.linkRssiDbm).toBeLessThan(-60);
    expect(t.linkLineOfSight).toBe(false);

    run.flight.state.position.x = 150;
    run.flight.state.position.z = 0;
    run.flight.state.position.y = 80;
    const mojito = getAircraftSpec('tbs-mojito');
    expect(mojito.linkRangeM).toBe(2400);
    run.swapAircraft(mojito);
    expect(run.link.range).toBe(2400);
    expect(run.telemetry.linkStatus).toBe('strong');
    expect(run.telemetry.linkQuality).toBeGreaterThan(0.9);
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
