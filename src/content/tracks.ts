import type { GateObject, MapId, TrackDef } from '../data/schemas';
import { BUILTIN_LAPS } from '../data/constants';
import { MAP_DEFS } from './maps';

export function bearingDegrees(fromX: number, fromZ: number, toX: number, toZ: number): number {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  return ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
}

interface GateSpec {
  x: number;
  z: number;
  y: number;
  yaw?: number;
}

function makeBuiltIn(
  id: string,
  name: string,
  mapId: MapId,
  gates: GateSpec[]
): TrackDef {
  const spawn = MAP_DEFS[mapId].spawn;
  let prev = { x: spawn.x, z: spawn.z };
  const objects: GateObject[] = gates.map((spec, i) => {
    const yaw = spec.yaw ?? bearingDegrees(prev.x, prev.z, spec.x, spec.z);
    const gate: GateObject = {
      id: `g${i + 1}`,
      type: 'gate',
      x: spec.x,
      y: spec.y,
      z: spec.z,
      yaw: Math.round(yaw * 100) / 100
    };
    prev = { x: spec.x, z: spec.z };
    return gate;
  });
  return {
    schema: 1,
    id,
    name,
    mapId,
    start: { ...spawn },
    objects,
    route: objects.map((g) => g.id),
    laps: BUILTIN_LAPS,
    updatedAt: '2025-01-01T00:00:00.000Z'
  };
}

export const BUILTIN_TRACKS: TrackDef[] = [
  makeBuiltIn('apron-sprint', 'Apron Sprint', 'foundry-yard', [
    { x: 0, z: -24, y: 2.4 },
    { x: 32, z: -24, y: 3.0 },
    { x: 34, z: 24, y: 4.0 },
    { x: 10, z: 38, y: 3.4 },
    { x: -26, z: 20, y: 2.8 }
  ]),
  makeBuiltIn('container-run', 'Container Run', 'foundry-yard', [
    { x: 0, z: -28, y: 2.6 },
    { x: 38, z: -38, y: 3.5 },
    { x: 46, z: 2, y: 4.5 },
    { x: 36, z: 42, y: 5.2 },
    { x: -2, z: 44, y: 4.2 },
    { x: -40, z: 26, y: 3.8 },
    { x: -4, z: -8, y: 3.2 }
  ]),
  makeBuiltIn('foundry-loop', 'Foundry Loop', 'foundry-yard', [
    { x: -8, z: -26, y: 2.8, yaw: 330 },
    { x: -42, z: -36, y: 3.4 },
    { x: -46, z: 0, y: 4.6 },
    { x: -34, z: 40, y: 5.4 },
    { x: 6, z: 30, y: 4.0 },
    { x: 14, z: 42, y: 3.2 },
    { x: 44, z: 30, y: 3.8 },
    { x: 42, z: -20, y: 4.4 },
    { x: 16, z: -8, y: 3.0 }
  ]),
  makeBuiltIn('quay-dash', 'Quay Dash', 'harbor-terminal', [
    { x: 0, z: -24, y: 2.5 },
    { x: 32, z: -24, y: 3.2 },
    { x: 38, z: 12, y: 4.2 },
    { x: 0, z: 36, y: 3.6 },
    { x: -18, z: -2, y: 3.0 }
  ]),
  makeBuiltIn('stack-slalom', 'Stack Slalom', 'harbor-terminal', [
    { x: 6, z: -26, y: 2.8, yaw: 15 },
    { x: 40, z: -34, y: 3.6 },
    { x: 44, z: 0, y: 4.4 },
    { x: 30, z: 38, y: 5.0 },
    { x: -8, z: 44, y: 4.0 },
    { x: -42, z: 22, y: 3.4 },
    { x: -6, z: -8, y: 2.9 }
  ]),
  makeBuiltIn('harbor-long-haul', 'Harbor Long Haul', 'harbor-terminal', [
    { x: -8, z: -26, y: 2.9, yaw: 330 },
    { x: -42, z: -34, y: 3.5 },
    { x: -44, z: 0, y: 4.8 },
    { x: -32, z: 38, y: 5.6 },
    { x: 4, z: 30, y: 4.1 },
    { x: 14, z: 42, y: 3.3 },
    { x: 42, z: 28, y: 3.9 },
    { x: 40, z: -18, y: 4.6 },
    { x: 14, z: -6, y: 3.1 }
  ])
];

export function getBuiltinTrack(id: string): TrackDef | undefined {
  return BUILTIN_TRACKS.find((t) => t.id === id);
}

export function isBuiltinTrack(id: string): boolean {
  return BUILTIN_TRACKS.some((t) => t.id === id);
}

export const BUILTIN_TRACK_IDS = BUILTIN_TRACKS.map((t) => t.id);
