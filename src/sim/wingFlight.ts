import type { FlightMode, FlightTuning } from '../data/schemas';
import type { WingSpec } from '../content/aircraft';
import { CALM_ENVIRONMENT, type AircraftModel, type AircraftState, type FlightEnvironment, type GroundImpact, type SimInput } from './aircraft';
import { GRAVITY, gyroscopicTorque } from './flight';
import {
  applyExpo,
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
  type Quat,
  type Vec3
} from './math';

export const MAX_WING_ANGULAR_SPEED = 40;
export const WING_MAX_BANK = (60 * Math.PI) / 180;
export const WING_MAX_PITCH = (25 * Math.PI) / 180;
export const WING_RATE_GAIN = 8;
export const WING_TURBULENCE_GAIN = 0.12;
export const WING_YAW_STABILITY = 2.8;
export const WING_ADVERSE_YAW = 0.55;
export const WING_COORDINATION_YAW = 1.4;
export const WING_THERMAL_GAIN = 0.35;
export const WING_STALL_BUFFET_GAIN = 0.25;
const AIR_DENSITY = 1.225;

function isFiniteState(...values: number[]): boolean {
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) return false;
  }
  return true;
}

export class WingFlightModel implements AircraftModel {
  readonly spec: WingSpec;
  readonly state: AircraftState;
  lastGroundImpact: GroundImpact = { verticalSpeed: 0, horizontalSpeed: 0 };
  airspeed = 0;
  alphaRad = 0;
  stalled = false;
  launched = false;
  groundAt: (x: number, z: number) => number = () => 0;

  private relaunchLocked = false;
  private launchAssist = false;
  private activeThrottle = 0;
  private activePowerScale = 1;

  private qHeading: Quat = quat();
  private qPitch: Quat = quat();
  private qRoll: Quat = quat();
  private qTilt: Quat = quat();
  private qTarget: Quat = quat();
  private qConj: Quat = quat();
  private qErr: Quat = quat();
  private angleRate = { x: 0, y: 0, z: 0 };
  private tmpBodyVel: Vec3 = { x: 0, y: 0, z: 0 };
  private tmpRight: Vec3 = { x: 0, y: 0, z: 0 };
  private tmpUp: Vec3 = { x: 0, y: 0, z: 0 };
  private tmpForward: Vec3 = { x: 0, y: 0, z: 0 };
  private gyroTorque: Vec3 = { x: 0, y: 0, z: 0 };

  private guardPos = { x: 0, y: 0, z: 0 };
  private guardVel = { x: 0, y: 0, z: 0 };
  private guardQuat = { x: 0, y: 0, z: 0, w: 1 };
  private guardOmega = { x: 0, y: 0, z: 0 };
  private guardMotors: [number, number, number, number] = [0, 0, 0, 0];
  private guardGrounded = true;
  private guardHeading = 0;
  private guardLaunched = false;
  private guardRelaunchLocked = false;
  private guardLaunchAssist = false;
  private buffetPhase = 0;

  constructor(spec: WingSpec) {
    this.spec = spec;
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
    this.lastGroundImpact.verticalSpeed = 0;
    this.lastGroundImpact.horizontalSpeed = 0;
    this.airspeed = 0;
    this.alphaRad = 0;
    this.stalled = false;
    this.launched = false;
    this.relaunchLocked = false;
    this.launchAssist = false;
    this.activeThrottle = 0;
    this.activePowerScale = 1;
    this.buffetPhase = 0;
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
    rotateVec(s.quaternion, 0, 0, -1, this.tmpForward);
    const horiz = Math.hypot(this.tmpForward.x, this.tmpForward.z);
    if (horiz > 0.1) {
      s.headingRad = Math.atan2(this.tmpForward.x, -this.tmpForward.z);
    } else {
      s.headingRad = fallback;
    }
  }

