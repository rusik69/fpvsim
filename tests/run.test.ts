import { describe, expect, it } from 'vitest';
import { Run, testGateCrossing, evaluateGateCrossing } from '../src/game/Run';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT } from '../src/sim/flight';
import { getDefaultAircraftSpec } from '../src/content/aircraft';
import type { GateObject, TrackDef } from '../src/data/schemas';

const GROUND_CENTER_Y = getDefaultAircraftSpec().groundClearanceM;

const gate1: GateObject = { id: 'g1', type: 'gate', x: 0, y: 2.0, z: -20, yaw: 0, scale: 1 };
const gate2: GateObject = { id: 'g2', type: 'gate', x: 0, y: 2.5, z: -42, yaw: 0, scale: 1 };
const gate3: GateObject = { id: 'g3', type: 'gate', x: 8, y: 3.0, z: -60, yaw: 0, scale: 1 };

function makeTrack(gates: GateObject[] = [gate1, gate2], laps: 1 | 2 | 3 = 3): TrackDef {
  return {
    schema: 1,
    id: 'test-track',
    name: 'Test Track',
    mapId: 'foundry-yard',
    start: { x: 0, z: 0, yaw: 0 },
    objects: gates,
    route: gates.map((g) => g.id),
    laps,
    updatedAt: '2025-01-01T00:00:00.000Z'
  };
}

const LOW = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
const stepSecs = (run: Run, secs: number, input = LOW, mode: 'acro' | 'angle' | 'horizon' = 'angle') => {
  const steps = Math.round(secs / FIXED_DT);
  for (let i = 0; i < steps; i++) run.step(FIXED_DT, input, mode, DEFAULT_FLIGHT_TUNING);
};

function startRunning(run: Run): void {
  expect(run.tryArm(0)).toBe(true);
  stepSecs(run, 3.05);
  expect(run.phase).toBe('running');
}

function crossGate(run: Run, gate: GateObject, opts: { speed?: number; reverse?: boolean; localX?: number; localY?: number; dirSign?: number } = {}) {
  const speed = opts.speed ?? 120;
  const dirSign = opts.dirSign ?? (opts.reverse ? -1 : 1); // 1 = forward through gate, -1 = backwards
  const yaw = (gate.yaw * Math.PI) / 180;
  const fx = Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = Math.sin(yaw);
  const cy = gate.y + 1.1;
  const lx = opts.localX ?? 0;
  const ly = opts.localY ?? 0;
  const offsetBehind = -0.2 * dirSign;
  const s = run.flight.state;
  s.position.x = gate.x + rx * lx + fx * offsetBehind;
  s.position.y = cy + ly;
  s.position.z = gate.z + rz * lx + fz * offsetBehind;
  s.velocity.x = fx * speed * dirSign;
  s.velocity.y = 0;
  s.velocity.z = fz * speed * dirSign;
  s.angularVelocity.x = 0;
  s.angularVelocity.y = 0;
  s.angularVelocity.z = 0;
  s.quaternion.x = 0;
  s.quaternion.y = 0;
  s.quaternion.z = 0;
  s.quaternion.w = 1;
  run.step(FIXED_DT, LOW, 'angle', DEFAULT_FLIGHT_TUNING);
}

