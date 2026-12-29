import { describe, expect, it } from 'vitest';
import { LessonRuntime } from '../src/game/LessonRuntime';
import { Run, testGateCrossing } from '../src/game/Run';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT, hoverThrottleFor } from '../src/sim/flight';
import { getDefaultAircraftSpec } from '../src/content/aircraft';
import { quat, quatAxisAngle } from '../src/sim/math';
import { getLesson } from '../src/content/lessons';
import type { DroneStateLike } from '../src/game/lessonTypes';
import type { GateObject, TrackDef } from '../src/data/schemas';

const GROUND_CENTER_Y = getDefaultAircraftSpec().groundClearanceM;

function makeState(overrides: Partial<DroneStateLike> = {}): DroneStateLike {
  const base: DroneStateLike = {
    position: { x: 0, y: GROUND_CENTER_Y, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    headingRad: 0
  };
  return {
    ...base,
    ...overrides,
    position: { ...base.position, ...(overrides.position ?? {}) },
    velocity: { ...base.velocity, ...(overrides.velocity ?? {}) },
    quaternion: { ...base.quaternion, ...(overrides.quaternion ?? {}) },
    angularVelocity: { ...base.angularVelocity, ...(overrides.angularVelocity ?? {}) }
  };
}

function altState(alt: number, extra: Partial<DroneStateLike> = {}): DroneStateLike {
  return makeState({ position: { x: 0, y: alt + GROUND_CENTER_Y, z: 30 }, ...extra });
}

function runUpdates(rt: LessonRuntime, state: DroneStateLike, seconds: number, dt: number, armed = true) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) rt.update(dt, state, armed, 'angle');
}

describe('throttle-hover validator', () => {
  const inside = () => altState(1.8);

  it('passes only after 3.0 continuous seconds inside all tolerances', () => {
    const rt = new LessonRuntime('throttle-hover');
    runUpdates(rt, inside(), 2.9, 0.1);
    expect(rt.completed).toBe(false);
    expect(rt.hudSnapshot().progress!.value).toBeGreaterThan(2.8);
    runUpdates(rt, inside(), 0.1, 0.1);
    expect(rt.completed).toBe(true);
    expect(rt.completionTimeMs).toBeGreaterThanOrEqual(3000);
    expect(rt.hudSnapshot().checks.every((c) => c.done)).toBe(true);
  });

  it('fails outside each tolerance and resets the continuous hold', () => {
    const badStates: DroneStateLike[] = [
      altState(1.1), // too low
      altState(2.6), // too high
      altState(1.8, { position: { x: 1.6, y: 1.94, z: 30 } }), // outside 1.5 m of pad
      altState(1.8, { velocity: { x: 0.6, y: 0, z: 0 } }), // speed >= 0.5
      altState(1.8, { velocity: { x: 0, y: 0.35, z: 0 } }), // vertical speed >= 0.3
      altState(1.8, { position: { x: 0, y: 1.94, z: 17.5 } }) // 12.5 m from spawn
    ];
    for (const bad of badStates) {
      const rt = new LessonRuntime('throttle-hover');
      runUpdates(rt, inside(), 2.5, 0.1);
      rt.update(0.1, bad, true, 'angle');
      expect(rt.completed, JSON.stringify(bad.position)).toBe(false);
      expect(rt.hudSnapshot().progress!.value).toBeLessThan(0.01);
    }
    // Unarmed never holds.
    const rt = new LessonRuntime('throttle-hover');
    runUpdates(rt, inside(), 4, 0.1, false);
    expect(rt.completed).toBe(false);
  });
});

