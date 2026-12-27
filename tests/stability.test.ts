import { describe, expect, it } from 'vitest';
import { MULTIROTOR_LIST, getAircraftSpec } from '../src/content/aircraft';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, FlightModel, MAX_ANGULAR_SPEED, type SimInput } from '../src/sim/flight';
import { Run } from '../src/game/Run';

function assertFiniteModel(model: FlightModel): void {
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
  const omega = Math.hypot(s.angularVelocity.x, s.angularVelocity.y, s.angularVelocity.z);
  expect(omega).toBeLessThanOrEqual(MAX_ANGULAR_SPEED + 1e-6);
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
        model.step(input, i % 3 === 0 ? 'acro' : 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT);
        assertFiniteModel(model);
      }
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
