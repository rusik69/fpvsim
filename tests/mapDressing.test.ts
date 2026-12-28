import { describe, expect, it } from 'vitest';
import { MAP_DEFS } from '../src/content/maps';
import { buildMapDressing, type DressingPlan } from '../src/content/mapDressing';
import type { TerrainSampler } from '../src/sim/terrain';

describe('map dressing generator', () => {
  it('is deterministic, respects keepout and produces unique ids and counts', () => {
    const terrain = MAP_DEFS['foundry-yard'].terrain!;
    const plan: DressingPlan = {
      seed: 4101,
      keepout: { x: 75, z: 65 },
      kinds: { tree: 8, rock: 4, crate: 3, warehouse: 2 }
    };
    const a = buildMapDressing('foundry-yard', terrain, MAP_DEFS['foundry-yard'].colliders, plan);
    const b = buildMapDressing('foundry-yard', terrain, MAP_DEFS['foundry-yard'].colliders, plan);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(0);
    const ids = new Set<string>();
    for (const col of a) {
      expect(ids.has(col.id)).toBe(false);
      ids.add(col.id);
      expect(Number.isFinite(col.x)).toBe(true);
      expect(Number.isFinite(col.z)).toBe(true);
      expect(Number.isFinite(col.y)).toBe(true);
      expect(Number.isFinite(col.height)).toBe(true);
      const insideKeepout = Math.abs(col.x) <= plan.keepout.x && Math.abs(col.z) <= plan.keepout.z;
      expect(insideKeepout).toBe(false);
    }
    const byKind = (kind: string): number =>
      new Set(a.filter((c) => c.id.includes(`-dress-${kind}-`)).map((c) => c.id.split('-dress-')[1].split('-body')[0].split('-')[0])).size;
    expect(byKind('tree')).toBeLessThanOrEqual(8);
    expect(byKind('rock')).toBeLessThanOrEqual(4);
    expect(byKind('crate')).toBeLessThanOrEqual(3);
    expect(byKind('warehouse')).toBeLessThanOrEqual(2);
  });

  it('rejects water and steep slopes via the terrain sampler', () => {
    const waterTerrain: TerrainSampler = {
      heightAt: () => 12,
      waterAt: (x) => (x > 0 ? 0 : null),
      groundAt: () => 12,
      slopeRadAt: (_x, z) => (z > 0 ? 1.2 : 0),
      surfaceAt: () => 'grass'
    };
    const plan: DressingPlan = {
      seed: 77,
      keepout: { x: 0, z: 0 },
      kinds: { tree: 12 }
    };
    const cols = buildMapDressing('foundry-yard', waterTerrain, [], plan);
    expect(cols.length).toBeGreaterThan(0);
    expect(cols.length).toBeLessThanOrEqual(12);
    for (const col of cols) {
      expect(waterTerrain.waterAt(col.x, col.z)).toBeNull();
      expect(waterTerrain.slopeRadAt(col.x, col.z)).toBeLessThanOrEqual(0.55);
      expect(col.x).toBeLessThan(0);
      expect(col.z).toBeLessThanOrEqual(0);
      expect(col.y).toBeCloseTo(12, 6);
    }
    const highSlope: TerrainSampler = {
      ...waterTerrain,
      waterAt: () => null,
      slopeRadAt: () => 1
    };
    expect(buildMapDressing('foundry-yard', highSlope, [], plan)).toHaveLength(0);
  });
});
