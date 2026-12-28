import type { FlightMode, FlightTuning } from '../data/schemas';
import type { AircraftSpec } from '../content/aircraft';
import { FlightModel } from './flight';
import { WingFlightModel } from './wingFlight';
import type { Quat, Vec3 } from './math';

export interface SimInput {
  throttle: number;
  roll: number;
  pitch: number;
  yaw: number;
  rawRoll?: number;
  rawPitch?: number;
  rawYaw?: number;
  rawThrottle?: number;
}

export interface FlightEnvironment {
  windX: number;
  windY: number;
  windZ: number;
  turbulenceX: number;
  turbulenceY: number;
  turbulenceZ: number;
}

export const CALM_ENVIRONMENT: FlightEnvironment = {
  windX: 0,
  windY: 0,
  windZ: 0,
  turbulenceX: 0,
  turbulenceY: 0,
  turbulenceZ: 0
};

export interface AircraftState {
  position: Vec3;
  velocity: Vec3;
  quaternion: Quat;
  angularVelocity: Vec3;
  motors: [number, number, number, number];
  grounded: boolean;
  headingRad: number;
}

export type DroneState = AircraftState;

export interface GroundImpact {
  verticalSpeed: number;
  horizontalSpeed: number;
}

export interface AircraftModel {
  readonly state: AircraftState;
  lastGroundImpact: GroundImpact;
  /** Terrain elevation under a world x/z point; defaults to a flat y = 0. */
  groundAt: (x: number, z: number) => number;
  airspeed: number;
  alphaRad: number;
  stalled: boolean;
  launched: boolean;
  step(
    input: SimInput,
    mode: FlightMode,
    tuning: FlightTuning,
    dt: number,
    powerScale?: number,
    env?: FlightEnvironment
  ): void;
  reset(x: number, z: number, yawDeg: number, y?: number): void;
  setQuaternion(q: Quat): void;
  currentTotalThrust(): number;
  bodyRight(out: Vec3): Vec3;
  bodyUp(out: Vec3): Vec3;
  bodyForward(out: Vec3): Vec3;
  worldToBody(vx: number, vy: number, vz: number, out: Vec3): Vec3;
}

export function createAircraftModel(spec: AircraftSpec): AircraftModel {
  return spec.kind === 'wing' ? new WingFlightModel(spec) : new FlightModel(spec);
}
