import { z } from 'zod';
import { AIRCRAFT_IDS, DEFAULT_AIRCRAFT_ID, GATE_APERTURE, LIMITS, MAP_BOUNDS } from './constants';

export const MAP_IDS = [
  'foundry-yard',
  'harbor-terminal',
  'metro-plaza',
  'cedar-park',
  'freight-depot',
  'parking-deck',
  'ruin-works',
  'alpine-valley',
  'desert-mesa',
  'suburb-village',
  'tiny-house',
  'tiny-flat',
  'alpine-fjord',
  'canyon-coast',
  'riverlands',
  'granite-ridge'
] as const;
export const MapIdSchema = z.enum(MAP_IDS);
export type MapId = z.infer<typeof MapIdSchema>;

export const FINITE = z.number().finite();
export const YawSchema = FINITE;

export const Vec2Schema = z.object({ x: FINITE, z: FINITE });
export type Vec2 = z.infer<typeof Vec2Schema>;
export const StartSchema = z.object({ x: FINITE, z: FINITE, yaw: YawSchema });
export type StartPose = z.infer<typeof StartSchema>;

const idBase = z.string().trim().min(1).max(64);

export const GateObjectSchema = z.object({
  id: idBase,
  type: z.literal('gate'),
  x: FINITE,
  y: FINITE.min(0).max(2000),
  z: FINITE,
  yaw: YawSchema,
  scale: z.number().min(0.5).max(12).default(1)
});
export const BoxObjectSchema = z.object({
  id: idBase,
  type: z.literal('box'),
  x: FINITE,
  z: FINITE,
  yaw: YawSchema,
  width: FINITE.min(2).max(12),
  depth: FINITE.min(2).max(12),
  height: FINITE.min(1).max(6)
});
export const PillarObjectSchema = z.object({
  id: idBase,
  type: z.literal('pillar'),
  x: FINITE,
  z: FINITE,
  radius: FINITE.min(0.2).max(1),
  height: FINITE.min(1).max(8)
});
export const EditorObjectSchema = z.discriminatedUnion('type', [
  GateObjectSchema,
  BoxObjectSchema,
  PillarObjectSchema
]);
export type GateObject = z.infer<typeof GateObjectSchema>;
export type BoxObject = z.infer<typeof BoxObjectSchema>;
export type PillarObject = z.infer<typeof PillarObjectSchema>;
export type EditorObject = z.infer<typeof EditorObjectSchema>;

export const TrackNameSchema = z.string().trim().min(1, 'Name is required').max(48, 'Name must be at most 48 characters');

export const TrackDefSchema = z
  .object({
    schema: z.literal(1),
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Invalid track id'),
    name: TrackNameSchema,
    mapId: MapIdSchema,
    start: StartSchema,
    objects: z.array(EditorObjectSchema).max(LIMITS.maxObjects, `At most ${LIMITS.maxObjects} objects`),
    route: z.array(idBase).min(2, 'Route needs at least 2 gates').max(LIMITS.maxRouteGates, `At most ${LIMITS.maxRouteGates} route gates`),
    laps: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    updatedAt: z.string().min(1)
  })
  .superRefine((track, ctx) => {
    const ids = new Set<string>();
    for (const [i, obj] of track.objects.entries()) {
      if (ids.has(obj.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['objects', i, 'id'], message: `Duplicate object id "${obj.id}"` });
      }
      ids.add(obj.id);
    }
    const routeSeen = new Set<string>();
    const gateIds = new Set(track.objects.filter((o) => o.type === 'gate').map((o) => o.id));
    for (const [i, rid] of track.route.entries()) {
      if (routeSeen.has(rid)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['route', i], message: `Route repeats gate "${rid}"` });
      }
      routeSeen.add(rid);
      if (!gateIds.has(rid)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['route', i], message: `Route gate "${rid}" does not exist` });
      }
    }
  });
export type TrackDef = z.infer<typeof TrackDefSchema>;

// Radio binding contracts
export const AxisCalibrationSchema = z.object({
  axis: z.number().int().min(0).max(31),
  rawMin: FINITE,
  rawMax: FINITE,
  rawCentre: FINITE,
  inverted: z.boolean()
});
export type AxisCalibration = z.infer<typeof AxisCalibrationSchema>;

export const ButtonRefSchema = z.object({ kind: z.literal('button'), button: z.number().int().min(0) });
export const ArmBindingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('button'), button: z.number().int().min(0) }),
  z.object({ kind: z.literal('axis'), axis: z.number().int().min(0), offValue: FINITE, onValue: FINITE })
]);
export type ArmBinding = z.infer<typeof ArmBindingSchema>;

