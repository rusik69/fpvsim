import { describe, expect, it } from 'vitest';
import { getAircraftSpec, getDefaultMultirotorSpec } from '../src/content/aircraft';
import {
  CALM_ENVIRONMENT,
  createAircraftModel,
  type AircraftModel,
  type SimInput
} from '../src/sim/aircraft';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, hoverThrottleFor } from '../src/sim/flight';
import {
  RTH_WING_LOITER_RADIUS_M,
  computeReturnHomeInput,
  type ReturnHomeContext
} from '../src/sim/returnToHome';

const ZERO_INPUT: SimInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0, rawRoll: 0, rawPitch: 0, rawYaw: 0 };

function wingHeadingError(model: AircraftModel, ctx: ReturnHomeContext): number {
  const s = model.state;
  const dx = ctx.homeX - s.position.x;
  const dz = ctx.homeZ - s.position.z;
  const distance = Math.hypot(dx, dz);
  const desiredHeading =
    distance > RTH_WING_LOITER_RADIUS_M
      ? Math.atan2(dx, -dz)
      : Math.atan2(s.position.x - ctx.homeX, -(s.position.z - ctx.homeZ)) + Math.PI / 2;
  const error = desiredHeading - s.headingRad;
  return Math.atan2(Math.sin(error), Math.cos(error));
}

describe('computeReturnHomeInput', () => {
  it('climbs over ridge terrain instead of flying level at ground height', () => {
    const ctx: ReturnHomeContext = {
      homeX: 0,
      homeZ: 0,
      homeGroundY: 0,
      groundAt: (x) => (x >= 20 && x <= 100 ? 200 : 0),
      powerScale: 1
    };

    const wingSpec = getAircraftSpec('tbs-chupito');
    if (wingSpec.kind !== 'wing') throw new Error('expected a wing spec');
    const wing = createAircraftModel(wingSpec);
    wing.reset(120, 0, 0, 50);
    wing.state.grounded = false;
    wing.launched = true;
    wing.airspeed = 20;
    const wingOut: SimInput = { ...ZERO_INPUT };
    computeReturnHomeInput(wingSpec, wing, ctx, wingOut);
    expect(wingOut.rawPitch).toBeLessThan(0);

    const multiSpec = getDefaultMultirotorSpec();
    const multi = createAircraftModel(multiSpec);
    multi.reset(120, 0, 0, 50);
    multi.state.grounded = false;
    const multiOut: SimInput = { ...ZERO_INPUT };
    computeReturnHomeInput(multiSpec, multi, ctx, multiOut);
    expect(multiOut.throttle).toBeGreaterThan(hoverThrottleFor(multiSpec));
  });

  it('guides an airborne wing toward home and keeps it non-stalled for five seconds', () => {
    const spec = getAircraftSpec('tbs-chupito');
    if (spec.kind !== 'wing') throw new Error('expected a wing spec');
    const model = createAircraftModel(spec);
    model.reset(300, -300, -90, 120);
    model.state.grounded = false;
    model.launched = true;
    model.state.velocity.x = -20;
    model.state.velocity.z = 0;
    model.airspeed = 20;

    const ctx: ReturnHomeContext = {
      homeX: 0,
      homeZ: 0,
      homeGroundY: 0,
      groundAt: () => 0,
      powerScale: 1
    };
    const out: SimInput = { ...ZERO_INPUT };
    const initialDistance = Math.hypot(model.state.position.x, model.state.position.z);
    const initialError = Math.abs(wingHeadingError(model, ctx));
    expect(initialError).toBeGreaterThan(0.5);

    const steps = Math.round(5 / FIXED_DT);
    for (let i = 0; i < steps; i++) {
      computeReturnHomeInput(spec, model, ctx, out);
      model.step(out, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1, CALM_ENVIRONMENT);
      expect(model.stalled).toBe(false);
      if (i % 30 === 0) {
        const s = model.state;
        for (const value of [
          s.position.x,
          s.position.y,
          s.position.z,
          s.velocity.x,
          s.velocity.y,
          s.velocity.z,
          s.quaternion.x,
          s.quaternion.y,
          s.quaternion.z,
          s.quaternion.w
        ]) {
          expect(Number.isFinite(value)).toBe(true);
        }
      }
    }

    const finalDistance = Math.hypot(model.state.position.x, model.state.position.z);
    expect(finalDistance).toBeLessThan(initialDistance);
    expect(Math.abs(wingHeadingError(model, ctx))).toBeLessThan(initialError);
  });
});