  private angleAttitudeRate(rollTilt: number, pitchTilt: number): void {
    const s = this.state;
    const spec = this.spec;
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
      this.angleRate.x = 0;
      this.angleRate.y = 0;
      this.angleRate.z = 0;
      return;
    }
    const angle = 2 * Math.atan2(vLen, ew);
    const mag = 6 * angle;
    const rollCap = spec.rollRateDegS * DEG2RAD;
    const pitchCap = spec.pitchRateDegS * DEG2RAD;
    const yawCap = spec.yawRateDegS * DEG2RAD;
    this.angleRate.x = clamp((ex / vLen) * mag, -pitchCap, pitchCap);
    this.angleRate.y = clamp((ey / vLen) * mag, -yawCap, yawCap);
    this.angleRate.z = clamp((ez / vLen) * mag, -rollCap, rollCap);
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
    gm[0] = s.motors[0]; gm[1] = s.motors[1]; gm[2] = s.motors[2]; gm[3] = s.motors[3];
    this.guardGrounded = s.grounded;
    this.guardHeading = s.headingRad;
    this.guardLaunched = this.launched;
    this.guardRelaunchLocked = this.relaunchLocked;
    this.guardLaunchAssist = this.launchAssist;

    const scale = clamp(powerScale, 0, 1);
    this.activePowerScale = scale;
    const throttle = clamp(input.throttle, 0, 1);
    this.activeThrottle = throttle;
    const rawRoll = clamp(input.rawRoll ?? input.roll, -1, 1);
    const rawPitch = clamp(input.rawPitch ?? input.pitch, -1, 1);
    const rollStick = clamp(input.roll, -1, 1);
    const pitchStick = clamp(input.pitch, -1, 1);
    const yawStick = clamp(input.yaw, -1, 1);

    s.motors[0] = throttle;
    s.motors[1] = throttle;
    s.motors[2] = throttle;
    s.motors[3] = throttle;

