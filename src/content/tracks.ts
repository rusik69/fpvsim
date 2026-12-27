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
}

function gateBisectorYaw(
  prev: { x: number; z: number },
  current: { x: number; z: number },
  next: { x: number; z: number }
): number {
  const inLen = Math.hypot(current.x - prev.x, current.z - prev.z) || 1;
  const outLen = Math.hypot(next.x - current.x, next.z - current.z) || 1;
  const inX = (current.x - prev.x) / inLen;
  const inZ = (current.z - prev.z) / inLen;
  const outX = (next.x - current.x) / outLen;
  const outZ = (next.z - current.z) / outLen;
  let fx = inX + outX;
  let fz = inZ + outZ;
  const len = Math.hypot(fx, fz);
  if (len < 1e-4) {
    fx = inX;
    fz = inZ;
  } else {
    fx /= len;
    fz /= len;
  }
  return ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
}

function makeBuiltIn(
  id: string,
  name: string,
  mapId: MapId,
  gates: GateSpec[],
  gateScale = 1
): TrackDef {
  const mapDef = MAP_DEFS[mapId];
  const terrain = mapDef.terrain ?? null;
  const spawn = mapDef.spawn;
  const objects: GateObject[] = gates.map((spec, i) => {
    const prev = i === 0 ? spawn : gates[i - 1];
    const next = i === gates.length - 1 ? gates[0] : gates[i + 1];
    const yaw = gateBisectorYaw(prev, spec, next);
    const gate: GateObject = {
      id: `g${i + 1}`,
      type: 'gate',
      x: spec.x,
      y: spec.y + (terrain ? terrain.heightAt(spec.x, spec.z) : 0),
      z: spec.z,
      yaw: Math.round(yaw * 100) / 100,
      scale: gateScale
    };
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
    { x: -20, z: 36, y: 3.8 },
    { x: -4, z: -8, y: 3.2 }
  ]),
  makeBuiltIn('foundry-loop', 'Foundry Loop', 'foundry-yard', [
    { x: -8, z: -26, y: 2.8 },
    { x: -42, z: -36, y: 3.4 },
    { x: -46, z: 0, y: 4.6 },
    { x: -34, z: 40, y: 5.4 },
    { x: 6, z: 30, y: 4.0 },
    { x: 14, z: 42, y: 3.2 },
    { x: 44, z: 30, y: 3.8 },
    { x: 40, z: -10, y: 4.4 },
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
    { x: 6, z: -26, y: 2.8 },
    { x: 40, z: -34, y: 3.6 },
    { x: 44, z: 0, y: 4.4 },
    { x: 30, z: 38, y: 5.0 },
    { x: -8, z: 44, y: 4.0 },
    { x: -24, z: 36, y: 3.4 },
    { x: -6, z: -8, y: 2.9 }
  ]),
  makeBuiltIn('harbor-long-haul', 'Harbor Long Haul', 'harbor-terminal', [
    { x: -8, z: -26, y: 2.9 },
    { x: -42, z: -34, y: 3.5 },
    { x: -44, z: 0, y: 4.8 },
    { x: -32, z: 38, y: 5.6 },
    { x: 4, z: 30, y: 4.1 },
    { x: 14, z: 42, y: 3.3 },
    { x: 42, z: 28, y: 3.9 },
    { x: 38, z: -8, y: 4.6 },
    { x: 14, z: -6, y: 3.1 }
  ]),
  makeBuiltIn('plaza-circuit', 'Plaza Circuit', 'metro-plaza', [
    { x: 0, z: -24, y: 3.2 },
    { x: 38, z: -30, y: 3.8 },
    { x: 46, z: 2, y: 4.4 },
    { x: 32, z: 34, y: 3.6 },
    { x: -20, z: 12, y: 3.1 }
  ]),
  makeBuiltIn('park-loop', 'Cedar Park Loop', 'cedar-park', [
    { x: 0, z: -24, y: 2.8 },
    { x: 36, z: -26, y: 3.4 },
    { x: 42, z: 10, y: 4.0 },
    { x: 14, z: 36, y: 3.4 },
    { x: -20, z: 18, y: 2.9 }
  ]),
  makeBuiltIn('freight-run', 'Freight Run', 'freight-depot', [
    { x: 0, z: -25, y: 3.0 },
    { x: 0, z: -82, y: 3.6 },
    { x: 55, z: -76, y: 4.0 },
    { x: 54, z: 10, y: 4.4 },
    { x: 12, z: 18, y: 3.4 }
  ]),
  makeBuiltIn('deck-dash', 'Deck Dash', 'parking-deck', [
    { x: 0, z: -24, y: 3.0 },
    { x: 0, z: -48, y: 3.6 },
    { x: 55, z: -48, y: 4.2 },
    { x: 50, z: 10, y: 4.0 },
    { x: 12, z: 18, y: 3.4 }
  ]),
  makeBuiltIn('ruin-run', 'Ruin Run', 'ruin-works', [
    { x: 0, z: -24, y: 2.9 },
    { x: 34, z: -30, y: 3.5 },
    { x: 44, z: -4, y: 4.1 },
    { x: 28, z: 36, y: 3.8 },
    { x: -16, z: 16, y: 3.2 }
  ]),
  makeBuiltIn(
    'valley-run',
    'Valley Run',
    'alpine-valley',
    [
      { x: 0, z: -120, y: 35 },
      { x: 220, z: -120, y: 45 },
      { x: 300, z: 60, y: 40 },
      { x: 120, z: 220, y: 50 },
      { x: -200, z: 140, y: 35 }
    ],
    6
  ),
  makeBuiltIn(
    'mesa-run',
    'Mesa Run',
    'desert-mesa',
    [
      { x: 0, z: -110, y: 35 },
      { x: 0, z: -240, y: 35 },
      { x: 140, z: -300, y: 40 },
      { x: 300, z: -120, y: 42 },
      { x: 0, z: 40, y: 40 }
    ],
    6
  ),
  makeBuiltIn(
    'village-loop',
    'Village Loop',
    'suburb-village',
    [
      { x: 0, z: -150, y: 28 },
      { x: 140, z: -120, y: 32 },
      { x: 200, z: 20, y: 30 },
      { x: 90, z: 160, y: 32 },
      { x: -140, z: 120, y: 28 }
    ],
    4
  ),
  makeBuiltIn('foundry-nationals', 'Foundry Nationals', 'foundry-yard', [
    { x: 0, z: -24, y: 2.6 },
    { x: 12, z: -30, y: 3.0 },
    { x: 24, z: -38, y: 3.4 },
    { x: 40, z: -40, y: 3.8 },
    { x: 52, z: -28, y: 4.0 },
    { x: 52, z: -12, y: 4.4 },
    { x: 44, z: 2, y: 4.6 },
    { x: 48, z: 18, y: 4.0 },
    { x: 38, z: 34, y: 3.6 },
    { x: 22, z: 44, y: 3.4 },
    { x: 4, z: 38, y: 3.2 },
    { x: -16, z: 44, y: 3.6 },
    { x: -36, z: 38, y: 4.0 },
    { x: -50, z: 22, y: 4.4 },
    { x: -48, z: 4, y: 4.6 },
    { x: -48, z: -10, y: 4.2 },
    { x: -40, z: -18, y: 3.8 },
    { x: -30, z: -14, y: 3.6 },
    { x: -20, z: -24, y: 3.3 },
    { x: -10, z: -16, y: 3.0 }
  ])
];

export function getBuiltinTrack(id: string): TrackDef | undefined {
  return BUILTIN_TRACKS.find((t) => t.id === id);
}

export function isBuiltinTrack(id: string): boolean {
  return BUILTIN_TRACKS.some((t) => t.id === id);
}

export const BUILTIN_TRACK_IDS = BUILTIN_TRACKS.map((t) => t.id);
