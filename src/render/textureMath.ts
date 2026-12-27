// Pure deterministic procedural texture math. No DOM or Three.js imports.

export const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smooth = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

/** Deterministic lattice hash in [0, 1]. Accepts any integer cell and seed. */
export function hash2(ix: number, iz: number, seed = 0): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iz | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0xffffffff;
}

/** Smooth value noise in [0, 1]. */
export function valueNoise2(x: number, z: number, seed = 0): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smooth(x - x0);
  const tz = smooth(z - z0);
  const a = hash2(x0, z0, seed);
  const b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed);
  const d = hash2(x0 + 1, z0 + 1, seed);
  return mix(mix(a, b, tx), mix(c, d, tx), tz);
}

/** Multi-octave fractal Brownian motion in [0, 1]. */
export function fbm2(x: number, z: number, seed = 0, octaves = 4): number {
  const count = Math.max(1, octaves | 0);
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < count; o++) {
    sum += valueNoise2(fx, fz, seed + o * 101) * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fz *= 2.03;
  }
  return norm > 0 ? clamp01(sum / norm) : 0;
}

/** Multi-octave ridged noise in [0, 1] with sharper ridge crests than fbm2. */
export function ridgedFbm2(x: number, z: number, seed = 0, octaves = 4): number {
  const count = Math.max(1, octaves | 0);
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let fx = x;
  let fz = z;
  for (let o = 0; o < count; o++) {
    const n = valueNoise2(fx, fz, seed + o * 101);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    fx *= 2.03;
    fz *= 2.03;
  }
  return norm > 0 ? clamp01(sum / norm) : 0;
}

export function toByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
}

/**
 * Converts a scalar height field (row-major, [0..1]) into an RGBA tangent-space
 * normal map using a Sobel kernel. Flat ground encodes canonical +Z (blue > 127).
 */
export function heightFieldToNormal(
  heights: Float32Array | readonly number[],
  width: number,
  height: number,
  strength = 2
): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const at = (x: number, z: number): number => {
    const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
    const cz = z < 0 ? 0 : z >= height ? height - 1 : z;
    const v = heights[cz * width + cx];
    return Number.isFinite(v) ? v : 0;
  };
  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      const tl = at(x - 1, z - 1);
      const tc = at(x, z - 1);
      const tr = at(x + 1, z - 1);
      const ml = at(x - 1, z);
      const mr = at(x + 1, z);
      const bl = at(x - 1, z + 1);
      const bc = at(x, z + 1);
      const br = at(x + 1, z + 1);
      const dx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const dz = bl + 2 * bc + br - (tl + 2 * tc + tr);
      let nx = -dx * strength;
      let ny = -dz * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-12) {
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        nx = 0;
        ny = 0;
        nz = 1;
      }
      const i = (z * width + x) * 4;
      out[i] = toByte((nx * 0.5 + 0.5) * 255);
      out[i + 1] = toByte((ny * 0.5 + 0.5) * 255);
      out[i + 2] = toByte((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

export interface SurfaceSample {
  r: number;
  g: number;
  b: number;
  roughness: number;
  height: number;
}

export interface SurfacePixels {
  width: number;
  height: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  roughness: Uint8Array;
  heights: Float32Array;
}

/**
 * Deterministically synthesises surface maps from a per-pixel callback.
 * Callback coordinates are normalised (u, v in [0, 1]) plus integer pixel x/y.
 */
export function surfacePixels(
  width: number,
  height: number,
  sample: (u: number, v: number, x: number, y: number) => SurfaceSample,
  normalStrength = 2
): SurfacePixels {
  const w = Math.max(1, width | 0);
  const h = Math.max(1, height | 0);
  const albedo = new Uint8Array(w * h * 4);
  const roughness = new Uint8Array(w * h);
  const heights = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = h > 1 ? y / (h - 1) : 0;
    for (let x = 0; x < w; x++) {
      const u = w > 1 ? x / (w - 1) : 0;
      const s = sample(u, v, x, y);
      const i = (y * w + x) * 4;
      albedo[i] = toByte(s.r);
      albedo[i + 1] = toByte(s.g);
      albedo[i + 2] = toByte(s.b);
      albedo[i + 3] = 255;
      heights[y * w + x] = Number.isFinite(s.height) ? clamp01(s.height) : 0;
      roughness[y * w + x] = toByte(clamp01(s.roughness) * 255);
    }
  }
  const normal = heightFieldToNormal(heights, w, h, normalStrength);
  return { width: w, height: h, albedo, normal, roughness, heights };
}

/** Deterministic brighten/darken helper for RGB synthesis callbacks. */
export function shadeColor(
  r: number,
  g: number,
  b: number,
  factor: number
): [number, number, number] {
  return [toByte(r * factor), toByte(g * factor), toByte(b * factor)];
}
