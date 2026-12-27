import * as THREE from 'three';
import {
  fbm2,
  hash2,
  mix,
  ridgedFbm2,
  surfacePixels,
  toByte,
  valueNoise2,
  type SurfaceSample
} from './textureMath';

export type SurfaceKind =
  | 'concrete'
  | 'brick'
  | 'plaster'
  | 'asphalt'
  | 'runway'
  | 'gravel'
  | 'corrugated'
  | 'painted-metal'
  | 'rust'
  | 'container'
  | 'ship-hull'
  | 'car-paint'
  | 'wood-planks'
  | 'siding'
  | 'shingle'
  | 'roof-tile'
  | 'carpet'
  | 'indoor-wall'
  | 'fabric'
  | 'grass'
  | 'farmland'
  | 'sand'
  | 'dirt'
  | 'rock'
  | 'cliff'
  | 'snow'
  | 'bark'
  | 'foliage'
  | 'water-normal';

export interface SurfaceTextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

export const SURFACE_KINDS: readonly SurfaceKind[] = [
  'concrete',
  'brick',
  'plaster',
  'asphalt',
  'runway',
  'gravel',
  'corrugated',
  'painted-metal',
  'rust',
  'container',
  'ship-hull',
  'car-paint',
  'wood-planks',
  'siding',
  'shingle',
  'roof-tile',
  'carpet',
  'indoor-wall',
  'fabric',
  'grass',
  'farmland',
  'sand',
  'dirt',
  'rock',
  'cliff',
  'snow',
  'bark',
  'foliage',
  'water-normal'
];

function gray(value: number): [number, number, number] {
  const b = toByte(value);
  return [b, b, b];
}

