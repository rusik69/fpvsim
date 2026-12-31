import type { FlightMode, FlightTuning, MapId, TrackDef, GateObject, LessonId, RecordEntry } from '../data/schemas';
import { MAP_BOUNDS } from '../data/constants';
import { getMapDef } from '../content/maps';
import {
  getDefaultAircraftSpec,
  getDefaultMultirotorSpec,
  type AircraftSpec
} from '../content/aircraft';
import { CALM_ENVIRONMENT, type FlightEnvironment, type SimInput } from '../sim/aircraft';
import { createAircraftModel, type AircraftModel } from '../sim/aircraft';
import { WindField } from '../sim/wind';
import { BatteryModel, type BatteryWarning } from '../sim/battery';
import { LessonRuntime } from './LessonRuntime';
import { gateApertureCenterY, gateScale } from '../content/gates';
import { clamp } from '../sim/math';
import type { TerrainSampler } from '../sim/terrain';
import { LinkModel, type LinkStatus } from '../sim/link';
import { computeReturnHomeInput, type ReturnHomeContext } from '../sim/returnToHome';

export type RunKind = 'free' | 'race' | 'school' | 'test';
export type RacePhase = 'ready' | 'countdown' | 'running' | 'finished';

export interface CollisionSweep {
  (prevX: number, prevY: number, prevZ: number, nextX: number, nextY: number, nextZ: number, radius: number): boolean;
}

export interface RaceResult {
  trackId: string;
  trackName: string;
  totalMs: number;
  lapTimesMs: number[];
  bestLapMs: number;
  isTotalPB: boolean;
  isLapPB: boolean;
  kind: 'race' | 'test';
}

export interface GateCrossing {
  passed: boolean;
  distance: number;
  localX: number;
  localY: number;
}

export interface RunConfig {
  kind: RunKind;
  mapId: MapId;
  spawn?: { x: number; z: number; yaw: number };
  track?: TrackDef;
  lessonId?: LessonId;
  collision?: CollisionSweep | null;
  previousBest?: Pick<RecordEntry, 'bestTotalMs' | 'bestLapMs'> | null;
  drone?: AircraftSpec;
  environment?: { wind?: boolean; turbulence?: boolean };
}

function hashMapId(id: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export type RunEvent =
  | { type: 'armed' }
  | { type: 'crash'; cause: 'collision' | 'bounds' | 'ground' | 'water' }
  | { type: 'gatePassed'; gateId: string; gateIndex: number; lap: number; elapsedMs: number }
  | { type: 'lapCompleted'; lap: number; lapTimeMs: number; totalElapsedMs: number }
  | { type: 'raceFinished'; result: RaceResult }
  | { type: 'lessonProgress'; lessonId: LessonId; stage: number; completed: boolean; timeMs?: number; lapMs?: number };

export interface Telemetry {
  simTime: number;
  armed: boolean;
  phase: RacePhase;
  mode: FlightMode;
  throttle: number;
  motorAverage: number;
  speed: number;
  altitude: number;
  headingDeg: number;
  grounded: boolean;
  crashFadeRemaining: number;
  countdownRemaining: number;
  raceElapsedMs: number;
  lap: number;
  totalLaps: number;
  nextGateIndex: number;
  nextGateId: string | null;
  nextGateDistance: number | null;
  positionX: number;
  positionY: number;
  positionZ: number;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  result: RaceResult | null;
  batteryVoltageV: number;
  batteryCellVoltageV: number;
  batteryCurrentA: number;
  batteryUsedMah: number;
  batteryRemainingMah: number;
  batteryPercent: number;
  batteryWarning: BatteryWarning;
  flightTimeSec: number;
  aircraftKind: 'multirotor' | 'wing';
  airspeed: number;
  alphaDeg: number;
  stalled: boolean;
  launched: boolean;
  linkQuality: number;
  linkRssiDbm: number;
  linkDistanceM: number;
  linkStatus: LinkStatus;
  linkLineOfSight: boolean;
  linkObstruction: number;
  linkOccluderHits: number;
  linkDistanceRatio: number;
  failsafe: boolean;
  returningHome: boolean;
  windSpeedMps: number;
  windDirDeg: number;
  windX: number;
  windY: number;
  windZ: number;
  turbulenceMps: number;
}

export interface GateCrossingInput {
  px: number;
  py: number;
  pz: number;
  cx: number;
  cy: number;
  cz: number;
}

const GATE_CENTER_Y_OFFSET = 1.1;
const COUNTDOWN_SECONDS = 3.0;
const CRASH_FADE_SECONDS = 0.6;
const ARM_THROTTLE_MAX = 0.05;
export const LINK_RANGE_MULTIPLIER = 100;
export const FAILSAFE_ENABLED = false;

const ZERO_INPUT: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, rawRoll: 0, rawPitch: 0, rawYaw: 0 };

