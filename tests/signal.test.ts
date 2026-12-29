import { describe, expect, it } from 'vitest';
import {
  pulseAt,
  signalDegradation,
  signalVisualState
} from '../src/render/signalMath';
import { ntscTargetSize, shaderUniforms } from '../src/render/SignalPipeline';

describe('signal degradation math', () => {
  it('computes exact bounds and monotonic degradation components', () => {
    const clear = signalDegradation({ quality: 1, distanceRatio: 0, obstruction: 0, linkLost: false });
    expect(clear).toBeCloseTo(0.015, 6);
    const formula = 0.015 + 0.5 * 0.7 + 0.45 * 0.18 + 0.4 * 0.1;
    expect(
      signalDegradation({ quality: 0.5, distanceRatio: 0.4, obstruction: 0.45, linkLost: false })
    ).toBeCloseTo(formula, 6);
    const lost = signalDegradation({ quality: 1, distanceRatio: 0, obstruction: 0, linkLost: true });
    expect(lost).toBe(1);
    const moreDistance = signalDegradation({
      quality: 0.5,
      distanceRatio: 0.9,
      obstruction: 0.1,
      linkLost: false
    });
    const lessDistance = signalDegradation({
      quality: 0.5,
      distanceRatio: 0.2,
      obstruction: 0.1,
      linkLost: false
    });
    expect(moreDistance).toBeGreaterThan(lessDistance);
    const moreObstruction = signalDegradation({
      quality: 0.5,
      distanceRatio: 0.2,
      obstruction: 0.9,
      linkLost: false
    });
    expect(moreObstruction).toBeGreaterThan(lessDistance);
    for (const value of [clear, formula, lost, moreDistance, lessDistance]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('produces occasional bounded pulses at the 0.94 threshold', () => {
    let bursts = 0;
    let zeros = 0;
    for (let i = 0; i < 120; i++) {
      const p = pulseAt(i * 0.07, 1337);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
      if (p > 0) {
        expect(p).toBeGreaterThanOrEqual(0.94);
        bursts++;
      } else {
        zeros++;
      }
    }
    expect(bursts).toBeGreaterThan(0);
    expect(zeros).toBeGreaterThan(bursts);
    expect(pulseAt(1.25, 1337)).toBe(pulseAt(1.25, 1337));
    const seedA = Array.from({ length: 20 }, (_, i) => pulseAt(i * 0.2, 1337));
    const seedB = Array.from({ length: 20 }, (_, i) => pulseAt(i * 0.2, 1338));
    expect(seedA).not.toEqual(seedB);
  });

  it('maps frame state to monotonic shader uniforms and reaches full loss', () => {
    const clear = shaderUniforms({
      timeSec: 0.4,
      quality: 1,
      distanceRatio: 0,
      obstruction: 0,
      linkLost: false
    });
    const far = shaderUniforms({
      timeSec: 0.4,
      quality: 1,
      distanceRatio: 1,
      obstruction: 0,
      linkLost: false
    });
    const blocked = shaderUniforms({
      timeSec: 0.4,
      quality: 1,
      distanceRatio: 0,
      obstruction: 1,
      linkLost: false
    });
    const both = shaderUniforms({
      timeSec: 0.4,
      quality: 1,
      distanceRatio: 1,
      obstruction: 1,
      linkLost: false
    });
    expect(clear.uNoise).toBeGreaterThan(0);
    expect(far.uNoise).toBeGreaterThan(clear.uNoise);
    expect(blocked.uNoise).toBeGreaterThan(clear.uNoise);
    expect(both.uNoise).toBeGreaterThan(far.uNoise);
    expect(both.uNoise).toBeGreaterThan(blocked.uNoise);
    expect(far.uDegradation).toBeGreaterThan(clear.uDegradation);
    expect(blocked.uDegradation).toBeGreaterThan(clear.uDegradation);
    const clearPulseTimes = Array.from({ length: 120 }, (_, i) => i * 0.07).filter(
      (timeSec) => pulseAt(timeSec, 1337) > 0
    );
    expect(clearPulseTimes.length).toBeGreaterThan(0);
    for (const timeSec of clearPulseTimes) {
      const clearAtPulse = shaderUniforms({
        timeSec,
        quality: 1,
        distanceRatio: 0,
        obstruction: 0,
        linkLost: false
      });
      expect(clearAtPulse.uPulse).toBe(0);
      const weakAtPulse = shaderUniforms({
        timeSec,
        quality: 0.2,
        distanceRatio: 0,
        obstruction: 0,
        linkLost: false
      });
      expect(weakAtPulse.uPulse).toBeGreaterThan(0.94);
    }
    const lost = shaderUniforms({
      timeSec: 0.4,
      quality: 1,
      distanceRatio: 0,
      obstruction: 0,
      linkLost: true
    });
    expect(lost.uLost).toBe(1);
    expect(lost.uNoise).toBe(1);
    expect(lost.uDropout).toBe(1);
    expect(lost.uDegradation).toBe(1);
    for (const value of [...Object.values(clear), ...Object.values(lost)]) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('computes NTSC target sizes at half resolution with minimum clamps', () => {
    expect(ntscTargetSize(1280, 720, 1)).toEqual({ width: 640, height: 360 });
    expect(ntscTargetSize(1280, 720, 2)).toEqual({ width: 1280, height: 720 });
    expect(ntscTargetSize(100, 100, 1)).toEqual({ width: 320, height: 180 });
    expect(ntscTargetSize(1, 1, 0.5)).toEqual({ width: 320, height: 180 });
    expect(ntscTargetSize(1920, 1080, 1)).toEqual({ width: 960, height: 540 });
    const ntscUniforms = shaderUniforms(
      { timeSec: 1, quality: 0.5, distanceRatio: 0.4, obstruction: 0.3, linkLost: false },
      'ntsc'
    );
    expect(ntscUniforms.uNtsc).toBe(1);
    expect(ntscUniforms.uScanline).toBeGreaterThan(0);
    expect(ntscUniforms.uChroma).toBeGreaterThan(0);
    const digitalUniforms = shaderUniforms(
      { timeSec: 1, quality: 0.5, distanceRatio: 0.4, obstruction: 0.3, linkLost: false },
      'digital'
    );
    expect(digitalUniforms.uNtsc).toBe(0);
    expect(digitalUniforms.uScanline).toBe(0);
    expect(digitalUniforms.uChroma).toBe(0);
  });

  it('computes digital and NTSC visual state bounds and lost override', () => {
    const input = { quality: 0.6, distanceRatio: 0.4, obstruction: 0.3, linkLost: false };
    const degree = signalDegradation(input);
    const digital = signalVisualState({ ...input, mode: 'digital' });
    expect(digital.scanline).toBe(0);
    expect(digital.chroma).toBe(0);
    expect(digital.lowRes).toBe(false);
    expect(digital.lost).toBe(false);
    expect(digital.noise).toBeGreaterThan(0);
    expect(digital.noise).toBeLessThanOrEqual(1);
    expect(digital.dropout).toBeGreaterThan(0);
    expect(digital.dropout).toBeLessThanOrEqual(1);

    const ntsc = signalVisualState(input, 'ntsc');
    expect(ntsc.lowRes).toBe(true);
    expect(ntsc.scanline).toBeCloseTo(0.12 + 0.35 * degree, 6);
    expect(ntsc.chroma).toBeCloseTo(0.25 + 0.75 * degree, 6);
    expect(ntsc.noise).toBeCloseTo(0.04 + 0.65 * degree, 6);
    expect(ntsc.dropout).toBeCloseTo(0.1 + 0.9 * degree, 6);
    expect(ntsc.scanline).toBeLessThanOrEqual(0.47);
    expect(ntsc.chroma).toBeLessThanOrEqual(1);
    expect(ntsc.noise).toBeLessThanOrEqual(0.69);
    expect(ntsc.dropout).toBeLessThanOrEqual(1);

    const lostDigital = signalVisualState({ ...input, linkLost: true }, 'digital');
    expect(lostDigital).toMatchObject({
      noise: 1,
      scanline: 1,
      chroma: 1,
      dropout: 1,
      lost: true,
      lowRes: false
    });
    const lostNtsc = signalVisualState({ ...input, linkLost: true }, 'ntsc');
    expect(lostNtsc).toMatchObject({
      noise: 1,
      scanline: 1,
      chroma: 1,
      dropout: 1,
      lost: true,
      lowRes: true
    });
    for (const value of [
      ...Object.values(digital),
      ...Object.values(ntsc)
    ]) {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    }
  });
});
