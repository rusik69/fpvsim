import { describe, expect, it } from 'vitest';
import { BatteryModel, type BatteryWarning } from '../src/sim/battery';
import { getDefaultMultirotorSpec } from '../src/content/aircraft';
import { Run } from '../src/game/Run';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, FlightModel } from '../src/sim/flight';

const SPEC = getDefaultMultirotorSpec();
const ZERO_INPUT = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const FULL_MOTORS = [1, 1, 1, 1] as const;

describe('battery model', () => {
  it('starts with a fresh full pack at 4.2 V/cell and full power', () => {
    const b = new BatteryModel(SPEC);
    expect(b.state.cellVoltageV).toBeCloseTo(4.2, 6);
    expect(b.state.voltageV).toBeCloseTo(SPEC.batteryCells * 4.2, 6);
    expect(b.state.remainingMah).toBe(SPEC.batteryCapacityMah);
    expect(b.state.usedMah).toBe(0);
    expect(b.state.soc).toBe(1);
    expect(b.state.currentA).toBe(0);
    expect(b.state.flightTimeSec).toBe(0);
    expect(b.state.warning).toBe('ok');
    expect(b.powerScale).toBe(1);
    expect(b.isEmpty).toBe(false);
  });

  it('drains and sags under load, and does not drain while disarmed', () => {
    const idle = new BatteryModel(SPEC);
    idle.step(1, FULL_MOTORS, false);
    expect(idle.state.usedMah).toBe(0);
    expect(idle.state.currentA).toBe(0);
    expect(idle.state.voltageV).toBeCloseTo(SPEC.batteryCells * 4.2, 6);
    expect(idle.state.flightTimeSec).toBe(0);
    expect(idle.powerScale).toBe(1);

    const b = new BatteryModel(SPEC);
    b.step(1, FULL_MOTORS, true);
    expect(b.state.usedMah).toBeGreaterThan(0);
    expect(b.state.currentA).toBeGreaterThan(0);
    expect(b.state.voltageV).toBeLessThan(SPEC.batteryCells * 4.2);
    expect(b.state.cellVoltageV).toBeLessThan(4.2);
    expect(b.state.flightTimeSec).toBe(1);
    expect(b.state.remainingMah).toBeLessThan(SPEC.batteryCapacityMah);
    expect(b.powerScale).toBeLessThan(1);
    expect(b.powerScale).toBeGreaterThan(0.5);
  });

  it('transitions monotonically through low, critical and empty while power fades to zero', () => {
    const b = new BatteryModel(SPEC);
    const order: BatteryWarning[] = ['ok', 'low', 'critical', 'empty'];
    const seen: BatteryWarning[] = ['ok'];
    let prevIndex = 0;
    let prevScale = b.powerScale;
    let steps = 0;
    while (!b.isEmpty && steps++ < 5000) {
      b.step(0.25, FULL_MOTORS, true);
      const index = order.indexOf(b.state.warning);
      expect(index).toBeGreaterThanOrEqual(prevIndex);
      if (index > prevIndex) {
        seen.push(b.state.warning);
        prevIndex = index;
      }
      expect(b.powerScale).toBeLessThanOrEqual(prevScale + 1e-9);
      expect(Number.isFinite(b.state.voltageV)).toBe(true);
      expect(b.state.cellVoltageV).toBeGreaterThanOrEqual(2.8 - 1e-9);
      prevScale = b.powerScale;
    }
    expect(b.isEmpty).toBe(true);
    expect(seen).toEqual(['ok', 'low', 'critical', 'empty']);
    expect(b.state.remainingMah).toBe(0);
    expect(b.state.soc).toBe(0);
    expect(b.state.warning).toBe('empty');
    expect(b.powerScale).toBeLessThanOrEqual(0.02);
    expect(b.state.flightTimeSec).toBeGreaterThan(0);
  });

  it('resets to a fresh full pack', () => {
    const b = new BatteryModel(SPEC);
    for (let i = 0; i < 40; i++) b.step(1, FULL_MOTORS, true);
    expect(b.state.usedMah).toBeGreaterThan(0);
    expect(b.state.powerScale).toBeLessThan(1);
    b.reset();
    expect(b.state.remainingMah).toBe(SPEC.batteryCapacityMah);
    expect(b.state.usedMah).toBe(0);
    expect(b.state.flightTimeSec).toBe(0);
    expect(b.state.cellVoltageV).toBeCloseTo(4.2, 6);
    expect(b.state.warning).toBe('ok');
    expect(b.powerScale).toBe(1);
    expect(b.isEmpty).toBe(false);
  });
});