/** Fill an existing crossing result without allocating (physics/gate hot path). */
export function evaluateGateCrossing(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  gate: GateObject,
  droneRadius: number,
  out: GateCrossing
): boolean {
  const yaw = (gate.yaw * Math.PI) / 180;
  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = Math.sin(yaw);
  const gx = gate.x;
  const scale = gateScale(gate);
  const gy = gateApertureCenterY(gate);
  const gz = gate.z;
  const sPrev = (px - gx) * fx + (pz - gz) * fz;
  const sCur = (cx - gx) * fx + (cz - gz) * fz;
  if (!(sPrev < 0 && sCur >= 0) || sCur === sPrev) {
    out.passed = false;
    out.distance = sCur;
    out.localX = 0;
    out.localY = 0;
    return false;
  }
  const t = sPrev / (sPrev - sCur);
  const ix = px + (cx - px) * t;
  const iy = py + (cy - py) * t;
  const iz = pz + (cz - pz) * t;
  const localX = (ix - gx) * rx + (iz - gz) * rz;
  const localY = iy - gy;
  out.distance = sCur;
  out.localX = localX;
  out.localY = localY;
  const apertureHalfW = 1.2 * scale - droneRadius;
  const apertureHalfH = 1.0 * scale - droneRadius;
  out.passed = Math.abs(localX) <= apertureHalfW && Math.abs(localY) <= apertureHalfH;
  return out.passed;
}

/** Allocating convenience wrapper for tests/editor previews. */
export function testGateCrossing(
  prev: GateCrossingInput,
  gate: GateObject,
  droneRadius: number = getDefaultAircraftSpec().collisionRadiusM
): GateCrossing {
  const out: GateCrossing = { passed: false, distance: 0, localX: 0, localY: 0 };
  evaluateGateCrossing(prev.px, prev.py, prev.pz, prev.cx, prev.cy, prev.cz, gate, droneRadius, out);
  return out;
}

export class Run {
  readonly kind: RunKind;
  readonly mapId: MapId;
  readonly track: TrackDef | null;
  readonly lessonId: LessonId | null;
  drone: AircraftSpec;
  flight: AircraftModel;
  battery: BatteryModel;
  readonly spawn: { x: number; z: number; yaw: number };
  readonly telemetry: Telemetry;
  readonly link: LinkModel;
  events: RunEvent[] = [];

  phase: RacePhase = 'ready';
  armed = false;
  crashFadeRemaining = 0;
  countdownRemaining = 0;
  raceElapsed = 0;
  lap = 1;
  lapStartElapsed = 0;
  lapTimes: number[] = [];
  nextGateIndex = 0;
  result: RaceResult | null = null;
  simTime = 0;
  lessonLockedMode: FlightMode | null = null;
  readonly lessonRuntime: LessonRuntime | null = null;
  lessonCompleted = false;
  lessonTimeMs = 0;
  lessonLapMs: number | null = null;
  private returningHome = false;
  private readonly rthInput: SimInput = {
    throttle: 0,
    roll: 0,
    pitch: 0,
    yaw: 0,
    rawRoll: 0,
    rawPitch: 0,
    rawYaw: 0
  };
  private readonly returnHomeContext: ReturnHomeContext;
  private collision: CollisionSweep | null;
  private previousBest: Pick<RecordEntry, 'bestTotalMs' | 'bestLapMs'> | null;
  private bounds: { x: number; z: number };
  private readonly terrain: TerrainSampler | null;
  private readonly windField: WindField;
  private readonly windEnabled: boolean;
  private readonly turbulenceEnabled: boolean;
  private readonly environmentSample: FlightEnvironment = { ...CALM_ENVIRONMENT };
  private routeGates: GateObject[] = [];
  private readonly gateScratch: GateCrossing = { passed: false, distance: 0, localX: 0, localY: 0 };

