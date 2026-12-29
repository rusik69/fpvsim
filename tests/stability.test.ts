import { describe, expect, it } from 'vitest';
import { MULTIROTOR_LIST, WING_LIST, getAircraftSpec, getDefaultMultirotorSpec } from '../src/content/aircraft';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, FlightModel, MAX_ANGULAR_SPEED, type SimInput } from '../src/sim/flight';
import { WingFlightModel, MAX_WING_ANGULAR_SPEED } from '../src/sim/wingFlight';
import type { AircraftModel, FlightEnvironment } from '../src/sim/aircraft';
import { Run } from '../src/game/Run';

function assertFiniteModel(model: AircraftModel, maxOmega = MAX_ANGULAR_SPEED): void {
  const s = model.state;
  for (const v of [s.position.x, s.position.y, s.position.z]) expect(Number.isFinite(v)).toBe(true);
  for (const v of [s.velocity.x, s.velocity.y, s.velocity.z]) expect(Number.isFinite(v)).toBe(true);
  for (const v of [s.quaternion.x, s.quaternion.y, s.quaternion.z, s.quaternion.w]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const v of [s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z]) {
    expect(Number.isFinite(v)).toBe(true);
  }
  for (const m of s.motors) {
    expect(Number.isFinite(m)).toBe(true);
    expect(m).toBeGreaterThanOrEqual(-1e-12);
    expect(m).toBeLessThanOrEqual(1 + 1e-12);
  }
  const omega = Math.hypot(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z);
  expect(omega).toBeLessThanOrEqual(maxOmega + 1e-6);
}

function varyingEnvironment(i: number): FlightEnvironment {
  return {
    windX: 4.5 * Math.sin(i * 0.05),
    windY: 1.2 * Math.cos(i * 0.07),
    windZ: 3.5 * Math.cos(i * 0.04),
    turbulenceX: 1.4 * Math.sin(i * 0.11),
    turbulenceY: 1.1 * Math.cos(i * 0.09),
    turbulenceZ: 0.9 * Math.sin(i * 0.13)
  };
}

describe('multirotor numerical stability', () => {
  it('keeps every catalog spec finite with saturating alternating stick inputs', () => {
    expect(MULTIROTOR_LIST).toHaveLength(40);
    for (const spec of MULTIROTOR_LIST) {
      const model = new FlightModel(spec);
      model.reset(0, 0, 0, 10);
      for (let i = 0; i < 600; i++) {
        const phase = Math.floor(i / 40) % 4;
        const input: SimInput = {
          throttle: 1,
          roll: phase === 0 ? 1 : phase === 2 ? -1 : 0,
          pitch: phase === 1 ? 1 : phase === 3 ? -1 : 0,
          yaw: i % 2 === 0 ? 1 : -1,
          rawRoll: phase === 0 ? 1 : phase === 2 ? -1 : 0,
          rawPitch: phase === 1 ? 1 : phase === 3 ? -1 : 0,
          rawYaw: i % 2 === 0 ? 1 : -1
        };
        model.step(
          input,
          i % 3 === 0 ? 'acro' : 'angle',
          DEFAULT_FLIGHT_TUNING,
          FIXED_DT,
          1,
          varyingEnvironment(i)
        );
        assertFiniteModel(model);
      }
    }
  });

  it('keeps every wing finite with nonzero varying wind and turbulence', () => {
    expect(WING_LIST).toHaveLength(5);
    for (const spec of WING_LIST) {
      const model = new WingFlightModel(spec);
      model.reset(0, 0, 0, 300);
      model.state.grounded = false;
      model.launched = true;
      model.state.velocity.z = -spec.topSpeedMs * 0.6;
      for (let i = 0; i < 600; i++) {
        const phase = Math.floor(i / 40) % 4;
        const input: SimInput = {
          throttle: 0.4 + 0.15 * Math.sin(i * 0.03),
          roll: phase === 0 ? 0.8 : phase === 2 ? -0.8 : 0,
          pitch: phase === 1 ? 0.6 : phase === 3 ? -0.6 : 0,
          yaw: i % 2 === 0 ? 0.5 : -0.5
        };
        model.step(
          input,
          i % 3 === 0 ? 'acro' : 'angle',
          DEFAULT_FLIGHT_TUNING,
          FIXED_DT,
          1,
          varyingEnvironment(i)
        );
        assertFiniteModel(model, MAX_WING_ANGULAR_SPEED);
      }
    }
  });

  it('keeps Run wind/turbulence telemetry finite and link healthy near home', () => {
    const runs = [
      { mapId: 'foundry-yard' as const, drone: getDefaultMultirotorSpec() },
      { mapId: 'alpine-valley' as const, drone: getDefaultMultirotorSpec() },
      { mapId: 'granite-ridge' as const, drone: getAircraftSpec('tbs-mojito') }
    ];
    for (const { mapId, drone } of runs) {
      const run = new Run({
        kind: 'free',
        mapId,
        drone,
        environment: { wind: true, turbulence: true }
      });
      expect(run.tryArm(0)).toBe(true);
      for (let i = 0; i < 600; i++) {
        run.step(FIXED_DT, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
      }
      const t = run.telemetry;
      const values = [
        t.positionX,
        t.positionY,
        t.positionZ,
        t.velocityX,
        t.velocityY,
        t.velocityZ,
        t.headingDeg,
        t.windX,
        t.windY,
        t.windZ,
        t.windSpeedMps,
        t.windDirDeg,
        t.turbulenceMps,
        t.linkQuality,
        t.linkObstruction,
        t.linkDistanceM,
        t.batteryPercent,
        t.altitude,
        t.speed
      ];
      for (const value of values) expect(Number.isFinite(value)).toBe(true);
      expect(t.failsafe).toBe(false);
      expect(t.windSpeedMps).toBeGreaterThan(0.5);
      expect(t.turbulenceMps).toBeGreaterThan(0);
    }
  });

  it('keeps the BetaFPV Air65 II controllable through sustained roll input', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard', drone: getAircraftSpec('betafpv-air65-ii') });
    expect(run.tryArm(0)).toBe(true);
    const input: SimInput = { throttle: 0.65, roll: 1, pitch: 0, yaw: 0, rawRoll: 1, rawPitch: 0, rawYaw: 0 };
    for (let i = 0; i < 360; i++) {
      run.step(FIXED_DT, input, 'acro', DEFAULT_FLIGHT_TUNING);
    }
    const t = run.telemetry;
    for (const v of [
      t.positionX,
      t.positionY,
      t.positionZ,
      t.velocityX,
      t.velocityY,
      t.velocityZ,
      t.headingDeg,
      run.flight.state.quaternion.x,
      run.flight.state.quaternion.y,
      run.flight.state.quaternion.z,
      run.flight.state.quaternion.w
    ]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(run.events.some((e) => e.type === 'crash')).toBe(false);
    const omega = Math.hypot(
      run.flight.state.angularVelocity.x,
      run.flight.state.angularVelocity.y,
      run.flight.state.angularVelocity.z
    );
    expect(omega).toBeLessThanOrEqual(MAX_ANGULAR_SPEED + 1e-6);
  });
});
