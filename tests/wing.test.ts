import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AIRCRAFT_ID,
  WING_LIST,
  getAircraftSpec,
  getDefaultMultirotorSpec,
  type WingSpec
} from '../src/content/aircraft';
import { WingFlightModel, MAX_WING_ANGULAR_SPEED } from '../src/sim/wingFlight';
import { CALM_ENVIRONMENT, createAircraftModel, type FlightEnvironment, type SimInput } from '../src/sim/aircraft';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, FlightModel } from '../src/sim/flight';
import { Run } from '../src/game/Run';
import { aircraftSwapRejection, wingRaceAllowed } from '../src/game/aircraftRules';
import { DEG2RAD, quat, quatAxisAngle } from '../src/sim/math';
import type { FlightMode, GateObject, TrackDef } from '../src/data/schemas';

const ZERO: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

function wing(id: string): WingSpec {
  const spec = getAircraftSpec(id);
  if (spec.kind !== 'wing') throw new Error(`${id} is not a wing`);
  return spec;
}

function stepModel(
  model: WingFlightModel,
  input: SimInput,
  mode: FlightMode,
  seconds: number,
  powerScale = 1,
  env?: FlightEnvironment
): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    model.step(input, mode, DEFAULT_FLIGHT_TUNING, FIXED_DT, powerScale, env);
  }
}

function airborne(spec: WingSpec, speed: number, altitude = 180): WingFlightModel {
  const model = new WingFlightModel(spec);
  model.reset(0, 0, 0, altitude);
  model.state.grounded = false;
  model.launched = true;
  model.state.velocity.x = 0;
  model.state.velocity.y = 0;
  model.state.velocity.z = -speed;
  return model;
}

function horizontalSpeed(model: WingFlightModel): number {
  return Math.hypot(model.state.velocity.x, model.state.velocity.z);
}