describe('throttle-hover school lesson in calm air', () => {
  it('completes with an altitude-hold controller and no wind environment', () => {
    const spec = getDefaultAircraftSpec();
    const run = new Run({
      kind: 'school',
      mapId: 'foundry-yard',
      lessonId: 'throttle-hover',
      drone: spec
    });
    expect(run.tryArm(0)).toBe(true);
    const hover = hoverThrottleFor(spec);
    for (let i = 0; i < 1200 && !run.lessonCompleted; i++) {
      const t = run.telemetry;
      const throttle = Math.max(
        0,
        Math.min(1, hover + 0.2 * (1.85 - t.altitude) - 0.12 * t.velocityY)
      );
      run.step(FIXED_DT, { throttle, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
    }
    expect(run.lessonCompleted).toBe(true);
    expect(run.telemetry.windSpeedMps).toBe(0);
    expect(run.telemetry.turbulenceMps).toBe(0);
  });
});

describe('precision-rings validator', () => {
  const center = (i: number): DroneStateLike => {
    const ring = getLesson('precision-rings').rings[i];
    return makeState({ position: { x: ring.x, y: ring.y, z: ring.z } });
  };

  it('requires each ring in order for 0.5 s at <1.0 m/s', () => {
    const rt = new LessonRuntime('precision-rings');
    runUpdates(rt, center(0), 0.4, 0.1);
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    // Wrong order ring 2 does nothing.
    rt.update(0.5, center(1), true, 'angle');
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    // Speed too high fails.
    const fast = center(0);
    fast.velocity = { x: 1.2, y: 0, z: 0 };
    rt.update(0.5, fast, true, 'angle');
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    // Correct ring 1 completes after 0.5 s at the centre.
    runUpdates(rt, center(0), 0.5, 0.1);
    expect(rt.hudSnapshot().checks[0].done).toBe(true);
    expect(rt.hudSnapshot().checks[1].active).toBe(true);
    for (let i = 1; i < 4; i++) runUpdates(rt, center(i), 0.5, 0.1);
    expect(rt.completed).toBe(true);
    expect(rt.hudSnapshot().checks.every((c) => c.done)).toBe(true);
    expect(rt.completionTimeMs).toBeGreaterThan(0);
  });

  it('resets the current ring hold when leaving the ring', () => {
    const rt = new LessonRuntime('precision-rings');
    runUpdates(rt, center(0), 0.4, 0.1);
    rt.update(0.1, makeState({ position: { x: 0, y: 2, z: 0 } }), true, 'angle');
    expect(rt.hudSnapshot().progress!.value).toBe(0);
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
  });
});

describe('yaw-headings validator', () => {
  const headingState = (headingDeg: number, alt = 2.4): DroneStateLike =>
    altState(alt, { headingRad: (headingDeg * Math.PI) / 180 });

  it('needs 1.5–3.5 m altitude and ±10° for 0.6 s in 90→180→270 order', () => {
    const rt = new LessonRuntime('yaw-headings');
    // Out of tolerance (11° off) fails.
    runUpdates(rt, headingState(101), 0.8, 0.1);
    expect(rt.hudSnapshot().checks[1].done).toBe(false);
    // Within tolerance holds but altitude outside resets.
    runUpdates(rt, headingState(95), 0.4, 0.1);
    rt.update(0.1, headingState(95, 1.3), true, 'angle');
    expect(rt.hudSnapshot().progress!.value).toBe(0);
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    // Complete 90.
    runUpdates(rt, headingState(95), 0.6, 0.1);
    expect(rt.hudSnapshot().checks[1].done).toBe(true);
    expect(rt.hudSnapshot().checks[2].active).toBe(true);
    // Heading 90 does not satisfy 180.
    runUpdates(rt, headingState(90), 0.8, 0.1);
    expect(rt.hudSnapshot().checks[2].done).toBe(false);
    // 180 then 270 (wrap-around heading -90° is normalized to 270).
    runUpdates(rt, headingState(180), 0.6, 0.1);
    expect(rt.hudSnapshot().checks[2].done).toBe(true);
    expect(rt.hudSnapshot().checks[3].active).toBe(true);
    runUpdates(rt, headingState(-90), 0.6, 0.1);
    expect(rt.completed).toBe(true);
  });

  it('completes after all three headings are held for 0.6 s each', () => {
    const rt = new LessonRuntime('yaw-headings');
    runUpdates(rt, headingState(90), 0.6, 0.1);
    runUpdates(rt, headingState(180), 0.6, 0.1);
    runUpdates(rt, headingState(270), 0.5, 0.1);
    expect(rt.completed).toBe(false);
    runUpdates(rt, headingState(270), 0.1, 0.1);
    expect(rt.completed).toBe(true);
    expect(rt.hudSnapshot().checks.every((c) => c.done)).toBe(true);
  });
});

describe('turns-gates and race-ready validators', () => {
  it('accepts only ordered gate indices and completes after the last gate', () => {
    const rt = new LessonRuntime('turns-gates');
    rt.recordGatePassed(1); // out of order
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    for (let i = 0; i < 5; i++) {
      rt.update(0.1, altState(2.4), true, 'angle');
      rt.recordGatePassed(i);
    }
    expect(rt.completed).toBe(true);
    expect(rt.hudSnapshot().checks.every((c) => c.done)).toBe(true);
    expect(rt.hudSnapshot().progress).toBeNull();
  });

  it('records the race-ready lap time at the final gate', () => {
    const rt = new LessonRuntime('race-ready');
    runUpdates(rt, altState(2.4), 1.0, 0.1);
    for (let i = 0; i < 5; i++) rt.recordGatePassed(i);
    expect(rt.completed).toBe(true);
    expect(rt.completionLapMs).toBeGreaterThanOrEqual(999.9);
    expect(rt.completionLapMs).toBeCloseTo(rt.completionTimeMs, 6);
  });

  it('reset clears gate progress and the timer', () => {
    const rt = new LessonRuntime('turns-gates');
    rt.update(0.5, altState(2.4), true, 'angle');
    rt.recordGatePassed(0);
    rt.reset();
    expect(rt.completed).toBe(false);
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    expect(rt.hudSnapshot().elapsedMs).toBe(0);
  });
});

describe('acro-roll-flip validator', () => {
  const up = quat();
  const rollInv = quatAxisAngle(0, 0, 1, -Math.PI / 2, quat());
  const flipInv = quatAxisAngle(1, 0, 0, -Math.PI / 2, quat());

  function state(q = up, alt = 2.5, omega = 0): DroneStateLike {
    return altState(alt, {
      quaternion: q,
      angularVelocity: { x: omega, y: 0, z: 0 }
    });
  }

  it('requires reach, inverted roll, upright recovery, inverted flip, final recovery', () => {
    const rt = new LessonRuntime('acro-roll-flip');
    // Below 1.5 m does not start.
    rt.update(0.1, state(up, 1.2), true, 'acro');
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    // Reach 1.5 m starts.
    rt.update(0.1, state(up, 2.5), true, 'acro');
    expect(rt.hudSnapshot().checks[0].done).toBe(true);
    // Inverted roll.
    rt.update(0.1, state(rollInv, 2.5), true, 'acro');
    expect(rt.hudSnapshot().checks[1].done).toBe(true);
    expect(rt.hudSnapshot().checks[2].active).toBe(true);
    // High angular rate blocks recovery hold.
    runUpdates(rt, state(up, 2.5, 0.8), 0.6, 0.1);
    expect(rt.hudSnapshot().checks[2].done).toBe(false);
    // Upright and slow for 0.5 s.
    runUpdates(rt, state(up, 2.5, 0.1), 0.5, 0.1);
    expect(rt.hudSnapshot().checks[2].done).toBe(true);
    expect(rt.hudSnapshot().checks[3].active).toBe(true);
    // Wrong orientation does not count as inverted flip.
    runUpdates(rt, state(rollInv, 2.5), 0.2, 0.1);
    expect(rt.hudSnapshot().checks[3].done).toBe(false);
    // Inverted pitch flip.
    rt.update(0.1, state(flipInv, 2.5), true, 'acro');
    expect(rt.hudSnapshot().checks[3].done).toBe(true);
    // Final recovery hold.
    runUpdates(rt, state(up, 2.5), 0.4, 0.1);
    expect(rt.completed).toBe(false);
    runUpdates(rt, state(up, 2.5), 0.1, 0.1);
    expect(rt.completed).toBe(true);
    expect(rt.hudSnapshot().checks.every((c) => c.done)).toBe(true);
  });

  it('clears maneuver progress when leaving the 1–6 m altitude band', () => {
    const rt = new LessonRuntime('acro-roll-flip');
    rt.update(0.1, state(up, 2.5), true, 'acro');
    rt.update(0.1, state(rollInv, 2.5), true, 'acro');
    expect(rt.hudSnapshot().checks[1].done).toBe(true);
    rt.update(0.1, state(up, 6.5), true, 'acro');
    expect(rt.hudSnapshot().checks[0].done).toBe(false);
    expect(rt.hudSnapshot().checks[1].done).toBe(false);
    // Reaching 1.5 m again restarts from the roll.
    rt.update(0.1, state(up, 0.9), true, 'acro');
    rt.update(0.1, state(up, 2.5), true, 'acro');
    expect(rt.hudSnapshot().checks[0].done).toBe(true);
    expect(rt.hudSnapshot().checks[1].done).toBe(false);
  });
});

describe('Run integration for school lessons', () => {
  const oval = getLesson('turns-gates');

  function crossGate(run: Run, gate: GateObject, speed = 120) {
    const yaw = (gate.yaw * Math.PI) / 180;
    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const s = run.flight.state;
    s.position.x = gate.x - fx * 0.2;
    s.position.y = gate.y + 1.1;
    s.position.z = gate.z - fz * 0.2;
    s.velocity.x = fx * speed;
    s.velocity.y = 0;
    s.velocity.z = fz * speed;
    s.quaternion.x = 0;
    s.quaternion.y = 0;
    s.quaternion.z = 0;
    s.quaternion.w = 1;
    run.step(FIXED_DT, { throttle: 0, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
  }

  it('passes oval gates in order with teacher checkpoints and completes record-ready', () => {
    const run = new Run({ kind: 'school', mapId: 'foundry-yard', lessonId: 'turns-gates' });
    expect(run.spawn).toEqual(oval.spawn);
    expect(run.tryArm(0)).toBe(true);
    run.drainEvents();
    for (const gate of oval.gates) crossGate(run, gate);
    expect(run.lessonCompleted).toBe(true);
    expect(run.armed).toBe(false);
    const evs = run.drainEvents();
    expect(evs.filter((e) => e.type === 'gatePassed')).toHaveLength(5);
    const done = evs.find((e) => e.type === 'lessonProgress');
    expect(done).toMatchObject({ lessonId: 'turns-gates', completed: true });
    expect(run.nextGateIndex).toBe(5);
    const snap = run.lessonRuntime!.hudSnapshot();
    expect(snap.checks).toHaveLength(5);
    expect(snap.completed).toBe(true);
    expect(snap.checks.every((c) => c.done)).toBe(true);
    // Frozen after completion.
    const frozen = { ...run.flight.state.position };
    run.step(FIXED_DT, { throttle: 1, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
    expect(run.flight.state.position).toEqual(frozen);
    // Explicit retry resets the lesson.
    run.restartSchoolLesson();
    expect(run.lessonCompleted).toBe(false);
    expect(run.nextGateIndex).toBe(0);
    expect(run.flight.state.position.x).toBe(oval.spawn.x);
    expect(run.flight.state.position.z).toBe(oval.spawn.z);
    expect(run.lessonRuntime!.hudSnapshot().checks[0].done).toBe(false);
  });

  it('locks acro-roll-flip to Acro mode and resets progress to lesson spawn on crash', () => {
    const run = new Run({ kind: 'school', mapId: 'foundry-yard', lessonId: 'acro-roll-flip' });
    expect(run.lessonLockedMode).toBe('acro');
    run.tryArm(0);
    run.flight.state.position.y = 4;
    run.flight.state.position.x = 5;
    let hit = true;
    run.setCollisionSweep(() => hit);
    run.step(FIXED_DT, { throttle: 0.5, roll: 0, pitch: 0, yaw: 0 }, 'angle', DEFAULT_FLIGHT_TUNING);
    hit = false;
    expect(run.armed).toBe(false);
    expect(run.crashFadeRemaining).toBeCloseTo(0.6, 6);
    expect(run.flight.state.position.x).toBe(getLesson('acro-roll-flip').spawn.x);
    expect(run.flight.state.position.z).toBe(getLesson('acro-roll-flip').spawn.z);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    expect(run.lessonRuntime!.hudSnapshot().elapsedMs).toBe(0);
  });

  it('resets school progress and spawn in safeReset', () => {
    const run = new Run({ kind: 'school', mapId: 'foundry-yard', lessonId: 'turns-gates' });
    run.tryArm(0);
    crossGate(run, oval.gates[0]);
    expect(run.nextGateIndex).toBe(1);
    run.flight.state.position.y = 5;
    run.safeReset('resume');
    expect(run.armed).toBe(false);
    expect(run.nextGateIndex).toBe(0);
    expect(run.flight.state.position.x).toBe(oval.spawn.x);
    expect(run.flight.state.position.z).toBe(oval.spawn.z);
    expect(run.flight.state.position.y).toBeCloseTo(GROUND_CENTER_Y, 6);
    expect(run.lessonRuntime!.hudSnapshot().checks[0].done).toBe(false);
  });
});

describe('school gates are valid gate objects', () => {
  it('lesson gate frames are distinct and the precision rings have 8–15 m spacing with clean approach', () => {
    const rings = getLesson('precision-rings').rings;
    expect(rings).toHaveLength(4);
    for (let i = 0; i < rings.length; i++) {
      expect(rings[i].radius).toBeCloseTo(0.9);
      expect(rings[i].y).toBeGreaterThanOrEqual(1.5);
      expect(rings[i].y).toBeLessThanOrEqual(4);
      if (i > 0) {
        const d = Math.hypot(rings[i].x - rings[i - 1].x, rings[i].y - rings[i - 1].y, rings[i].z - rings[i - 1].z);
        expect(d).toBeGreaterThanOrEqual(8);
        expect(d).toBeLessThanOrEqual(15);
      }
    }
    const gates = getLesson('turns-gates').gates;
    expect(new Set(gates.map((g) => `${g.x},${g.z}`)).size).toBe(5);
    const spawn = getLesson('turns-gates').spawn;
    // First gate is clear of spawn and all gates have valid yaw.
    expect(Math.hypot(gates[0].x - spawn.x, gates[0].z - spawn.z)).toBeGreaterThan(5);
    // A straight centreline crossing passes every school gate.
    for (const g of gates) {
      const yaw = (g.yaw * Math.PI) / 180;
      const fx = Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const r = testGateCrossing(
        { px: g.x - fx * 0.3, py: g.y + 1.1, pz: g.z - fz * 0.3, cx: g.x + fx * 0.3, cy: g.y + 1.1, cz: g.z + fz * 0.3 },
        g
      );
      expect(r.passed).toBe(true);
    }
  });
});
