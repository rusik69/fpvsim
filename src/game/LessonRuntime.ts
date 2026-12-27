import type { FlightMode, LessonId, DroneStateLike } from './lessonTypes';
import { getLesson, type LessonDef, type RingDef } from '../content/lessons';
import { getDefaultMultirotorSpec } from '../content/aircraft';
import { rotateVec, type Vec3 } from '../sim/math';

export interface LessonCheck {
  label: string;
  done: boolean;
  active: boolean;
}

export interface LessonProgressBar {
  label: string;
  value: number;
  max: number;
}

export interface LessonHudState {
  lessonId: LessonId;
  name: string;
  instruction: string;
  elapsedMs: number;
  completed: boolean;
  checks: LessonCheck[];
  progress: LessonProgressBar | null;
  extra: string | null;
}

const HOVER_ZONE_RADIUS = 1.5;
const HOVER_HOLD_SECONDS = 3.0;
const RING_HOLD_SECONDS = 0.5;
const HEADING_HOLD_SECONDS = 0.6;
const HEADING_TOLERANCE_DEG = 10;
const ACRO_RECOVERY_HOLD = 0.5;

function normDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  let d = normDeg(a - b);
  if (d > 180) d -= 360;
  return d;
}

/**
 * Pure lesson validator. Owned by Run so lesson state is never in React/Zustand.
 * update() is called once per fixed simulation step; no per-step allocations.
 */
export class LessonRuntime {
  readonly lesson: LessonDef;
  completed = false;
  completionTimeMs = 0;
  completionLapMs: number | null = null;
  elapsed = 0;
  private timerStarted = false;

  // Throttle & hover
  private hoverHold = 0;

  // Precision rings
  private ringIndex = 0;
  private ringHold = 0;
  private ringDone: boolean[] = [];

  // Yaw headings
  private headingTargets: number[] = [];
  private headingIndex = 0;
  private headingHold = 0;
  private headingDone: boolean[] = [];

  // Gates (turns-gates, race-ready)
  private gateProgress = 0;

  // Acro roll & flip
  private acroStage = 0; // 0 climb, 1 roll inverted, 2 roll recover, 3 flip inverted, 4 flip recover
  private acroStarted = false;
  private recoveryHold = 0;

  private readonly groundCenterY: number;
  private rightVec: Vec3 = { x: 0, y: 0, z: 0 };
  private upVec: Vec3 = { x: 0, y: 0, z: 0 };
  private fwdVec: Vec3 = { x: 0, y: 0, z: 0 };

  // Latest HUD-friendly live values
  private lastChecks: LessonCheck[] = [];
  private lastProgress: LessonProgressBar | null = null;
  private lastExtra: string | null = null;

  constructor(lessonId: LessonId, groundCenterY: number = getDefaultMultirotorSpec().groundClearanceM) {
    this.lesson = getLesson(lessonId);
    this.groundCenterY = groundCenterY;
    this.ringDone = this.lesson.rings.map(() => false);
    this.headingTargets = [90, 180, 270].map((offset) => normDeg(this.lesson.spawn.yaw + offset));
    this.headingDone = [false, false, false];
    this.reset();
  }

  reset(): void {
    this.completed = false;
    this.completionTimeMs = 0;
    this.completionLapMs = null;
    this.elapsed = 0;
    this.timerStarted = false;
    this.hoverHold = 0;
    this.ringIndex = 0;
    this.ringHold = 0;
    this.ringDone = this.lesson.rings.map(() => false);
    this.headingTargets = [90, 180, 270].map((offset) => normDeg(this.lesson.spawn.yaw + offset));
    this.headingIndex = 0;
    this.headingHold = 0;
    this.headingDone = [false, false, false];
    this.gateProgress = 0;
    this.acroStage = 0;
    this.acroStarted = false;
    this.recoveryHold = 0;
    this.lastChecks = [];
    this.lastProgress = null;
    this.lastExtra = null;
    this.buildHudState(false, 0, 0, false, null);
  }

  private complete(timeMs: number): void {
    if (this.completed) return;
    this.completed = true;
    this.completionTimeMs = timeMs;
    for (const check of this.lastChecks) {
      check.done = true;
      check.active = false;
    }
    this.lastProgress = null;
  }

  private speedOf(state: DroneStateLike): number {
    return Math.hypot(state.velocity.x, state.velocity.y, state.velocity.z);
  }

  private altitudeAgl(state: DroneStateLike): number {
    return state.position.y - this.groundCenterY;
  }

  private refreshGateSummary(): void {
    const total = this.lesson.gates.length;
    this.lastChecks = this.lesson.gates.map((_, i) => ({
      label: this.lesson.checkpoints[i] ?? `Gate ${i + 1}`,
      done: i < this.gateProgress,
      active: i === this.gateProgress && !this.completed
    }));
    this.lastProgress = null;
    this.lastExtra = `Gate ${Math.min(this.gateProgress + 1, total)} of ${total} · ${this.elapsed.toFixed(2)} s`;
  }