describe('analytic gate crossing', () => {
  const base = { px: 0, py: 3.1, pz: -18, cx: 0, cy: 3.1, cz: -22 };
  it('accepts a forward crossing through the aperture', () => {
    const r = testGateCrossing(base, gate1);
    expect(r.passed).toBe(true);
    expect(r.localX).toBeCloseTo(0);
    expect(r.localY).toBeCloseTo(0);
  });

  it('rejects reverse crossings', () => {
    const r = testGateCrossing({ px: 0, py: 3.1, pz: -22, cx: 0, cy: 3.1, cz: -18 }, gate1);
    expect(r.passed).toBe(false);
  });

  it('rejects crossings outside the inset aperture', () => {
    expect(testGateCrossing({ ...base, px: 1.0, cx: 1.0 }, gate1).passed).toBe(true);
    expect(testGateCrossing({ ...base, px: 1.2, cx: 1.2 }, gate1).passed).toBe(false);
    expect(testGateCrossing({ ...base, py: 3.1 + 0.8, cy: 3.1 + 0.8 }, gate1).passed).toBe(true);
    expect(testGateCrossing({ ...base, py: 3.1 + 1.0, cy: 3.1 + 1.0 }, gate1).passed).toBe(false);
  });

  it('detects high-speed tunnelled crossings analytically', () => {
    const r = testGateCrossing({ px: 0, py: 3.1, pz: 40, cx: 0, cy: 3.1, cz: -120 }, gate1);
    expect(r.passed).toBe(true);
  });

  it('respects gate yaw orientation', () => {
    const eastGate: GateObject = { ...gate1, x: 10, z: 0, yaw: 90 };
    // yaw 90: forward is +X (east), so behind is west (x=8), front is east (x=12)
    expect(testGateCrossing({ px: 8, py: 3.1, pz: 0, cx: 12, cy: 3.1, cz: 0 }, eastGate).passed).toBe(true);
    expect(testGateCrossing({ px: 12, py: 3.1, pz: 0, cx: 8, cy: 3.1, cz: 0 }, eastGate).passed).toBe(false);
  });

  it('fills a reusable result without allocating', () => {
    const out = { passed: false, distance: 0, localX: 0, localY: 0 };
    expect(evaluateGateCrossing(0, 3.1, -18, 0, 3.1, -22, gate1, GROUND_CENTER_Y, out)).toBe(true);
    expect(out.passed).toBe(true);
  });

  it('scales the aperture and centre height for large gates', () => {
    const big: GateObject = { id: 'big', type: 'gate', x: 0, y: 10, z: -20, yaw: 0, scale: 4 };
    const centerY = 10 + 1.1 * 4;
    expect(testGateCrossing({ px: 0, py: centerY, pz: -18, cx: 0, cy: centerY, cz: -22 }, big).passed).toBe(true);
    expect(testGateCrossing({ px: 4.4, py: centerY, pz: -18, cx: 4.4, cy: centerY, cz: -22 }, big).passed).toBe(true);
    expect(testGateCrossing({ px: 4.7, py: centerY, pz: -18, cx: 4.7, cy: centerY, cz: -22 }, big).passed).toBe(false);
    expect(testGateCrossing({ px: 0, py: centerY, pz: -18, cx: 0, cy: centerY, cz: -22 }, gate1).passed).toBe(false);
    expect(testGateCrossing({ px: 0, py: 3.1, pz: -18, cx: 0, cy: 3.1, cz: -22 }, big).passed).toBe(false);
  });
});

