import type { FlightMode, FlightTuning } from '../data/schemas';
import { getDefaultMultirotorSpec, type AircraftSpec, type MultirotorSpec } from '../content/aircraft';
import { CALM_ENVIRONMENT, type AircraftModel, type AircraftState, type FlightEnvironment, type GroundImpact, type SimInput } from './aircraft';
export type { SimInput, DroneState, AircraftState } from './aircraft';
import {
  clamp,
  DEG2RAD,
  quat,
  quatAxisAngle,
  quatConj,
  quatFromYawClockwise,
  quatIntegrateBodyRate,
  quatMul,
  rotateVec,
  rotateVecInverse,
  shapedRateDeg,
  smoothstep,
  applyExpo,
  type Quat,
  type Vec3
} from './math';

export const GRAVITY = 9.81;
export const ACRO_RATE_GAIN_P = 12;
export const ACRO_RATE_GAIN_I = 3;
export const ACRO_DRAG_FEEDFORWARD = 0.2;
export const ANGLE_RATE_GAIN = 20;
export const ANGLE_DRAG_FEEDFORWARD = 1.0;
export const ACRO_RATE_INTEGRAL_LIMIT = 0.75;
export const TURBULENCE_ANGULAR_GAIN = 0.18;
const MOTOR_YAW_AUTHORITY_SCALE = 3;
export const RATE_GAIN = ANGLE_RATE_GAIN;
export const ATTITUDE_GAIN = 10;
export const ATTITUDE_RATE_CAP = (600 * Math.PI) / 180;
export const ANGLE_MAX_TILT = (50 * Math.PI) / 180;
export const GROUND_CRASH_VY = 2.5;
export const GROUND_CRASH_VH = 6.0;
export const MAX_ANGULAR_SPEED = 60;
export const FIXED_DT = 1 / 120;
export const MAX_STEPS_PER_FRAME = 6;

export const DEFAULT_FLIGHT_TUNING: FlightTuning = {
  rollPitchRate: 800,
  yawRate: 600,
  superRate: 0.35,
  expo: 0.55,
  deadband: 0.04
};

