import { describe, expect, it } from 'vitest';
import { scatterDensity, treeStyleFor } from '../src/render/scatterMath';

describe('scatter density and tree styles', () => {
  it('boosts visual scatter deterministically by at least 1.5x', () => {
    for (const id of ['foundry-yard', 'harbor-terminal', 'granite-ridge'] as const) {
      const a = scatterDensity(20, id);
      const b = scatterDensity(20, id);
      expect(a).toBe(b);
      expect(Number.isInteger(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(30);
    }
    expect(scatterDensity(0, 'foundry-yard')).toBe(0);
    expect(scatterDensity(-5, 'foundry-yard')).toBe(0);
  });

  it('selects species and crown colors by map and ground style', () => {
    const granite = treeStyleFor('granite-ridge', 'alpine');
    expect(granite.species).toBe('pine');
    expect(granite.crownColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(treeStyleFor('alpine-fjord', 'alpine').species).toBe('pine');
    expect(treeStyleFor('alpine-valley', 'farm').species).toBe('pine');
    expect(treeStyleFor('desert-mesa', 'desert').species).toBe('scrub');
    expect(treeStyleFor('canyon-coast', 'canyon').species).toBe('scrub');
    const park = treeStyleFor('cedar-park', 'park');
    expect(park.species).toBe('deciduous');
    expect(park.crownColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(treeStyleFor('suburb-village', 'suburb').species).toBe('deciduous');
    expect(park.scale).toBeGreaterThan(treeStyleFor('desert-mesa', 'desert').scale);
  });
});
