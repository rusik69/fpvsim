import type { FlightMode, FlightTuning } from '../data/schemas';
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

export const MASS = 0.62;
export const GRAVITY = 9.81;
export const MAX_TOTAL_THRUST = 34;
export const MAX_MOTOR_THRUST = 8.5;
export const MOTOR_ARM = 0.115;
export const K_YAW = 0.02;
export const MOTOR_TAU = 0.03;
export const INERTIA: Vec3 = { x: 0.0042, y: 0.007, z: 0.0042 };
export const LINEAR_DRAG_1 = 0.18;
export const LINEAR_DRAG_2 = 0.02;
export const ANGULAR_DRAG_1 = 0.015;
export const ANGULAR_DRAG_2 = 0.0015;
export const RATE_GAIN = 20;
export const ATTITUDE_GAIN = 10;
export const ATTITUDE_RATE_CAP = (600 * Math.PI) / 180;
export const ANGLE_MAX_TILT = (50 * Math.PI) / 180;
export const GROUND_CENTER_Y = 0.14;
export const FIXED_DT = 1 / 120;
export const MAX_STEPS_PER_FRAME = 6;

export const DEFAULT_FLIGHT_TUNING: FlightTuning = {
  rollPitchRate: 800,
  yawRate: 600,
  superRate: 0.35,
  expo: 0.55,
  deadband: 0.04
};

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

export interface DroneState {
  position: Vec3;
  velocity: Vec3;
  quaternion: Quat;
  angularVelocity: Vec3;
  motors: [number, number, number, number];
  grounded: boolean;
  headingRad: number;
}

export interface MotorGeometry {
  x: number;
  z: number;
  spin: number;
}

export const MOTOR_GEOMETRY: MotorGeometry[] = [
  { x: -MOTOR_ARM, z: -MOTOR_ARM, spin: 1 },
  { x: MOTOR_ARM, z: -MOTOR_ARM, spin: -1 },
  { x: -MOTOR_ARM, z: MOTOR_ARM, spin: -1 },
  { x: MOTOR_ARM, z: MOTOR_ARM, spin: 1 }
];

