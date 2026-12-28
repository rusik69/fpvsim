import type { MapId } from './schemas';

export const MAP_BOUNDS: Record<MapId, { x: number; z: number }> = {
  'foundry-yard': { x: 200, z: 160 },
  'harbor-terminal': { x: 190, z: 150 },
  'metro-plaza': { x: 180, z: 145 },
  'cedar-park': { x: 175, z: 140 },
  'freight-depot': { x: 185, z: 150 },
  'parking-deck': { x: 150, z: 125 },
  'ruin-works': { x: 185, z: 145 },
  'alpine-valley': { x: 750, z: 560 },
  'desert-mesa': { x: 750, z: 560 },
  'suburb-village': { x: 400, z: 300 },
  'tiny-house': { x: 9, z: 8 },
  'tiny-flat': { x: 7.5, z: 6.5 },
  'alpine-fjord': { x: 5000, z: 5000 },
  'canyon-coast': { x: 5000, z: 5000 },
  'riverlands': { x: 5000, z: 5000 },
  'granite-ridge': { x: 5000, z: 5000 }
};

export const PLANE_MAP_IDS = [
  'alpine-fjord',
  'canyon-coast',
  'riverlands',
  'granite-ridge'
] as const;

export const MAP_NAMES: Record<MapId, string> = {
  'foundry-yard': 'Foundry Yard',
  'harbor-terminal': 'Harbor Terminal',
  'metro-plaza': 'Metro Plaza',
  'cedar-park': 'Cedar Park',
  'freight-depot': 'Freight Depot',
  'parking-deck': 'Parking Deck',
  'ruin-works': 'Ruin Works',
  'alpine-valley': 'Alpine Valley',
  'desert-mesa': 'Red Mesa',
  'suburb-village': 'Maple Village',
  'tiny-house': 'Tiny House',
  'tiny-flat': 'Tiny Flat',
  'alpine-fjord': 'Alpine Fjord',
  'canyon-coast': 'Canyon Coast',
  'riverlands': 'Riverlands',
  'granite-ridge': 'Granite Ridge'
};

export const LIMITS = {
  maxObjects: 256,
  maxRouteGates: 64
} as const;

export const GATE_OUTER = { width: 2.6, height: 2.2, depth: 0.3 } as const;
export const GATE_APERTURE = { width: 2.4, height: 2.0 } as const;
export const DRONE_IDS = [
  'betafpv-meteor75-pro-2-o4',
  'caddx-curve-micro-p18',
  'caddx-curve-micro-16',
  'betafpv-air65-ii',
  'betafpv-air75-ii',
  'betafpv-meteor75-pro-p1',
  'happymodel-mobula7-o4-wide',
  'happymodel-mobula8-o4-wide',
  'happymodel-mobula6-2024-v3',
  'newbeedrone-hummingbird-racespec-v2',
  'betafpv-pavo-pico-ii',
  'betafpv-pavo20-pro-ii',
  'geprc-darkstar22',
  'geprc-cinelog25-v2',
  'geprc-cinelog30-v3',
  'geprc-cinelog35-v3',
  'iflight-protek35',
  'emax-tinyhawk-iii-plus',
  'betafpv-aquila20',
  'deepspace-seeker3',
  'geprc-vapor-d5',
  'iflight-nazgul-evoque-f5-v3',
  'geprc-mark5',
  'speedybee-mario-5',
  'diatone-roma-f5-v2',
  'emax-hawk-pro',
  'betafpv-x-knight-5',
  'iflight-nazgul5-v3',
  'iflight-nazgul-xl5-eco',
  'hglrc-sector-5-v3',
  'iflight-chimera7-pro-v2',
  'geprc-moz7-v2',
  'geprc-mark4-lr7',
  'geprc-crocodile75-v3',
  'hglrc-rekon7-pro',
  'iflight-nazgul-evoque-f7',
  'iflight-cinelr7',
  'axisflying-kolas7',
  'iflight-helion-10',
  'geprc-pulsar-lr10'
] as const;
export const WING_IDS = [
  'tbs-chupito',
  'tbs-mojito',
  'atomrc-penguin',
  'atomrc-dolphin-pro',
  'sonicmodell-ar-wing-pro'
] as const;
export const AIRCRAFT_IDS = [...DRONE_IDS, ...WING_IDS] as const;
export const DEFAULT_AIRCRAFT_ID = 'geprc-vapor-d5';
export const GATE_CENTER_OFFSET_Y = 1.1;
export const CORRIDOR_CLEAR_RADIUS = 1.5;
export const GATE_CORRIDOR_TRIM = 4;
export const BUILTIN_LAPS = 3 as const;
