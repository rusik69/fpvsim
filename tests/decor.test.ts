import { describe, expect, it } from 'vitest';
import {
  pylonCrossarms,
  ruinRubbleOffsets,
  siloDetailSpec
} from '../src/render/decorMath';

describe('decor detail math', () => {
  it('places three pylon crossarms with decreasing span', () => {
    const arms = pylonCrossarms(28);
    expect(arms).toHaveLength(3);
    expect(arms[0].y).toBeCloseTo(28 * 0.72, 6);
    expect(arms[1].y).toBeGreaterThan(arms[0].y);
    expect(arms[2].y).toBeGreaterThan(arms[1].y);
    expect(arms[0].span).toBeGreaterThan(arms[1].span);
    expect(arms[1].span).toBeGreaterThan(arms[2].span);
    for (const arm of arms) {
      expect(Number.isFinite(arm.y)).toBe(true);
      expect(Number.isFinite(arm.span)).toBe(true);
    }
  });

  it('derives silo cap dimensions from radius', () => {
    const spec = siloDetailSpec(2.4);
    expect(spec.capRadius).toBeCloseTo(2.4 * 0.82, 6);
    expect(spec.capHeight).toBeGreaterThan(0);
    expect(spec.finRadius).toBeCloseTo(2.4 * 0.5, 6);
    expect(spec.finHeight).toBeGreaterThan(0);
  });

  it('returns deterministic rubble offsets for ruin walls', () => {
    const a = ruinRubbleOffsets('ruin-a');
    const b = ruinRubbleOffsets('ruin-a');
    const c = ruinRubbleOffsets('ruin-b');
    expect(a).toHaveLength(3);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    for (const [x, z] of a) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(2.5);
    }
  });
});