  constructor(config: RunConfig) {
    this.kind = config.kind;
    this.mapId = config.mapId;
    this.track = config.track ?? null;
    this.lessonId = config.lessonId ?? null;
    let initialDrone = config.drone ?? getDefaultAircraftSpec();
    if (config.kind === 'school' && initialDrone.kind !== 'multirotor') {
      initialDrone = getDefaultMultirotorSpec();
    }
    this.drone = initialDrone;
    this.flight = createAircraftModel(this.drone);
    this.battery = new BatteryModel(this.drone);
    const map = getMapDef(config.mapId);
    this.terrain = map.terrain ?? null;
    this.windField = new WindField(
      map.render.weather ?? { preset: 'calm' as const, windDirDeg: 0 },
      hashMapId(config.mapId)
    );
    this.windEnabled = config.environment?.wind === true;
    this.turbulenceEnabled = config.environment?.turbulence === true;
    this.flight.groundAt = (x, z) => this.groundElevationAt(x, z);
    let spawn = config.spawn ? { ...config.spawn } : { ...map.spawn };
    this.bounds = MAP_BOUNDS[config.mapId];
    this.collision = config.collision ?? null;
    this.previousBest = config.previousBest ?? null;
    if (config.track) {
      const route = config.track.route;
      this.routeGates = route.map((id) => {
        const obj = config.track!.objects.find((o) => o.id === id);
        if (!obj || obj.type !== 'gate') throw new Error(`Route gate ${id} is missing`);
        return obj;
      });
      spawn = { ...config.track.start };
    }
    if (config.kind === 'school') {
      if (!config.lessonId) throw new Error('School runs require a lesson id');
      this.lessonRuntime = new LessonRuntime(config.lessonId, this.drone.collisionRadiusM);
      spawn = { ...this.lessonRuntime.lesson.spawn };
      if (this.lessonRuntime.lesson.gates.length > 0) {
        this.routeGates = [...this.lessonRuntime.lesson.gates];
      }
      this.lessonLockedMode = this.lessonRuntime.lesson.lockedMode ?? null;
    }
    this.spawn = spawn;
    this.returnHomeContext = {
      homeX: this.spawn.x,
      homeZ: this.spawn.z,
      homeGroundY: this.groundElevationAt(this.spawn.x, this.spawn.z),
      groundAt: (x, z) => this.groundElevationAt(x, z),
      powerScale: 1
    };
    this.link = new LinkModel(this.drone.linkRangeM * LINK_RANGE_MULTIPLIER);
    this.link.setHome(spawn.x, this.groundElevationAt(spawn.x, spawn.z), spawn.z);
    this.link.setOccluders(map.colliders);
    this.telemetry = {
      simTime: 0,
      armed: false,
      phase: 'ready',
      mode: 'angle',
      throttle: 0,
      motorAverage: 0,
      speed: 0,
      altitude: 0,
      headingDeg: 0,
      grounded: true,
      crashFadeRemaining: 0,
      countdownRemaining: 0,
      raceElapsedMs: 0,
      lap: 1,
      totalLaps: this.track?.laps ?? 0,
      nextGateIndex: 0,
      nextGateId: null,
      nextGateDistance: null,
      positionX: this.spawn.x,
      positionY: this.groundElevationAt(this.spawn.x, this.spawn.z) + this.drone.groundClearanceM,
      positionZ: this.spawn.z,
      velocityX: 0,
      velocityY: 0,
      velocityZ: 0,
      result: null,
      batteryVoltageV: this.drone.batteryCells * 4.2,
      batteryCellVoltageV: 4.2,
      batteryCurrentA: 0,
      batteryUsedMah: 0,
      batteryRemainingMah: this.drone.batteryCapacityMah,
      batteryPercent: 100,
      batteryWarning: 'ok',
      flightTimeSec: 0,
      aircraftKind: this.drone.kind,
      airspeed: 0,
      alphaDeg: 0,
      stalled: false,
      launched: false,
      linkQuality: 1,
      linkRssiDbm: -35,
      linkDistanceM: 0,
      linkStatus: 'strong',
      linkLineOfSight: true,
      linkObstruction: 0,
      linkOccluderHits: 0,
      linkDistanceRatio: 0,
      failsafe: false,
      returningHome: false,
      windSpeedMps: 0,
      windDirDeg: 0,
      windX: 0,
      windY: 0,
      windZ: 0,
      turbulenceMps: 0
    };
    this.resetToSpawn();
    this.updateTelemetry('angle');
  }

  setCollisionSweep(sweep: CollisionSweep | null): void {
    this.collision = sweep;
  }

  private groundElevationAt(x: number, z: number): number {
    return this.terrain ? this.terrain.groundAt(x, z) : 0;
  }

  private isWhoop(): boolean {
    return this.drone.kind === 'multirotor' && this.drone.class === 'whoop';
  }