describe('race lifecycle and ordered gates', () => {
  it('requires fresh arm at low throttle and a 3.0 s countdown that cancels on disarm', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack() });
    expect(run.armed).toBe(false);
    expect(run.phase).toBe('ready');
    // Stays ready unarmed.
    stepSecs(run, 2);
    expect(run.phase).toBe('ready');
    // Cannot arm at high throttle.
    expect(run.tryArm(0.2)).toBe(false);
    expect(run.armed).toBe(false);
    // Fresh arm at low throttle; holding ARM does not re-arm.
    expect(run.tryArm(0)).toBe(true);
    expect(run.tryArm(0)).toBe(false);
    // Armed but throttle high: no countdown.
    run.step(FIXED_DT, { ...LOW, throttle: 0.2 }, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.phase).toBe('ready');
    // Throttle low starts countdown.
    run.step(FIXED_DT, LOW, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.phase).toBe('countdown');
    expect(run.countdownRemaining).toBeCloseTo(3.0, 5);
    // Pause-like freeze: not stepping does not advance countdown.
    const before = run.countdownRemaining;
    expect(run.countdownRemaining).toBe(before);
    stepSecs(run, 0.5);
    expect(run.countdownRemaining).toBeLessThan(2.6);
    // Disarm cancels to ready.
    run.disarm();
    expect(run.phase).toBe('ready');
    expect(run.countdownRemaining).toBe(0);
    // Re-arm and run countdown to finish.
    expect(run.tryArm(0)).toBe(true);
    run.step(FIXED_DT, LOW, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.phase).toBe('countdown');
    stepSecs(run, 2.99);
    expect(run.phase).toBe('countdown');
    stepSecs(run, 0.05);
    expect(run.phase).toBe('running');
    expect(run.raceElapsed).toBeGreaterThan(0);
    expect(run.raceElapsed).toBeLessThan(0.1);
  });

  it('accepts gates only in route order and rejects reverse, out-of-order and outside-aperture crossings', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack([gate1, gate2], 3) });
    startRunning(run);
    run.drainEvents();

    // Out of order: fly through gate 2 first.
    crossGate(run, gate2);
    expect(run.nextGateIndex).toBe(0);
    expect(run.drainEvents().filter((e) => e.type === 'gatePassed')).toHaveLength(0);

    // Reverse through gate 1.
    crossGate(run, gate1, { reverse: true });
    expect(run.nextGateIndex).toBe(0);

    // Outside aperture through gate 1.
    crossGate(run, gate1, { localX: 1.3 });
    expect(run.nextGateIndex).toBe(0);

    // High-speed forward crossing through gate 1.
    crossGate(run, gate1, { speed: 1200 });
    expect(run.nextGateIndex).toBe(1);
    const passed = run.drainEvents().filter((e) => e.type === 'gatePassed');
    expect(passed).toHaveLength(1);
    expect(passed[0]).toMatchObject({ gateId: 'g1', gateIndex: 0, lap: 1 });

    // Gate 2 completes lap 1.
    crossGate(run, gate2, { speed: 600 });
    expect(run.lap).toBe(2);
    expect(run.nextGateIndex).toBe(0);
    expect(run.lapTimes).toHaveLength(1);
    expect(run.phase).toBe('running');
  });

  it('freezes the result on lap 3 arrival and reports bests', () => {
    const run = new Run({
      kind: 'race',
      mapId: 'foundry-yard',
      track: makeTrack([gate1, gate2], 3),
      previousBest: { bestTotalMs: null, bestLapMs: null }
    });
    startRunning(run);
    run.drainEvents();
    for (let lap = 1; lap <= 3; lap++) {
      crossGate(run, gate1);
      crossGate(run, gate2);
    }
    expect(run.phase).toBe('finished');
    expect(run.result).not.toBeNull();
    expect(run.result!.lapTimesMs).toHaveLength(3);
    expect(run.result!.bestLapMs).toBeLessThanOrEqual(run.result!.totalMs);
    expect(run.result!.isTotalPB).toBe(true);
    expect(run.result!.isLapPB).toBe(true);
    const frozenElapsed = run.raceElapsed;
    const frozenTotal = run.result!.totalMs;
    const pos = { ...run.flight.state.position };
    const events = run.drainEvents();
    expect(events.filter((e) => e.type === 'lapCompleted')).toHaveLength(3);
    expect(events.filter((e) => e.type === 'raceFinished')).toHaveLength(1);
    // Stepping after finish changes neither timer, result, nor position.
    stepSecs(run, 2.0, { throttle: 1, roll: 1, pitch: 1, yaw: 1 }, 'acro');
    expect(run.raceElapsed).toBe(frozenElapsed);
    expect(run.result!.totalMs).toBe(frozenTotal);
    expect(run.flight.state.position).toEqual(pos);
    expect(run.drainEvents()).toHaveLength(0);
  });

  it('reports non-PB when previous records are faster', () => {
    const run = new Run({
      kind: 'race',
      mapId: 'foundry-yard',
      track: makeTrack([gate1, gate2], 1),
      previousBest: { bestTotalMs: 1, bestLapMs: 1 }
    });
    startRunning(run);
    crossGate(run, gate1);
    crossGate(run, gate2);
    expect(run.phase).toBe('finished');
    expect(run.result!.isTotalPB).toBe(false);
    expect(run.result!.isLapPB).toBe(false);
  });

  it('crash preserves elapsed time and completed laps, clears current-lap progress, resets to pad and counts fade while clock runs', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack([gate1, gate2], 3) });
    startRunning(run);
    run.drainEvents();
    // Finish lap 1.
    crossGate(run, gate1);
    crossGate(run, gate2);
    expect(run.lap).toBe(2);
    // Progress one gate in lap 2.
    crossGate(run, gate1);
    expect(run.nextGateIndex).toBe(1);
    run.flight.state.velocity.x = 0;
    run.flight.state.velocity.y = 0;
    run.flight.state.velocity.z = 0;
    stepSecs(run, 0.5);
    const elapsedBeforeCrash = run.raceElapsed;
    const lapsBefore = [...run.lapTimes];

    let collide = true;
    run.setCollisionSweep((_px, _py, _pz, _nx, _ny) => collide && _ny > 0.5);
    run.flight.state.position.x = 0;
    run.flight.state.position.y = 6;
    run.flight.state.position.z = 0;
    run.step(FIXED_DT, LOW, 'angle', DEFAULT_FLIGHT_TUNING);
    collide = false;

    const events = run.drainEvents();
    expect(events.some((e) => e.type === 'crash' && e.cause === 'collision')).toBe(true);
    expect(run.armed).toBe(false);
    expect(run.phase).toBe('running');
    expect(run.crashFadeRemaining).toBeCloseTo(0.6, 6);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    expect(run.flight.state.position.x).toBe(0);
    expect(run.flight.state.position.z).toBe(0);
    expect(run.flight.state.velocity.x).toBe(0);
    expect(run.flight.state.velocity.y).toBe(0);
    expect(run.flight.state.velocity.z).toBe(0);
    expect(run.nextGateIndex).toBe(0);
    expect(run.lap).toBe(2);
    expect(run.lapTimes).toEqual(lapsBefore);
    expect(run.raceElapsed).toBeGreaterThan(elapsedBeforeCrash);

    // During fade, race timer keeps running, input is locked, and no repeated crash fires.
    const elapsedAtCrash = run.raceElapsed;
    const beforeFade = run.crashFadeRemaining;
    stepSecs(run, 0.3, { throttle: 0.9, roll: 1, pitch: 0, yaw: 0 }, 'acro');
    expect(run.raceElapsed).toBeCloseTo(elapsedAtCrash + 0.3, 2);
    expect(run.crashFadeRemaining).toBeCloseTo(beforeFade - 0.3, 2);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    expect(run.armed).toBe(false);
    expect(run.drainEvents().filter((e) => e.type === 'crash')).toHaveLength(0);
    stepSecs(run, 0.32);
    expect(run.crashFadeRemaining).toBe(0);
    // Fresh arm is now possible; still on the pad.
    expect(run.tryArm(0)).toBe(true);
  });

  it('out-of-bounds triggers a crash and resets to the pad disarmed', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack([gate1, gate2], 1) });
    startRunning(run);
    run.drainEvents();
    run.flight.state.position.x = 250; // beyond expanded ±200 bounds
    run.flight.state.position.y = 4;
    run.step(FIXED_DT, LOW, 'angle', DEFAULT_FLIGHT_TUNING);
    const ev = run.drainEvents();
    expect(ev.some((e) => e.type === 'crash' && e.cause === 'bounds')).toBe(true);
    expect(run.armed).toBe(false);
    expect(run.flight.state.position.x).toBe(0);
    expect(run.flight.state.position.z).toBe(0);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
  });

  it('safe reset on leaving pause clears current-lap progress, keeps elapsed/completed laps, and never leaves an airborne disarmed drone', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack([gate1, gate2], 3) });
    startRunning(run);
    crossGate(run, gate1);
    crossGate(run, gate2);
    crossGate(run, gate1);
    expect(run.lap).toBe(2);
    expect(run.nextGateIndex).toBe(1);
    run.flight.state.velocity.x = 0;
    run.flight.state.velocity.y = 0;
    run.flight.state.velocity.z = 0;
    stepSecs(run, 0.4);
    const elapsed = run.raceElapsed;
    const laps = [...run.lapTimes];
    // Simulate being airborne and paused (no stepping during pause).
    run.flight.state.position.y = 9;
    run.armed = true;
    run.safeReset('resume');
    expect(run.armed).toBe(false);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    expect(run.flight.state.position.x).toBe(0);
    expect(run.flight.state.position.z).toBe(0);
    expect(run.flight.state.velocity.y).toBe(0);
    expect(run.raceElapsed).toBe(elapsed);
    expect(run.lapTimes).toEqual(laps);
    expect(run.lap).toBe(2);
    expect(run.nextGateIndex).toBe(0);
    expect(run.phase).toBe('running');
    expect(run.crashFadeRemaining).toBe(0);
    // Safe reset during countdown returns to ready.
    const run2 = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack() });
    run2.tryArm(0);
    stepSecs(run2, 0.4);
    expect(run2.phase).toBe('countdown');
    run2.safeReset('resume');
    expect(run2.phase).toBe('ready');
    expect(run2.countdownRemaining).toBe(0);
    expect(run2.armed).toBe(false);
  });

  it('free flight crash resets to map start disarmed with fade', () => {
    const run = new Run({ kind: 'free', mapId: 'harbor-terminal' });
    expect(run.tryArm(0)).toBe(true);
    run.flight.state.position.y = 6;
    run.step(FIXED_DT, { throttle: 0.6, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.flight.state.position.y).toBeGreaterThan(0.5);
    let hit = true;
    run.setCollisionSweep(() => hit);
    stepSecs(run, 0.1, { throttle: 0.6, roll: 0, pitch: 0, yaw: 0 });
    hit = false;
    const ev = run.drainEvents();
    expect(ev.some((e) => e.type === 'crash')).toBe(true);
    expect(run.armed).toBe(false);
    expect(run.crashFadeRemaining).toBeGreaterThan(0);
    expect(run.flight.state.position.x).toBe(0);
    expect(run.flight.state.position.z).toBe(0);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
  });

  it('gentle ground contact does not crash', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.setCollisionSweep(() => false);
    run.tryArm(0);
    // Drop from 0.2 m above the rest height: impact speed ~1.98 m/s < 2.5.
    run.flight.state.position.y = GROUND_CENTER_Y + 0.2;
    run.flight.state.velocity.y = 0;
    run.drainEvents();
    stepSecs(run, 0.5, LOW);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 4);
    expect(run.flight.state.grounded).toBe(true);
    expect(run.drainEvents().filter((e) => e.type === 'crash')).toHaveLength(0);
  });

  it('hard ground impact crashes, resets to spawn disarmed with fade, and does not repeat during fade', () => {
    const run = new Run({ kind: 'free', mapId: 'foundry-yard' });
    run.setCollisionSweep(() => false);
    run.tryArm(0);
    run.drainEvents();
    run.flight.state.position.x = 12;
    run.flight.state.position.z = -8;
    run.flight.state.position.y = 5;
    run.flight.state.velocity.x = 0;
    run.flight.state.velocity.y = 0;
    run.flight.state.velocity.z = 0;
    stepSecs(run, 1.5, LOW);
    const crashes = run.drainEvents().filter((e) => e.type === 'crash');
    expect(crashes).toHaveLength(1);
    expect(crashes[0]).toMatchObject({ type: 'crash', cause: 'ground' });
    expect(run.armed).toBe(false);
    expect(run.crashFadeRemaining).toBeGreaterThan(0);
    expect(run.flight.state.position.x).toBe(0);
    expect(run.flight.state.position.z).toBe(0);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    // No repeated crashes while the fade is active and after it expires on the pad.
    stepSecs(run, 1.0, LOW);
    expect(run.drainEvents().filter((e) => e.type === 'crash')).toHaveLength(0);
  });

  it('uses accumulated simulation time rather than wall time', () => {
    const run = new Run({ kind: 'race', mapId: 'foundry-yard', track: makeTrack([gate1, gate2], 1) });
    startRunning(run);
    // Sleep does not matter; timer advances exactly by stepped sim time.
    const before = run.raceElapsed;
    stepSecs(run, 1.0);
    expect(run.raceElapsed - before).toBeCloseTo(1.0, 5);
  });

  it('still crosses gates and finishes a lap under wind and turbulence', () => {
    const run = new Run({
      kind: 'race',
      mapId: 'foundry-yard',
      track: makeTrack([gate1, gate2], 1),
      environment: { wind: true, turbulence: true }
    });
    startRunning(run);
    expect(run.telemetry.windSpeedMps).toBeGreaterThan(0.5);
    expect(run.telemetry.turbulenceMps).toBeGreaterThan(0);
    run.drainEvents();
    crossGate(run, gate1);
    expect(run.nextGateIndex).toBe(1);
    crossGate(run, gate2);
    expect(run.phase).toBe('finished');
    const events = run.drainEvents();
    expect(events.filter((e) => e.type === 'gatePassed')).toHaveLength(2);
    expect(events.some((e) => e.type === 'raceFinished')).toBe(true);
    expect(run.result).not.toBeNull();
  });

  it('samples deterministic wind and turbulence only when enabled', () => {
    const calm = new Run({ kind: 'free', mapId: 'foundry-yard' });
    stepSecs(calm, 1);
    expect(calm.telemetry.windX).toBe(0);
    expect(calm.telemetry.windZ).toBe(0);
    expect(calm.telemetry.windSpeedMps).toBe(0);
    expect(calm.telemetry.turbulenceMps).toBe(0);

    const windA = new Run({ kind: 'free', mapId: 'foundry-yard', environment: { wind: true } });
    const windB = new Run({ kind: 'free', mapId: 'foundry-yard', environment: { wind: true } });
    stepSecs(windA, 1);
    stepSecs(windB, 1);
    expect(windA.telemetry.windSpeedMps).toBeGreaterThan(0.5);
    expect(windA.telemetry.windSpeedMps).toBeCloseTo(windB.telemetry.windSpeedMps, 9);
    expect(windA.telemetry.windX).toBeCloseTo(windB.telemetry.windX, 9);
    expect(windA.telemetry.windZ).toBeCloseTo(windB.telemetry.windZ, 9);
    expect(Math.hypot(windA.telemetry.windX, windA.telemetry.windZ)).toBeCloseTo(
      windA.telemetry.windSpeedMps,
      9
    );
    expect(windA.telemetry.windDirDeg).toBeGreaterThanOrEqual(0);
    expect(windA.telemetry.windDirDeg).toBeLessThan(360);
    expect(windA.telemetry.turbulenceMps).toBe(0);

    const turbulence = new Run({
      kind: 'free',
      mapId: 'foundry-yard',
      environment: { turbulence: true }
    });
    stepSecs(turbulence, 1);
    expect(turbulence.telemetry.windSpeedMps).toBe(0);
    expect(turbulence.telemetry.turbulenceMps).toBeGreaterThan(0);

    const both = new Run({
      kind: 'free',
      mapId: 'foundry-yard',
      environment: { wind: true, turbulence: true }
    });
    stepSecs(both, 1);
    expect(both.telemetry.windSpeedMps).toBeGreaterThan(0.5);
    expect(both.telemetry.turbulenceMps).toBeGreaterThan(0);
  });
});
