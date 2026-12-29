import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLIGHT_TUNING,
  FIXED_DT,
  FlightModel,
  GROUND_CRASH_VY,
  GRAVITY,
  gyroscopicTorque,
  hoverMotorSpeedFor,
  hoverThrottleFor,
  type SimInput
} from '../src/sim/flight';
import {
  MULTIROTOR_LIST,
  getAircraftSpec,
  getDefaultMultirotorSpec,
  makeMultirotorSpec,
  type MultirotorSpec
} from '../src/content/aircraft';
import { applyExpo, quat, quatAxisAngle, quatMul, rotateVec, shapedRateDeg } from '../src/sim/math';
import { CALM_ENVIRONMENT } from '../src/sim/aircraft';
import type { FlightMode } from '../src/data/schemas';

function multirotor(id: string): MultirotorSpec {
  const spec = getAircraftSpec(id);
  if (spec.kind !== 'multirotor') throw new Error(`${id} is not a multirotor`);
  return spec;
}

const SPEC = getDefaultMultirotorSpec();
const GROUND_Y = SPEC.collisionRadiusM;
const ZERO: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const HOVER_T = hoverThrottleFor(SPEC);

function run(model: FlightModel, input: SimInput, mode: FlightMode, seconds: number, tuning = DEFAULT_FLIGHT_TUNING) {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) model.step(input, mode, tuning, FIXED_DT);
}

function spoolToHover(model: FlightModel) {
  const sp = hoverMotorSpeedFor(model.spec);
  model.state.motors = [sp, sp, sp, sp];
}

function runPower(
  model: FlightModel,
  input: SimInput,
  mode: FlightMode,
  seconds: number,
  powerScale: number,
  tuning = DEFAULT_FLIGHT_TUNING
) {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) model.step(input, mode, tuning, FIXED_DT, powerScale);
}