function finiteModel(model: WingFlightModel): void {
  const s = model.state;
  for (const v of [s.position.x, s.position.y, s.position.z]) expect(Number.isFinite(v)).toBe(true);
  for (const v of [s.velocity.x, s.velocity.y, s.velocity.z]) expect(Number.isFinite(v)).toBe(true);
  for (const v of [s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const v of [s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const m of s.motors) expect(Number.isFinite(m)).toBe(true);
  expect(Math.hypot(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z)).toBeLessThanOrEqual(
    MAX_WING_ANGULAR_SPEED + 1e-6
  );
}

function raceTrack(scale: number): TrackDef {
  const gates: GateObject[] = [
    { id: 'g1', type: 'gate', x: 0, y: 2.4, z: -24, yaw: 0, scale },
    { id: 'g2', type: 'gate', x: 0, y: 2.4, z: -60, yaw: 0, scale }
  ];
  return {
    schema: 1,
    id: 'wing-test',
    name: 'Wing Test',
    mapId: 'foundry-yard',
    start: { x: 0, z: 0, yaw: 0 },
    objects: gates,
    route: gates.map((g) => g.id),
    laps: 3,
    updatedAt: '2025-01-01T00:00:00.000Z'
  };
}

describe('fixed-wing model', () => {
  it('hand-launches at launch speed when armed throttle passes 45%, then climbs', () => {
    for (const spec of WING_LIST) {
      const model = new WingFlightModel(spec);
      model.reset(0, 0, 0);
      stepModel(model, { ...ZERO, throttle: 0.4 }, 'angle', 0.4);
      expect(model.state.grounded).toBe(true);
      expect(model.launched).toBe(false);
      expect(model.state.velocity.z).toBe(0);

      model.step({ ...ZERO, throttle: 0.45 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      expect(model.launched).toBe(true);
      expect(model.state.grounded).toBe(false);
      expect(Math.hypot(model.state.velocity.x, model.state.velocity.z)).toBeGreaterThanOrEqual(
        spec.launchSpeedMs * 0.98
      );
      expect(model.state.velocity.y).toBeGreaterThan(0.5);
      const launchY = model.state.position.y;
      stepModel(model, { ...ZERO, throttle: 0.45 }, 'angle', 1.0);
      expect(model.state.position.y, spec.id).toBeGreaterThan(launchY + 0.5);
      expect(model.lastGroundImpact.verticalSpeed).toBeLessThan(999);
      finiteModel(model);
    }
  });

  it('keeps calm air unchanged and stays finite with explicit CALM_ENVIRONMENT', () => {
    for (const spec of WING_LIST) {
      const legacy = airborne(spec, 20);
      const explicit = airborne(spec, 20);
      stepModel(legacy, { ...ZERO, throttle: 0.4 }, 'acro', 1.5);
      stepModel(explicit, { ...ZERO, throttle: 0.4 }, 'acro', 1.5, 1, CALM_ENVIRONMENT);
      expect(legacy.state).toEqual(explicit.state);
      finiteModel(legacy);
    }
  });

  it('flies relative to wind with tailwind drift and headwind airspeed changes', () => {
    const spec = wing('tbs-chupito');
    const calm = airborne(spec, 20);
    const tailwind = airborne(spec, 20);
    tailwind.state.velocity.z = -25;
    const headwind = airborne(spec, 20);
    const tailEnv = { ...CALM_ENVIRONMENT, windZ: -5 };
    const headEnv = { ...CALM_ENVIRONMENT, windZ: 5 };
    stepModel(calm, { ...ZERO, throttle: 0.35 }, 'acro', 1.5);
    stepModel(tailwind, { ...ZERO, throttle: 0.35 }, 'acro', 1.5, 1, tailEnv);
    stepModel(headwind, { ...ZERO, throttle: 0.35 }, 'acro', 1.5, 1, headEnv);
    expect(tailwind.state.position.z).toBeLessThan(calm.state.position.z - 0.5);
    expect(headwind.airspeed).toBeGreaterThan(calm.airspeed + 2);
    expect(Number.isFinite(headwind.alphaRad)).toBe(true);
    expect(Math.abs(headwind.alphaRad - calm.alphaRad)).toBeGreaterThan(0.002);
    finiteModel(tailwind);
    finiteModel(headwind);
  });

  it('applies bounded wing turbulence torques and stays finite across all wings', () => {
    const spec = wing('tbs-chupito');
    const env = { ...CALM_ENVIRONMENT, windX: 4, turbulenceX: 0.6, turbulenceY: -0.3, turbulenceZ: 0.8 };
    const opposite = { ...env, turbulenceX: -0.6, turbulenceY: 0.3, turbulenceZ: -0.8 };
    const windOnly = { ...CALM_ENVIRONMENT, windX: 4 };
    const baseline = airborne(spec, 20);
    const gusted = airborne(spec, 20);
    const flipped = airborne(spec, 20);
    baseline.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, windOnly);
    gusted.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, env);
    flipped.step(ZERO, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, opposite);
    const dx = gusted.state.angularVelocity.x - baseline.state.angularVelocity.x;
    const dy = gusted.state.angularVelocity.y - baseline.state.angularVelocity.y;
    const dz = gusted.state.angularVelocity.z - baseline.state.angularVelocity.z;
    expect(dx).toBeGreaterThan(0);
    expect(dy).toBeLessThan(0);
    expect(dz).toBeGreaterThan(0);
    const bound = 0.8 * 0.12 * FIXED_DT * 1.05;
    expect(Math.abs(dx)).toBeLessThanOrEqual(bound);
    expect(Math.abs(dy)).toBeLessThanOrEqual(bound);
    expect(Math.abs(dz)).toBeLessThanOrEqual(bound);
    expect(flipped.state.angularVelocity.x - baseline.state.angularVelocity.x).toBeCloseTo(-dx, 12);
    expect(flipped.state.angularVelocity.z - baseline.state.angularVelocity.z).toBeCloseTo(-dz, 12);

    for (const wingSpec of WING_LIST) {
      const model = airborne(wingSpec, wingSpec.topSpeedMs * 0.55);
      for (let i = 0; i < 240; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        model.step(
          { ...ZERO, throttle: 0.35 },
          'acro',
          DEFAULT_FLIGHT_TUNING,
          FIXED_DT,
          1,
          { ...CALM_ENVIRONMENT, windX: 4, turbulenceX: 0.6 * sign, turbulenceY: -0.3 * sign, turbulenceZ: 0.8 * sign }
        );
      }
      finiteModel(model);
    }
  });

  it('responds to thermal downdrafts and stalls in a steep bank at low airspeed', () => {
    const spec = wing('tbs-chupito');
    const calmStep = airborne(spec, 20, 220);
    const downStep = airborne(spec, 20, 220);
    calmStep.step({ ...ZERO, throttle: 0.4 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, CALM_ENVIRONMENT);
    downStep.step(
      { ...ZERO, throttle: 0.4 },
      'acro',
      DEFAULT_FLIGHT_TUNING,
      FIXED_DT,
      1,
      { ...CALM_ENVIRONMENT, turbulenceY: -3 }
    );
    expect(downStep.state.velocity.y - calmStep.state.velocity.y).toBeCloseTo(
      -3 * 0.35 * FIXED_DT,
      8
    );

    const calmSink = airborne(spec, 20, 250);
    const downdraft = airborne(spec, 20, 250);
    for (let i = 0; i < 240; i++) {
      calmSink.step({ ...ZERO, throttle: 0.2 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
      downdraft.step(
        { ...ZERO, throttle: 0.2 },
        'acro',
        DEFAULT_FLIGHT_TUNING,
        FIXED_DT,
        1,
        { ...CALM_ENVIRONMENT, turbulenceY: -4 }
      );
    }
    expect(downdraft.state.velocity.y).toBeLessThan(calmSink.state.velocity.y - 0.15);
    expect(downdraft.state.position.y).toBeLessThan(calmSink.state.position.y - 0.2);
    finiteModel(downdraft);

    const banked = airborne(spec, spec.stallSpeedMs * 0.85, 140);
    banked.setQuaternion(quatAxisAngle(0, 0, 1, -60 * DEG2RAD, quat()));
    banked.step({ ...ZERO, throttle: 0.2 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    expect(banked.stalled).toBe(true);
    finiteModel(banked);
  });

  it('recovers from alternating turbulence with finite state across all wings', () => {
    for (const wingSpec of WING_LIST) {
      const model = airborne(wingSpec, wingSpec.topSpeedMs * 0.55, 400);
      for (let i = 0; i < 300; i++) {
        const phase = i * 0.21;
        model.step(
          { ...ZERO, throttle: 0.45 },
          'acro',
          DEFAULT_FLIGHT_TUNING,
          FIXED_DT,
          1,
          {
            ...CALM_ENVIRONMENT,
            windX: 4,
            windZ: -2,
            turbulenceX: Math.sin(phase) * 1.2,
            turbulenceY: Math.cos(phase * 1.3) * 1.4,
            turbulenceZ: Math.sin(phase * 0.7 + 1) * 1.1
          }
        );
        expect(Number.isFinite(model.state.position.y)).toBe(true);
      }
      stepModel(model, { ...ZERO, throttle: 0.8 }, 'angle', 1.5, 1, CALM_ENVIRONMENT);
      finiteModel(model);
      expect(Number.isFinite(model.airspeed)).toBe(true);
      expect(Number.isFinite(model.alphaRad)).toBe(true);
    }
  });

  it('locks relaunch after touchdown until throttle drops below 10%', () => {
    const spec = wing('tbs-chupito');
    const model = new WingFlightModel(spec);
    model.reset(0, 0, 0, spec.groundClearanceM + 0.02);
    model.state.grounded = false;
    model.launched = true;
    model.state.velocity.z = -5;
    model.state.velocity.y = -0.4;
    stepModel(model, { ...ZERO, throttle: 0.3 }, 'angle', 0.5);
    expect(model.state.grounded).toBe(true);
    expect(model.lastGroundImpact.verticalSpeed).toBeLessThan(999);
    model.step({ ...ZERO, throttle: 0.5 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    expect(model.state.grounded).toBe(true);
    model.step({ ...ZERO, throttle: 0 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    model.step({ ...ZERO, throttle: 0.5 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    expect(model.state.grounded).toBe(false);
  });

  it('straight full throttle reaches 90–110% of catalog top speed within 25 s', () => {
    for (const spec of WING_LIST) {
      const model = new WingFlightModel(spec);
      model.reset(0, 0, 0, 200);
      model.state.grounded = false;
      model.launched = true;
      stepModel(model, { ...ZERO, throttle: 1 }, 'acro', 25);
      const speed = horizontalSpeed(model);
      expect(speed, spec.id).toBeGreaterThanOrEqual(spec.topSpeedMs * 0.9);
      expect(speed, spec.id).toBeLessThanOrEqual(spec.topSpeedMs * 1.1);
      expect(model.stalled, spec.id).toBe(false);
      expect(model.state.position.y).toBeGreaterThan(0);
      finiteModel(model);
    }
  });

  it('idle throttle decelerates', () => {
    const spec = wing('tbs-chupito');
    const model = airborne(spec, spec.topSpeedMs * 0.8);
    const before = horizontalSpeed(model);
    stepModel(model, ZERO, 'acro', 1.5);
    expect(horizontalSpeed(model)).toBeLessThan(before * 0.95);
  });

  it('stalls below stall speed and loses lift nose-down at high alpha', () => {
    const spec = wing('tbs-chupito');
    const slow = airborne(spec, 4, 120);
    stepModel(slow, { ...ZERO, throttle: 0.2 }, 'angle', 1);
    expect(slow.stalled).toBe(true);
    const slowFwd = slow.bodyForward({ x: 0, y: 0, z: 0 });
    expect(slowFwd.y).toBeLessThan(0);
    expect(slow.state.angularVelocity.x).toBeLessThan(0);

    const highAlpha = airborne(spec, 20, 120);
    highAlpha.setQuaternion(quatAxisAngle(1, 0, 0, 25 * DEG2RAD, quat()));
    const initialFwdY = highAlpha.bodyForward({ x: 0, y: 0, z: 0 }).y;
    highAlpha.step({ ...ZERO, throttle: 0.6 }, 'acro', DEFAULT_FLIGHT_TUNING, FIXED_DT);
    expect(highAlpha.stalled).toBe(true);
    expect(highAlpha.alphaRad).toBeGreaterThan(spec.stallAlphaRad);
    expect(highAlpha.state.angularVelocity.x).toBeLessThan(0);
    stepModel(highAlpha, { ...ZERO, throttle: 0.6 }, 'acro', 0.2);
    expect(highAlpha.bodyForward({ x: 0, y: 0, z: 0 }).y).toBeLessThan(initialFwdY);
  });

  it('reaches the catalog roll rate within 15% at cruise', () => {
    for (const spec of WING_LIST) {
      const model = airborne(spec, spec.topSpeedMs * 0.75, 200);
      stepModel(model, { ...ZERO, roll: 1, throttle: 0.5 }, 'acro', 0.6);
      const rateDeg = Math.abs(model.state.angularVelocity.z) * (180 / Math.PI);
      expect(rateDeg, spec.id).toBeGreaterThanOrEqual(spec.rollRateDegS * 0.85);
      expect(rateDeg, spec.id).toBeLessThanOrEqual(spec.rollRateDegS * 1.15);
      finiteModel(model);
    }
  });

  it('banks into a heading change and loses altitude without back-pressure', () => {
    const spec = wing('tbs-chupito');
    const model = airborne(spec, spec.topSpeedMs * 0.75, 120);
    const startHeading = model.state.headingRad;
    const startY = model.state.position.y;
    stepModel(model, { ...ZERO, roll: 1, pitch: 0, throttle: 0.8 }, 'angle', 2.5);
    const headingDelta = Math.abs(((model.state.headingRad - startHeading) * 180) / Math.PI);
    expect(headingDelta).toBeGreaterThan(3);
    expect(model.state.position.y).toBeLessThan(startY - 0.5);
    expect(model.stalled).toBe(false);
    finiteModel(model);
  });

  it('coordinates a 35° banked turn into the bank and levels or holds bank on roll release', () => {
    const spec = wing('tbs-chupito');
    for (const bankDeg of [-35, 35]) {
      const model = airborne(spec, spec.topSpeedMs * 0.75, 250);
      model.setQuaternion(quatAxisAngle(0, 0, 1, bankDeg * DEG2RAD, quat()));
      const startHeading = model.state.headingRad;
      stepModel(model, { ...ZERO, throttle: 0.65, pitch: -0.3 }, 'acro', 1.2);
      let delta = model.state.headingRad - startHeading;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      const expectedSign = bankDeg < 0 ? 1 : -1;
      expect((delta * expectedSign * 180) / Math.PI).toBeGreaterThan(12);
      const omega = Math.hypot(
        model.state.angularVelocity.x,
        model.state.angularVelocity.y,
        model.state.angularVelocity.z
      );
      expect(omega).toBeLessThan(10);
      finiteModel(model);
    }

    const angle = airborne(spec, spec.topSpeedMs * 0.75, 200);
    stepModel(angle, { ...ZERO, throttle: 0.65, roll: 0.73 }, 'angle', 0.25);
    stepModel(angle, { ...ZERO, throttle: 0.65 }, 'angle', 1.2);
    expect(angle.bodyUp({ x: 0, y: 0, z: 0 }).y).toBeGreaterThan(0.98);
    finiteModel(angle);

    const acro = airborne(spec, spec.topSpeedMs * 0.75, 200);
    stepModel(acro, { ...ZERO, throttle: 0.65, roll: 0.73 }, 'acro', 0.25);
    stepModel(acro, { ...ZERO, throttle: 0.65 }, 'acro', 1.2);
    expect(acro.bodyUp({ x: 0, y: 0, z: 0 }).y).toBeLessThan(0.95);
    finiteModel(acro);
  });

  it('pulling back climbs', () => {
    const spec = wing('tbs-chupito');
    const model = airborne(spec, spec.topSpeedMs * 0.75, 120);
    const startY = model.state.position.y;
    stepModel(model, { ...ZERO, pitch: -1, throttle: 0.8 }, 'angle', 1.5);
    expect(model.state.position.y).toBeGreaterThan(startY + 2);
    expect(model.state.velocity.y).toBeGreaterThan(0);
    expect(model.stalled).toBe(false);
    finiteModel(model);
  });

  it('twin-motor Penguin yaws while Chupito ignores yaw input', () => {
    const penguin = wing('atomrc-penguin');
    const penguinModel = airborne(penguin, penguin.topSpeedMs * 0.6, 120);
    const ph = penguinModel.state.headingRad;
    stepModel(penguinModel, { ...ZERO, yaw: 1, throttle: 0.8 }, 'acro', 0.5);
    const penguinDelta = Math.abs(((penguinModel.state.headingRad - ph) * 180) / Math.PI);
    expect(penguinDelta).toBeGreaterThan(10);

    const chupito = wing('tbs-chupito');
    const chupitoModel = airborne(chupito, chupito.topSpeedMs * 0.6, 120);
    const ch = chupitoModel.state.headingRad;
    stepModel(chupitoModel, { ...ZERO, yaw: 1, throttle: 0.8 }, 'acro', 0.5);
    const chupitoDelta = Math.abs(((chupitoModel.state.headingRad - ch) * 180) / Math.PI);
    expect(chupitoDelta).toBeLessThan(0.5);
  });

  it('classifies gentle belly landings as safe and hard, fast or banked touchdowns as crashes', () => {
    const touchdown = (model: WingFlightModel): void => {
      for (let i = 0; i < 240; i++) {
        model.step({ ...ZERO, throttle: 0.2 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
        if (model.state.grounded) break;
      }
    };
    for (const id of ['tbs-chupito', 'atomrc-penguin', 'sonicmodell-ar-wing-pro']) {
      const spec = wing(id);
      const gentle = new WingFlightModel(spec);
      gentle.reset(0, 0, 0, spec.groundClearanceM + 0.02);
      gentle.state.grounded = false;
      gentle.launched = true;
      gentle.state.velocity.x = 0;
      gentle.state.velocity.y = -0.4;
      gentle.state.velocity.z = -spec.landingMaxGroundSpeedMs * 0.4;
      touchdown(gentle);
      expect(gentle.state.grounded, id).toBe(true);
      expect(gentle.lastGroundImpact.verticalSpeed, id).toBeLessThan(999);

      const hard = new WingFlightModel(spec);
      hard.reset(0, 0, 0, spec.groundClearanceM + 0.02);
      hard.state.grounded = false;
      hard.launched = true;
      hard.state.velocity.y = -(spec.landingMaxSinkMs + 2);
      hard.state.velocity.z = -3;
      touchdown(hard);
      expect(hard.lastGroundImpact.verticalSpeed, id).toBeGreaterThanOrEqual(999);

      const fast = new WingFlightModel(spec);
      fast.reset(0, 0, 0, spec.groundClearanceM + 0.02);
      fast.state.grounded = false;
      fast.launched = true;
      fast.state.velocity.y = -0.3;
      fast.state.velocity.z = -(spec.landingMaxGroundSpeedMs + 4);
      touchdown(fast);
      expect(fast.lastGroundImpact.verticalSpeed, id).toBeGreaterThanOrEqual(999);

      const banked = new WingFlightModel(spec);
      banked.reset(0, 0, 0, spec.groundClearanceM + 0.02);
      banked.state.grounded = false;
      banked.launched = true;
      banked.state.velocity.y = -0.3;
      banked.state.velocity.z = -3;
      banked.setQuaternion(quatAxisAngle(0, 0, 1, -20 * DEG2RAD, quat()));
      touchdown(banked);
      expect(banked.lastGroundImpact.verticalSpeed, id).toBeGreaterThanOrEqual(999);
    }
  });

  it('Run reports wing touchdown as crash only beyond landing limits', () => {
    const spec = wing('tbs-chupito');
    const makeRun = () => new Run({ kind: 'free', mapId: 'foundry-yard', drone: spec });
    const prepare = (run: Run, vy: number, vz: number, roll = 0) => {
      expect(run.tryArm(0)).toBe(true);
      run.flight.state.grounded = false;
      run.flight.launched = true;
      run.flight.state.position.y = spec.groundClearanceM + 0.02;
      run.flight.state.velocity.x = 0;
      run.flight.state.velocity.y = vy;
      run.flight.state.velocity.z = vz;
      if (roll !== 0) {
        run.flight.setQuaternion(quatAxisAngle(0, 0, 1, roll * DEG2RAD, quat()));
      }
      run.events = [];
    };
    const land = (run: Run) => {
      for (let i = 0; i < 120; i++) {
        run.step(FIXED_DT, ZERO, 'angle', DEFAULT_FLIGHT_TUNING);
        if (run.telemetry.grounded || run.events.some((e) => e.type === 'crash')) break;
      }
    };
    const gentle = makeRun();
    prepare(gentle, -0.4, -5);
    land(gentle);
    expect(gentle.events.some((e) => e.type === 'crash')).toBe(false);
    expect(gentle.telemetry.grounded).toBe(true);

    const hard = makeRun();
    prepare(hard, -3, -5);
    land(hard);
    expect(hard.events.some((e) => e.type === 'crash' && e.cause === 'ground')).toBe(true);

    const fast = makeRun();
    prepare(fast, -0.4, -(spec.landingMaxGroundSpeedMs + 3));
    land(fast);
    expect(fast.events.some((e) => e.type === 'crash' && e.cause === 'ground')).toBe(true);

    const banked = makeRun();
    prepare(banked, -0.4, -5, -20);
    land(banked);
    expect(banked.events.some((e) => e.type === 'crash' && e.cause === 'ground')).toBe(true);
  });

  it('drains the battery and fades thrust with pack voltage', () => {
    const spec = wing('tbs-chupito');
    const run = new Run({ kind: 'free', mapId: 'foundry-yard', drone: spec });
    expect(run.tryArm(0)).toBe(true);
    for (let i = 0; i < 240; i++) {
      run.step(FIXED_DT, { ...ZERO, throttle: 1 }, 'angle', DEFAULT_FLIGHT_TUNING);
    }
    expect(run.battery.state.usedMah).toBeGreaterThan(0);
    expect(run.battery.state.flightTimeSec).toBeGreaterThan(1.5);
    expect(run.telemetry.airspeed).toBeGreaterThan(0);
    expect(run.telemetry.aircraftKind).toBe('wing');

    const fresh = airborne(spec, 0, 120);
    const faded = airborne(spec, 0, 120);
    stepModel(fresh, { ...ZERO, throttle: 1 }, 'acro', 0.8, 1);
    stepModel(faded, { ...ZERO, throttle: 1 }, 'acro', 0.8, 0.3);
    expect(fresh.currentTotalThrust()).toBeGreaterThan(faded.currentTotalThrust() * 2);
    expect(horizontalSpeed(fresh)).toBeGreaterThan(horizontalSpeed(faded));
  });
});

describe('aircraft model factory and in-flight swapping', () => {
  it('creates the right model class for each aircraft kind', () => {
    expect(createAircraftModel(getDefaultMultirotorSpec())).toBeInstanceOf(FlightModel);
    expect(createAircraftModel(wing('tbs-chupito'))).toBeInstanceOf(WingFlightModel);
  });

  it('Run swapAircraft preserves pose, race state and battery state of charge', () => {
    const multi = getDefaultMultirotorSpec();
    const track = raceTrack(6);
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track, drone: multi });
    expect(run.tryArm(0)).toBe(true);
    for (let i = 0; i < 370; i++) {
      run.step(FIXED_DT, ZERO, 'angle', DEFAULT_FLIGHT_TUNING);
    }
    expect(run.phase).toBe('running');
    const s = run.flight.state;
    s.grounded = false;
    s.position.x = 5;
    s.position.y = 20;
    s.position.z = -30;
    s.velocity.x = 1.5;
    s.velocity.y = -0.5;
    s.velocity.z = -14;
    s.angularVelocity.x = 0.1;
    s.angularVelocity.y = -0.2;
    s.angularVelocity.z = 0.3;
    run.battery.step(1, [1, 1, 1, 1], true);
    run.lap = 2;
    run.nextGateIndex = 1;
    run.raceElapsed = 12.5;
    run.armed = true;
    const oldSoc = run.battery.state.soc;
    const oldFlightTime = run.battery.state.flightTimeSec;
    const swap = wing('tbs-chupito');

    run.swapAircraft(swap);

    expect(run.drone.id).toBe(swap.id);
    expect(run.flight).toBeInstanceOf(WingFlightModel);
    const ns = run.flight.state;
    expect(ns.position).toEqual({ x: 5, y: 20, z: -30 });
    expect(ns.velocity).toEqual({ x: 1.5, y: -0.5, z: -14 });
    expect(ns.quaternion).toEqual(s.quaternion);
    expect(ns.angularVelocity).toEqual({ x: 0.1, y: -0.2, z: 0.3 });
    expect(ns.headingRad).toBeCloseTo(s.headingRad, 9);
    expect(run.phase).toBe('running');
    expect(run.lap).toBe(2);
    expect(run.nextGateIndex).toBe(1);
    expect(run.raceElapsed).toBe(12.5);
    expect(run.armed).toBe(true);
    expect(run.telemetry.aircraftKind).toBe('wing');
    expect(run.telemetry.launched).toBe(true);
    expect(Number.isFinite(run.telemetry.airspeed)).toBe(true);
    expect(Number.isFinite(run.telemetry.positionY)).toBe(true);
    expect(run.battery.spec).toBe(swap);
    expect(run.battery.state.soc).toBeCloseTo(oldSoc, 9);
    expect(run.battery.state.remainingMah).toBeCloseTo(swap.batteryCapacityMah * oldSoc, 6);
    expect(run.battery.state.usedMah).toBeCloseTo(swap.batteryCapacityMah * (1 - oldSoc), 6);
    expect(run.battery.state.flightTimeSec).toBeCloseTo(oldFlightTime, 9);
  });

  it('Run swapAircraft clamps a grounded aircraft to the new ground clearance', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    const swap = wing('tbs-chupito');
    expect(run.flight.state.grounded).toBe(true);
    run.swapAircraft(swap);
    expect(run.flight.state.position.y).toBeCloseTo(swap.groundClearanceM, 9);
    expect(run.flight.state.grounded).toBe(true);
    const back = getDefaultMultirotorSpec();
    run.swapAircraft(back);
    expect(run.flight.state.position.y).toBeCloseTo(back.groundClearanceM, 9);
    expect(run.telemetry.aircraftKind).toBe('multirotor');
  });

  it('rejects incompatible aircraft for school, indoor maps and small-gate races', () => {
    const chupito = wing('tbs-chupito');
    const multi = getDefaultMultirotorSpec();
    expect(aircraftSwapRejection(chupito, { kind: 'school', gates: [] })).toContain('Flight School');
    expect(aircraftSwapRejection(multi, { kind: 'school', gates: [] })).toBeNull();
    expect(aircraftSwapRejection(chupito, { kind: 'race', gates: [{ scale: 1 }] })).toContain('large-gate');
    expect(aircraftSwapRejection(chupito, { kind: 'race', gates: [{ scale: 6 }] })).toBeNull();
    expect(aircraftSwapRejection(chupito, { kind: 'free', gates: [], indoor: true })).toContain('Indoor');
    expect(aircraftSwapRejection(multi, { kind: 'free', gates: [], indoor: true })).toBeNull();
    expect(aircraftSwapRejection(multi, { kind: 'free', gates: [], planeOnly: true })).toContain('fixed-wing');
    expect(aircraftSwapRejection(chupito, { kind: 'free', gates: [], planeOnly: true })).toBeNull();
    expect(wingRaceAllowed([{ scale: 4 }, { scale: 6 }])).toBe(true);
    expect(wingRaceAllowed([{ scale: 1 }])).toBe(false);
    expect(DEFAULT_AIRCRAFT_ID).toBe('geprc-vapor-d5');
  });

  it('school runs force the default multirotor even when given a wing', () => {
    const run = new Run({
      kind: 'school',
      mapId: 'foundry-yard',
      lessonId: 'throttle-hover',
      drone: wing('tbs-chupito')
    });
    expect(run.drone.kind).toBe('multirotor');
    expect(run.drone.id).toBe(DEFAULT_AIRCRAFT_ID);
    expect(run.flight).toBeInstanceOf(FlightModel);
  });
});