  private bounceWhoop(prevX: number, prevY: number, prevZ: number, nextX: number, nextY: number, nextZ: number): void {
    const s = this.flight.state;
    const dx = nextX - prevX;
    const dy = nextY - prevY;
    const dz = nextZ - prevZ;
    const len = Math.hypot(dx, dy, dz);
    s.position.x = prevX;
    s.position.y = prevY;
    s.position.z = prevZ;
    s.grounded = false;
    if (len < 1e-7) {
      s.velocity.x *= -0.4;
      s.velocity.y *= -0.4;
      s.velocity.z *= -0.4;
      return;
    }
    const nx = dx / len;
    const ny = dy / len;
    const nz = dz / len;
    const vn = s.velocity.x * nx + s.velocity.y * ny + s.velocity.z * nz;
    if (vn > 0) {
      s.velocity.x = (s.velocity.x - 2 * vn * nx) * 0.55;
      s.velocity.y = (s.velocity.y - 2 * vn * ny) * 0.55;
      s.velocity.z = (s.velocity.z - 2 * vn * nz) * 0.55;
    } else {
      s.velocity.x *= -0.45;
      s.velocity.y *= -0.45;
      s.velocity.z *= -0.45;
    }
  }

  private resetToSpawn(): void {
    const y = this.groundElevationAt(this.spawn.x, this.spawn.z) + this.drone.groundClearanceM;
    this.returningHome = false;
    this.environmentSample.windX = 0;
    this.environmentSample.windY = 0;
    this.environmentSample.windZ = 0;
    this.environmentSample.turbulenceX = 0;
    this.environmentSample.turbulenceY = 0;
    this.environmentSample.turbulenceZ = 0;
    this.flight.reset(this.spawn.x, this.spawn.z, this.spawn.yaw, y);
    this.battery.reset();
    this.link.reset();
    this.link.update(0, this.spawn.x, y, this.spawn.z, this.terrain, true);
  }

  /**
   * Swap aircraft in place: pose, velocity, attitude, race state and battery state of charge
   * are preserved; the new model takes over immediately.
   */
  swapAircraft(spec: AircraftSpec): void {
    const oldState = this.flight.state;
    const oldSoc = this.battery.state.soc;
    const oldFlightTime = this.battery.state.flightTimeSec;
    const newModel = createAircraftModel(spec);
    const s = newModel.state;
    s.position.x = oldState.position.x;
    s.position.y = oldState.position.y;
    s.position.z = oldState.position.z;
    s.velocity.x = oldState.velocity.x;
    s.velocity.y = oldState.velocity.y;
    s.velocity.z = oldState.velocity.z;
    s.quaternion.x = oldState.quaternion.x;
    s.quaternion.y = oldState.quaternion.y;
    s.quaternion.z = oldState.quaternion.z;
    s.quaternion.w = oldState.quaternion.w;
    s.angularVelocity.x = oldState.angularVelocity.x;
    s.angularVelocity.y = oldState.angularVelocity.y;
    s.angularVelocity.z = oldState.angularVelocity.z;
    s.motors[0] = oldState.motors[0];
    s.motors[1] = oldState.motors[1];
    s.motors[2] = oldState.motors[2];
    s.motors[3] = oldState.motors[3];
    s.grounded = oldState.grounded;
    s.headingRad = oldState.headingRad;
    if (s.grounded) {
      s.position.y = this.groundElevationAt(s.position.x, s.position.z) + spec.groundClearanceM;
      s.velocity.y = 0;
      s.angularVelocity.x = 0;
      s.angularVelocity.y = 0;
      s.angularVelocity.z = 0;
    }
    if (spec.kind === 'wing') {
      newModel.launched = !s.grounded;
    }
    this.drone = spec;
    this.flight = newModel;
    this.link.setRange(spec.linkRangeM * LINK_RANGE_MULTIPLIER);
    this.link.update(0, s.position.x, s.position.y, s.position.z, this.terrain, true);

    const nextBattery = new BatteryModel(spec);
    const b = nextBattery.state;
    b.soc = oldSoc;
    b.remainingMah = spec.batteryCapacityMah * oldSoc;
    b.usedMah = spec.batteryCapacityMah - b.remainingMah;
    b.flightTimeSec = oldFlightTime;
    nextBattery.step(0, s.motors, false);
    this.battery = nextBattery;

    this.updateTelemetry(this.telemetry.mode);
  }

