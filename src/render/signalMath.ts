import { clamp01, hash2 } from './textureMath';

export type SignalMode = 'digital' | 'ntsc';

export interface SignalInput {
  quality: number;
  distanceRatio: number;
  obstruction: number;
  linkLost: boolean;
  mode?: SignalMode;
}

export interface SignalVisualState {
  noise: number;
  scanline: number;
  chroma: number;
  dropout: number;
  lost: boolean;
  lowRes: boolean;
}

export function signalDegradation(input: {
  quality: number;
  distanceRatio: number;
  obstruction: number;
  linkLost: boolean;
}): number {
  if (input.linkLost) return 1;
  return clamp01(
    0.015 +
      (1 - clamp01(input.quality)) * 0.7 +
      clamp01(input.obstruction) * 0.18 +
      clamp01(input.distanceRatio) * 0.1
  );
}

export function pulseAt(timeSec: number, seed = 1337): number {
  const seedInt = seed | 0;
  const rate = 2.5 + (((seedInt % 3) + 3) % 3);
  const cell = Math.floor(timeSec * rate) ^ seedInt;
  const h = hash2(cell, 17, seedInt);
  return h >= 0.94 ? h : 0;
}

export function signalVisualState(
  input: SignalInput,
  mode: SignalMode = input.mode ?? 'digital'
): SignalVisualState {
  const degree = signalDegradation(input);
  if (input.linkLost) {
    return {
      noise: 1,
      scanline: 1,
      chroma: 1,
      dropout: 1,
      lost: true,
      lowRes: mode === 'ntsc'
    };
  }
  if (mode === 'ntsc') {
    return {
      noise: clamp01(0.04 + 0.65 * degree),
      scanline: clamp01(0.12 + 0.35 * degree),
      chroma: clamp01(0.25 + 0.75 * degree),
      dropout: clamp01(0.1 + 0.9 * degree),
      lost: false,
      lowRes: true
    };
  }
  return {
    noise: clamp01(0.85 * degree),
    scanline: 0,
    chroma: 0,
    dropout: clamp01(0.7 * degree),
    lost: false,
    lowRes: false
  };
}
