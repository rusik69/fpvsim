import type { GateObject, LessonId, MapId } from '../data/schemas';

export interface RingDef {
  id: string;
  x: number;
  y: number; // ring centre height above ground
  z: number;
  yaw: number;
  radius: number;
}

export interface LessonDef {
  id: LessonId;
  name: string;
  tagline: string;
  instruction: string;
  checkpoints: string[];
  mapId: MapId;
  spawn: { x: number; z: number; yaw: number };
  rings: RingDef[];
  gates: GateObject[];
  lockedMode?: 'acro';
  storesLapBest?: boolean;
}

function schoolGate(id: string, x: number, z: number, yaw: number): GateObject {
  return { id, type: 'gate', x, y: 0, z, yaw, scale: 1 };
}

const hoverSpawn = { x: 0, z: 30, yaw: 0 };

const ringLessonRings: RingDef[] = [
  { id: 'ring-1', x: -5, y: 2.2, z: 18, yaw: 90, radius: 0.9 },
  { id: 'ring-2', x: 5, y: 2.8, z: 24, yaw: 121, radius: 0.9 },
  { id: 'ring-3', x: 15, y: 2.4, z: 30, yaw: 131, radius: 0.9 },
  { id: 'ring-4', x: 8, y: 3.4, z: 40, yaw: 145, radius: 0.9 }
];

const ovalGates: GateObject[] = [
  schoolGate('sg1', 0, 16, 0),
  schoolGate('sg2', 12, 20, 108),
  schoolGate('sg3', 14, 32, 171),
  schoolGate('sg4', 4, 43, 222),
  schoolGate('sg5', -12, 36, 294)
];

export const LESSONS: LessonDef[] = [
  {
    id: 'throttle-hover',
    name: 'Throttle & Hover',
    tagline: 'Find the hover point and hold a steady low hover.',
    instruction:
      'Arm with throttle low, rise above 1.2 m, then hold between 1.2 and 2.5 m over the pad. Keep horizontal distance within 1.5 m of the spawn, speed below 0.5 m/s and vertical speed below 0.3 m/s for 3.0 continuous seconds.',
    checkpoints: [
      'Armed',
      'Rise above 1.2 m',
      'Hold 1.2–2.5 m, ≤1.5 m from pad, speed <0.5 m/s, vertical speed <0.3 m/s for 3.0 s'
    ],
    mapId: 'foundry-yard',
    spawn: hoverSpawn,
    rings: [],
    gates: []
  },
  {
    id: 'precision-rings',
    name: 'Precision Rings',
    tagline: 'Slow, precise passes through four 1.8 m rings.',
    instruction:
      'In order, hold the drone within 0.6 m of each ring centre with speed below 1.0 m/s for 0.5 s. Rings are 1.8 m across, placed 1.5–4 m high with 8–15 m spacing and a clear approach.',
    checkpoints: ['Ring 1 — hold 0.5 s', 'Ring 2 — hold 0.5 s', 'Ring 3 — hold 0.5 s', 'Ring 4 — hold 0.5 s'],
    mapId: 'foundry-yard',
    spawn: { x: -15, z: 18, yaw: 90 },
    rings: ringLessonRings,
    gates: []
  },
  {
    id: 'yaw-headings',
    name: 'Heading Control',
    tagline: 'Hold altitude while stepping through three headings.',
    instruction:
      'Maintain 1.5–3.5 m altitude. Starting from the initial heading, reach and hold 90°, 180° then 270° clockwise within ±10° for 0.6 s each, in order.',
    checkpoints: [
      'Maintain 1.5–3.5 m altitude',
      'Heading 90° ±10° for 0.6 s',
      'Heading 180° ±10° for 0.6 s',
      'Heading 270° ±10° for 0.6 s'
    ],
    mapId: 'foundry-yard',
    spawn: hoverSpawn,
    rings: [],
    gates: []
  },
  {
    id: 'turns-gates',
    name: 'Coordinated Turns',
    tagline: 'Fly a five-gate oval once in your current flight mode.',
    instruction:
      'Pass all five gates of the oval in order once without crashing. Your current flight mode is used, so switch modes freely before you start.',
    checkpoints: ['Gate 1', 'Gate 2', 'Gate 3', 'Gate 4', 'Gate 5 — oval complete'],
    mapId: 'foundry-yard',
    spawn: hoverSpawn,
    rings: [],
    gates: ovalGates
  },
  {
    id: 'acro-roll-flip',
    name: 'Acro Roll & Flip',
    tagline: 'Inverted roll, upright recovery, inverted flip, recovery — in Acro.',
    instruction:
      'Mode is locked to Acro. Reach 1.5 m, complete an inverted roll (body right vector points down, Y < −0.7), recover upright (body up Y > 0.95 and |ω| < 0.5 for 0.5 s), then complete an inverted pitch flip (body forward Y < −0.7) and recover upright the same way. From first reaching 1.5 m until the final recovery keep altitude between 1 and 6 m; leaving the band clears maneuver progress. A crash restarts the lesson.',
    checkpoints: [
      'Reach 1.5 m',
      'Inverted roll (right vector down)',
      'Upright recovery 0.5 s',
      'Inverted pitch flip (forward vector down)',
      'Final upright recovery 0.5 s · keep 1–6 m throughout'
    ],
    mapId: 'foundry-yard',
    spawn: hoverSpawn,
    rings: [],
    gates: [],
    lockedMode: 'acro'
  },
  {
    id: 'race-ready',
    name: 'First Lap',
    tagline: 'Complete one timed lap of the five-gate school circuit.',
    instruction:
      'Pass all five gates in order to complete one lap. Your best successful lap is recorded. A crash or reset clears gate progress and requires a fresh attempt.',
    checkpoints: ['Gate 1', 'Gate 2', 'Gate 3', 'Gate 4', 'Gate 5 — lap complete'],
    mapId: 'foundry-yard',
    spawn: hoverSpawn,
    rings: [],
    gates: ovalGates,
    storesLapBest: true
  }
];

export function getLesson(id: LessonId): LessonDef {
  const found = LESSONS.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown lesson: ${id}`);
  return found;
}