  resetRun(mode: FlightMode = 'angle'): void {
    this.resetToSpawn();
    this.armed = false;
    this.crashFadeRemaining = 0;
    this.phase = 'ready';
    this.countdownRemaining = 0;
    this.raceElapsed = 0;
    this.lap = 1;
    this.lapStartElapsed = 0;
    this.lapTimes = [];
    this.nextGateIndex = 0;
    this.result = null;
    this.simTime = 0;
    this.lastThrottle = 0;
    this.lessonCompleted = false;
    this.lessonTimeMs = 0;
    this.lessonLapMs = null;
    this.lessonRuntime?.reset();
    this.updateTelemetry(mode);
  }

  /** Fresh arm is possible only at low throttle, outside fade/finish. */
  tryArm(throttle: number): boolean {
    if (this.armed) return false;
    if (this.crashFadeRemaining > 0) return false;
    if (this.isFinished()) return false;
    if (this.battery.isEmpty) return false;
    if (throttle >= ARM_THROTTLE_MAX) return false;
    if (this.kind === 'race' || this.kind === 'test') {
      if (this.phase === 'finished') return false;
    }
    this.armed = true;
    this.events.push({ type: 'armed' });
    return true;
  }

  private isFinished(): boolean {
    if (this.kind === 'school') return this.lessonCompleted;
    return (this.kind === 'race' || this.kind === 'test') && this.phase === 'finished';
  }

  disarm(): void {
    this.armed = false;
    if ((this.kind === 'race' || this.kind === 'test') && this.phase === 'countdown') {
      this.phase = 'ready';
      this.countdownRemaining = 0;
    }
    this.lastThrottle = 0;
    this.updateTelemetry(this.telemetry.mode);
  }

  /** Safe immediate reset used by manual Reset and leaving pause. No fade. */
  safeReset(reason: 'manual' | 'resume' = 'manual'): void {
    if (this.isFinished()) return;
    this.armed = false;
    this.crashFadeRemaining = 0;
    this.resetToSpawn();
    if (this.kind === 'race' || this.kind === 'test') {
      this.nextGateIndex = 0;
      if (this.phase === 'countdown' || this.phase === 'ready') {
        this.phase = 'ready';
        this.countdownRemaining = 0;
      }
      // Running race: elapsed and completed laps are kept, current-lap progress cleared.
    } else if (this.kind === 'school') {
      this.resetSchoolProgress();
    }
    this.lastThrottle = 0;
    this.updateTelemetry('angle');
    void reason;
  }

  private triggerCrash(cause: 'collision' | 'bounds' | 'ground' | 'water'): void {
    if (this.isFinished()) return;
    this.events.push({ type: 'crash', cause });
    this.armed = false;
    if ((this.kind === 'race' || this.kind === 'test') && this.phase === 'countdown') {
      this.phase = 'ready';
      this.countdownRemaining = 0;
    }
    this.crashFadeRemaining = CRASH_FADE_SECONDS;
    this.resetToSpawn();
    if (this.kind === 'race' || this.kind === 'test') {
      this.nextGateIndex = 0; // current lap progress cleared; completed laps and clock stay
    } else if (this.kind === 'school') {
      this.resetSchoolProgress();
    }
  }

  private resetSchoolProgress(): void {
    this.lessonRuntime?.reset();
    this.lessonCompleted = false;
    this.lessonTimeMs = 0;
    this.lessonLapMs = null;
    this.nextGateIndex = 0;
  }

  /** Explicit Retry for school lessons, including after completion. */
  restartSchoolLesson(mode: FlightMode = 'angle'): void {
    if (this.kind !== 'school') return;
    this.armed = false;
    this.crashFadeRemaining = 0;
    this.resetToSpawn();
    this.resetSchoolProgress();
    this.simTime = 0;
    this.lastThrottle = 0;
    this.updateTelemetry(this.lessonLockedMode ?? mode);
  }

  private finishLesson(): void {
    if (this.kind !== 'school' || !this.lessonRuntime || this.lessonCompleted) return;
    this.lessonCompleted = true;
    this.armed = false;
    this.lessonTimeMs = this.lessonRuntime.completionTimeMs || this.lessonRuntime.elapsed * 1000;
    this.lessonLapMs = this.lessonRuntime.completionLapMs;
    this.events.push({
      type: 'lessonProgress',
      lessonId: this.lessonRuntime.lesson.id,
      stage: 5,
      completed: true,
      timeMs: this.lessonTimeMs,
      lapMs: this.lessonLapMs ?? undefined
    });
  }