    if (s.grounded) {
      if (throttle < 0.1) this.relaunchLocked = false;
      if (throttle >= 0.45 && !this.relaunchLocked) {
        rotateVec(s.quaternion, 0, 0, -1, this.tmpForward);
        s.velocity.x = this.tmpForward.x * spec.launchSpeedMs;
        s.velocity.y = this.tmpForward.y * spec.launchSpeedMs + 1.2;
        s.velocity.z = this.tmpForward.z * spec.launchSpeedMs;
        s.grounded = false;
        this.launched = true;
        this.launchAssist = true;
        this.airspeed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z);
        this.alphaRad = 0;
        this.stalled = false;
      } else {
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.velocity.z = 0;
        s.angularVelocity.x = 0;
        s.angularVelocity.y = 0;
        s.angularVelocity.z = 0;
        s.position.y = this.groundAt(s.position.x, s.position.z) + spec.groundClearanceM;
        this.airspeed = 0;
        this.alphaRad = 0;
        this.stalled = false;
        return;
      }
    }

    // Aerodynamics relative to the local air mass.
    const groundVx = s.velocity.x;
    const groundVy = s.velocity.y;
    const groundVz = s.velocity.z;
    const vx0 = groundVx - env.windX;
    const vy0 = groundVy - env.windY;
    const vz0 = groundVz - env.windZ;
    const V = Math.hypot(vx0, vy0, vz0);
    rotateVecInverse(s.quaternion, vx0, vy0, vz0, this.tmpBodyVel);
    const fwd = Math.max(0.1, -this.tmpBodyVel.z);
    const alpha = Math.atan2(-this.tmpBodyVel.y, fwd);
    const beta = Math.atan2(this.tmpBodyVel.x, fwd);
    const qdyn = 0.5 * AIR_DENSITY * V * V;
    const stalled = V < spec.stallSpeedMs || Math.abs(alpha) > spec.stallAlphaRad;
    const clBase = clamp(spec.cl0 + spec.clAlphaPerRad * alpha, -1.0, spec.clMax);
    const cl = clBase * (1 - 0.65 * smoothstep(spec.stallAlphaRad, 0.48, Math.abs(alpha)));
    const cd = spec.cd0 + spec.inducedK * cl * cl + (stalled ? 0.12 : 0);
    this.airspeed = V;
    this.alphaRad = alpha;
    this.stalled = stalled;
    const trimSpeed = Math.sqrt(
      (2 * spec.massKg * GRAVITY) / (AIR_DENSITY * spec.wingAreaM2 * spec.cl0)
    );
    if (this.launchAssist && V >= trimSpeed) this.launchAssist = false;

    rotateVec(s.quaternion, 0, 1, 0, this.tmpUp);
    rotateVec(s.quaternion, 1, 0, 0, this.tmpRight);
    rotateVec(s.quaternion, 0, 0, -1, this.tmpForward);

    const qS = qdyn * spec.wingAreaM2;
    const liftMag = qS * cl;
    const dragMag = qS * cd;
    const sideMag = -0.35 * qS * beta;
    const thrustMag = spec.maxThrustN * scale * Math.pow(throttle, 1.5);
    const invV = V > 1e-6 ? 1 / V : 0;

    const fx =
      this.tmpUp.x * liftMag +
      this.tmpRight.x * sideMag +
      this.tmpForward.x * thrustMag -
      vx0 * invV * dragMag;
    const fy =
      this.tmpUp.y * liftMag +
      this.tmpRight.y * sideMag +
      this.tmpForward.y * thrustMag -
      vy0 * invV * dragMag;
    const fz =
      this.tmpUp.z * liftMag +
      this.tmpRight.z * sideMag +
      this.tmpForward.z * thrustMag -
      vz0 * invV * dragMag;

    const invMass = 1 / spec.massKg;
    s.velocity.x = groundVx + fx * invMass * dt;
    s.velocity.y = groundVy + (fy * invMass - GRAVITY + env.turbulenceY * WING_THERMAL_GAIN) * dt;
    s.velocity.z = groundVz + fz * invMass * dt;
    s.position.x += s.velocity.x * dt;
    s.position.y += s.velocity.y * dt;
    s.position.z += s.velocity.z * dt;

    const preClampVy = s.velocity.y;
    const preClampHorizontal = Math.hypot(s.velocity.x, s.velocity.z);

    // Controls: rate shaping without super-rate expansion so catalog rates are true maximums.
    const rollRateRad = shapedRateDeg(rollStick, spec.rollRateDegS, 0, tuning.expo) * DEG2RAD;
    const pitchRateRad = shapedRateDeg(pitchStick, spec.pitchRateDegS, 0, tuning.expo) * DEG2RAD;
    const yawRateRad =
      spec.yawRateDegS > 0 ? shapedRateDeg(yawStick, spec.yawRateDegS, 0, tuning.expo) * DEG2RAD : 0;
    const acroRoll = -rollRateRad;
    const acroPitch = -pitchRateRad;
    const acroYaw = -yawRateRad;

    let cmdX = acroPitch;
    let cmdY = acroYaw;
    let cmdZ = acroRoll;
    if (mode === 'angle' || mode === 'horizon') {
      const tiltRoll = WING_MAX_BANK * applyExpo(rawRoll, tuning.expo);
      const climbTrim = this.launchAssist ? (-12 * Math.PI) / 180 : 0;
      const tiltPitch = clamp(
        WING_MAX_PITCH * applyExpo(rawPitch, tuning.expo) + climbTrim,
        -WING_MAX_PITCH,
        WING_MAX_PITCH
      );
      this.angleAttitudeRate(tiltRoll, tiltPitch);
      if (mode === 'angle') {
        cmdX = this.angleRate.x;
        cmdY = this.angleRate.y;
        cmdZ = this.angleRate.z;
      } else {
        const mag = Math.hypot(rawRoll, rawPitch);
        const w = 1 - smoothstep(0.6, 0.9, mag);
        cmdX = w * this.angleRate.x + (1 - w) * acroPitch;
        cmdY = w * this.angleRate.y + (1 - w) * acroYaw;
        cmdZ = w * this.angleRate.z + (1 - w) * acroRoll;
      }
    }

    // Angular dynamics.
    const inertia = spec.inertia;
    const wx = s.angularVelocity.x;
    const wy = s.angularVelocity.y;
    const wz = s.angularVelocity.z;
    const authority = clamp(V / (spec.stallSpeedMs * 1.5), 0.15, 1);
    const dampingRate = 0.9 + 0.05 * V;

    // Rate controller with damping feed-forward so steady rates match the commanded maximums.
    const coordinatedYaw = cmdY - WING_COORDINATION_YAW * beta * authority;
    const tauCmdX =
      inertia.x * WING_RATE_GAIN * (cmdX - wx) * authority +
      inertia.x * dampingRate * cmdX * authority;
    const tauCmdY =
      inertia.y * WING_RATE_GAIN * (coordinatedYaw - wy) * authority +
      inertia.y * dampingRate * coordinatedYaw * authority;
    const tauCmdZ =
      inertia.z * WING_RATE_GAIN * (cmdZ - wz) * authority +
      inertia.z * dampingRate * cmdZ * authority;

    const stabX = -inertia.x * 2.4 * alpha * authority;
    const stabY = -inertia.y * WING_YAW_STABILITY * beta * authority;
    const stabZ = inertia.z * 1.2 * beta * authority;
    const adverseYaw = -inertia.y * WING_ADVERSE_YAW * acroRoll * authority;
    const dampX = -inertia.x * dampingRate * wx;
    const dampY = -inertia.y * dampingRate * wy;
    const dampZ = -inertia.z * dampingRate * wz;
    gyroscopicTorque(s.angularVelocity, inertia, this.gyroTorque);

    let nwx =
      wx +
      ((tauCmdX + stabX + dampX + this.gyroTorque.x) / inertia.x + env.turbulenceX * WING_TURBULENCE_GAIN) *
        dt;
    let nwy =
      wy +
      ((tauCmdY + stabY + adverseYaw + dampY + this.gyroTorque.y) / inertia.y + env.turbulenceY * WING_TURBULENCE_GAIN) *
        dt;
    let nwz =
      wz +
      ((tauCmdZ + stabZ + dampZ + this.gyroTorque.z) / inertia.z + env.turbulenceZ * WING_TURBULENCE_GAIN) *
        dt;
    if (stalled) {
      const buffetMag =
        WING_STALL_BUFFET_GAIN * Math.hypot(env.turbulenceX, env.turbulenceY, env.turbulenceZ);
      nwx += Math.sin(this.buffetPhase * 37) * buffetMag * dt;
      nwy += Math.sin(this.buffetPhase * 29 + 1.1) * buffetMag * 0.5 * dt;
      nwz += Math.cos(this.buffetPhase * 31) * buffetMag * 0.7 * dt;
    }
    this.buffetPhase += dt;
    const omegaMag = Math.hypot(nwx, nwy, nwz);
    if (omegaMag > MAX_WING_ANGULAR_SPEED) {
      const k = MAX_WING_ANGULAR_SPEED / omegaMag;
      nwx *= k;
      nwy *= k;
      nwz *= k;
    }
    s.angularVelocity.x = nwx;
    s.angularVelocity.y = nwy;
    s.angularVelocity.z = nwz;
    quatIntegrateBodyRate(s.quaternion, nwx, nwy, nwz, dt);
    this.updateHeading(s.headingRad);

    // Ground contact / belly landing against the local terrain.
    const groundY = this.groundAt(s.position.x, s.position.z) + spec.groundClearanceM;
    if (s.position.y <= groundY) {
      const verticalImpact = Math.max(0, -preClampVy);
      const horizontalImpact = preClampHorizontal;
      const pitchDeg = (Math.asin(clamp(this.tmpForward.y, -1, 1)) * 180) / Math.PI;
      const bankDeg = Math.abs(
        (Math.atan2(-this.tmpRight.y, this.tmpUp.y) * 180) / Math.PI
      );
      const safe =
        verticalImpact <= spec.landingMaxSinkMs &&
        horizontalImpact <= spec.landingMaxGroundSpeedMs &&
        bankDeg <= 12 &&
        pitchDeg >= -8 &&
        pitchDeg <= 15;
      s.position.y = groundY;
      s.angularVelocity.x = 0;
      s.angularVelocity.y = 0;
      s.angularVelocity.z = 0;
      if (safe) {
        if (s.velocity.y < 0) s.velocity.y = 0;
        const damp = Math.exp(-6 * dt);
        s.velocity.x *= damp;
        s.velocity.z *= damp;
        s.grounded = true;
        this.relaunchLocked = true;
        this.launchAssist = false;
        this.lastGroundImpact.verticalSpeed = verticalImpact;
        this.lastGroundImpact.horizontalSpeed = horizontalImpact;
      } else {
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.velocity.z = 0;
        s.grounded = true;
        this.relaunchLocked = true;
        this.launchAssist = false;
        this.lastGroundImpact.verticalSpeed = Math.max(999, verticalImpact);
        this.lastGroundImpact.horizontalSpeed = horizontalImpact;
      }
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
      s.grounded = this.guardGrounded;
      s.headingRad = this.guardHeading;
      this.launched = this.guardLaunched;
      this.relaunchLocked = this.guardRelaunchLocked;
      this.launchAssist = this.guardLaunchAssist;
      this.lastGroundImpact.verticalSpeed = 0;
      this.lastGroundImpact.horizontalSpeed = 0;
    }
  }

  currentTotalThrust(): number {
    return this.spec.maxThrustN * this.activePowerScale * Math.pow(this.activeThrottle, 1.5);
  }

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