function surfaceSample(kind: SurfaceKind, u: number, v: number, x: number, y: number, size: number, seed: number): SurfaceSample {
  const px = x / size;
  const py = y / size;
  switch (kind) {
    case 'concrete': {
      const n = fbm2(u * 7, v * 7, seed, 4);
      const fine = hash2(x, y, seed + 17);
      const crack = ridgedFbm2(u * 5 + 1.3, v * 5 - 0.7, seed + 31, 3);
      const crackLine = crack > 0.82 ? (crack - 0.82) * 3.2 : 0;
      const pore = fine < 0.035 ? 1 : 0;
      const base = 144 + (n - 0.5) * 34 + (fine - 0.5) * 10 - crackLine * 28 - pore * 34;
      const [r, g, b] = gray(base);
      return {
        r,
        g,
        b,
        roughness: 0.72 + n * 0.18 + fine * 0.05,
        height: 0.55 + (n - 0.5) * 0.18 + (fine - 0.5) * 0.05 - crackLine * 0.25 - pore * 0.12
      };
    }
    case 'brick': {
      const rows = 10;
      const cols = 5;
      const row = Math.floor(v * rows);
      const offset = row % 2 === 0 ? 0 : 0.5;
      const col = Math.floor(u * cols + offset);
      const cu = ((u * cols + offset) % 1 + 1) % 1;
      const cv = ((v * rows) % 1 + 1) % 1;
      const mortarW = 0.055;
      const mortarH = 0.14;
      const isMortar = cu < mortarW || cv < mortarH;
      const variation = hash2(col, row, seed) - 0.5;
      const n = fbm2(px * 11, py * 11, seed + 5, 3);
      if (isMortar) {
        const m = 168 + n * 28;
        return {
          r: toByte(m),
          g: toByte(m * 0.98),
          b: toByte(m * 0.93),
          roughness: 0.9,
          height: 0.26 + n * 0.08
        };
      }
      const r = 138 + variation * 34 + (n - 0.5) * 22;
      const g = 72 + variation * 22 + (n - 0.5) * 16;
      const b = 56 + variation * 16 + (n - 0.5) * 12;
      return {
        r: toByte(r),
        g: toByte(g),
        b: toByte(b),
        roughness: 0.68 + n * 0.2,
        height: 0.55 + variation * 0.12 + (n - 0.5) * 0.1
      };
    }
    case 'plaster': {
      const n = fbm2(u * 5, v * 5, seed, 4);
      const blotch = fbm2(u * 2.2 + 4, v * 2.2 - 3, seed + 21, 2);
      const fine = hash2(x, y, seed + 9);
      const stain = blotch > 0.62 ? (blotch - 0.62) * 80 : 0;
      const base = 194 + (n - 0.5) * 22 + (fine - 0.5) * 6 - stain;
      return {
        r: toByte(base),
        g: toByte(base * 0.985),
        b: toByte(base * 0.94),
        roughness: 0.8 + n * 0.15,
        height: 0.5 + (n - 0.5) * 0.12 + (fine - 0.5) * 0.04
      };
    }
    case 'asphalt': {
      const n = fbm2(u * 8, v * 8, seed, 3);
      const speck = hash2(x, y, seed + 71);
      const crack = ridgedFbm2(u * 3.5 + 2.1, v * 3.5 + 0.4, seed + 13, 2);
      const crackLine = crack > 0.86 ? (crack - 0.86) * 5 : 0;
      const base = 68 + (n - 0.5) * 20 + (speck - 0.5) * 24 - crackLine * 20;
      return {
        r: toByte(base),
        g: toByte(base * 1.01),
        b: toByte(base * 1.04),
        roughness: 0.78 + n * 0.16,
        height: 0.5 + (n - 0.5) * 0.18 + (speck - 0.5) * 0.18 - crackLine * 0.2
      };
    }
    case 'runway': {
      const n = fbm2(u * 6 + 7, v * 6, seed, 3);
      const speck = hash2(x, y, seed + 41);
      const streak = fbm2(u * 3, v * 16, seed + 19, 2);
      const center = Math.abs(u - 0.5);
      const dash = v > 0.08 && v < 0.3;
      const line = center < 0.012 && dash ? 1 : 0;
      let base = 58 + (n - 0.5) * 16 + (speck - 0.5) * 15 - Math.max(0, streak - 0.55) * 26;
      if (line > 0) base = 206 + (speck - 0.5) * 14;
      return {
        r: toByte(base),
        g: toByte(base * 1.005),
        b: toByte(base * 1.02),
        roughness: line > 0 ? 0.55 : 0.74 + n * 0.14,
        height: line > 0 ? 0.62 : 0.48 + (n - 0.5) * 0.12 + (speck - 0.5) * 0.12
      };
    }
    case 'gravel': {
      const cell = valueCell(px * 18, py * 18, seed);
      const n = fbm2(u * 10, v * 10, seed + 3, 3);
      const speck = hash2(x, y, seed + 53);
      const tone = 102 + cell * 54 + (n - 0.5) * 16 + (speck - 0.5) * 18;
      return {
        r: toByte(tone * 1.01),
        g: toByte(tone),
        b: toByte(tone * 0.96),
        roughness: 0.84 + cell * 0.12,
        height: 0.35 + cell * 0.4 + (n - 0.5) * 0.12
      };
    }
    case 'corrugated': {
      const rib = Math.sin(px * Math.PI * 32);
      const n = fbm2(u * 5, v * 5, seed, 3);
      const seam = ((v * 4) % 1 + 1) % 1 < 0.035;
      const scratch = ridgedFbm2(u * 2 + 0.4, v * 26, seed + 23, 2);
      const scratchLine = scratch > 0.88 ? (scratch - 0.88) * 5 : 0;
      const tone = 132 + rib * 13 + (n - 0.5) * 9 - (seam ? 38 : 0) - scratchLine * 24;
      return {
        r: toByte(tone * 0.98),
        g: toByte(tone),
        b: toByte(tone * 1.04),
        roughness: 0.42 - rib * 0.04 + n * 0.1 + scratchLine * 0.2,
        height: 0.5 + rib * 0.26 + (n - 0.5) * 0.05 - (seam ? 0.06 : 0) - scratchLine * 0.08
      };
    }
    case 'painted-metal': {
      const n = fbm2(u * 4, v * 4, seed + 2, 3);
      const chipField = valueNoise2(u * 15, v * 15, seed + 19);
      const chip = chipField > 0.79 ? 1 : 0;
      const scratch = ridgedFbm2(u * 34, v * 3 + 0.2, seed + 7, 2);
      const scratchLine = scratch > 0.9 ? (scratch - 0.9) * 4 : 0;
      const paint = 154 + (n - 0.5) * 14 - scratchLine * 26;
      const tone = chip > 0 ? 96 + (n - 0.5) * 12 : paint;
      return {
        r: toByte(tone * 0.97),
        g: toByte(tone),
        b: toByte(tone * 1.03),
        roughness: chip > 0 ? 0.72 : 0.3 + n * 0.12 + scratchLine * 0.35,
        height: 0.54 + (n - 0.5) * 0.06 - chip * 0.12 - scratchLine * 0.1
      };
    }
    case 'rust': {
      const n = fbm2(u * 6, v * 6, seed, 4);
      const streak = fbm2(u * 22, v * 2.5, seed + 13, 3);
      const pit = ridgedFbm2(u * 18 + 2, v * 18, seed + 29, 2);
      const pitLine = pit > 0.74 ? (pit - 0.74) * 2 : 0;
      return {
        r: toByte(122 + n * 58 + streak * 18),
        g: toByte(62 + n * 34 + streak * 12),
        b: toByte(36 + n * 22 + streak * 8),
        roughness: 0.8 + n * 0.15,
        height: 0.46 + (n - 0.5) * 0.18 + pitLine * 0.16
      };
    }
    case 'container': {
      const rib = Math.sin(px * Math.PI * 2 * 14);
      const n = fbm2(u * 5, v * 5, seed + 4, 3);
      const seam = ((v * 4) % 1 + 1) % 1 < 0.035 || ((u * 2) % 1 + 1) % 1 < 0.02;
      const lower = v > 0.76 ? (v - 0.76) / 0.24 : 0;
      const rustPatch = valueNoise2(u * 18, v * 9, seed + 31) > 0.68 ? lower : 0;
      const scratch = ridgedFbm2(u * 24, v * 4, seed + 11, 2);
      const scratchLine = scratch > 0.89 ? (scratch - 0.89) * 4 : 0;
      const tone = 136 + rib * 10 + (n - 0.5) * 10 - (seam ? 30 : 0) - scratchLine * 20 - rustPatch * 48;
      const rustMix = rustPatch;
      return {
        r: toByte(tone * (1 - rustMix * 0.1) + rustMix * 18),
        g: toByte(tone * (1 - rustMix * 0.22) - rustMix * 6),
        b: toByte(tone * (1 - rustMix * 0.36) - rustMix * 15),
        roughness: 0.46 + n * 0.14 + rustPatch * 0.3 + scratchLine * 0.2,
        height: 0.5 + rib * 0.22 + (n - 0.5) * 0.05 - (seam ? 0.07 : 0) - scratchLine * 0.06
      };
    }
    case 'ship-hull': {
      const plateU = ((u * 5) % 1 + 1) % 1;
      const plateV = ((v * 6) % 1 + 1) % 1;
      const seam = plateU < 0.025 || plateV < 0.03;
      const rivet = plateU > 0.04 && plateU < 0.055 && Math.abs(plateV - 0.5) < 0.06;
      const n = fbm2(u * 6, v * 6, seed + 8, 4);
      const streak = fbm2(u * 26, v * 2, seed + 17, 2);
      const rustStreak = Math.max(0, streak - 0.58) * 0.7;
      const tone = 82 + (n - 0.5) * 18 + ((plateU * 5 | 0) % 2) * 4 - (seam ? 28 : 0) + (rivet ? 20 : 0) - rustStreak * 20;
      return {
        r: toByte(tone + rustStreak * 28),
        g: toByte(tone + rustStreak * 8),
        b: toByte(tone * 1.04 - rustStreak * 6),
        roughness: 0.5 + n * 0.16 + rustStreak * 0.28,
        height: 0.5 + (n - 0.5) * 0.1 - (seam ? 0.1 : 0) + (rivet ? 0.12 : 0)
      };
    }
    case 'car-paint': {
      const n = fbm2(u * 3, v * 3, seed + 6, 2);
      const flake = hash2(x * 3 + 1, y * 3 - 5, seed + 43);
      const tone = 172 + (n - 0.5) * 8 + (flake - 0.5) * 7;
      return {
        r: toByte(tone * 0.985),
        g: toByte(tone),
        b: toByte(tone * 1.02),
        roughness: 0.2 + n * 0.1 + flake * 0.05,
        height: 0.5 + (n - 0.5) * 0.04 + (flake - 0.5) * 0.03
      };
    }
    case 'wood-planks': {
      const plankCount = 8;
      const row = Math.floor(v * plankCount);
      const pv = ((v * plankCount) % 1 + 1) % 1;
      const seam = pv < 0.045 || pv > 0.96;
      const grain = fbm2(u * 2.5 + row * 3.1, v * 48, seed + row * 7, 3);
      const variation = hash2(row, 3, seed) - 0.5;
      const tone = 128 + variation * 22 + (grain - 0.5) * 36 - (seam ? 62 : 0);
      return {
        r: toByte(tone * 1.12),
        g: toByte(tone * 0.84),
        b: toByte(tone * 0.58),
        roughness: 0.62 + grain * 0.16,
        height: 0.54 + variation * 0.06 + (grain - 0.5) * 0.08 - (seam ? 0.14 : 0)
      };
    }
    case 'siding': {
      const rows = 10;
      const row = Math.floor(v * rows);
      const pv = ((v * rows) % 1 + 1) % 1;
      const n = fbm2(u * 4, v * 20, seed + 3, 3);
      const variation = hash2(row, 5, seed + 11) - 0.5;
      const lapShadow = pv > 0.93 ? (pv - 0.93) / 0.07 : 0;
      const tone = 156 + variation * 8 + (n - 0.5) * 10 - pv * 9 - lapShadow * 44;
      return {
        r: toByte(tone * 0.98),
        g: toByte(tone),
        b: toByte(tone * 1.03),
        roughness: 0.56 + n * 0.13,
        height: 0.66 - pv * 0.18 + (n - 0.5) * 0.04
      };
    }
    case 'shingle': {
      const rows = 12;
      const cols = 6;
      const row = Math.floor(v * rows);
      const offset = row % 2 === 0 ? 0 : 0.5;
      const col = Math.floor(u * cols + offset);
      const pv = ((v * rows) % 1 + 1) % 1;
      const pu = ((u * cols + offset) % 1 + 1) % 1;
      const seam = pu < 0.055 || pv < 0.13;
      const variation = hash2(col, row, seed + 13) - 0.5;
      const grain = hash2(x, y, seed + 61);
      const n = fbm2(u * 9, v * 9, seed + 5, 3);
      const tone = 88 + variation * 22 + (n - 0.5) * 14 + (grain - 0.5) * 16 - (seam ? 38 : 0);
      return {
        r: toByte(tone),
        g: toByte(tone * 1.01),
        b: toByte(tone * 1.04),
        roughness: 0.82 + n * 0.14,
        height: 0.55 + variation * 0.09 + (grain - 0.5) * 0.1 - (seam ? 0.1 : 0)
      };
    }
    case 'roof-tile': {
      const rows = 10;
      const cols = 8;
      const row = Math.floor(v * rows);
      const col = Math.floor(u * cols);
      const pv = ((v * rows) % 1 + 1) % 1;
      const pu = ((u * cols) % 1 + 1) % 1;
      const arc = Math.sin(pu * Math.PI);
      const seam = pv < 0.1 || pu < 0.05;
      const variation = hash2(col, row, seed + 17) - 0.5;
      const n = fbm2(u * 8, v * 8, seed + 2, 3);
      const tone = 114 + arc * 22 + variation * 16 + (n - 0.5) * 12 - (seam ? 36 : 0);
      return {
        r: toByte(tone * 1.16),
        g: toByte(tone * 0.74),
        b: toByte(tone * 0.54),
        roughness: 0.7 + n * 0.16,
        height: 0.42 + arc * 0.26 + variation * 0.07 - (seam ? 0.12 : 0)
      };
    }
    case 'carpet': {
      const n = fbm2(u * 18, v * 18, seed, 3);
      const fiber = hash2(x, y, seed + 37);
      const tone = 118 + (n - 0.5) * 18 + (fiber - 0.5) * 24;
      return {
        r: toByte(tone),
        g: toByte(tone * 0.98),
        b: toByte(tone * 0.94),
        roughness: 0.9 + n * 0.08,
        height: 0.5 + (fiber - 0.5) * 0.26 + (n - 0.5) * 0.1
      };
    }
    case 'indoor-wall': {
      const n = fbm2(u * 4, v * 4, seed + 9, 3);
      const stipple = hash2(x, y, seed + 27);
      const tone = 198 + (n - 0.5) * 10 + (stipple - 0.5) * 5;
      return {
        r: toByte(tone),
        g: toByte(tone * 0.99),
        b: toByte(tone * 0.95),
        roughness: 0.84 + n * 0.08,
        height: 0.5 + (n - 0.5) * 0.05 + (stipple - 0.5) * 0.03
      };
    }
    case 'fabric': {
      const weave = Math.sin(u * Math.PI * 48) * Math.sin(v * Math.PI * 48);
      const n = fbm2(u * 12, v * 12, seed + 4, 2);
      const tone = 126 + weave * 12 + (n - 0.5) * 12;
      return {
        r: toByte(tone),
        g: toByte(tone * 0.99),
        b: toByte(tone * 0.97),
        roughness: 0.86 + n * 0.08,
        height: 0.5 + weave * 0.12 + (n - 0.5) * 0.06
      };
    }
    case 'grass': {
      const n = fbm2(u * 9, v * 9, seed + 2, 4);
      const blade = hash2(x, y, seed + 31);
      const patch = fbm2(u * 2.5 + 3, v * 2.5, seed + 11, 2);
      const tone = 78 + (n - 0.5) * 34 + (patch - 0.5) * 18 + (blade - 0.5) * 16;
      return {
        r: toByte(tone * 0.72),
        g: toByte(tone * 1.18),
        b: toByte(tone * 0.55),
        roughness: 0.8 + n * 0.1,
        height: 0.5 + (n - 0.5) * 0.08 + (blade - 0.5) * 0.02
      };
    }
    case 'farmland': {
      const furrow = Math.sin(v * Math.PI * 48 + fbm2(u * 3, v * 3, seed, 2) * 2);
      const n = fbm2(u * 7, v * 7, seed + 4, 3);
      const speck = hash2(x, y, seed + 17);
      const tone = 108 + furrow * 12 + (n - 0.5) * 26 + (speck - 0.5) * 14;
      return {
        r: toByte(tone * 1.02),
        g: toByte(tone * 0.92),
        b: toByte(tone * 0.66),
        roughness: 0.85 + n * 0.08,
        height: 0.46 + furrow * 0.14 + (n - 0.5) * 0.1
      };
    }
    case 'sand': {
      const ripple = Math.sin(u * Math.PI * 36 + fbm2(u * 2, v * 4, seed, 2) * 4);
      const n = fbm2(u * 8, v * 8, seed + 6, 3);
      const grain = hash2(x, y, seed + 43);
      const tone = 188 + ripple * 9 + (n - 0.5) * 18 + (grain - 0.5) * 10;
      return {
        r: toByte(tone * 1.02),
        g: toByte(tone * 0.88),
        b: toByte(tone * 0.64),
        roughness: 0.78 + n * 0.12,
        height: 0.5 + ripple * 0.1 + (n - 0.5) * 0.08 + (grain - 0.5) * 0.04
      };
    }
    case 'dirt': {
      const n = fbm2(u * 7, v * 7, seed + 3, 4);
      const pebble = valueNoise2(u * 19, v * 19, seed + 23) > 0.76 ? 1 : 0;
      const grain = hash2(x, y, seed + 53);
      const tone = 112 + (n - 0.5) * 34 + (grain - 0.5) * 18 - pebble * 24;
      return {
        r: toByte(tone * 1.06),
        g: toByte(tone * 0.84),
        b: toByte(tone * 0.62),
        roughness: 0.86 + n * 0.1,
        height: 0.48 + (n - 0.5) * 0.22 + (grain - 0.5) * 0.08 + pebble * 0.12
      };
    }
    case 'rock': {
      const n = fbm2(u * 6, v * 6, seed + 5, 4);
      const cracks = ridgedFbm2(u * 9, v * 9, seed + 29, 3);
      const crack = cracks > 0.72 ? (cracks - 0.72) * 1.4 : 0;
      const grain = hash2(x, y, seed + 61);
      const tone = 112 + (n - 0.5) * 44 - crack * 34 + (grain - 0.5) * 12;
      return {
        r: toByte(tone * 1.02),
        g: toByte(tone * 1.0),
        b: toByte(tone * 0.96),
        roughness: 0.86 + n * 0.12,
        height: 0.42 + (n - 0.5) * 0.44 + (grain - 0.5) * 0.08 - crack * 0.22
      };
    }
    case 'cliff': {
      const strata = Math.sin(v * Math.PI * 2 * 15 + fbm2(u * 3, v * 3, seed, 3) * 7);
      const n = fbm2(u * 8, v * 8, seed + 7, 4);
      const cracks = ridgedFbm2(u * 10, v * 10, seed + 37, 3);
      const crack = cracks > 0.68 ? (cracks - 0.68) * 1.5 : 0;
      const tone = 116 + strata * 16 + (n - 0.5) * 40 - crack * 32;
      return {
        r: toByte(tone * 1.04),
        g: toByte(tone * 0.98),
        b: toByte(tone * 0.92),
        roughness: 0.9 + n * 0.1,
        height: 0.38 + strata * 0.14 + (n - 0.5) * 0.42 - crack * 0.24
      };
    }
    case 'snow': {
      const n = fbm2(u * 6, v * 6, seed + 1, 3);
      const drift = fbm2(u * 2.5, v * 2.5, seed + 13, 2);
      const sparkle = hash2(x, y, seed + 71);
      const tone = 232 + (n - 0.5) * 14 + (drift - 0.5) * 8 + (sparkle - 0.5) * 4;
      return {
        r: toByte(tone * 0.97),
        g: toByte(tone * 0.99),
        b: toByte(tone * 1.02),
        roughness: 0.58 + n * 0.12,
        height: 0.5 + (drift - 0.5) * 0.12 + (n - 0.5) * 0.06
      };
    }
    case 'bark': {
      const furrow = ridgedFbm2(u * 22, v * 2.5, seed + 9, 3);
      const n = fbm2(u * 6, v * 6, seed + 3, 3);
      const crack = furrow < 0.34 ? (0.34 - furrow) * 2.2 : 0;
      const tone = 104 + furrow * 36 + (n - 0.5) * 18 - crack * 36;
      return {
        r: toByte(tone * 1.08),
        g: toByte(tone * 0.86),
        b: toByte(tone * 0.62),
        roughness: 0.88 + n * 0.09,
        height: 0.4 + furrow * 0.34 + (n - 0.5) * 0.1 - crack * 0.2
      };
    }
    case 'foliage': {
      const clump = valueNoise2(u * 14, v * 14, seed + 5);
      const n = fbm2(u * 16, v * 16, seed + 21, 3);
      const speck = hash2(x, y, seed + 47);
      const tone = 62 + clump * 46 + (n - 0.5) * 28 + (speck - 0.5) * 16;
      return {
        r: toByte(tone * 0.62),
        g: toByte(tone * 1.14),
        b: toByte(tone * 0.48),
        roughness: 0.82 + n * 0.1,
        height: 0.38 + clump * 0.32 + (n - 0.5) * 0.18
      };
    }
    case 'water-normal': {
      const w1 = Math.sin(u * Math.PI * 2 * 7 + v * Math.PI * 2 * 3);
      const w2 = Math.sin(v * Math.PI * 2 * 9 - u * Math.PI * 2 * 4 + 1.7);
      const n = fbm2(u * 5, v * 5, seed + 11, 3);
      const height = 0.5 + w1 * 0.16 + w2 * 0.12 + (n - 0.5) * 0.14;
      return {
        r: toByte(96 + n * 18),
        g: toByte(126 + n * 20),
        b: toByte(148 + n * 22),
        roughness: 0.1 + n * 0.08,
        height
      };
    }
  }
}