describe('run battery integration', () => {
  it('drains while armed and updates telemetry; disarm preserves the remaining charge', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    expect(run.telemetry.batteryVoltageV).toBeCloseTo(SPEC.batteryCells * 4.2, 6);
    expect(run.telemetry.batteryPercent).toBe(100);
    expect(run.telemetry.flightTimeSec).toBe(0);
    expect(run.tryArm(0)).toBe(true);
    for (let i = 0; i < 120; i++) {
      run.step(FIXED_DT, { ...ZERO_INPUT, throttle: 0.55 }, 'angle', DEFAULT_FLIGHT_TUNING);
    }
    const used = run.telemetry.batteryUsedMah;
    const remaining = run.telemetry.batteryRemainingMah;
    const time = run.telemetry.flightTimeSec;
    expect(used).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(SPEC.batteryCapacityMah);
    expect(time).toBeCloseTo(1, 1);
    expect(run.telemetry.batteryPercent).toBeLessThan(100);
    expect(run.telemetry.batteryVoltageV).toBeLessThan(SPEC.batteryCells * 4.2);
    expect(run.telemetry.batteryCurrentA).toBeGreaterThan(0);
    expect(run.telemetry.batteryWarning).toBe('ok');

    // Disarmed stepping freezes drain and flight time without resetting the pack.
    run.disarm();
    const remainingAtDisarm = run.battery.state.remainingMah;
    const timeAtDisarm = run.battery.state.flightTimeSec;
    for (let i = 0; i < 60; i++) {
      run.step(FIXED_DT, { ...ZERO_INPUT, throttle: 0.5 }, 'angle', DEFAULT_FLIGHT_TUNING);
    }
    expect(run.battery.state.remainingMah).toBeCloseTo(remainingAtDisarm, 9);
    expect(run.battery.state.flightTimeSec).toBeCloseTo(timeAtDisarm, 9);
    expect(run.battery.state.remainingMah).toBeLessThan(SPEC.batteryCapacityMah);
    // Re-arming keeps the partial pack.
    expect(run.tryArm(0)).toBe(true);
    expect(run.battery.state.remainingMah).toBeLessThan(SPEC.batteryCapacityMah);
  });

  it('rejects arming on an empty pack and shows the reset prompt state via reset', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    while (!run.battery.isEmpty) run.battery.step(1, FULL_MOTORS, true);
    expect(run.battery.isEmpty).toBe(true);
    expect(run.tryArm(0)).toBe(false);
    run.safeReset('manual');
    expect(run.battery.isEmpty).toBe(false);
    expect(run.battery.state.remainingMah).toBe(SPEC.batteryCapacityMah);
    expect(run.tryArm(0)).toBe(true);
  });

  it('restores a fresh pack and zero flight time on safeReset, crash, resetRun and school retry', () => {
    const drain = (run: Run) => {
      run.armed = true;
      for (let i = 0; i < 120; i++) {
        run.step(FIXED_DT, { ...ZERO_INPUT, throttle: 0.6 }, 'angle', DEFAULT_FLIGHT_TUNING);
      }
      expect(run.battery.state.usedMah).toBeGreaterThan(0);
      expect(run.battery.state.flightTimeSec).toBeGreaterThan(0);
    };

    const free = new Run({ kind: 'free', mapId: 'foundry-yard' });
    drain(free);
    free.safeReset('manual');
    expect(free.battery.state.usedMah).toBe(0);
    expect(free.battery.state.remainingMah).toBe(SPEC.batteryCapacityMah);
    expect(free.battery.state.flightTimeSec).toBe(0);
    expect(free.telemetry.batteryPercent).toBe(100);

    drain(free);
    free.setCollisionSweep(() => true);
    free.step(FIXED_DT, { ...ZERO_INPUT, throttle: 0.6 }, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(free.battery.state.usedMah).toBe(0);
    expect(free.battery.state.flightTimeSec).toBe(0);
    expect(free.battery.state.powerScale).toBe(1);

    free.setCollisionSweep(null);
    drain(free);
    free.resetRun('angle');
    expect(free.battery.state.usedMah).toBe(0);
    expect(free.battery.state.flightTimeSec).toBe(0);
    expect(free.battery.state.remainingMah).toBe(SPEC.batteryCapacityMah);

    const school = new Run({ kind: 'school', mapId: 'foundry-yard', lessonId: 'throttle-hover' });
    drain(school);
    school.restartSchoolLesson();
    expect(school.battery.state.usedMah).toBe(0);
    expect(school.battery.state.flightTimeSec).toBe(0);
    expect(school.battery.state.remainingMah).toBe(SPEC.batteryCapacityMah);
  });

  it('fades thrust when the pack sags', () => {
    const b = new BatteryModel(SPEC);
    while (b.powerScale > 0.5) b.step(0.25, FULL_MOTORS, true);
    const scale = b.powerScale;
    expect(scale).toBeGreaterThan(0.25);
    expect(scale).toBeLessThanOrEqual(0.5);
    const fresh = new FlightModel(SPEC);
    fresh.reset(0, 0, 0, 10);
    const faded = new FlightModel(SPEC);
    faded.reset(0, 0, 0, 10);
    for (let i = 0; i < 48; i++) {
      fresh.step({ ...ZERO_INPUT, throttle: 1 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, 1);
      faded.step({ ...ZERO_INPUT, throttle: 1 }, 'angle', DEFAULT_FLIGHT_TUNING, FIXED_DT, scale);
    }
    expect(faded.currentTotalThrust()).toBeLessThan(fresh.currentTotalThrust() * 0.6);
    expect(faded.state.velocity.y).toBeLessThan(fresh.state.velocity.y);
  });
});