  /** Called by Run when the next ordered gate was crossed. */
  recordGatePassed(gateIndex: number): void {
    if (this.completed) return;
    if (!this.lesson.gates.length) return;
    if (gateIndex !== this.gateProgress) return;
    this.gateProgress++;
    if (this.gateProgress >= this.lesson.gates.length) {
      const t = this.elapsed * 1000;
      this.completionLapMs = t;
      this.complete(t);
    }
    this.refreshGateSummary();
  }

  update(dt: number, state: DroneStateLike, armed: boolean, _mode: FlightMode): void {
    if (this.completed) return;
    if (armed && !this.timerStarted) this.timerStarted = true;
    if (this.timerStarted) this.elapsed += dt;

    const altitude = this.altitudeAgl(state);
    const speed = this.speedOf(state);

    switch (this.lesson.id) {
      case 'throttle-hover': {
        const dx = state.position.x - this.lesson.spawn.x;
        const dz = state.position.z - this.lesson.spawn.z;
        const horiz = Math.hypot(dx, dz);
        const inBand = altitude >= 1.2 && altitude <= 2.5;
        const inPad = horiz <= HOVER_ZONE_RADIUS;
        const slow = speed < 0.5 && Math.abs(state.velocity.y) < 0.3;
        const inZone = armed && inBand && inPad && slow;
        if (inZone) this.hoverHold += dt;
        else this.hoverHold = 0;
        this.lastChecks = [
          { label: 'Armed', done: armed, active: !armed },
          { label: 'Rise above 1.2 m', done: altitude > 1.2, active: altitude <= 1.2 },
          {
            label: 'Hold 1.2–2.5 m, within 1.5 m horizontally, total speed <0.5 m/s and vertical speed <0.3 m/s for 3.0 continuous seconds',
            done: false,
            active: inZone
          }
        ];
        this.lastProgress = { label: 'Steady hover hold', value: this.hoverHold, max: HOVER_HOLD_SECONDS };
        this.lastExtra = `alt ${altitude.toFixed(2)} m · ${horiz.toFixed(2)} m from pad · speed ${speed.toFixed(2)} m/s · vertical ${Math.abs(state.velocity.y).toFixed(2)} m/s`;
        if (this.hoverHold >= HOVER_HOLD_SECONDS) {
          this.lastChecks[2].done = true;
          this.lastChecks[2].active = false;
          this.complete(this.elapsed * 1000);
        }
        return;
      }

      case 'precision-rings': {
        const rings = this.lesson.rings;
        const current: RingDef | undefined = rings[this.ringIndex];
        if (!current) return;
        const dx = state.position.x - current.x;
        const dy = state.position.y - current.y;
        const dz = state.position.z - current.z;
        const dist = Math.hypot(dx, dy, dz);
        const inRing = armed && dist <= 0.6 && speed < 1.0;
        if (inRing) this.ringHold += dt;
        else this.ringHold = 0;
        if (this.ringHold >= RING_HOLD_SECONDS) {
          this.ringDone[this.ringIndex] = true;
          this.ringIndex++;
          this.ringHold = 0;
          if (this.ringIndex >= rings.length) {
            this.complete(this.elapsed * 1000);
          }
        }
        this.lastChecks = rings.map((_, i) => ({
          label: this.lesson.checkpoints[i] ?? `Ring ${i + 1} — hold 0.5 s`,
          done: this.ringDone[i],
          active: i === this.ringIndex
        }));
        this.lastProgress = {
          label: `Ring ${Math.min(this.ringIndex + 1, rings.length)} hold`,
          value: this.ringHold,
          max: RING_HOLD_SECONDS
        };
        this.lastExtra = `Distance to ring ${Math.min(this.ringIndex + 1, rings.length)}: ${dist.toFixed(2)} m · speed ${speed.toFixed(2)} m/s · hold ${this.ringHold.toFixed(2)}/0.50 s`;
        return;
      }

      case 'yaw-headings': {
        const altitudeOk = altitude >= 1.5 && altitude <= 3.5;
        const currentTarget = this.headingTargets[this.headingIndex];
        if (currentTarget === undefined) return;
        const heading = normDeg((state.headingRad * 180) / Math.PI);
        const diff = angleDiffDeg(heading, currentTarget);
        const inTolerance = armed && altitudeOk && Math.abs(diff) <= HEADING_TOLERANCE_DEG;
        if (inTolerance) this.headingHold += dt;
        else this.headingHold = 0;
        if (this.headingHold >= HEADING_HOLD_SECONDS) {
          this.headingDone[this.headingIndex] = true;
          this.headingIndex++;
          this.headingHold = 0;
          if (this.headingIndex >= this.headingTargets.length) {
            this.complete(this.elapsed * 1000);
          }
        }
        this.lastChecks = [
          {
            label: this.lesson.checkpoints[0] ?? 'Maintain 1.5–3.5 m altitude',
            done: altitudeOk,
            active: !altitudeOk
          },
          ...this.headingTargets.map((target, i) => ({
            label: this.lesson.checkpoints[i + 1] ?? `Heading ${target}° ±10° for 0.6 s`,
            done: this.headingDone[i],
            active: i === this.headingIndex && altitudeOk
          }))
        ];
        this.lastProgress = {
          label: `Heading ${currentTarget}° hold`,
          value: this.headingHold,
          max: HEADING_HOLD_SECONDS
        };
        this.lastExtra = `heading ${heading.toFixed(1)}° (±${Math.abs(diff).toFixed(1)}° error) · alt ${altitude.toFixed(2)} m`;
        return;
      }

      case 'turns-gates':
      case 'race-ready': {
        this.refreshGateSummary();
        return;
      }

      case 'acro-roll-flip': {
        const altitudeOk = altitude >= 1 && altitude <= 6;
        const altitudeForStart = altitude >= 1.5 && altitude <= 6;
        if (this.acroStarted && !altitudeOk && !this.completed) {
          // Leaving the 1–6 m band clears maneuver progress, including recovery holds.
          this.acroStage = 0;
          this.acroStarted = false;
          this.recoveryHold = 0;
          this.lastExtra = 'Maneuver progress cleared — return to 1–6 m and climb above 1.5 m.';
        }
        rotateVec(state.quaternion, 1, 0, 0, this.rightVec);
        rotateVec(state.quaternion, 0, 1, 0, this.upVec);
        rotateVec(state.quaternion, 0, 0, -1, this.fwdVec);
        const omega = Math.hypot(
          state.angularVelocity.x,
          state.angularVelocity.y,
          state.angularVelocity.z
        );
        const upright = this.upVec.y > 0.95 && omega < 0.5;

        if (armed) {
          switch (this.acroStage) {
            case 0:
              if (altitudeForStart) {
                this.acroStarted = true;
                this.acroStage = 1;
                this.recoveryHold = 0;
              }
              break;
            case 1:
              if (this.rightVec.y < -0.7) {
                this.acroStage = 2;
                this.recoveryHold = 0;
              }
              break;
            case 2:
              if (upright) this.recoveryHold += dt;
              else this.recoveryHold = 0;
              if (this.recoveryHold >= ACRO_RECOVERY_HOLD) {
                this.acroStage = 3;
                this.recoveryHold = 0;
              }
              break;
            case 3:
              if (this.fwdVec.y < -0.7) {
                this.acroStage = 4;
                this.recoveryHold = 0;
              }
              break;
            case 4:
              if (upright) this.recoveryHold += dt;
              else this.recoveryHold = 0;
              if (this.recoveryHold >= ACRO_RECOVERY_HOLD) {
                this.acroStage = 5;
                this.recoveryHold = 0;
              }
              break;
            default:
              break;
          }
        }
        const cp = this.lesson.checkpoints;
        this.lastChecks = [
          { label: cp[0] ?? 'Reach 1.5 m', done: this.acroStarted || this.completed, active: this.acroStage === 0 },
          { label: cp[1] ?? 'Inverted roll (right vector down)', done: this.acroStage >= 2 || this.completed, active: this.acroStage === 1 },
          { label: cp[2] ?? 'Upright recovery 0.5 s', done: this.acroStage >= 3 || this.completed, active: this.acroStage === 2 || this.acroStage === 4 },
          { label: cp[3] ?? 'Inverted pitch flip (forward vector down)', done: this.acroStage >= 4 || this.completed, active: this.acroStage === 3 },
          { label: cp[4] ?? 'Final upright recovery 0.5 s · keep 1–6 m throughout', done: this.completed, active: this.acroStage === 4 }
        ];
        this.lastProgress =
          this.acroStage === 2 || this.acroStage === 4
            ? { label: 'Upright recovery hold', value: this.recoveryHold, max: ACRO_RECOVERY_HOLD }
            : null;
        this.lastExtra = this.completed
          ? null
          : `alt ${altitude.toFixed(2)} m · right.y ${this.rightVec.y.toFixed(2)} · forward.y ${this.fwdVec.y.toFixed(2)} · recovery ${this.recoveryHold.toFixed(2)} s`;
        if (this.acroStage === 5) {
          this.complete(this.elapsed * 1000);
        }
        return;
      }
    }
  }

  /** Build the HUD snapshot (allocates only for UI, never in the fixed physics path). */
  hudSnapshot(): LessonHudState {
    if (this.lesson.id === 'turns-gates' || this.lesson.id === 'race-ready') {
      this.refreshGateSummary();
    }
    if (this.lastChecks.length === 0) {
      this.lastChecks = this.lesson.checkpoints.map((label, i) => ({
        label,
        done: this.completed,
        active: i === 0 && !this.completed
      }));
    }
    return {
      lessonId: this.lesson.id,
      name: this.lesson.name,
      instruction: this.lesson.instruction,
      elapsedMs: this.elapsed * 1000,
      completed: this.completed,
      checks: this.lastChecks.map((c) => ({ ...c })),
      progress: this.lastProgress ? { ...this.lastProgress } : null,
      extra: this.lastExtra
    };
  }

  /** Fill the provided HUD arrays without allocating (used by tests/UI polling). */
  private buildHudState(
    _completed: boolean,
    _value: number,
    _max: number,
    _active: boolean,
    _extra: string | null
  ): void {
    // No-op initialization hook; hudSnapshot lazily builds checklist labels.
  }
}

export { angleDiffDeg, normDeg };