export const ModeBindingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('button'), button: z.number().int().min(0) }),
  z.object({
    kind: z.literal('axis'),
    axis: z.number().int().min(0),
    acroValue: FINITE,
    horizonValue: FINITE,
    angleValue: FINITE
  })
]);
export type ModeBinding = z.infer<typeof ModeBindingSchema>;

export const RadioProfileSchema = z
  .object({
    id: z.string().min(1),
    deviceId: z.string().min(1),
    name: z.string().min(1).max(160),
    axes: z.object({
      throttle: AxisCalibrationSchema,
      yaw: AxisCalibrationSchema,
      pitch: AxisCalibrationSchema,
      roll: AxisCalibrationSchema
    }),
    arm: ArmBindingSchema,
    mode: ModeBindingSchema,
    updatedAt: z.string().min(1)
  })
  .superRefine((p, ctx) => {
    const axes = [p.axes.throttle, p.axes.yaw, p.axes.pitch, p.axes.roll];
    const axisIds = axes.map((a) => a.axis);
    if (new Set(axisIds).size !== 4) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['axes'], message: 'Throttle, yaw, pitch and roll must use distinct axes' });
    }
    for (const [name, cal] of Object.entries(p.axes)) {
      if (!(cal.rawMin < cal.rawMax)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['axes', name, 'rawMin'], message: 'Axis min must be below max' });
      }
      if (!(cal.rawCentre > cal.rawMin && cal.rawCentre < cal.rawMax)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['axes', name, 'rawCentre'], message: 'Axis centre must lie between min and max' });
      }
      if (cal.rawMax - cal.rawMin < 0.8 - 1e-6) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['axes', name, 'rawMax'], message: 'Axis travel must be at least 0.8' });
      }
    }
    if (p.arm.kind === 'axis') {
      if (axisIds.includes(p.arm.axis)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['arm', 'axis'], message: 'ARM switch must not share a stick axis' });
      }
      if (Math.abs(p.arm.onValue - p.arm.offValue) < 0.5 - 1e-6) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['arm'], message: 'ARM axis travel must be at least 0.5' });
      }
    }
    if (p.mode.kind === 'axis') {
      if (axisIds.includes(p.mode.axis)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mode', 'axis'], message: 'Mode switch must not share a stick axis' });
      }
      if (p.arm.kind === 'axis' && p.arm.axis === p.mode.axis) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mode', 'axis'], message: 'Mode and ARM must use different switches' });
      }
      const vals = [p.mode.acroValue, p.mode.horizonValue, p.mode.angleValue];
      for (let i = 0; i < vals.length; i++) {
        for (let j = i + 1; j < vals.length; j++) {
          if (Math.abs(vals[i] - vals[j]) < 0.5 - 1e-6) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mode'], message: 'Mode positions must be at least 0.5 apart' });
          }
        }
      }
    }
    if (p.arm.kind === 'button' && p.mode.kind === 'button' && p.arm.button === p.mode.button) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['mode', 'button'], message: 'Mode button must differ from ARM button' });
    }
  });

export type RadioProfile = z.infer<typeof RadioProfileSchema>;
export const RadioProfilesSchema = z.array(RadioProfileSchema).max(32);

export const RecordsEntrySchema = z.object({
  bestTotalMs: z.number().nonnegative().nullable(),
  bestLapMs: z.number().nonnegative().nullable(),
  updatedAt: z.string().min(1)
});
export type RecordEntry = z.infer<typeof RecordsEntrySchema>;
export const RecordsSchema = z.record(z.string(), RecordsEntrySchema);

export const LESSON_IDS = [
  'throttle-hover',
  'precision-rings',
  'yaw-headings',
  'turns-gates',
  'acro-roll-flip',
  'race-ready'
] as const;
export const LessonIdSchema = z.enum(LESSON_IDS);
export type LessonId = z.infer<typeof LessonIdSchema>;

export const LessonProgressSchema = z.object({
  completed: z.boolean(),
  bestTimeMs: z.number().nonnegative().nullable(),
  bestLapMs: z.number().nonnegative().nullable().optional()
});
export type LessonProgress = z.infer<typeof LessonProgressSchema>;
export const SchoolProgressSchema = z.record(LessonIdSchema, LessonProgressSchema);