function isFiniteState(...values: number[]): boolean {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

export interface MotorGeometry {
  x: number;
  z: number;
  spin: number;
}

export function buildMotorGeometry(spec: MultirotorSpec): MotorGeometry[] {
  const arm = spec.armM;
  return [
    { x: -arm, z: -arm, spin: 1 },
    { x: arm, z: -arm, spin: -1 },
    { x: -arm, z: arm, spin: -1 },
    { x: arm, z: arm, spin: 1 }
  ];
}

export function buildAllocationMatrix(spec: MultirotorSpec, geometry: MotorGeometry[] = buildMotorGeometry(spec)): number[][] {
  const m = geometry.length;
  const b: number[][] = Array.from({ length: 4 }, () => new Array<number>(m).fill(0));
  const perMotor = spec.maxThrustPerMotorN;
  for (let i = 0; i < m; i++) {
    const g = geometry[i];
    b[0][i] = perMotor;
    b[1][i] = -g.z * perMotor;
    b[2][i] = g.spin * spec.yawTorqueCoeff * MOTOR_YAW_AUTHORITY_SCALE * perMotor;
    b[3][i] = g.x * perMotor;
  }
  return b;
}

export function invert4x4(matrix: number[][]): number[][] {
  const n = 4;
  const a = matrix.map((row, i) => [...row, ...[0, 1, 2, 3].map((j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) throw new Error('Allocation matrix is singular');
    if (pivot !== col) [a[pivot], a[col]] = [a[col], a[pivot]];
    const div = a[col][col];
    for (let j = 0; j < 2 * n; j++) a[col][j] /= div;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const f = a[row][col];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[row][j] -= f * a[col][j];
    }
  }
  return a.map((row) => row.slice(n));
}

export function hoverThrottleFor(spec: AircraftSpec): number {
  return Math.sqrt((spec.massKg * GRAVITY) / spec.maxThrustN);
}

export function hoverMotorSpeedFor(spec: AircraftSpec): number {
  return Math.sqrt((spec.massKg * GRAVITY) / spec.maxThrustN);
}

/** Euler gyroscopic torque -omega x (I omega) for body rates `w` and diagonal inertia. */
export function gyroscopicTorque(
  w: { x: number; y: number; z: number },
  inertia: { x: number; y: number; z: number },
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }
): { x: number; y: number; z: number } {
  const wx = w.x;
  const wy = w.y;
  const wz = w.z;
  out.x = -(wy * inertia.z * wz - wz * inertia.y * wy);
  out.y = -(wz * inertia.x * wx - wx * inertia.z * wz);
  out.z = -(wx * inertia.y * wy - wy * inertia.x * wx);
  return out;
}

export class FlightModel implements AircraftModel {
  readonly spec: MultirotorSpec;
  readonly state: AircraftState;
  lastGroundImpact: GroundImpact = {
    verticalSpeed: 0,
    horizontalSpeed: 0
  };
  airspeed = 0;
  alphaRad = 0;
  stalled = false;
  launched = false;
  groundAt: (x: number, z: number) => number = () => 0;

  private qHeading: Quat = quat();
  private qPitch: Quat = quat();
  private qRoll: Quat = quat();
  private qTilt: Quat = quat();
  private qTarget: Quat = quat();
  private qConj: Quat = quat();
  private qErr: Quat = quat();
  private tmpVec: Vec3 = { x: 0, y: 0, z: 0 };
  private thrustWorld: Vec3 = { x: 0, y: 0, z: 0 };
  private bodyAir: Vec3 = { x: 0, y: 0, z: 0 };
  private bodyDrag: Vec3 = { x: 0, y: 0, z: 0 };
  private dragWorld: Vec3 = { x: 0, y: 0, z: 0 };
  private gyroTorque: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly motorGeometry: MotorGeometry[];
  private readonly inv: number[][];
  private motorTarget: [number, number, number, number] = [0, 0, 0, 0];
  private activePowerScale = 1;
  private activeAdvanceScale = 1;
  private guardPos = { x: 0, y: 0, z: 0 };
  private guardVel = { x: 0, y: 0, z: 0 };
  private guardQuat = { x: 0, y: 0, z: 0, w: 1 };
  private guardOmega = { x: 0, y: 0, z: 0 };
  private guardMotors: [number, number, number, number] = [0, 0, 0, 0];
  private acroIntegral: Vec3 = { x: 0, y: 0, z: 0 };
  private lastRateMode: FlightMode | null = null;
  private lastStepThrottle = 0;
  private yawKickTorque = 0;

  constructor(spec: MultirotorSpec = getDefaultMultirotorSpec()) {
    this.spec = spec;
    this.motorGeometry = buildMotorGeometry(spec);
    this.inv = invert4x4(buildAllocationMatrix(spec, this.motorGeometry));
    const groundY = spec.groundClearanceM;
    this.state = {
      position: { x: 0, y: groundY, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
      quaternion: quat(),
      angularVelocity: { x: 0, y: 0, z: 0 },
      motors: [0, 0, 0, 0],
      grounded: true,
      headingRad: 0
    };
  }

  reset(x: number, z: number, yawDeg: number, y?: number): void {
    this.clearRateIntegrator();
    this.lastRateMode = null;
    this.lastStepThrottle = 0;
    this.yawKickTorque = 0;
    this.lastGroundImpact.verticalSpeed = 0;
    this.lastGroundImpact.horizontalSpeed = 0;
    this.activePowerScale = 1;
    this.activeAdvanceScale = 1;
    const s = this.state;
    const resetY = y ?? this.groundAt(x, z) + this.spec.groundClearanceM;
    s.position.x = x;
    s.position.y = resetY;
    s.position.z = z;
    s.velocity.x = 0;
    s.velocity.y = 0;
    s.velocity.z = 0;
    quatFromYawClockwise((yawDeg * Math.PI) / 180, s.quaternion);
    s.angularVelocity.x = 0;
    s.angularVelocity.y = 0;
    s.angularVelocity.z = 0;
    s.motors[0] = 0;
    s.motors[1] = 0;
    s.motors[2] = 0;
    s.motors[3] = 0;
    s.grounded = resetY <= this.groundAt(x, z) + this.spec.groundClearanceM + 1e-9;
    s.headingRad = (yawDeg * Math.PI) / 180;
  }

  setQuaternion(q: Quat): void {
    const s = this.state;
    s.quaternion.x = q.x;
    s.quaternion.y = q.y;
    s.quaternion.z = q.z;
    s.quaternion.w = q.w;
    this.updateHeading(0);
  }

  private updateHeading(fallback: number): void {
    const s = this.state;
    rotateVec(s.quaternion, 0, 0, -1, this.tmpVec);
    const horiz = Math.hypot(this.tmpVec.x, this.tmpVec.z);
    if (horiz > 0.1) {
      s.headingRad = Math.atan2(this.tmpVec.x, -this.tmpVec.z);
    } else {
      s.headingRad = fallback;
    }
  }

  /** Pure attitude-hold rate command for Angle mode (roll/pitch only). */
  private angleAttitudeRate(
    rollTilt: number,
    pitchTilt: number,
    out: { x: number; z: number }
  ): void {
    const s = this.state;
    quatFromYawClockwise(s.headingRad, this.qHeading);
    quatAxisAngle(1, 0, 0, -pitchTilt, this.qPitch);
    quatAxisAngle(0, 0, 1, -rollTilt, this.qRoll);
    quatMul(this.qPitch, this.qRoll, this.qTilt);
    quatMul(this.qHeading, this.qTilt, this.qTarget);
    quatConj(s.quaternion, this.qConj);
    quatMul(this.qConj, this.qTarget, this.qErr);
    let ex = this.qErr.x;
    let ey = this.qErr.y;
    let ez = this.qErr.z;
    let ew = this.qErr.w;
    if (ew < 0) {
      ex = -ex;
      ey = -ey;
      ez = -ez;
      ew = -ew;
    }
    const vLen = Math.hypot(ex, ey, ez);
    if (vLen < 1e-8) {
      out.x = 0;
      out.z = 0;
      return;
    }
    const angle = 2 * Math.atan2(vLen, ew);
    const mag = Math.min(ATTITUDE_GAIN * angle, ATTITUDE_RATE_CAP);
    out.x = (ex / vLen) * mag;
    out.z = (ez / vLen) * mag;
  }

  step(
    input: SimInput,
    mode: FlightMode,
    tuning: FlightTuning,
    dt: number,
    powerScale = 1,
    env: FlightEnvironment = CALM_ENVIRONMENT
  ): void {
    this.lastGroundImpact.verticalSpeed = 0;
    this.lastGroundImpact.horizontalSpeed = 0;
    const spec = this.spec;
    const s = this.state;
    const gp = this.guardPos;
    const gv = this.guardVel;
    const gq = this.guardQuat;
    const gw = this.guardOmega;
    const gm = this.guardMotors;
    gp.x = s.position.x; gp.y = s.position.y; gp.z = s.position.z;
    gv.x = s.velocity.x; gv.y = s.velocity.y; gv.z = s.velocity.z;
    gq.x = s.quaternion.x; gq.y = s.quaternion.y; gq.z = s.quaternion.z; gq.w = s.quaternion.w;
    gw.x = s.angularVelocity.x; gw.y = s.angularVelocity.y; gw.z = s.angularVelocity.z;
    gm[0] = s.motors[0]; gm[1] = s.motors[1]; gm[2] = s.motors[2];     gm[3] = s.motors[3];
    const prevX = s.position.x;
    const prevY = s.position.y;
    const prevZ = s.position.z;
    const scale = clamp(powerScale, 0, 1);
    this.activePowerScale = scale;
    const throttle = clamp(input.throttle, 0, 1);
    const throttleStep = throttle - this.lastStepThrottle;
    this.lastStepThrottle = throttle;
    this.yawKickTorque =
      Math.abs(throttleStep) > 0.5
        ? -Math.sign(throttleStep) * spec.yawTorqueCoeff * spec.maxThrustPerMotorN * 0.5
        : 0;
    const rawRoll = clamp(input.rawRoll ?? input.roll, -1, 1);
    const rawPitch = clamp(input.rawPitch ?? input.pitch, -1, 1);
    const rawYaw = clamp(input.rawYaw ?? input.yaw, -1, 1);
    const rollStick = clamp(input.roll, -1, 1);
    const pitchStick = clamp(input.pitch, -1, 1);
    const yawStick = clamp(input.yaw, -1, 1);

    const expo = tuning.expo;
    const superRate = tuning.superRate;
    const rollRate = shapedRateDeg(rollStick, tuning.rollPitchRate, superRate, expo) * DEG2RAD;
    const pitchRate = shapedRateDeg(pitchStick, tuning.rollPitchRate, superRate, expo) * DEG2RAD;
    const yawRate = shapedRateDeg(yawStick, tuning.yawRate, superRate, expo) * DEG2RAD;

    const acroRoll = -rollRate; // body +Z is back; roll right = -Z
    const acroPitch = -pitchRate; // body +X right; pitch forward (nose down) = -X
    const acroYaw = -yawRate; // yaw right = -Y

    let cmdX = acroPitch;
    let cmdY = acroYaw;
    let cmdZ = acroRoll;

    if (mode === 'angle' || mode === 'horizon') {
      const tiltRoll = ANGLE_MAX_TILT * applyExpo(rawRoll, expo);
      const tiltPitch = ANGLE_MAX_TILT * applyExpo(rawPitch, expo);
      const angleRate = { x: 0, z: 0 };
      this.angleAttitudeRate(tiltRoll, tiltPitch, angleRate);
      if (mode === 'angle') {
        cmdX = angleRate.x;
        cmdZ = angleRate.z;
      } else {
        const mag = Math.hypot(rawRoll, rawPitch);
        const w = 1 - smoothstep(0.6, 0.9, mag);
        cmdX = w * angleRate.x + (1 - w) * acroPitch;
        cmdZ = w * angleRate.z + (1 - w) * acroRoll;
      }
      cmdY = acroYaw;
    }

    const inertia = spec.inertia;
    const wx = s.angularVelocity.x;
    const wy = s.angularVelocity.y;
    const wz = s.angularVelocity.z;
    const omegaMag = Math.hypot(wx, wy, wz);
    const dragRate = spec.angularDrag1 + spec.angularDrag2 * omegaMag;
    const dragTx = -inertia.x * dragRate * wx;
    const dragTy = -inertia.y * dragRate * wy;
    const dragTz = -inertia.z * dragRate * wz;
    gyroscopicTorque(s.angularVelocity, inertia, this.gyroTorque);

    const desiredThrust = spec.maxThrustN * throttle * throttle;
    // Drag compensation is the torque that opposes physical drag; the
    // physical drag torque itself has the opposite sign (dragTx below).
    const compX = -dragTx;
    const compY = -dragTy;
    const compZ = -dragTz;
    if (this.lastRateMode !== mode) {
      this.clearRateIntegrator();
      this.lastRateMode = mode;
    }
    if (scale <= 0) this.clearRateIntegrator();
    const acro = mode === 'acro';
    const errX = cmdX - wx;
    const errY = cmdY - wy;
    const errZ = cmdZ - wz;
    let tauX: number;
    let tauY: number;
    let tauZ: number;
    if (acro) {
      if (scale > 0) {
        this.acroIntegral.x = clamp(
          this.acroIntegral.x + ACRO_RATE_GAIN_I * errX * dt,
          -ACRO_RATE_INTEGRAL_LIMIT,
          ACRO_RATE_INTEGRAL_LIMIT
        );
        this.acroIntegral.y = clamp(
          this.acroIntegral.y + ACRO_RATE_GAIN_I * errY * dt,
          -ACRO_RATE_INTEGRAL_LIMIT,
          ACRO_RATE_INTEGRAL_LIMIT
        );
        this.acroIntegral.z = clamp(
          this.acroIntegral.z + ACRO_RATE_GAIN_I * errZ * dt,
          -ACRO_RATE_INTEGRAL_LIMIT,
          ACRO_RATE_INTEGRAL_LIMIT
        );
      }
      const iGain = ACRO_RATE_GAIN_P * ACRO_RATE_GAIN_I;
      const dragComp = 1 - ACRO_DRAG_FEEDFORWARD;
      tauX =
        inertia.x * (ACRO_RATE_GAIN_P * errX + iGain * this.acroIntegral.x) +
        dragComp * compX;
      tauY =
        inertia.y * (ACRO_RATE_GAIN_P * errY + iGain * this.acroIntegral.y) +
        dragComp * compY;
      tauZ =
        inertia.z * (ACRO_RATE_GAIN_P * errZ + iGain * this.acroIntegral.z) +
        dragComp * compZ;
    } else {
      tauX = inertia.x * ANGLE_RATE_GAIN * errX + ANGLE_DRAG_FEEDFORWARD * compX;
      tauY = inertia.y * ANGLE_RATE_GAIN * errY + ANGLE_DRAG_FEEDFORWARD * compY;
      tauZ = inertia.z * ANGLE_RATE_GAIN * errZ + ANGLE_DRAG_FEEDFORWARD * compZ;
    }

    const w0 = desiredThrust;
    const w1 = tauX;
    const w2 = tauY;
    const w3 = tauZ;
    for (let i = 0; i < 4; i++) {
      const row = this.inv[i];
      const u = row[0] * w0 + row[1] * w1 + row[2] * w2 + row[3] * w3;
      const clamped = clamp(u, 0, 1);
      this.motorTarget[i] = Math.sqrt(clamped);
    }

    const inertiaSpoolScale = 1 + 1.2 * Math.min(1, spec.inertia.x / 0.006);
    const alpha = 1 - Math.exp(-dt / (spec.motorTauS * inertiaSpoolScale));
    for (let i = 0; i < 4; i++) {
      s.motors[i] += (this.motorTarget[i] - s.motors[i]) * alpha;
    }

    // Advance ratio reduces propeller thrust as forward body airspeed rises.
    const vx = s.velocity.x;
    const vy = s.velocity.y;
    const vz = s.velocity.z;
    const airX = vx - env.windX;
    const airY = vy - env.windY;
    const airZ = vz - env.windZ;
    rotateVecInverse(s.quaternion, airX, airY, airZ, this.bodyAir);
    const airSpeed = Math.hypot(this.bodyAir.x, this.bodyAir.y, this.bodyAir.z);
    const advanceRatio = clamp(Math.hypot(this.bodyAir.x, this.bodyAir.z) / 25, 0, 1);
    const advanceScale = 1 - 0.12 * advanceRatio * advanceRatio;
    this.activeAdvanceScale = advanceScale;

    let thrustSum = 0;
    let torqueX = 0;
    let torqueY = 0;
    let torqueZ = 0;
    for (let i = 0; i < 4; i++) {
      const g = this.motorGeometry[i];
      const speed = s.motors[i];
      const f = spec.maxThrustPerMotorN * speed * speed * scale * advanceScale;
      thrustSum += f;
      torqueX += -g.z * f;
      torqueY += g.spin * spec.yawTorqueCoeff * MOTOR_YAW_AUTHORITY_SCALE * f;
      torqueZ += g.x * f;
    }

    // Translational dynamics relative to the surrounding air parcel.
    rotateVec(s.quaternion, 0, thrustSum, 0, this.thrustWorld);
    const linDragScale = spec.linearDrag + spec.quadraticDrag * airSpeed;
    this.bodyDrag.x = -linDragScale * this.bodyAir.x * 1.8;
    this.bodyDrag.y = -linDragScale * this.bodyAir.y;
    this.bodyDrag.z = -linDragScale * this.bodyAir.z * 1.35;
    rotateVec(s.quaternion, this.bodyDrag.x, this.bodyDrag.y, this.bodyDrag.z, this.dragWorld);
    const mass = spec.massKg;
    const ax = (this.thrustWorld.x + this.dragWorld.x) / mass;
    const ay = (this.thrustWorld.y + this.dragWorld.y) / mass - GRAVITY;
    const az = (this.thrustWorld.z + this.dragWorld.z) / mass;
    s.velocity.x = vx + ax * dt;
    s.velocity.y = vy + ay * dt;
    s.velocity.z = vz + az * dt;

    s.position.x += s.velocity.x * dt;
    s.position.y += s.velocity.y * dt;
    s.position.z += s.velocity.z * dt;

    const preClampVy = s.velocity.y;
    const preClampHorizontal = Math.hypot(s.velocity.x, s.velocity.z);

    // Rotational dynamics.
    s.angularVelocity.x =
      wx +
      ((torqueX + dragTx + this.gyroTorque.x) / inertia.x + env.turbulenceX * TURBULENCE_ANGULAR_GAIN) *
        dt;
    s.angularVelocity.y =
      wy +
      ((torqueY + this.yawKickTorque + dragTy + this.gyroTorque.y) / inertia.y +
        env.turbulenceY * TURBULENCE_ANGULAR_GAIN) *
        dt;
    s.angularVelocity.z =
      wz +
      ((torqueZ + dragTz + this.gyroTorque.z) / inertia.z + env.turbulenceZ * TURBULENCE_ANGULAR_GAIN) *
        dt;
    const newOmegaMag = Math.hypot(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z);
    if (newOmegaMag > MAX_ANGULAR_SPEED) {
      const k = MAX_ANGULAR_SPEED / newOmegaMag;
      s.angularVelocity.x *= k;
      s.angularVelocity.y *= k;
      s.angularVelocity.z *= k;
    }
    quatIntegrateBodyRate(
      s.quaternion,
      s.angularVelocity.x,
      s.angularVelocity.y,
      s.angularVelocity.z,
      dt
    );
    this.updateHeading(s.headingRad);

    // Analytic terrain contact: the sphere rests with centre at clearance above the surface.
    const groundY = this.groundAt(s.position.x, s.position.z) + spec.groundClearanceM;
    const prevGroundY = this.groundAt(prevX, prevZ) + spec.groundClearanceM;
    if (s.position.y <= groundY) {
      if (prevY > prevGroundY + 1e-6 && preClampVy < 0) {
        this.lastGroundImpact.verticalSpeed = -preClampVy;
        this.lastGroundImpact.horizontalSpeed = preClampHorizontal;
      }
      s.position.y = groundY;
      if (s.velocity.y < 0) s.velocity.y = 0;
      const damp = Math.exp(-12 * dt);
      s.velocity.x *= damp;
      s.velocity.z *= damp;
      s.grounded = s.velocity.y <= 1e-6;
    } else {
      s.grounded = false;
    }

    if (
      !isFiniteState(s.position.x, s.position.y, s.position.z) ||
      !isFiniteState(s.velocity.x, s.velocity.y, s.velocity.z) ||
      !isFiniteState(s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w) ||
      !isFiniteState(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z) ||
      !isFiniteState(s.motors[0], s.motors[1], s.motors[2], s.motors[3])
    ) {
      s.position.x = gp.x;
      s.position.y = gp.y;
      s.position.z = gp.z;
      s.velocity.x = gv.x;
      s.velocity.y = gv.y;
      s.velocity.z = gv.z;
      s.quaternion.x = gq.x;
      s.quaternion.y = gq.y;
      s.quaternion.z = gq.z;
      s.quaternion.w = gq.w;
      s.angularVelocity.x = gw.x;
      s.angularVelocity.y = gw.y;
      s.angularVelocity.z = gw.z;
      s.motors[0] = gm[0];
      s.motors[1] = gm[1];
      s.motors[2] = gm[2];
      s.motors[3] = gm[3];
      this.lastGroundImpact.verticalSpeed = 0;
      this.lastGroundImpact.horizontalSpeed = 0;
    }
  }

  private clearRateIntegrator(): void {
    this.acroIntegral.x = 0;
    this.acroIntegral.y = 0;
    this.acroIntegral.z = 0;
  }

  currentTotalThrust(): number {
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const sp = this.state.motors[i];
      sum += this.spec.maxThrustPerMotorN * sp * sp * this.activePowerScale;
    }
    return sum * this.activeAdvanceScale;
  }

  /** Body axes in world coordinates (scratch output must not alias). */
  bodyRight(out: Vec3): Vec3 {
    return rotateVec(this.state.quaternion, 1, 0, 0, out);
  }

  bodyUp(out: Vec3): Vec3 {
    return rotateVec(this.state.quaternion, 0, 1, 0, out);
  }

  bodyForward(out: Vec3): Vec3 {
    return rotateVec(this.state.quaternion, 0, 0, -1, out);
  }

  worldToBody(vx: number, vy: number, vz: number, out: Vec3): Vec3 {
    return rotateVecInverse(this.state.quaternion, vx, vy, vz, out);
  }
}
