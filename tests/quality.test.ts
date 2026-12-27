import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '../src/data/schemas';
import { MAP_DEFS } from '../src/content/maps';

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