  step(dt: number, input: SimInput, mode: FlightMode, tuning: FlightTuning): void {
    if (this.isFinished()) {
      this.updateTelemetry(mode);
      return;
    }

    // Countdown / race clock advance (simulation time only).
    const raceLike = this.kind === 'race' || this.kind === 'test';
    if (raceLike) {
      if (this.phase === 'countdown') {
        if (!this.armed) {
          this.phase = 'ready';
          this.countdownRemaining = 0;
        } else {
          this.countdownRemaining -= dt;
          if (this.countdownRemaining <= 0) {
            this.countdownRemaining = 0;
            this.phase = 'running';
            this.raceElapsed = 0;
            this.lapStartElapsed = 0;
            this.lap = 1;
            this.lapTimes = [];
            this.nextGateIndex = 0;
          }
        }
      } else if (this.phase === 'ready') {
        if (this.armed && input.throttle < ARM_THROTTLE_MAX && this.crashFadeRemaining <= 0) {
          this.phase = 'countdown';
          this.countdownRemaining = COUNTDOWN_SECONDS;
        }
      }
      if (this.phase === 'running') this.raceElapsed += dt;
    }
    this.simTime += dt;

    if (this.crashFadeRemaining > 0) {
      this.crashFadeRemaining = Math.max(0, this.crashFadeRemaining - dt);
    }
    const prevX = this.flight.state.position.x;
    const prevY = this.flight.state.position.y;
    const prevZ = this.flight.state.position.z;
    this.link.update(dt, prevX, prevY, prevZ, this.terrain);
    const failsafe = FAILSAFE_ENABLED && this.link.state.status === 'lost';
    const rthActive =
      failsafe && this.armed && this.crashFadeRemaining <= 0 && !this.flight.state.grounded;
    this.returningHome = rthActive;
    let effectiveMode: FlightMode = this.lessonLockedMode ?? mode;
    let effectiveInput: SimInput = input;
    if (this.crashFadeRemaining > 0 || !this.armed) {
      effectiveInput = ZERO_INPUT;
    } else if (rthActive) {
      this.returnHomeContext.powerScale = this.battery.powerScale;
      computeReturnHomeInput(this.drone, this.flight, this.returnHomeContext, this.rthInput);
      effectiveInput = this.rthInput;
      effectiveMode = 'angle';
    } else if (failsafe) {
      effectiveInput = ZERO_INPUT;
    }
    this.sampleEnvironment(prevX, prevY, prevZ);

    this.flight.step(
      effectiveInput,
      effectiveMode,
      tuning,
      dt,
      this.battery.powerScale,
      this.environmentSample
    );
    this.battery.step(
      dt,
      this.flight.state.motors,
      this.armed && this.crashFadeRemaining <= 0 && !this.isFinished()
    );

    const curX = this.flight.state.position.x;
    const curY = this.flight.state.position.y;
    const curZ = this.flight.state.position.z;

    if (this.crashFadeRemaining <= 0) {
      const whoop = this.isWhoop();
      let collided = false;
      if (this.collision) {
        collided = this.collision(prevX, prevY, prevZ, curX, curY, curZ, this.drone.collisionRadiusM);
      }
      if (collided) {
        if (whoop) {
          this.bounceWhoop(prevX, prevY, prevZ, curX, curY, curZ);
        } else {
          this.triggerCrash('collision');
        }
      } else if (Math.abs(curX) > this.bounds.x || Math.abs(curZ) > this.bounds.z) {
        if (whoop) {
          const s = this.flight.state;
          s.position.x = clamp(curX, -this.bounds.x + 0.05, this.bounds.x - 0.05);
          s.position.z = clamp(curZ, -this.bounds.z + 0.05, this.bounds.z - 0.05);
          if (Math.abs(curX) > this.bounds.x) s.velocity.x *= -0.55;
          if (Math.abs(curZ) > this.bounds.z) s.velocity.z *= -0.55;
          s.grounded = false;
        } else {
          this.triggerCrash('bounds');
        }
      } else {
        const water = this.terrain ? this.terrain.waterAt(curX, curZ) : null;
        if (water !== null && curY <= water + this.drone.collisionRadiusM + 0.04) {
          this.triggerCrash('water');
        } else if (
          this.flight.lastGroundImpact.verticalSpeed >= this.drone.groundCrashVy ||
          this.flight.lastGroundImpact.horizontalSpeed >= this.drone.groundCrashVh
        ) {
          if (whoop) {
            const s = this.flight.state;
            const impact = this.flight.lastGroundImpact;
            s.velocity.y = Math.max(s.velocity.y, Math.min(4, impact.verticalSpeed * 0.35));
            s.velocity.x *= -0.35;
            s.velocity.z *= -0.35;
            s.grounded = false;
          } else {
            this.triggerCrash('ground');
          }
        }
      }
    }

    const schoolGates = this.kind === 'school' && this.lessonRuntime !== null && this.routeGates.length > 0;
    if (((raceLike && this.phase === 'running') || schoolGates) && this.crashFadeRemaining <= 0) {
      this.processGateCrossings(prevX, prevY, prevZ, curX, curY, curZ);
    }

    if (this.kind === 'school' && this.lessonRuntime && !this.lessonCompleted) {
      this.lessonRuntime.update(dt, this.flight.state, this.armed, effectiveMode);
      if (this.lessonRuntime.completed) this.finishLesson();
    }

    this.lastThrottle = effectiveInput.throttle;
    this.updateTelemetry(effectiveMode);
  }

