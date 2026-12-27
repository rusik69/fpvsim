import type { SimInput } from '../sim/flight';
import { clamp } from '../sim/math';

export const FLIGHT_KEY_CODES = new Set([
  'KeyW',
  'KeyS',
  'KeyA',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyM',
  'KeyR',
  'KeyC',
  'KeyV',
  'Escape',
  'KeyH'
]);

export interface KeyboardOutput {
  input: SimInput;
  armEdge: boolean;
  modeCycleEdge: boolean;
  resetEdge: boolean;
  cameraEdge: boolean;
  aircraftCycleEdge: boolean;
  pauseEdge: boolean;
  settingsEdge: boolean;
}

export function isEditableTarget(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (name: string) => string | null };
  const tag = (el.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  if (typeof el.getAttribute === 'function' && el.getAttribute('contenteditable') !== null) return true;
  return false;
}

const ROLL_FULL_SECONDS = 0.15;
const ROLL_RETURN_SECONDS = 0.1;
const THROTTLE_RATE = 1.0;

function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  if (current > target) return Math.max(target, current - maxDelta);
  return target;
}

/**
 * Keyboard fallback using KeyboardEvent.code.
 * Disabled outside an active flight or while a text field has focus.
 * Edges are emitted once per physical key down; held keys must be released and pressed again.
 */
export class KeyboardController {
  enabled = false;
  private pressed = new Set<string>();
  private throttleSetpoint = 0;
  private roll = 0;
  private pitch = 0;
  private edges = {
    armEdge: false,
    modeCycleEdge: false,
    resetEdge: false,
    cameraEdge: false,
    aircraftCycleEdge: false,
    pauseEdge: false,
    settingsEdge: false
  };

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.reset();
  }

  reset(): void {
    this.pressed.clear();
    this.throttleSetpoint = 0;
    this.roll = 0;
    this.pitch = 0;
    this.clearEdges();
  }

  private clearEdges(): void {
    this.edges.armEdge = false;
    this.edges.modeCycleEdge = false;
    this.edges.resetEdge = false;
    this.edges.cameraEdge = false;
    this.edges.aircraftCycleEdge = false;
    this.edges.pauseEdge = false;
    this.edges.settingsEdge = false;
  }

  /** Returns true when the key is consumed and default scrolling should be prevented. */
  handleKeyDown(code: string, repeat = false): boolean {
    if (!this.enabled) return false;
    if (!FLIGHT_KEY_CODES.has(code)) return false;
    if (repeat) return true;
    if (this.pressed.has(code)) return true;
    this.pressed.add(code);
    switch (code) {
      case 'Space':
        this.edges.armEdge = true;
        break;
      case 'KeyM':
        this.edges.modeCycleEdge = true;
        break;
      case 'KeyR':
        this.edges.resetEdge = true;
        break;
      case 'KeyC':
        this.edges.cameraEdge = true;
        break;
      case 'KeyV':
        this.edges.aircraftCycleEdge = true;
        break;
      case 'Escape':
        this.edges.pauseEdge = true;
        break;
      case 'KeyH':
        this.edges.settingsEdge = true;
        break;
      default:
        break;
    }
    return true;
  }

  handleKeyUp(code: string): void {
    this.pressed.delete(code);
  }

  hasKey(code: string): boolean {
    return this.pressed.has(code);
  }

  get throttle(): number {
    return this.throttleSetpoint;
  }

  update(dt: number): KeyboardOutput {
    const step = Math.max(0, dt);
    // Held throttle setpoint moves at full scale per second.
    const up = this.pressed.has('KeyW');
    const down = this.pressed.has('KeyS');
    if (up && !down) this.throttleSetpoint = clamp(this.throttleSetpoint + THROTTLE_RATE * step, 0, 1);
    else if (down && !up) this.throttleSetpoint = clamp(this.throttleSetpoint - THROTTLE_RATE * step, 0, 1);

    const yaw = (this.pressed.has('KeyD') ? 1 : 0) - (this.pressed.has('KeyA') ? 1 : 0);

    const rollTarget = (this.pressed.has('ArrowRight') ? 1 : 0) - (this.pressed.has('ArrowLeft') ? 1 : 0);
    const pitchTarget = (this.pressed.has('ArrowUp') ? 1 : 0) - (this.pressed.has('ArrowDown') ? 1 : 0);

    if (rollTarget === 0) {
      this.roll = approach(this.roll, 0, step / ROLL_RETURN_SECONDS);
    } else {
      this.roll = approach(this.roll, rollTarget, step / ROLL_FULL_SECONDS);
    }
    if (pitchTarget === 0) {
      this.pitch = approach(this.pitch, 0, step / ROLL_RETURN_SECONDS);
    } else {
      this.pitch = approach(this.pitch, pitchTarget, step / ROLL_FULL_SECONDS);
    }

    const out: KeyboardOutput = {
      input: {
        throttle: this.enabled ? this.throttleSetpoint : 0,
        roll: this.enabled ? this.roll : 0,
        pitch: this.enabled ? this.pitch : 0,
        yaw: this.enabled ? yaw : 0,
        rawRoll: this.enabled ? this.roll : 0,
        rawPitch: this.enabled ? this.pitch : 0,
        rawYaw: this.enabled ? yaw : 0
      },
      armEdge: this.edges.armEdge,
      modeCycleEdge: this.edges.modeCycleEdge,
      resetEdge: this.edges.resetEdge,
      cameraEdge: this.edges.cameraEdge,
      aircraftCycleEdge: this.edges.aircraftCycleEdge,
      pauseEdge: this.edges.pauseEdge,
      settingsEdge: this.edges.settingsEdge
    };
    this.clearEdges();
    return out;
  }
}