describe('flight model', () => {
  it('is deterministic for identical input sequences', () => {
    const a = new FlightModel();
    const b = new FlightModel();
    a.reset(0, 0, 0, 5);
    b.reset(0, 0, 0, 5);
    spoolToHover(a);
    spoolToHover(b);
    const steps = 480;
    for (let i = 0; i < steps; i++) {
      const t = i * FIXED_DT;
      const input: SimInput = {
        throttle: 0.45 + 0.2 * Math.sin(t * 3),
        roll: Math.sin(t * 4),
        pitch: Math.cos(t * 2.5),
        yaw: Math.sin(t * 1.5)
      };
      a.step(input, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      b.step(input, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    }
    expect(a.state.position).toEqual(b.state.position);
    expect(a.state.velocity).toEqual(b.state.velocity);
    expect(a.state.quaternion).toEqual(b.state.quaternion);
    expect(a.state.angularVelocity).toEqual(b.state.angularVelocity);
    expect(a.state.motors).toEqual(b.state.motors);
  });

  it('hovers near stationary at the hover throttle after spool-up', () => {
    const model = new FlightModel();
    model.reset(3, -2, 0, 8);
    spoolToHover(model);
    run(model, { ...ZERO, throttle: HOVER_T }, 'angle', 3);
    expect(Math.hypot(model.state.velocity.x, model.state.velocity.y, model.state.velocity.z)).toBeLessThan(0.1);
    expect(Math.abs(model.state.position.x - 3)).toBeLessThan(0.25);
    expect(Math.abs(model.state.position.z + 2)).toBeLessThan(0.25);
  });

  it('drags relative to air velocity with anisotropic body axes and drifts in steady wind', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 50);
    model.state.velocity.x = 4;
    model.state.velocity.z = 2;
    const env = { ...CALM_ENVIRONMENT, windX: 1, windZ: -1 };
    const beforeX = model.state.velocity.x;
    const beforeZ = model.state.velocity.z;
    model.step(ZERO, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, env);
    const dvx = model.state.velocity.x - beforeX;
    const dvz = model.state.velocity.z - beforeZ;
    // Relative air velocity is (3, 0, 3); drag must oppose it on both axes.
    expect(dvx).toBeLessThan(0);
    expect(dvz).toBeLessThan(0);
    expect(Math.abs(dvx) / 3).toBeGreaterThan((Math.abs(dvz) / 3) * 1.2);

    const drift = new FlightModel();
    drift.reset(0, 0, 0, 20);
    spoolToHover(drift);
    const wind = { ...CALM_ENVIRONMENT, windX: 4 };
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) {
      drift.step({ ...ZERO, throttle: HOVER_T }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, wind);
    }
    expect(drift.state.position.x).toBeGreaterThan(1);
    expect(Number.isFinite(drift.state.position.x)).toBe(true);
    expect(Number.isFinite(drift.state.position.y)).toBe(true);
    expect(Number.isFinite(drift.state.position.z)).toBe(true);
  });

  it('reaches 90% of an Acro roll rate step in 100–260 ms with <=18% overshoot and holds rate', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 10);
    spoolToHover(model);
    const cmd = (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    let t90: number | null = null;
    let maxRatio = 0;
    for (let i = 0; i < Math.round(0.6 / FIXED_DT); i++) {
      model.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      const rate = -model.state.angularVelocity.z;
      const ratio = rate / cmd;
      if (ratio >= 0.9 && t90 === null) t90 = (i + 1) * FIXED_DT;
      maxRatio = Math.max(maxRatio, ratio);
    }
    const finalRatio = -model.state.angularVelocity.z / cmd;
    expect(t90).not.toBeNull();
    expect(t90!).toBeGreaterThanOrEqual(0.1);
    expect(t90!).toBeLessThanOrEqual(0.26);
    expect(maxRatio).toBeLessThanOrEqual(1.18);
    expect(Math.abs(finalRatio - 1)).toBeLessThanOrEqual(0.05);
  });

  it('coasts down after Acro stick release instead of snapping, and clears the integrator at zero power', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 10);
    spoolToHover(model);
    const cmd = (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    for (let i = 0; i < Math.round(0.8 / FIXED_DT); i++) {
      model.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    }
    expect(-model.state.angularVelocity.z / cmd).toBeGreaterThan(0.9);
    let t25: number | null = null;
    let reversed = 0;
    for (let i = 0; i < Math.round(0.6 / FIXED_DT); i++) {
      model.step({ ...ZERO, throttle: 0.6 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 0);
      const rate = -model.state.angularVelocity.z;
      if (rate < 0.25 * cmd && t25 === null) t25 = (i + 1) * FIXED_DT;
      reversed = Math.min(reversed, rate);
    }
    expect(t25).not.toBeNull();
    expect(t25!).toBeGreaterThanOrEqual(0.18);
    expect(t25!).toBeLessThanOrEqual(0.45);
    expect(Math.abs(reversed)).toBeLessThan(0.05 * cmd);
  });

  it('applies a deterministic yaw kick on throttle steps above 0.5', () => {
    const kick = new FlightModel();
    kick.reset(0, 0, 0, 10);
    spoolToHover(kick);
    kick.step({ ...ZERO, throttle: 0.8 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    const repeat = new FlightModel();
    repeat.reset(0, 0, 0, 10);
    spoolToHover(repeat);
    repeat.step({ ...ZERO, throttle: 0.8 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    expect(kick.state.angularVelocity.y).toBeCloseTo(repeat.state.angularVelocity.y, 12);
    expect(Math.abs(kick.state.angularVelocity.y)).toBeGreaterThan(0.01);

    const smooth = new FlightModel();
    smooth.reset(0, 0, 0, 10);
    spoolToHover(smooth);
    for (const throttle of [0.2, 0.4, 0.6, 0.8]) {
      smooth.step({ ...ZERO, throttle }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    }
    expect(Math.abs(smooth.state.angularVelocity.y)).toBeLessThan(Math.abs(kick.state.angularVelocity.y));
  });

  it('coasts longer on a 5-inch than a whoop after releasing from 50% roll rate, and stays finite', () => {
    const cmd = (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    const coastFromHalfRate = (spec: MultirotorSpec): number => {
      const model = new FlightModel(spec);
      model.reset(0, 0, 0, 10);
      spoolToHover(model);
      let elapsed = 0;
      while (elapsed < 1 && -model.state.angularVelocity.z < 0.5 * cmd) {
        model.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
        elapsed += FIXED_DT;
      }
      const releaseRate = -model.state.angularVelocity.z;
      for (let i = 1; i <= 240; i++) {
        model.step({ ...ZERO, throttle: 0.6 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
        if (-model.state.angularVelocity.z < 0.25 * releaseRate) return i * FIXED_DT;
      }
      return Infinity;
    };
    const whoop = coastFromHalfRate(multirotor('betafpv-meteor75-pro-2-o4'));
    const fiveInch = coastFromHalfRate(multirotor('geprc-vapor-d5'));
    expect(whoop).toBeGreaterThan(0);
    expect(fiveInch).toBeGreaterThan(0);
    expect(fiveInch).toBeGreaterThanOrEqual(whoop * 1.3);

    for (const spec of MULTIROTOR_LIST) {
      const model = new FlightModel(spec);
      model.reset(0, 0, 0, 10);
      spoolToHover(model);
      for (let i = 0; i < 40; i++) {
        model.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      }
      for (let i = 0; i < 40; i++) {
        model.step({ ...ZERO, throttle: 0.6 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      }
      const s = model.state;
      expect(Number.isFinite(s.angularVelocity.x)).toBe(true);
      expect(Number.isFinite(s.angularVelocity.y)).toBe(true);
      expect(Number.isFinite(s.angularVelocity.z)).toBe(true);
      expect(Math.hypot(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z)).toBeLessThanOrEqual(60);
    }
  });

  it('roll-turns-trajectory: banked roll changes ground-track heading, Angle levels and Acro keeps curving', () => {
    const flyBankedTurn = (mode: 'angle' | 'acro') => {
      const model = new FlightModel(SPEC);
      model.reset(0, 0, 0, 20);
      spoolToHover(model);
      model.state.velocity.z = -8;
      for (let i = 0; i < Math.round(0.35 / FIXED_DT); i++) {
        model.step({ ...ZERO, throttle: 0.6, roll: 0.55 }, mode, DEFAULT_FLIGHT_TUNING, FIXED_DT);
      }
      const releaseHeading =
        (Math.atan2(model.state.velocity.x, -model.state.velocity.z) * 180) / Math.PI;
      for (let i = 0; i < Math.round(1.5 / FIXED_DT); i++) {
        model.step({ ...ZERO, throttle: 0.6 }, mode, DEFAULT_FLIGHT_TUNING, FIXED_DT);
      }
      const up = rotateVec(model.state.quaternion, 0, 1, 0, { x: 0, y: 0, z: 0 });
      return {
        heading: (Math.atan2(model.state.velocity.x, -model.state.velocity.z) * 180) / Math.PI,
        releaseHeading,
        lateral: model.state.position.x,
        upY: up.y
      };
    };
    const angle = flyBankedTurn('angle');
    expect(angle.heading).toBeGreaterThan(8);
    expect(angle.lateral).toBeGreaterThan(0.8);
    expect(angle.upY).toBeGreaterThan(0.99);

    const acro = flyBankedTurn('acro');
    expect(acro.upY).toBeLessThan(0.9);
    expect(acro.heading).toBeGreaterThan(acro.releaseHeading + 10);
    expect(acro.lateral).toBeGreaterThan(0.8);
  });

  it('applies bounded body turbulence torques with opposite signs and zero for calm air', () => {
    const makeModel = () => {
      const model = new FlightModel(SPEC);
      model.reset(0, 0, 0, 60);
      return model;
    };
    const turbulence = { ...CALM_ENVIRONMENT, windX: 4, turbulenceX: 0.6, turbulenceY: -0.3, turbulenceZ: 0.8 };
    const opposite = {
      ...CALM_ENVIRONMENT,
      windX: 4,
      turbulenceX: -0.6,
      turbulenceY: 0.3,
      turbulenceZ: -0.8
    };
    const calm = makeModel();
    const perturbed = makeModel();
    const flipped = makeModel();
    calm.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, CALM_ENVIRONMENT);
    perturbed.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, turbulence);
    flipped.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, opposite);
    const dx = perturbed.state.angularVelocity.x - calm.state.angularVelocity.x;
    const dy = perturbed.state.angularVelocity.y - calm.state.angularVelocity.y;
    const dz = perturbed.state.angularVelocity.z - calm.state.angularVelocity.z;
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeLessThan(0);
    expect(dz).toBeGreaterThan(0);
    const bound = 0.8 * 0.18 * FIXED_DT * 1.05;
    expect(Math.abs(dx)).toBeLessThanOrEqual(bound);
    expect(Math.abs(dy)).toBeLessThanOrEqual(bound);
    expect(Math.abs(dz)).toBeLessThanOrEqual(bound);
    expect(perturbed.state.angularVelocity.x - calm.state.angularVelocity.x).toBeCloseTo(
      -(flipped.state.angularVelocity.x - calm.state.angularVelocity.x),
      12
    );
    expect(perturbed.state.angularVelocity.z - calm.state.angularVelocity.z).toBeCloseTo(
      -(flipped.state.angularVelocity.z - calm.state.angularVelocity.z),
      12
    );
    expect(flipped.state.angularVelocity.y - calm.state.angularVelocity.y).toBeCloseTo(
      -(dy),
      12
    );

    const gusted = new FlightModel(SPEC);
    gusted.reset(0, 0, 0, 100);
    spoolToHover(gusted);
    for (let i = 0; i < 240; i++) {
      gusted.step({ ...ZERO, throttle: HOVER_T }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, turbulence);
    }
    expect(gusted.state.position.x).toBeGreaterThan(0.5);
    expect(Math.abs(gusted.state.angularVelocity.x)).toBeLessThan(5);
    expect(Math.abs(gusted.state.angularVelocity.y)).toBeLessThan(5);
    expect(Math.abs(gusted.state.angularVelocity.z)).toBeLessThan(5);
    expect(Number.isFinite(gusted.state.position.y)).toBe(true);
  });

  it('has consistent axis signs: roll right, pitch forward, yaw right, throttle up', () => {
    const roll = new FlightModel();
    roll.reset(0, 0, 0, 10);
    spoolToHover(roll);
    run(roll, { ...ZERO, throttle: HOVER_T, roll: 0.5 }, 'acro', 0.2);
    const right = rotateVec(roll.state.quaternion, 1, 0, 0, { x: 0, y: 0, z: 0 });
    expect(right.y).toBeLessThan(-0.01);

    const pitch = new FlightModel();
    pitch.reset(0, 0, 0, 10);
    spoolToHover(pitch);
    run(pitch, { ...ZERO, throttle: HOVER_T, pitch: 0.5 }, 'acro', 0.2);
    const fwd = rotateVec(pitch.state.quaternion, 0, 0, -1, { x: 0, y: 0, z: 0 });
    expect(fwd.y).toBeLessThan(-0.01);

    const yaw = new FlightModel();
    yaw.reset(0, 0, 0, 10);
    spoolToHover(yaw);
    run(yaw, { ...ZERO, throttle: HOVER_T, yaw: 0.5 }, 'acro', 0.2);
    const yawFwd = rotateVec(yaw.state.quaternion, 0, 0, -1, { x: 0, y: 0, z: 0 });
    expect(yawFwd.x).toBeGreaterThan(0.01);

    const up = new FlightModel();
    up.reset(0, 0, 0, 0.14);
    run(up, { ...ZERO, throttle: 0.7 }, 'angle', 1.0);
    expect(up.state.position.y).toBeGreaterThan(0.5);
  });

  it('Angle mode returns to level from a 30° tilt', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 8);
    spoolToHover(model);
    const tilt = (30 * Math.PI) / 180;
    const q0 = quatAxisAngle(0, 0, 1, -tilt, quat());
    const qYaw = quatAxisAngle(0, 1, 0, -0.4, quat());
    model.setQuaternion(quatMul(qYaw, q0, quat()));
    expect(rotateVec(model.state.quaternion, 0, 1, 0, { x: 0, y: 0, z: 0 }).y).toBeCloseTo(Math.cos(tilt), 2);
    run(model, { ...ZERO, throttle: HOVER_T }, 'angle', 1.6);
    const up = rotateVec(model.state.quaternion, 0, 1, 0, { x: 0, y: 0, z: 0 });
    const omega = Math.hypot(
      model.state.angularVelocity.x,
      model.state.angularVelocity.y,
      model.state.angularVelocity.z
    );
    expect(up.y).toBeGreaterThan(0.99);
    expect(omega).toBeLessThan(0.25);
  });

  it('Angle mode keeps current heading when yaw stick is centred', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 8);
    spoolToHover(model);
    const q0 = quatAxisAngle(0, 0, 1, -0.5, quat());
    const qYaw = quatAxisAngle(0, 1, 0, -1.0, quat());
    model.setQuaternion(quatMul(qYaw, q0, quat()));
    run(model, { ...ZERO, throttle: HOVER_T }, 'angle', 1.5);
    const fwd = rotateVec(model.state.quaternion, 0, 0, -1, { x: 0, y: 0, z: 0 });
    expect(Math.atan2(fwd.x, -fwd.z)).toBeCloseTo(1.0, 1);
  });

  it('Horizon mode blends self-level at centre toward Acro at full stick', () => {
    const center = new FlightModel();
    center.reset(0, 0, 0, 8);
    spoolToHover(center);
    const q0 = quatAxisAngle(0, 0, 1, -0.4, quat());
    center.setQuaternion(q0);
    run(center, { ...ZERO, throttle: HOVER_T }, 'horizon', 1.2);
    expect(rotateVec(center.state.quaternion, 0, 1, 0, { x: 0, y: 0, z: 0 }).y).toBeGreaterThan(0.99);

    const full = new FlightModel();
    full.reset(0, 0, 0, 8);
    spoolToHover(full);
    run(full, { ...ZERO, throttle: 0.6, roll: 1 }, 'horizon', 0.12);
    // At full stick Horizon behaves like Acro and keeps rotating rather than holding a limited tilt.
    const right = rotateVec(full.state.quaternion, 1, 0, 0, { x: 0, y: 0, z: 0 });
    expect(right.y).toBeLessThan(-0.1);
  });

  it('never exceeds motor thrust limits under saturating commands', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 10);
    spoolToHover(model);
    for (let i = 0; i < 600; i++) {
      model.step(
        { throttle: 1, roll: 1, pitch: 1, yaw: 1, rawRoll: 1, rawPitch: 1, rawYaw: 1 },
        i % 2 ? 'acro' : 'angle',
        DEFAULT_FLIGHT_TUNING,
        FIXED_DT
      );
      for (const m of model.state.motors) {
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThanOrEqual(1 + 1e-12);
        expect(SPEC.maxThrustPerMotorN * m * m).toBeLessThanOrEqual(SPEC.maxThrustPerMotorN + 1e-9);
      }
      expect(model.currentTotalThrust()).toBeLessThanOrEqual(SPEC.maxThrustN + 1e-9);
      expect(Number.isFinite(model.state.position.y)).toBe(true);
    }
  });

  it('ground contact rests at 0.14 m, dampens horizontal velocity and permits takeoff', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0);
    run(model, ZERO, 'angle', 0.5);
    expect(model.state.position.y).toBeCloseTo(GROUND_Y, 6);
    expect(model.state.grounded).toBe(true);
    expect(model.state.velocity.y).toBe(0);

    // Horizontal damping while grounded: push velocity directly then step with zero throttle.
    model.state.velocity.x = 5;
    model.state.velocity.z = -3;
    run(model, ZERO, 'angle', 1);
    expect(Math.hypot(model.state.velocity.x, model.state.velocity.z)).toBeLessThan(0.01);
    expect(model.state.position.x).toBeLessThan(1);

    // Takeoff.
    run(model, { ...ZERO, throttle: 0.75 }, 'angle', 1.0);
    expect(model.state.position.y).toBeGreaterThan(0.5);
    expect(model.state.grounded).toBe(false);

    // Land again, no crash / NaN.
    run(model, ZERO, 'angle', 4.0);
    expect(model.state.position.y).toBeCloseTo(GROUND_Y, 5);
    expect(model.state.grounded).toBe(true);
    expect(model.state.velocity.y).toBe(0);
  });

  it('records a hard ground impact from a 5 m drop', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 5);
    let maxImpact = 0;
    for (let i = 0; i < 240; i++) {
      model.step(ZERO, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      maxImpact = Math.max(maxImpact, model.lastGroundImpact.verticalSpeed);
    }
    expect(maxImpact).toBeGreaterThan(GROUND_CRASH_VY);
    expect(model.state.grounded).toBe(true);
  });

  it('reports zero ground impact while resting at 0.14 m', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0);
    for (let i = 0; i < 120; i++) {
      model.step(ZERO, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      expect(model.lastGroundImpact.verticalSpeed).toBe(0);
      expect(model.lastGroundImpact.horizontalSpeed).toBe(0);
    }
  });

  it('applies expo and super rate stick shaping', () => {
    expect(applyExpo(1, 0.55)).toBeCloseTo(1);
    expect(applyExpo(0, 0.55)).toBe(0);
    expect(applyExpo(0.5, 0.55)).toBeCloseTo(0.45 * 0.5 + 0.55 * 0.125);
    expect(shapedRateDeg(1, 800, 0.35, 0.55)).toBeCloseTo(1080);
    expect(shapedRateDeg(-1, 800, 0.35, 0.55)).toBeCloseTo(-1080);
    expect(shapedRateDeg(0.5, 800, 0, 0)).toBeCloseTo(400);
    expect(SPEC.inertia.y).toBeGreaterThan(SPEC.inertia.x);
  });

  it('uses the default drone spec mass, gravity and hover fraction', () => {
    expect(SPEC.id).toBe('geprc-vapor-d5');
    expect(SPEC.name).toBe('GEPRC Vapor-D5 O4 Pro');
    expect(SPEC.class).toBe('freestyle');
    expect(SPEC.wheelbaseMm).toBe(230);
    expect(SPEC.propIn).toBe(5);
    expect(SPEC.massKg).toBe(0.74);
    expect(SPEC.maxThrustN).toBe(42);
    expect(SPEC.batteryCells).toBe(6);
    expect(SPEC.batteryCapacityMah).toBe(1300);
    expect(SPEC.armM).toBeCloseTo(0.115, 6);
    expect(SPEC.maxThrustPerMotorN).toBeCloseTo(10.5, 6);
    expect(SPEC.yawTorqueCoeff).toBeCloseTo(0.174 * SPEC.armM, 8);
    expect(SPEC.inertia.x).toBeCloseTo(0.512 * SPEC.massKg * SPEC.armM ** 2, 8);
    expect(SPEC.inertia.y).toBeCloseTo(0.85 * SPEC.massKg * SPEC.armM ** 2, 8);
    expect(SPEC.inertia.x).toBeCloseTo(0.005, 3);
    expect(SPEC.inertia.y).toBeCloseTo(0.0083, 3);
    expect(SPEC.motorTauS).toBeCloseTo(0.03, 6);
    expect(SPEC.collisionRadiusM).toBeCloseTo(0.14, 6);
    expect(SPEC.maxPowerW).toBeCloseTo(840, 6);
    expect(SPEC.packResistanceOhm).toBeCloseTo(6 * (0.0025 + 3.5 / 1300), 8);
    expect(SPEC.linkRangeM).toBe(260);
    expect(GRAVITY).toBe(9.81);
    expect(HOVER_T * HOVER_T * SPEC.maxThrustN).toBeCloseTo(SPEC.massKg * GRAVITY, 6);
    expect(HOVER_T).toBeGreaterThan(0.38);
    expect(HOVER_T).toBeLessThan(0.45);
  });

  it('computes gyroscopic torque -omega x (I omega) with anisotropic inertia', () => {
    const inertia = { x: 0.005, y: 0.0083, z: 0.005 };
    const g = gyroscopicTorque({ x: 1, y: 2, z: 3 }, inertia);
    expect(g.x).toBeCloseTo(0.0198, 8);
    expect(g.y).toBeCloseTo(0, 8);
    expect(g.z).toBeCloseTo(-0.0066, 8);
    expect(g.x).toBeGreaterThan(0);
    expect(g.z).toBeLessThan(0);
  });

  it('parameterizes a synthetic aircraft with distinct hover, response and terminal behavior', () => {
    const heavy = makeMultirotorSpec({
      id: 'geprc-pulsar-lr10',
      name: 'Test Heavy',
      class: 'longrange',
      wheelbaseMm: 500,
      propIn: 12,
      massKg: 2.0,
      maxThrustN: 25,
      batteryCells: 6,
      batteryCapacityMah: 8000
    });
    expect(heavy.inertia.x).toBeGreaterThan(SPEC.inertia.x);
    expect(heavy.collisionRadiusM).toBeCloseTo(0.05 + 0.018 * 12, 6);
    expect(heavy.motorTauS).toBeCloseTo(0.02 + 0.002 * 12, 6);
    expect(heavy.linkRangeM).toBe(420);
    const heavyHover = hoverThrottleFor(heavy);
    expect(heavyHover).toBeGreaterThan(HOVER_T);
    expect(heavyHover * heavyHover * heavy.maxThrustN).toBeCloseTo(heavy.massKg * GRAVITY, 6);

    const lightClimb = new FlightModel(SPEC);
    lightClimb.reset(0, 0, 0, 10);
    const heavyClimb = new FlightModel(heavy);
    heavyClimb.reset(0, 0, 0, 10);
    runPower(lightClimb, { ...ZERO, throttle: 1 }, 'angle', 0.25, 1);
    runPower(heavyClimb, { ...ZERO, throttle: 1 }, 'angle', 0.25, 1);
    expect(lightClimb.state.velocity.y).toBeGreaterThan(heavyClimb.state.velocity.y);
    expect(lightClimb.state.velocity.y).toBeGreaterThan(5);

    const lightTerm = new FlightModel(SPEC);
    lightTerm.reset(0, 0, 0, 400);
    const heavyTerm = new FlightModel(heavy);
    heavyTerm.reset(0, 0, 0, 400);
    runPower(lightTerm, ZERO, 'angle', 8, 1);
    runPower(heavyTerm, ZERO, 'angle', 8, 1);
    const lightVy = lightTerm.state.velocity.y;
    const heavyVy = heavyTerm.state.velocity.y;
    expect(lightVy).toBeLessThan(-10);
    expect(Math.abs(lightVy - heavyVy)).toBeGreaterThan(0.05);
  });

  it('keeps class hover throttles in realistic bands', () => {
    const bands = {
      whoop: [0.55, 0.65],
      micro: [0.48, 0.6],
      freestyle: [0.38, 0.48],
      longrange: [0.52, 0.62]
    } as const;
    for (const spec of MULTIROTOR_LIST) {
      const hover = hoverThrottleFor(spec);
      const [lo, hi] = bands[spec.class];
      expect(hover, spec.id).toBeGreaterThanOrEqual(lo);
      expect(hover, spec.id).toBeLessThanOrEqual(hi);
    }
  });

  it('makes the BetaFPV Pavo Pico II responsive: hover, 1 s climb and roll step', () => {
    const pico = multirotor('betafpv-pavo-pico-ii');
    expect(hoverThrottleFor(pico)).toBeLessThanOrEqual(0.55);

    const climb = new FlightModel(pico);
    climb.reset(0, 0, 0, 10);
    run(climb, { ...ZERO, throttle: 1 }, 'angle', 1.0);
    expect(climb.state.velocity.y).toBeGreaterThanOrEqual(12);

    const roll = new FlightModel(pico);
    roll.reset(0, 0, 0, 10);
    spoolToHover(roll);
    const cmd = (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    let t90: number | null = null;
    for (let i = 0; i < 120; i++) {
      roll.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      const rate = -roll.state.angularVelocity.z;
      if (rate / cmd >= 0.9 && t90 === null) t90 = (i + 1) * FIXED_DT;
    }
    expect(t90).not.toBeNull();
    expect(t90!).toBeGreaterThanOrEqual(0.1);
    expect(t90!).toBeLessThanOrEqual(0.18);
  });

  it('matches class top-speed bands with horizontal thrust available at 45 degrees tilt', () => {
    const cases: { id: string; lo: number; hi: number }[] = [
      { id: 'happymodel-mobula6-2024-v3', lo: 55, hi: 85 },
      { id: 'betafpv-pavo-pico-ii', lo: 80, hi: 130 },
      { id: 'geprc-vapor-d5', lo: 115, hi: 155 },
      { id: 'iflight-helion-10', lo: 70, hi: 100 }
    ];
    for (const c of cases) {
      const spec = getAircraftSpec(c.id);
      if (spec.kind !== 'multirotor') throw new Error(`${c.id} is not a multirotor`);
      const a = spec.linearDrag / spec.massKg;
      const b = spec.quadraticDrag / spec.massKg;
      const accel = (spec.maxThrustN * Math.SQRT1_2) / spec.massKg;
      const v = (-a + Math.sqrt(a * a + 4 * b * accel)) / (2 * b);
      const kmh = v * 3.6;
      expect(kmh, c.id).toBeGreaterThanOrEqual(c.lo);
      expect(kmh, c.id).toBeLessThanOrEqual(c.hi);
    }
  });

  it('calibrates Acro roll, pitch and yaw steps, coast times and wind drift to contract-E bounds', () => {
    const sp = hoverMotorSpeedFor(SPEC);
    const rollPitchCmd =
      (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    const yawCmd =
      (DEFAULT_FLIGHT_TUNING.yawRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    const axes = [
      {
        name: 'roll',
        cmd: rollPitchCmd,
        input: { roll: 1 },
        rate: (m: FlightModel) => -m.state.angularVelocity.z
      },
      {
        name: 'pitch',
        cmd: rollPitchCmd,
        input: { pitch: 1 },
        rate: (m: FlightModel) => -m.state.angularVelocity.x
      },
      {
        name: 'yaw',
        cmd: yawCmd,
        input: { yaw: 1 },
        rate: (m: FlightModel) => -m.state.angularVelocity.y
      }
    ];
    for (const axis of axes) {
      const model = new FlightModel(SPEC);
      model.reset(0, 0, 0, 200);
      model.state.motors = [sp, sp, sp, sp];
      let t90: number | null = null;
      let maxRatio = 0;
      for (let i = 0; i < Math.round(0.6 / FIXED_DT); i++) {
        model.step(
          { ...ZERO, throttle: 0.6, ...axis.input },
          'acro',
          DEFAULT_FLIGHT_TUNING,
          FIXED_DT
        );
        const ratio = axis.rate(model) / axis.cmd;
        if (ratio >= 0.9 && t90 === null) t90 = (i + 1) * FIXED_DT;
        maxRatio = Math.max(maxRatio, ratio);
      }
      const finalRatio = axis.rate(model) / axis.cmd;
      expect(t90, axis.name).not.toBeNull();
      expect(t90!, axis.name).toBeGreaterThanOrEqual(0.1);
      expect(t90!, axis.name).toBeLessThanOrEqual(0.26);
      expect(maxRatio, axis.name).toBeLessThanOrEqual(1.18);
      expect(Math.abs(finalRatio - 1), axis.name).toBeLessThanOrEqual(0.05);

      const releaseRate = axis.rate(model);
      let t25: number | null = null;
      for (let i = 0; i < Math.round(0.6 / FIXED_DT); i++) {
        model.step({ ...ZERO, throttle: 0.6 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 0);
        if (axis.rate(model) < 0.25 * releaseRate && t25 === null) t25 = (i + 1) * FIXED_DT;
      }
      expect(t25, axis.name).not.toBeNull();
      expect(t25!, axis.name).toBeGreaterThanOrEqual(0.18);
      expect(t25!, axis.name).toBeLessThanOrEqual(0.45);
    }

    const windDrift = new FlightModel(SPEC);
    windDrift.reset(0, 0, 0, 30);
    spoolToHover(windDrift);
    const wind = { ...CALM_ENVIRONMENT, windX: 4 };
    for (let i = 0; i < Math.round(3 / FIXED_DT); i++) {
      windDrift.step(
        { ...ZERO, throttle: HOVER_T },
        'angle',
        DEFAULT_FLIGHT_TUNING,
        FIXED_DT,
        1,
        wind
      );
    }
    expect(windDrift.state.position.x).toBeGreaterThan(1);
    expect(Number.isFinite(windDrift.state.position.x)).toBe(true);
  });

  it('reduces multirotor thrust with propeller advance ratio while static thrust stays unchanged', () => {
    const thrustAtAirspeed = (speed: number): number => {
      const model = new FlightModel(SPEC);
      model.reset(0, 0, 0, 200);
      model.state.motors = [1, 1, 1, 1];
      model.state.velocity.z = -speed;
      model.step({ ...ZERO, throttle: 1 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      return model.currentTotalThrust();
    };
    const staticThrust = thrustAtAirspeed(0);
    const halfSpeed = thrustAtAirspeed(12.5);
    const fullSpeed = thrustAtAirspeed(25);
    expect(staticThrust).toBeCloseTo(SPEC.maxThrustN, 5);
    expect(halfSpeed / staticThrust).toBeCloseTo(0.97, 4);
    expect(fullSpeed / staticThrust).toBeCloseTo(0.88, 4);
    expect(fullSpeed).toBeLessThan(halfSpeed);
    expect(halfSpeed).toBeLessThan(staticThrust);

    const settling = new FlightModel(SPEC);
    settling.reset(0, 0, 0, 300);
    spoolToHover(settling);
    settling.state.velocity.z = -25;
    for (let i = 0; i < 240; i++) {
      settling.step({ ...ZERO, throttle: HOVER_T }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    }
    const speed = Math.hypot(settling.state.velocity.x, settling.state.velocity.y, settling.state.velocity.z);
    expect(Number.isFinite(speed)).toBe(true);
    expect(speed).toBeLessThan(25);
  });

  it('scales thrust with powerScale and respects the throttle-scaled saturation bound', () => {
    const full = new FlightModel(SPEC);
    full.reset(0, 0, 0, 10);
    const half = new FlightModel(SPEC);
    half.reset(0, 0, 0, 10);
    runPower(full, { ...ZERO, throttle: 1 }, 'angle', 0.8, 1);
    runPower(half, { ...ZERO, throttle: 1 }, 'angle', 0.8, 0.5);
    expect(full.currentTotalThrust()).toBeCloseTo(SPEC.maxThrustN, 2);
    expect(half.currentTotalThrust()).toBeCloseTo(SPEC.maxThrustN * 0.5, 2);
    expect(half.currentTotalThrust()).toBeCloseTo(full.currentTotalThrust() * 0.5, 2);
    expect(half.state.velocity.y).toBeLessThan(full.state.velocity.y);

    const sat = new FlightModel(SPEC);
    sat.reset(0, 0, 0, 10);
    spoolToHover(sat);
    for (let i = 0; i < 240; i++) {
      sat.step(
        { throttle: 1, roll: 1, pitch: 1, yaw: 1, rawRoll: 1, rawPitch: 1, rawYaw: 1 },
        i % 2 ? 'acro' : 'angle',
        DEFAULT_FLIGHT_TUNING,
        FIXED_DT,
        0.5
      );
      expect(sat.currentTotalThrust()).toBeLessThanOrEqual(SPEC.maxThrustN * 0.5 + 1e-9);
    }
  });
});