export const QualitySchema = z.enum(['low', 'medium', 'high']);
export const SignalModeSchema = z.enum(['digital', 'ntsc']);
export type SignalModeSetting = z.infer<typeof SignalModeSchema>;
export type Quality = z.infer<typeof QualitySchema>;
export const CameraModeSchema = z.enum(['fpv', 'chase', 'ground', 'overview']);
export type CameraMode = z.infer<typeof CameraModeSchema>;
export const FlightModeSchema = z.enum(['angle', 'horizon', 'acro']);
export type FlightMode = z.infer<typeof FlightModeSchema>;
export const AircraftIdSchema = z.enum(AIRCRAFT_IDS);

export const FlightTuningSchema = z.object({
  rollPitchRate: FINITE.min(300).max(1200),
  yawRate: FINITE.min(200).max(900),
  superRate: FINITE.min(0).max(1),
  expo: FINITE.min(0).max(1),
  deadband: FINITE.min(0).max(0.25)
});
export type FlightTuning = z.infer<typeof FlightTuningSchema>;

export const WeatherSettingsSchema = z.object({
  wind: z.boolean().default(true),
  turbulence: z.boolean().default(true)
});
export type WeatherSettings = z.infer<typeof WeatherSettingsSchema>;

export const SettingsSchema = z.object({
  weather: WeatherSettingsSchema.default({ wind: true, turbulence: true }),
  controls: z.object({ activeDeviceId: z.string().min(1).nullable() }),
  flight: FlightTuningSchema.extend({ defaultMode: FlightModeSchema, aircraftId: AircraftIdSchema.default(DEFAULT_AIRCRAFT_ID) }),
  camera: z.object({
    mode: CameraModeSchema,
    fov: FINITE.min(60).max(140),
    tilt: FINITE.min(0).max(70),
    chaseDistance: FINITE.min(1).max(8)
  }),
  video: z.object({
    signalMode: SignalModeSchema.default('digital'),
    quality: QualitySchema,
    renderScale: FINITE.min(50).max(125),
    shadows: z.boolean(),
    antialias: z.boolean(),
    dprCap: FINITE.min(1).max(3)
  }),
  display: z.object({
    hudHints: z.boolean(),
    sticks: z.boolean(),
    gateMarker: z.boolean(),
    osd: z.boolean()
  }),
  audio: z.object({
    master: FINITE.min(0).max(100),
    motors: FINITE.min(0).max(100),
    cues: FINITE.min(0).max(100),
    muted: z.boolean()
  })
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  controls: { activeDeviceId: null },
  weather: { wind: true, turbulence: true },
  flight: {
    rollPitchRate: 800,
    yawRate: 600,
    superRate: 0.35,
    expo: 0.55,
    deadband: 0.04,
    defaultMode: 'angle',
    aircraftId: DEFAULT_AIRCRAFT_ID
  },
  camera: { mode: 'fpv', fov: 90, tilt: 25, chaseDistance: 3 },
  video: {
    signalMode: 'digital',
    quality: 'medium',
    renderScale: 100,
    shadows: true,
    antialias: true,
    dprCap: 2
  },
  display: { hudHints: true, sticks: true, gateMarker: true, osd: true },
  audio: { master: 70, motors: 60, cues: 60, muted: false }
};

export const QUALITY_PRESETS: Record<
  Quality,
  {
    dprCap: number;
    shadows: boolean;
    antialias: boolean;
    shadowMapSize: number;
    textureSize: 128 | 256 | 512;
    terrainDetailScale: number;
    cloudScale: number;
    weatherParticleScale: number;
    signalTargetScale: number;
  }
> = {
  low: {
    dprCap: 1,
    shadows: false,
    antialias: false,
    shadowMapSize: 1024,
    textureSize: 128,
    terrainDetailScale: 0.6,
    cloudScale: 0.5,
    weatherParticleScale: 0.5,
    signalTargetScale: 0.5
  },
  medium: {
    dprCap: 2,
    shadows: true,
    antialias: true,
    shadowMapSize: 2048,
    textureSize: 256,
    terrainDetailScale: 1,
    cloudScale: 1,
    weatherParticleScale: 1,
    signalTargetScale: 1
  },
  high: {
    dprCap: 2,
    shadows: true,
    antialias: true,
    shadowMapSize: 4096,
    textureSize: 512,
    terrainDetailScale: 1.25,
    cloudScale: 1.4,
    weatherParticleScale: 1.25,
    signalTargetScale: 1
  }
};

export const STORAGE_KEYS = {
  settings: 'rotorfield:v1:settings',
  profiles: 'rotorfield:v1:profiles',
  records: 'rotorfield:v1:records',
  school: 'rotorfield:v1:school'
} as const;

export function isMapId(value: string): value is MapId {
  return (MAP_IDS as readonly string[]).includes(value);
}

export { GATE_APERTURE };