  private processGateCrossings(
    prevX: number,
    prevY: number,
    prevZ: number,
    curX: number,
    curY: number,
    curZ: number
  ): void {
    if (this.routeGates.length === 0) return;
    // Even if a single step somehow spans multiple gates, process in order.
    let guard = 0;
    while (guard++ < this.routeGates.length) {
      if (this.nextGateIndex >= this.routeGates.length) break;
      const gate = this.routeGates[this.nextGateIndex];
      const passed = evaluateGateCrossing(
        prevX,
        prevY,
        prevZ,
        curX,
        curY,
        curZ,
        gate,
        this.drone.collisionRadiusM,
        this.gateScratch
      );
      if (!passed) break;
      const index = this.nextGateIndex;
      if (this.kind === 'school') {
        if (!this.lessonRuntime) break;
        this.events.push({
          type: 'gatePassed',
          gateId: gate.id,
          gateIndex: index,
          lap: 1,
          elapsedMs: this.lessonRuntime.elapsed * 1000
        });
        this.nextGateIndex++;
        this.lessonRuntime.recordGatePassed(index);
        if (this.lessonRuntime.completed) {
          this.nextGateIndex = this.routeGates.length;
          this.finishLesson();
          break;
        }
        if (this.nextGateIndex >= this.routeGates.length) break;
        continue;
      }
      this.events.push({
        type: 'gatePassed',
        gateId: gate.id,
        gateIndex: index,
        lap: this.lap,
        elapsedMs: this.raceElapsed * 1000
      });
      this.nextGateIndex++;
      if (this.nextGateIndex >= this.routeGates.length) {
        this.completeLap();
        if (this.phase === 'finished') break;
      }
    }
  }

  private completeLap(): void {
    const lapTime = this.raceElapsed - this.lapStartElapsed;
    this.lapTimes.push(lapTime);
    const lapNumber = this.lap;
    const totalElapsedMs = this.raceElapsed * 1000;
    this.events.push({
      type: 'lapCompleted',
      lap: lapNumber,
      lapTimeMs: lapTime * 1000,
      totalElapsedMs
    });
    const laps = this.track?.laps ?? 1;
    if (lapNumber >= laps) {
      const lapTimesMs = this.lapTimes.map((t) => t * 1000);
      const bestLapMs = Math.min(...lapTimesMs);
      const totalMs = totalElapsedMs;
      const prevTotal = this.previousBest?.bestTotalMs ?? null;
      const prevLap = this.previousBest?.bestLapMs ?? null;
      const result: RaceResult = {
        trackId: this.track?.id ?? 'unknown',
        trackName: this.track?.name ?? 'Unknown Track',
        totalMs,
        lapTimesMs,
        bestLapMs,
        isTotalPB: prevTotal === null || totalMs < prevTotal,
        isLapPB: prevLap === null || bestLapMs < prevLap,
        kind: this.kind === 'test' ? 'test' : 'race'
      };
      this.result = result;
      this.phase = 'finished';
      this.armed = false;
      this.nextGateIndex = 0;
      this.events.push({ type: 'raceFinished', result });
    } else {
      this.lap = lapNumber + 1;
      this.lapStartElapsed = this.raceElapsed;
      this.nextGateIndex = 0;
    }
  }

  /** Used by retry/test setup if needed. */
  armForTest(throttle: number): boolean {
    return this.tryArm(throttle);
  }

  private sampleEnvironment(x: number, y: number, z: number): void {
    const e = this.environmentSample;
    if (!this.windEnabled && !this.turbulenceEnabled) {
      e.windX = 0;
      e.windY = 0;
      e.windZ = 0;
      e.turbulenceX = 0;
      e.turbulenceY = 0;
      e.turbulenceZ = 0;
      return;
    }
    this.windField.sample(x, y, z, this.simTime, this.terrain, e);
    if (!this.windEnabled) {
      e.windX = 0;
      e.windY = 0;
      e.windZ = 0;
    }
    if (!this.turbulenceEnabled) {
      e.turbulenceX = 0;
      e.turbulenceY = 0;
      e.turbulenceZ = 0;
    }
  }