function valueCell(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const jitter = 0.35;
  const h = hash2(ix, iy, seed);
  const hx = h * jitter;
  const hy = hash2(ix, iy, seed + 9) * jitter;
  const d = Math.hypot(fx - 0.5 - hx * 0.4, fy - 0.5 - hy * 0.4);
  return Math.max(0, 1 - d * 1.7);
}

function makeTexture(
  data: Uint8Array,
  width: number,
  height: number,
  colorSpace: THREE.ColorSpace,
  name: string
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = colorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

function expandRoughness(values: Uint8Array): Uint8Array {
  const out = new Uint8Array(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

export function buildSurfaceTextureSet(
  kind: SurfaceKind,
  size = 256,
  seed = 1
): SurfaceTextureSet {
  const dim = Math.max(16, Math.min(512, Math.round(size)));
  const pixels = surfacePixels(
    dim,
    dim,
    (u, v, x, y) => surfaceSample(kind, u, v, x, y, dim, seed),
    2.6
  );
  return {
    map: makeTexture(pixels.albedo, dim, dim, THREE.SRGBColorSpace, `surface-${kind}-albedo`),
    normalMap: makeTexture(pixels.normal, dim, dim, THREE.NoColorSpace, `surface-${kind}-normal`),
    roughnessMap: makeTexture(
      expandRoughness(pixels.roughness),
      dim,
      dim,
      THREE.NoColorSpace,
      `surface-${kind}-roughness`
    )
  };
}

export { mix };
