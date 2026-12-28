import type { MapTag } from '../content/structureKit';

export function tileMetersForTag(tag: MapTag): number {
  switch (tag) {
    case 'container':
      return 2.5;
    case 'city-building':
      return 4;
    case 'roof':
    case 'roof-pitched':
      return 3;
    case 'rock':
    case 'pyramid':
    case 'arch':
      return 6;
    case 'warehouse':
    case 'ruin-wall':
    case 'house-wall':
    case 'village-house':
    case 'barn':
    case 'adobe-house':
    case 'church':
    case 'lighthouse':
    case 'windmill':
      return 3;
    default:
      return 2;
  }
}

export function boxFaceUv(
  face: number,
  width: number,
  height: number,
  depth: number,
  tileMeters: number,
  u: number,
  v: number
): [number, number] {
  const tile = tileMeters > 0 ? tileMeters : 2;
  let fu: number;
  let fv: number;
  if (face < 2) {
    fu = depth;
    fv = height;
  } else if (face < 4) {
    fu = width;
    fv = depth;
  } else {
    fu = width;
    fv = height;
  }
  return [(u * fu) / tile, (v * fv) / tile];
}

/**
 * Rescales a BoxGeometry UV array (6 faces x 4 vertices x 2 floats) so one UV
 * unit equals `tileMeters` on each face rather than stretching 0..1.
 */
export function scaleBoxUv(
  uv: ArrayLike<number>,
  width: number,
  height: number,
  depth: number,
  tileMeters: number
): Float32Array {
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    const face = Math.floor(i / 8);
    const [su, sv] = boxFaceUv(
      face,
      width,
      height,
      depth,
      tileMeters,
      uv[i],
      uv[i + 1]
    );
    out[i] = su;
    out[i + 1] = sv;
  }
  return out;
}
