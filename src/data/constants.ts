import type { MapId } from './schemas';

export const MAP_BOUNDS: Record<MapId, { x: number; z: number }> = {
  'foundry-yard': { x: 140, z: 110 },
  'harbor-terminal': { x: 130, z: 100 }
};

export const MAP_NAMES: Record<MapId, string> = {
  'foundry-yard': 'Foundry Yard',
  'harbor-terminal': 'Harbor Terminal'
};

export const LIMITS = {
  maxObjects: 256,
  maxRouteGates: 64
} as const;

export const GATE_OUTER = { width: 2.6, height: 2.2, depth: 0.3 } as const;
export const GATE_APERTURE = { width: 2.4, height: 2.0 } as const;
export const DRONE_RADIUS = 0.14;
export const DRONE_GROUND_Y = 0.14;
export const GATE_CENTER_OFFSET_Y = 1.1;
export const CORRIDOR_CLEAR_RADIUS = 1.5;
export const GATE_CORRIDOR_TRIM = 4;
export const BUILTIN_LAPS = 3 as const;
