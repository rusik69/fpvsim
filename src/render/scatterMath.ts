import type { MapId } from '../data/schemas';
import type { MapRenderSpec } from '../content/maps';

export type TreeSpecies = 'pine' | 'deciduous' | 'scrub';

export interface TreeStyle {
  species: TreeSpecies;
  crownColor: string;
  scale: number;
}

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic visual-only scatter count, boosted at least 1.5x with per-map variation. */
export function scatterDensity(baseCount: number, mapId: MapId | string, boost = 1.5): number {
  if (!Number.isFinite(baseCount) || baseCount <= 0) return 0;
  const jitter = 1 + (hashString(String(mapId)) % 13) / 100;
  return Math.ceil(baseCount * boost * jitter);
}

export function treeStyleFor(
  mapId: MapId,
  groundStyle: MapRenderSpec['groundStyle']
): TreeStyle {
  if (
    mapId === 'granite-ridge' ||
    mapId === 'alpine-valley' ||
    mapId === 'alpine-fjord' ||
    groundStyle === 'alpine'
  ) {
    return { species: 'pine', crownColor: '#3f624b', scale: 1.06 };
  }
  if (groundStyle === 'desert' || groundStyle === 'canyon') {
    return { species: 'scrub', crownColor: '#8d885a', scale: 0.78 };
  }
  const palette = ['#6f9358', '#7a9951', '#668b55', '#7e9658'];
  const crownColor = palette[hashString(mapId) % palette.length];
  return { species: 'deciduous', crownColor, scale: 1 };
}