export function buildAllocationMatrix(): number[][] {
  const m = MOTOR_GEOMETRY.length;
  const b: number[][] = Array.from({ length: 4 }, () => new Array<number>(m).fill(0));
  for (let i = 0; i < m; i++) {
    const g = MOTOR_GEOMETRY[i];
    b[0][i] = MAX_MOTOR_THRUST;
    b[1][i] = -g.z * MAX_MOTOR_THRUST;
    b[2][i] = g.spin * K_YAW * MAX_MOTOR_THRUST;
    b[3][i] = g.x * MAX_MOTOR_THRUST;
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

export const ALLOCATION_MATRIX = buildAllocationMatrix();
export const ALLOCATION_INVERSE = invert4x4(ALLOCATION_MATRIX);

export function hoverThrottle(): number {
  return Math.sqrt((MASS * GRAVITY) / MAX_TOTAL_THRUST);
}

export function hoverMotorSpeed(): number {
  return Math.sqrt((MASS * GRAVITY) / MAX_TOTAL_THRUST);
}

export class FlightModel {
  readonly state: DroneState = {
    position: { x: 0, y: GROUND_CENTER_Y, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    quaternion: quat(),
    angularVelocity: { x: 0, y: 0, z: 0 },
    motors: [0, 0, 0, 0],
    grounded: true,
    headingRad: 0
  };

  private qHeading: Quat = quat();
  private qPitch: Quat = quat();
  private qRoll: Quat = quat();
  private qTilt: Quat = quat();
  private qTarget: Quat = quat();
  private qConj: Quat = quat();
  private qErr: Quat = quat();
  private tmpVec: Vec3 = { x: 0, y: 0, z: 0 };
  private thrustWorld: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly inv = ALLOCATION_INVERSE;
  private motorTarget: [number, number, number, number] = [0, 0, 0, 0];

  reset(x: number, z: number, yawDeg: number, y = GROUND_CENTER_Y): void {
    const s = this.state;
    s.position.x = x;
    s.position.y = y;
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
    s.grounded = y <= GROUND_CENTER_Y + 1e-9;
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

  step(input: SimInput, mode: FlightMode, tuning: FlightTuning, dt: number): void {
    const s = this.state;
    const throttle = clamp(input.throttle, 0, 1);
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

    const wx = s.angularVelocity.x;
    const wy = s.angularVelocity.y;
    const wz = s.angularVelocity.z;
    const omegaMag = Math.hypot(wx, wy, wz);
    const dragTx = -ANGULAR_DRAG_1 * wx - ANGULAR_DRAG_2 * omegaMag * wx;
    const dragTy = -ANGULAR_DRAG_1 * wy - ANGULAR_DRAG_2 * omegaMag * wy;
    const dragTz = -ANGULAR_DRAG_1 * wz - ANGULAR_DRAG_2 * omegaMag * wz;

    const desiredThrust = MAX_TOTAL_THRUST * throttle * throttle;
    // Drag compensation is the torque that cancels physical drag; the
    // physical drag torque itself has the opposite sign (dragTx below).
    const compX = -dragTx;
    const compY = -dragTy;
    const compZ = -dragTz;
    const tauX = INERTIA.x * RATE_GAIN * (cmdX - wx) + compX;
    const tauY = INERTIA.y * RATE_GAIN * (cmdY - wy) + compY;
    const tauZ = INERTIA.z * RATE_GAIN * (cmdZ - wz) + compZ;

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

    const alpha = 1 - Math.exp(-dt / MOTOR_TAU);
    for (let i = 0; i < 4; i++) {
      s.motors[i] += (this.motorTarget[i] - s.motors[i]) * alpha;
    }

    let thrustSum = 0;
    let torqueX = 0;
    let torqueY = 0;
    let torqueZ = 0;
    for (let i = 0; i < 4; i++) {
      const g = MOTOR_GEOMETRY[i];
      const speed = s.motors[i];
      const f = MAX_MOTOR_THRUST * speed * speed;
      thrustSum += f;
      torqueX += -g.z * f;
      torqueY += g.spin * K_YAW * f;
      torqueZ += g.x * f;
    }

    // Translational dynamics.
    rotateVec(s.quaternion, 0, thrustSum, 0, this.thrustWorld);
    const vx = s.velocity.x;
    const vy = s.velocity.y;
    const vz = s.velocity.z;
    const speed = Math.hypot(vx, vy, vz);
    const linDragScale = LINEAR_DRAG_1 + LINEAR_DRAG_2 * speed;
    const ax = (this.thrustWorld.x - linDragScale * vx) / MASS;
    const ay = (this.thrustWorld.y - linDragScale * vy) / MASS - GRAVITY;
    const az = (this.thrustWorld.z - linDragScale * vz) / MASS;
    s.velocity.x = vx + ax * dt;
    s.velocity.y = vy + ay * dt;
    s.velocity.z = vz + az * dt;

    s.position.x += s.velocity.x * dt;
    s.position.y += s.velocity.y * dt;
    s.position.z += s.velocity.z * dt;

    // Rotational dynamics.
    s.angularVelocity.x = wx + ((torqueX + dragTx) / INERTIA.x) * dt;
    s.angularVelocity.y = wy + ((torqueY + dragTy) / INERTIA.y) * dt;
    s.angularVelocity.z = wz + ((torqueZ + dragTz) / INERTIA.z) * dt;
    quatIntegrateBodyRate(
      s.quaternion,
      s.angularVelocity.x,
      s.angularVelocity.y,
      s.angularVelocity.z,
      dt
    );
    this.updateHeading(s.headingRad);

    // Analytic ground at y=0: sphere rests with centre at 0.14 m.
    if (s.position.y <= GROUND_CENTER_Y) {
      s.position.y = GROUND_CENTER_Y;
      if (s.velocity.y < 0) s.velocity.y = 0;
      const damp = Math.exp(-12 * dt);
      s.velocity.x *= damp;
      s.velocity.z *= damp;
      s.grounded = s.velocity.y <= 1e-6;
    } else {
      s.grounded = false;
    }
  }

  currentTotalThrust(): number {
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const sp = this.state.motors[i];
      sum += MAX_MOTOR_THRUST * sp * sp;
    }
    return sum;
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
