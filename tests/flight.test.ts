import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLIGHT_TUNING,
  FIXED_DT,
  FlightModel,
  GROUND_CENTER_Y,
  INERTIA,
  MAX_MOTOR_THRUST,
  MAX_TOTAL_THRUST,
  MASS,
  GRAVITY,
  hoverMotorSpeed,
  hoverThrottle,
  type SimInput
} from '../src/sim/flight';
import { applyExpo, quat, quatAxisAngle, quatMul, rotateVec, shapedRateDeg } from '../src/sim/math';
import type { FlightMode } from '../src/data/schemas';

const ZERO: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const HOVER_T = hoverThrottle();

function run(model: FlightModel, input: SimInput, mode: FlightMode, seconds: number, tuning = DEFAULT_FLIGHT_TUNING) {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) model.step(input, mode, tuning, FIXED_DT);
}

function spoolToHover(model: FlightModel) {
  const sp = hoverMotorSpeed();
  model.state.motors = [sp, sp, sp, sp];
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

  it('reaches 90% of an Acro roll rate step in 100–180 ms without >10% overshoot', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0, 10);
    spoolToHover(model);
    const cmd = (DEFAULT_FLIGHT_TUNING.rollPitchRate * (1 + DEFAULT_FLIGHT_TUNING.superRate)) * (Math.PI / 180);
    let t90: number | null = null;
    let maxRatio = 0;
    for (let i = 0; i < 120; i++) {
      model.step({ ...ZERO, throttle: 0.6, roll: 1 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      const rate = -model.state.angularVelocity.z;
      const ratio = rate / cmd;
      if (ratio >= 0.9 && t90 === null) t90 = (i + 1) * FIXED_DT;
      maxRatio = Math.max(maxRatio, ratio);
    }
    expect(t90).not.toBeNull();
    expect(t90!).toBeGreaterThanOrEqual(0.1);
    expect(t90!).toBeLessThanOrEqual(0.18);
    expect(maxRatio).toBeLessThanOrEqual(1.1);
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
        expect(MAX_MOTOR_THRUST * m * m).toBeLessThanOrEqual(MAX_MOTOR_THRUST + 1e-9);
      }
      expect(model.currentTotalThrust()).toBeLessThanOrEqual(MAX_TOTAL_THRUST + 1e-9);
      expect(Number.isFinite(model.state.position.y)).toBe(true);
    }
  });

  it('ground contact rests at 0.14 m, dampens horizontal velocity and permits takeoff', () => {
    const model = new FlightModel();
    model.reset(0, 0, 0);
    run(model, ZERO, 'angle', 0.5);
    expect(model.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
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
    expect(model.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 5);
    expect(model.state.grounded).toBe(true);
    expect(model.state.velocity.y).toBe(0);
  });

  it('applies expo and super rate stick shaping', () => {
    expect(applyExpo(1, 0.55)).toBeCloseTo(1);
    expect(applyExpo(0, 0.55)).toBe(0);
    expect(applyExpo(0.5, 0.55)).toBeCloseTo(0.45 * 0.5 + 0.55 * 0.125);
    expect(shapedRateDeg(1, 800, 0.35, 0.55)).toBeCloseTo(1080);
    expect(shapedRateDeg(-1, 800, 0.35, 0.55)).toBeCloseTo(-1080);
    expect(shapedRateDeg(0.5, 800, 0, 0)).toBeCloseTo(400);
    expect(INERTIA.y).toBeGreaterThan(INERTIA.x);
  });

  it('uses the specified mass, gravity and hover fraction', () => {
    expect(MASS).toBe(0.62);
    expect(GRAVITY).toBe(9.81);
    expect(HOVER_T * HOVER_T * MAX_TOTAL_THRUST).toBeCloseTo(MASS * GRAVITY, 6);
    expect(HOVER_T).toBeGreaterThan(0.4);
    expect(HOVER_T).toBeLessThan(0.45);
  });
});