  private updateTelemetry(mode: FlightMode): void {
    const s = this.flight.state;
    const t = this.telemetry;
    t.simTime = this.simTime;
    t.armed = this.armed;
    t.phase = this.phase;
    t.mode = this.lessonLockedMode ?? mode;
    t.throttle = this.lastThrottle;
    t.motorAverage = (s.motors[0] + s.motors[1] + s.motors[2] + s.motors[3]) / 4;
    t.speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z);
    t.altitude =
      s.position.y - (this.groundElevationAt(s.position.x, s.position.z) + this.drone.groundClearanceM);
    t.headingDeg = ((s.headingRad * 180) / Math.PI + 360) % 360;
    t.grounded = s.grounded;
    t.crashFadeRemaining = this.crashFadeRemaining;
    t.countdownRemaining = this.countdownRemaining;
    t.raceElapsedMs = this.raceElapsed * 1000;
    t.lap = this.lap;
    t.totalLaps = this.track?.laps ?? 0;
    t.nextGateIndex = this.nextGateIndex;
    const nextGate = this.routeGates[this.nextGateIndex] ?? null;
    t.nextGateId = nextGate ? nextGate.id : null;
    if (nextGate) {
      const dx = nextGate.x - s.position.x;
      const dy = gateApertureCenterY(nextGate) - s.position.y;
      const dz = nextGate.z - s.position.z;
      t.nextGateDistance = Math.hypot(dx, dy, dz);
    } else {
      t.nextGateDistance = null;
    }
    t.positionX = s.position.x;
    t.positionY = s.position.y;
    t.positionZ = s.position.z;
    t.velocityX = s.velocity.x;
    t.velocityY = s.velocity.y;
    t.velocityZ = s.velocity.z;
    t.result = this.result;
    const b = this.battery.state;
    t.batteryVoltageV = b.voltageV;
    t.batteryCellVoltageV = b.cellVoltageV;
    t.batteryCurrentA = b.currentA;
    t.batteryUsedMah = b.usedMah;
    t.batteryRemainingMah = b.remainingMah;
    t.batteryPercent = b.soc * 100;
    t.batteryWarning = b.warning;
    t.flightTimeSec = b.flightTimeSec;
    t.aircraftKind = this.drone.kind;
    t.airspeed = this.flight.airspeed;
    t.alphaDeg = (this.flight.alphaRad * 180) / Math.PI;
    t.stalled = this.flight.stalled;
    t.launched = this.flight.launched;
    const l = this.link.state;
    t.linkQuality = l.quality;
    t.linkRssiDbm = l.rssiDbm;
    t.linkDistanceM = l.distanceM;
    t.linkStatus = l.status;
    t.linkLineOfSight = l.lineOfSight;
    t.linkObstruction = l.obstruction;
    t.linkOccluderHits = l.occluderHits;
    t.linkDistanceRatio = Math.min(1, l.distanceM / this.link.range);
    t.failsafe = FAILSAFE_ENABLED && l.status === 'lost';
    t.returningHome = this.returningHome;
    const e = this.environmentSample;
    t.windX = e.windX;
    t.windY = e.windY;
    t.windZ = e.windZ;
    t.windSpeedMps = Math.hypot(e.windX, e.windZ);
    t.windDirDeg =
      t.windSpeedMps > 1e-6
        ? ((Math.atan2(e.windX, -e.windZ) * 180) / Math.PI + 360) % 360
        : 0;
    t.turbulenceMps = Math.hypot(e.turbulenceX, e.turbulenceY, e.turbulenceZ);
  }

  private lastThrottle = 0;

  /** Record the last commanded stick throttle for HUD, including when disarmed it reads 0. */
  setHudThrottle(throttle: number): void {
    this.lastThrottle = Math.max(0, Math.min(1, throttle));
  }

  drainEvents(): RunEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  nextGate(): GateObject | null {
    return this.routeGates[this.nextGateIndex] ?? null;
  }

  get gates(): GateObject[] {
    return this.routeGates;
  }

  getGroundCenterY(x = this.flight.state.position.x, z = this.flight.state.position.z): number {
    return this.groundElevationAt(x, z) + this.drone.groundClearanceM;
  }
}
