import type {
  ArmBinding,
  AxisCalibration,
  FlightMode,
  ModeBinding,
  RadioProfile
} from '../data/schemas';
import { clamp } from '../sim/math';

export interface GamepadButtonLike {
  pressed: boolean;
  value?: number;
  touched?: boolean;
}

export interface GamepadLike {
  id: string;
  index?: number;
  connected?: boolean;
  mapping?: string;
  axes: ArrayLike<number>;
  buttons: ArrayLike<GamepadButtonLike>;
}

export type CalibrationAxisName = 'throttle' | 'yaw' | 'pitch' | 'roll';
export const CALIBRATION_ORDER: CalibrationAxisName[] = ['throttle', 'yaw', 'pitch', 'roll'];

export const STICK_DEADBAND_DEFAULT = 0.04;
export const MIN_AXIS_TRAVEL = 0.8;
export const MIN_MODE_AXIS_SEPARATION = 0.5;
export const MIN_ARM_AXIS_TRAVEL = 0.5;

function rawAxis(pad: GamepadLike, index: number): number {
  const v = pad.axes[index];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function rawButton(pad: GamepadLike, index: number): number {
  const b = pad.buttons[index];
  if (!b) return 0;
  if (typeof b.value === 'number' && Number.isFinite(b.value) && b.value !== 0) return clamp(b.value, 0, 1);
  return b.pressed ? 1 : 0;
}

export function isButtonPressed(pad: GamepadLike, index: number): boolean {
  const b = pad.buttons[index];
  if (!b) return false;
  return Boolean(b.pressed) || rawButton(pad, index) >= 0.5;
}

export function readButtonStates(pad: GamepadLike): boolean[] {
  return readButtons(pad);
}

/** RadioMaster T8L exposes VID/PID 03eb:6200 as "RadioMaster Joystick". */
export function isRadioMasterT8LDevice(deviceId: string | null | undefined): boolean {
  if (!deviceId) return false;
  return /03eb/i.test(deviceId) && /6200/i.test(deviceId);
}

/** Whether a raw axis reading is close enough to its captured midpoint for centre capture. */
export function isAxisValueNearCenter(value: number, rawMin: number, rawMax: number): boolean {
  const midpoint = (rawMin + rawMax) / 2;
  const halfSpan = (rawMax - rawMin) / 2;
  return Math.abs(value - midpoint) <= CENTER_NEAR_FRACTION * halfSpan;
}

function readAxes(pad: GamepadLike): number[] {
  const count = Math.max(0, pad.axes.length);
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) out[i] = rawAxis(pad, i);
  return out;
}

function readButtons(pad: GamepadLike): boolean[] {
  const count = Math.max(0, pad.buttons.length);
  const out = new Array<boolean>(count);
  for (let i = 0; i < count; i++) out[i] = isButtonPressed(pad, i);
  return out;
}

/** Piecewise linear map around the captured centre: centre → 0, min → −1, max → +1. */
export function normalizeAxisSigned(raw: number, cal: AxisCalibration): number {
  let t: number;
  if (raw >= cal.rawCentre) {
    const span = cal.rawMax - cal.rawCentre;
    t = span <= 1e-9 ? 0 : (raw - cal.rawCentre) / span;
  } else {
    const span = cal.rawCentre - cal.rawMin;
    t = span <= 1e-9 ? 0 : (raw - cal.rawCentre) / span;
  }
  t = clamp(t, -1, 1);
  if (cal.inverted) t = -t;
  return clamp(t, -1, 1);
}

export function normalizeAxisThrottle(raw: number, cal: AxisCalibration): number {
  let t: number;
  if (raw >= cal.rawCentre) {
    const span = cal.rawMax - cal.rawCentre;
    t = span <= 1e-9 ? 0.5 : 0.5 + 0.5 * ((raw - cal.rawCentre) / span);
  } else {
    const span = cal.rawCentre - cal.rawMin;
    t = span <= 1e-9 ? 0.5 : 0.5 * ((raw - cal.rawMin) / span);
  }
  t = clamp(t, 0, 1);
  if (cal.inverted) t = 1 - t;
  return clamp(t, 0, 1);
}

/** Remove and rescale a deadband continuously from [-1,1]. */
export function removeDeadband(stick: number, deadband: number): number {
  const db = clamp(deadband, 0, 0.95);
  const t = clamp(stick, -1, 1);
  if (db <= 0) return t;
  const a = Math.abs(t);
  if (a <= db) return 0;
  const rescaled = (a - db) / (1 - db);
  return Math.sign(t) * clamp(rescaled, 0, 1);
}

export interface RadioStickValues {
  throttle: number;
  yaw: number;
  pitch: number;
  roll: number;
  rawRoll: number;
  rawPitch: number;
  rawYaw: number;
}

export function applyProfileToSticks(
  pad: GamepadLike,
  profile: RadioProfile,
  deadband: number = STICK_DEADBAND_DEFAULT
): RadioStickValues {
  const throttle = normalizeAxisThrottle(rawAxis(pad, profile.axes.throttle.axis), profile.axes.throttle);
  const yaw = removeDeadband(normalizeAxisSigned(rawAxis(pad, profile.axes.yaw.axis), profile.axes.yaw), deadband);
  const pitch = removeDeadband(
    normalizeAxisSigned(rawAxis(pad, profile.axes.pitch.axis), profile.axes.pitch),
    deadband
  );
  const roll = removeDeadband(normalizeAxisSigned(rawAxis(pad, profile.axes.roll.axis), profile.axes.roll), deadband);
  return { throttle, yaw, pitch, roll, rawRoll: roll, rawPitch: pitch, rawYaw: yaw };
}

/** ARM binding state. Buttons are active when pressed; axes use midpoint thresholds. */
export function armActive(pad: GamepadLike, binding: ArmBinding): boolean {
  if (binding.kind === 'button') return isButtonPressed(pad, binding.button);
  const raw = rawAxis(pad, binding.axis);
  const mid = (binding.offValue + binding.onValue) / 2;
  if (binding.onValue >= binding.offValue) return raw >= mid;
  return raw <= mid;
}

export function modeAxisActive(pad: GamepadLike, binding: Extract<ModeBinding, { kind: 'axis' }>): FlightMode {
  const raw = rawAxis(pad, binding.axis);
  const candidates: [FlightMode, number][] = [
    ['acro', binding.acroValue],
    ['horizon', binding.horizonValue],
    ['angle', binding.angleValue]
  ];
  let best: FlightMode = 'angle';
  let bestDist = Infinity;
  for (const [mode, value] of candidates) {
    const d = Math.abs(raw - value);
    if (d < bestDist) {
      bestDist = d;
      best = mode;
    }
  }
  return best;
}

export function modeButtonPressed(pad: GamepadLike, binding: Extract<ModeBinding, { kind: 'button' }>): boolean {
  return isButtonPressed(pad, binding.button);
}

export const MODE_CYCLE: FlightMode[] = ['acro', 'horizon', 'angle'];
export function nextFlightMode(current: FlightMode): FlightMode {
  const idx = MODE_CYCLE.indexOf(current);
  return MODE_CYCLE[(idx + 1) % MODE_CYCLE.length];
}

/** Off→on edge detector; starts latched high so an already-on switch needs release first. */
export class BooleanEdgeDetector {
  private wasHigh = true;

  reset(activeNow: boolean): void {
    this.wasHigh = activeNow;
  }

  update(active: boolean): boolean {
    const edge = !this.wasHigh && active;
    this.wasHigh = active;
    return edge;
  }

  get high(): boolean {
    return this.wasHigh;
  }
}

export class ArmEdgeDetector extends BooleanEdgeDetector {}

export function setAxisInverted(
  profile: RadioProfile,
  axisName: CalibrationAxisName,
  inverted: boolean
): RadioProfile {
  return {
    ...profile,
    axes: {
      ...profile.axes,
      [axisName]: { ...profile.axes[axisName], inverted }
    }
  };
}

export function setAxisCenter(
  profile: RadioProfile,
  axisName: CalibrationAxisName,
  rawCentre: number
): RadioProfile {
  return {
    ...profile,
    axes: {
      ...profile.axes,
      [axisName]: { ...profile.axes[axisName], rawCentre }
    }
  };
}

export function bindingSummary(profile: RadioProfile): string {
  const axisLabel = (name: string, c: AxisCalibration) => `${name} A${c.axis}${c.inverted ? ' inv' : ''}`;
  const arm =
    profile.arm.kind === 'button'
      ? `ARM B${profile.arm.button}`
      : `ARM A${profile.arm.axis} (${profile.arm.offValue.toFixed(2)}→${profile.arm.onValue.toFixed(2)})`;
  const mode =
    profile.mode.kind === 'none'
      ? 'Mode: M key'
      : profile.mode.kind === 'button'
        ? `Mode cycle B${profile.mode.button}`
        : `Mode 3-pos A${profile.mode.axis}`;
  return [
    axisLabel('Throttle', profile.axes.throttle),
    axisLabel('Yaw', profile.axes.yaw),
    axisLabel('Pitch', profile.axes.pitch),
    axisLabel('Roll', profile.axes.roll),
    arm,
    mode
  ].join(' · ');
}

export function validateProfileDistinctControls(profile: RadioProfile): string | null {
  const stickAxes = new Set([
    profile.axes.throttle.axis,
    profile.axes.yaw.axis,
    profile.axes.pitch.axis,
    profile.axes.roll.axis
  ]);
  if (stickAxes.size !== 4) return 'Throttle, yaw, pitch and roll must use four different axes.';
  if (profile.arm.kind === 'axis') {
    if (stickAxes.has(profile.arm.axis)) return 'ARM must use a switch, not one of the stick axes.';
    if (Math.abs(profile.arm.onValue - profile.arm.offValue) < MIN_ARM_AXIS_TRAVEL) {
      return 'ARM switch travel must be at least 0.5.';
    }
  }
  if (profile.mode.kind === 'axis') {
    if (stickAxes.has(profile.mode.axis)) return 'Flight-mode switch must not be a stick axis.';
    if (profile.arm.kind === 'axis' && profile.arm.axis === profile.mode.axis) {
      return 'Flight-mode and ARM must use separate controls.';
    }
    const vals = [profile.mode.acroValue, profile.mode.horizonValue, profile.mode.angleValue];
    for (let i = 0; i < vals.length; i++) {
      for (let j = i + 1; j < vals.length; j++) {
        if (Math.abs(vals[i] - vals[j]) < MIN_MODE_AXIS_SEPARATION) {
          return 'Flight-mode positions must be at least 0.5 apart.';
        }
      }
    }
  }
  if (
    profile.arm.kind === 'button' &&
    profile.mode.kind === 'button' &&
    profile.arm.button === profile.mode.button
  ) {
    return 'Flight-mode button must differ from the ARM button.';
  }
  for (const c of Object.values(profile.axes)) {
    if (!(c.rawMin < c.rawMax)) return 'Axis min must be below max.';
    if (!(c.rawCentre > c.rawMin && c.rawCentre < c.rawMax)) return 'Axis centre must be between its endpoints.';
    if (c.rawMax - c.rawMin < MIN_AXIS_TRAVEL) return 'Axis travel must be at least 0.8.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Guided calibration working-copy wizard
// ---------------------------------------------------------------------------

export type CalibrationStage =
  | 'axis-capture'
  | 'axis-center'
  | 'arm-off-stable'
  | 'arm-await-on'
  | 'mode-choose'
  | 'mode-button'
  | 'mode-axis-acro'
  | 'mode-axis-horizon'
  | 'mode-axis-angle'
  | 'complete';

export interface WizardAxisCapture {
  axis: number;
  fromRaw: number;
  toRaw: number;
  rawMin: number;
  rawMax: number;
  inverted: boolean;
}

export interface WizardSnapshot {
  stage: CalibrationStage;
  axisIndex: number;
  axisName: CalibrationAxisName;
  axes: Partial<Record<CalibrationAxisName, AxisCalibration>>;
  arm: ArmBinding | null;
  mode: ModeBinding;
  capture: WizardAxisCapture | null;
  liveAxes: number[];
  buttonCount: number;
  pressedButtons: number[];
  centerElapsed: number;
  centerStarted: boolean;
  centerNear: boolean;
  armStableElapsed: number;
  maxTravel: number;
  error: string | null;
  readyToSave: boolean;
  usedAxes: { axis: number; name: CalibrationAxisName }[];
}

const ARM_OFF_STABLE_SECONDS = 0.2;
export const CENTER_AVERAGE_SECONDS = 1.2;
/** Allowed distance from the captured midpoint while centre averaging, as a fraction of half-travel. */
const CENTER_NEAR_FRACTION = 0.25;
const AXIS_SETTLE_SECONDS = 0.1;
const MODE_BUTTON_HOLD_SECONDS = 0.25;

export class CalibrationWizard {
  readonly deviceId: string;
  readonly deviceName: string;
  stage: CalibrationStage = 'axis-capture';
  axisIndex = 0;
  axes: Partial<Record<CalibrationAxisName, AxisCalibration>> = {};
  arm: ArmBinding | null = null;
  mode: ModeBinding = { kind: 'none' };
  error: string | null = null;
  liveAxes: number[] = [];
  buttonCount = 0;
  pressedButtons: number[] = [];
  capture: WizardAxisCapture | null = null;
  centerElapsed = 0;
  armStableElapsed = 0;

  private baseAxes: number[] = [];
  private baseReady = false;
  private capMin: number[] = [];
  private capMax: number[] = [];
  private capMinTime: number[] = [];
  private capMaxTime: number[] = [];
  private capElapsed = 0;
  private capSettle = 0;
  private capSettleRef = 0;
  private capCandidate = -1;
  private centerSum = 0;
  private centerSumTime = 0;
  private centerStarted = false;
  private centerNear = false;
  private armBaseAxes: number[] = [];
  private armBaseButtons: boolean[] = [];
  private armPrevButtons: boolean[] = [];
  private armRejectedAxis: number | null = null;
  private modePrevButtons: boolean[] = [];
  private modeButtonHold: number[] = [];
  private modeAcroAxes: number[] | null = null;
  private modeAxis: number | null = null;
  private modeAcroValue = 0;
  private modeHorizonValue = 0;

  constructor(deviceId: string, deviceName?: string) {
    this.deviceId = deviceId;
    this.deviceName = (deviceName || deviceId).slice(0, 160);
  }

  get currentAxisName(): CalibrationAxisName {
    return CALIBRATION_ORDER[Math.min(this.axisIndex, CALIBRATION_ORDER.length - 1)];
  }

  get usedAxes(): { axis: number; name: CalibrationAxisName }[] {
    return CALIBRATION_ORDER.filter((n) => this.axes[n]).map((n) => ({ axis: this.axes[n]!.axis, name: n }));
  }

  get readyToSave(): boolean {
    const fourAxes = CALIBRATION_ORDER.every((n) => Boolean(this.axes[n]));
    const modeChoiceDone = this.stage === 'complete' || this.stage === 'mode-choose';
    return fourAxes && this.arm !== null && modeChoiceDone;
  }

  snapshot(): WizardSnapshot {
    return {
      stage: this.stage,
      axisIndex: this.axisIndex,
      axisName: this.currentAxisName,
      axes: { ...this.axes },
      arm: this.arm,
      mode: this.mode,
      capture: this.capture ? { ...this.capture } : null,
      liveAxes: [...this.liveAxes],
      buttonCount: this.buttonCount,
      pressedButtons: [...this.pressedButtons],
      centerElapsed: this.centerElapsed,
      centerStarted: this.centerStarted,
      centerNear: this.centerNear,
      armStableElapsed: this.armStableElapsed,
      maxTravel: this.maxAxisTravel,
      error: this.error,
      readyToSave: this.readyToSave,
      usedAxes: this.usedAxes
    };
  }

  private resetCaptureTracking(axes: number[]): void {
    this.baseAxes = [...axes];
    this.capMin = [...axes];
    this.capMax = [...axes];
    this.capMinTime = axes.map(() => 0);
    this.capMaxTime = axes.map(() => 0);
    this.capElapsed = 0;
    this.capSettle = 0;
    this.capSettleRef = axes[0] ?? 0;
    this.capCandidate = -1;
  }

  private beginAxisCapture(pad: GamepadLike): void {
    this.stage = 'axis-capture';
    this.capture = null;
    this.resetCenterState();
    this.resetCaptureTracking(readAxes(pad));
    this.baseReady = true;
  }

  private resetCenterAverage(): void {
    this.centerSum = 0;
    this.centerSumTime = 0;
    this.centerElapsed = 0;
  }

  private resetCenterState(): void {
    this.resetCenterAverage();
    this.centerStarted = false;
    this.centerNear = false;
  }

  private isCenterNear(value: number, cap: WizardAxisCapture): boolean {
    return isAxisValueNearCenter(value, cap.rawMin, cap.rawMax);
  }

  /** Largest observed raw travel across axes; used by the calibration UI. */
  get maxAxisTravel(): number {
    let best = 0;
    for (let i = 0; i < this.capMin.length; i++) {
      const r = (this.capMax[i] ?? 0) - (this.capMin[i] ?? 0);
      if (r > best) best = r;
    }
    return best;
  }

  private enterArmStage(pad: GamepadLike): void {
    this.stage = 'arm-off-stable';
    this.arm = null;
    this.error = null;
    this.armStableElapsed = 0;
    this.armBaseAxes = readAxes(pad);
    this.armBaseButtons = readButtons(pad);
    this.armPrevButtons = readButtons(pad);
    this.armRejectedAxis = null;
  }

  private resetModeCapture(): void {
    this.mode = { kind: 'none' };
    this.modePrevButtons = [];
    this.modeButtonHold = [];
    this.modeAcroAxes = null;
    this.modeAxis = null;
    this.modeAcroValue = 0;
    this.modeHorizonValue = 0;
  }

  private enterModeChoose(): void {
    this.stage = 'mode-choose';
    this.error = null;
    this.resetModeCapture();
  }

  private enterModeButton(pad: GamepadLike): void {
    this.resetModeCapture();
    this.updateLiveInputs(pad);
    this.stage = 'mode-button';
    this.error = null;
    const buttons = readButtons(pad);
    this.modePrevButtons = [...buttons];
    this.modeButtonHold = buttons.map(() => 0);
  }

  /** Go back to the three flight-mode-control choices from any mode capture step. */
  changeModeChoice(): boolean {
    if (
      this.stage !== 'mode-button' &&
      this.stage !== 'mode-axis-acro' &&
      this.stage !== 'mode-axis-horizon' &&
      this.stage !== 'mode-axis-angle'
    ) {
      return false;
    }
    this.enterModeChoose();
    return true;
  }

  chooseMode(choice: 'none' | 'button' | 'axis', pad?: GamepadLike): void {
    const onModeStep =
      this.stage === 'mode-choose' ||
      this.stage === 'mode-button' ||
      this.stage === 'mode-axis-acro' ||
      this.stage === 'mode-axis-horizon' ||
      this.stage === 'mode-axis-angle';
    if (!onModeStep) return;
    if (choice === 'none') {
      this.resetModeCapture();
      this.stage = 'complete';
      this.error = null;
    } else if (choice === 'button') {
      if (!pad) return;
      this.enterModeButton(pad);
    } else if (choice === 'axis') {
      this.resetModeCapture();
      this.stage = 'mode-axis-acro';
      this.error = null;
    }
  }

  /** Capture current switch position for mode axis at the stage's labelled position. */
  captureModePosition(pad: GamepadLike): void {
    this.updateLiveInputs(pad);
    if (this.stage === 'mode-axis-acro') {
      this.modeAcroAxes = readAxes(pad);
      this.stage = 'mode-axis-horizon';
      this.error = null;
      return;
    }
    if (this.stage === 'mode-axis-horizon') {
      if (!this.modeAcroAxes) return;
      const current = readAxes(pad);
      let bestAxis = -1;
      let bestDelta = 0;
      const count = Math.max(current.length, this.modeAcroAxes.length);
      for (let i = 0; i < count; i++) {
        const d = Math.abs((current[i] ?? 0) - (this.modeAcroAxes[i] ?? 0));
        if (d > bestDelta) {
          bestDelta = d;
          bestAxis = i;
        }
      }
      if (bestAxis < 0 || bestDelta < MIN_MODE_AXIS_SEPARATION) {
        this.error = 'Move the mode switch to the Horizon position (at least 0.5 from Acro).';
        return;
      }
      const stickAxes = new Set(CALIBRATION_ORDER.map((n) => this.axes[n]?.axis).filter((x) => x !== undefined));
      if (stickAxes.has(bestAxis)) {
        this.error = `Axis ${bestAxis} is already a stick axis. Use a dedicated mode switch.`;
        return;
      }
      if (this.arm && this.arm.kind === 'axis' && this.arm.axis === bestAxis) {
        this.error = 'Flight mode and ARM must use different switches.';
        return;
      }
      this.modeAxis = bestAxis;
      this.modeAcroValue = this.modeAcroAxes[bestAxis] ?? 0;
      this.modeHorizonValue = current[bestAxis] ?? 0;
      this.stage = 'mode-axis-angle';
      this.error = null;
      return;
    }
    if (this.stage === 'mode-axis-angle') {
      if (this.modeAxis === null) return;
      const value = rawAxis(pad, this.modeAxis);
      const sepA = Math.abs(value - this.modeAcroValue);
      const sepH = Math.abs(value - this.modeHorizonValue);
      if (sepA < MIN_MODE_AXIS_SEPARATION || sepH < MIN_MODE_AXIS_SEPARATION) {
        this.error = 'Angle position must be at least 0.5 away from Acro and Horizon.';
        return;
      }
      this.mode = {
        kind: 'axis',
        axis: this.modeAxis,
        acroValue: this.modeAcroValue,
        horizonValue: this.modeHorizonValue,
        angleValue: value
      };
      this.stage = 'complete';
      this.error = null;
    }
  }

  /**
   * Capture the axis with the largest observed movement (min..max travel).
   * The earlier extreme corresponds to the first prompted position.
   */
  captureAxisNow(pad: GamepadLike): boolean {
    if (this.stage !== 'axis-capture') return false;
    const axes = readAxes(pad);
    if (!this.baseReady) {
      this.resetCaptureTracking(axes);
      this.baseReady = true;
      return false;
    }
    const count = Math.max(axes.length, this.capMin.length);
    if (this.capMin.length < count) {
      this.resetCaptureTracking(axes);
    }
    this.capElapsed += 1e-6; // ensure an earlier/later ordering for simultaneous samples
    for (let i = 0; i < count; i++) {
      const v = axes[i] ?? 0;
      if (v < (this.capMin[i] ?? v)) {
        this.capMin[i] = v;
        this.capMinTime[i] = this.capElapsed;
      }
      if (v > (this.capMax[i] ?? v)) {
        this.capMax[i] = v;
        this.capMaxTime[i] = this.capElapsed;
      }
    }
    let candidate = -1;
    let bestRange = 0;
    for (let i = 0; i < count; i++) {
      const r = (this.capMax[i] ?? 0) - (this.capMin[i] ?? 0);
      if (r > bestRange) {
        bestRange = r;
        candidate = i;
      }
    }
    const name = this.currentAxisName;
    if (candidate < 0 || bestRange < MIN_AXIS_TRAVEL - 1e-9) {
      this.error = `Axis ${name} needs at least 0.80 raw travel (currently ${bestRange.toFixed(2)}). Move the full range and capture again.`;
      return false;
    }
    const existing = this.usedAxes.find((u) => u.axis === candidate);
    if (existing) {
      this.error = `Axis ${candidate} is already assigned to ${existing.name}. Move a different control for ${name}.`;
      this.resetCaptureTracking(axes);
      return false;
    }
    const minV = this.capMin[candidate];
    const maxV = this.capMax[candidate];
    const minFirst = this.capMinTime[candidate] <= this.capMaxTime[candidate];
    const fromRaw = minFirst ? minV : maxV;
    const toRaw = minFirst ? maxV : minV;
    const rawMin = Math.min(fromRaw, toRaw);
    const rawMax = Math.max(fromRaw, toRaw);
    // Direction prompts: throttle low→high, yaw left→right, pitch forward→back, roll left→right.
    const inverted = name === 'pitch' ? toRaw > fromRaw : toRaw < fromRaw;
    this.capture = { axis: candidate, fromRaw, toRaw, rawMin, rawMax, inverted };
    this.resetCenterState();
    this.centerNear = this.isCenterNear(rawAxis(pad, candidate), this.capture);
    this.stage = 'axis-center';
    this.error = null;
    return true;
  }

  /** Explicit pilot confirmation that the stick is released near centre before averaging starts. */
  captureCenterNow(pad: GamepadLike): boolean {
    const cap = this.capture;
    if (this.stage !== 'axis-center' || !cap) return false;
    this.updateLiveInputs(pad);
    const value = rawAxis(pad, cap.axis);
    if (!this.isCenterNear(value, cap)) {
      this.centerNear = false;
      this.centerStarted = false;
      this.resetCenterAverage();
      this.error = 'Centre and release the stick before clicking Capture centre.';
      return false;
    }
    this.centerNear = true;
    this.centerStarted = true;
    this.resetCenterAverage();
    this.error = null;
    return true;
  }

  /** Return to this axis's sweep step without leaving the wizard. */
  restartAxisCapture(pad: GamepadLike): boolean {
    if (this.stage !== 'axis-center') return false;
    this.error = null;
    this.beginAxisCapture(pad);
    return true;
  }

  private updateLiveInputs(pad: GamepadLike): void {
    const axes = readAxes(pad);
    if (this.liveAxes.length !== axes.length) this.liveAxes = axes;
    else for (let i = 0; i < axes.length; i++) this.liveAxes[i] = axes[i];
    const buttons = readButtons(pad);
    this.buttonCount = buttons.length;
    const pressed: number[] = [];
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i]) pressed.push(i);
    }
    this.pressedButtons = pressed;
  }

  update(pad: GamepadLike, dt: number): void {
    this.updateLiveInputs(pad);
    const step = Math.max(0, dt);
    switch (this.stage) {
      case 'axis-capture': {
        const axes = readAxes(pad);
        if (!this.baseReady) {
          this.resetCaptureTracking(axes);
          this.baseReady = true;
          return;
        }
        const count = Math.max(axes.length, this.baseAxes.length);
        if (this.capMin.length < count) {
          const prevMin = this.capMin;
          const prevMax = this.capMax;
          const prevMinT = this.capMinTime;
          const prevMaxT = this.capMaxTime;
          this.capMin = Array.from({ length: count }, (_, i) => prevMin[i] ?? axes[i] ?? 0);
          this.capMax = Array.from({ length: count }, (_, i) => prevMax[i] ?? axes[i] ?? 0);
          this.capMinTime = Array.from({ length: count }, (_, i) => prevMinT[i] ?? 0);
          this.capMaxTime = Array.from({ length: count }, (_, i) => prevMaxT[i] ?? 0);
          this.baseAxes = Array.from({ length: count }, (_, i) => this.baseAxes[i] ?? axes[i] ?? 0);
        }
        const startTime = this.capElapsed;
        this.capElapsed += step;
        for (let i = 0; i < count; i++) {
          const v = axes[i] ?? 0;
          if (v < this.capMin[i]) {
            this.capMin[i] = v;
            this.capMinTime[i] = this.capElapsed;
          }
          if (v > this.capMax[i]) {
            this.capMax[i] = v;
            this.capMaxTime[i] = this.capElapsed;
          }
        }
        void startTime;
        return;
      }
      case 'axis-center': {
        const cap = this.capture;
        if (!cap) {
          this.beginAxisCapture(pad);
          return;
        }
        const value = rawAxis(pad, cap.axis);
        const near = this.isCenterNear(value, cap);
        this.centerNear = near;
        if (!this.centerStarted) return;
        if (!near) {
          this.centerStarted = false;
          this.resetCenterAverage();
          this.error =
            'Keep the stick centred during the 1.2 s average. Move it back and click Capture centre again.';
          return;
        }
        this.centerSum += value * step;
        this.centerSumTime += step;
        this.centerElapsed = this.centerSumTime;
        if (this.centerSumTime >= CENTER_AVERAGE_SECONDS - 1e-9) {
          const rawCentre = this.centerSum / this.centerSumTime;
          if (!(rawCentre > cap.rawMin && rawCentre < cap.rawMax)) {
            this.error = 'Captured centre must lie between the axis endpoints. Sweep the full range and try again.';
            this.beginAxisCapture(pad);
            return;
          }
          const name = this.currentAxisName;
          this.axes[name] = {
            axis: cap.axis,
            rawMin: cap.rawMin,
            rawMax: cap.rawMax,
            rawCentre,
            inverted: cap.inverted
          };
          this.axisIndex++;
          this.error = null;
          if (this.axisIndex >= CALIBRATION_ORDER.length) {
            this.enterArmStage(pad);
          } else {
            this.beginAxisCapture(pad);
          }
        }
        return;
      }
      case 'arm-off-stable': {
        const axes = readAxes(pad);
        const buttons = readButtons(pad);
        const anyPressed = buttons.some(Boolean);
        let stable = !anyPressed;
        if (stable) {
          if (this.armBaseAxes.length !== axes.length) this.armBaseAxes = [...axes];
          for (let i = 0; i < axes.length; i++) {
            if (Math.abs(axes[i] - (this.armBaseAxes[i] ?? 0)) > 0.05) {
              stable = false;
              break;
            }
          }
        }
        if (stable) {
          this.armStableElapsed += step;
          if (this.armStableElapsed >= ARM_OFF_STABLE_SECONDS) {
            this.armBaseAxes = [...axes];
            this.armBaseButtons = buttons.map(() => false);
            this.armPrevButtons = [...buttons];
            this.armRejectedAxis = null;
            this.stage = 'arm-await-on';
            this.error = null;
          }
        } else {
          this.armStableElapsed = 0;
          this.armBaseAxes = [...axes];
          this.armBaseButtons = buttons.map(() => false);
          this.armPrevButtons = [...buttons];
        }
        return;
      }
      case 'arm-await-on': {
        const buttons = readButtons(pad);
        for (let i = 0; i < buttons.length; i++) {
          if (buttons[i] && !(this.armPrevButtons[i] ?? false)) {
            this.arm = { kind: 'button', button: i };
            this.armPrevButtons = buttons;
            this.enterModeChoose();
            return;
          }
        }
        this.armPrevButtons = buttons;
        const axes = readAxes(pad);
        let bestAxis = -1;
        let bestDelta = 0;
        for (let i = 0; i < axes.length; i++) {
          if (i === this.armRejectedAxis) continue;
          const d = Math.abs(axes[i] - (this.armBaseAxes[i] ?? 0));
          if (d > bestDelta) {
            bestDelta = d;
            bestAxis = i;
          }
        }
        if (bestAxis >= 0 && bestDelta >= MIN_ARM_AXIS_TRAVEL) {
          const offValue = this.armBaseAxes[bestAxis] ?? 0;
          const onValue = axes[bestAxis] ?? 0;
          const stickAxes = new Set(CALIBRATION_ORDER.map((n) => this.axes[n]?.axis).filter((x) => x !== undefined));
          if (stickAxes.has(bestAxis)) {
            this.error = `Axis ${bestAxis} is a stick axis. ARM must use a button or a switch axis.`;
            this.armRejectedAxis = bestAxis;
            return;
          }
          this.arm = { kind: 'axis', axis: bestAxis, offValue, onValue };
          this.armRejectedAxis = null;
          this.enterModeChoose();
        }
        return;
      }
      case 'mode-button': {
        const buttons = readButtons(pad);
        for (let i = 0; i < buttons.length; i++) {
          if (!buttons[i]) {
            this.modeButtonHold[i] = 0;
            continue;
          }
          const rising = !(this.modePrevButtons[i] ?? false);
          const heldFor = (this.modeButtonHold[i] ?? 0) + step;
          this.modeButtonHold[i] = heldFor;
          if (!rising && heldFor < MODE_BUTTON_HOLD_SECONDS) continue;
          if (this.arm && this.arm.kind === 'button' && this.arm.button === i) {
            this.error = `Button ${i} is already the ARM control. Press a different button for the mode cycle.`;
            this.modePrevButtons = buttons;
            // Do not auto-retry the same held ARM control.
            this.modeButtonHold[i] = 0;
            return;
          }
          this.mode = { kind: 'button', button: i };
          this.stage = 'complete';
          this.error = null;
          this.modePrevButtons = buttons;
          return;
        }
        this.modePrevButtons = buttons;
        return;
      }
      case 'mode-choose':
      case 'mode-axis-acro':
      case 'mode-axis-horizon':
      case 'mode-axis-angle':
      case 'complete':
        return;
    }
  }

  buildProfile(nowIso: string = new Date().toISOString()): RadioProfile | null {
    if (!CALIBRATION_ORDER.every((n) => this.axes[n]) || !this.arm) return null;
    if (this.stage !== 'complete' && this.stage !== 'mode-choose') return null;
    const profile: RadioProfile = {
      id: this.deviceId,
      deviceId: this.deviceId,
      name: this.deviceName,
      axes: {
        throttle: { ...this.axes.throttle! },
        yaw: { ...this.axes.yaw! },
        pitch: { ...this.axes.pitch! },
        roll: { ...this.axes.roll! }
      },
      arm: { ...this.arm },
      mode: this.mode,
      updatedAt: nowIso
    };
    if (validateProfileDistinctControls(profile)) return null;
    return profile;
  }
}

// ---------------------------------------------------------------------------
// Connection/profile tracking (sampled once per animation frame)
// ---------------------------------------------------------------------------

export type RadioStatus = 'no-device' | 'needs-calibration' | 'connected' | 'disconnected';

export interface ConnectedDevice {
  id: string;
  label: string;
  slot: number;
}

export interface RadioTrackerUpdate {
  status: RadioStatus;
  deviceId: string | null;
  profile: RadioProfile | null;
  pad: GamepadLike | null;
  slot: number | null;
  connected: boolean;
  disconnected: boolean;
  needsCalibration: boolean;
  changed: boolean;
  connectedDevices: ConnectedDevice[];
}

export class RadioTracker {
  status: RadioStatus = 'no-device';
  deviceId: string | null = null;
  profile: RadioProfile | null = null;
  pad: GamepadLike | null = null;
  slot: number | null = null;
  missingSeconds = 0;
  connectedDevices: ConnectedDevice[] = [];
  /** Previously seen device id retained across disappearance for reconnection. */
  lastDeviceId: string | null = null;
  private lastProfileUpdatedAt: string | null = null;
  private profileJustSaved = false;

  private findPad(
    pads: ArrayLike<GamepadLike | null | undefined>,
    preferredId: string | null
  ): { pad: GamepadLike; slot: number } | null {
    const connected: ConnectedDevice[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || p.connected === false) continue;
      if (!seen.has(p.id)) {
        seen.add(p.id);
        connected.push({ id: p.id, label: p.id || `Gamepad ${i + 1}`, slot: i });
      }
    }
    this.connectedDevices = connected;
    if (connected.length === 0) return null;
    let chosen: ConnectedDevice | null = null;
    if (preferredId) {
      chosen = connected.find((d) => d.id === preferredId) ?? null;
      if (!chosen) return null;
    } else {
      chosen = connected[0];
    }
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected !== false && p.id === chosen.id) return { pad: p, slot: i };
    }
    return null;
  }

  update(
    pads: ArrayLike<GamepadLike | null | undefined>,
    profiles: readonly RadioProfile[],
    dt: number,
    preferredId: string | null = null
  ): RadioTrackerUpdate {
    const prevStatus = this.status;
    const prevDevice = this.deviceId;
    const prevProfile = this.lastProfileUpdatedAt;
    let connected = false;
    let disconnected = false;
    let needsCalibration = false;

    const found = this.findPad(pads, preferredId);
    if (found) {
      this.missingSeconds = 0;
      const id = found.pad.id;
      const profile = profiles.find((p) => p.deviceId === id) ?? null;
      const deviceChanged = this.deviceId !== id;
      this.pad = found.pad;
      this.slot = found.slot;
      this.deviceId = id;
      this.lastDeviceId = id;
      this.profile = profile;
      if (profile) {
        this.status = 'connected';
        this.lastProfileUpdatedAt = profile.updatedAt;
        connected = prevStatus !== 'connected' || prevDevice !== id;
      } else {
        if (prevStatus !== 'needs-calibration' || prevDevice !== id) needsCalibration = true;
        this.status = 'needs-calibration';
        this.lastProfileUpdatedAt = null;
      }
    } else {
      this.pad = null;
      this.slot = null;
      // With no preferred device and no pads at all, there is nothing to miss.
      const hadActive = this.deviceId !== null || this.lastDeviceId !== null;
      if (hadActive) {
        this.missingSeconds += Math.max(0, dt);
        if (this.missingSeconds >= 0.25 && this.status !== 'disconnected' && this.status !== 'no-device') {
          this.status = 'disconnected';
          disconnected = true;
          this.deviceId = this.lastDeviceId;
          this.profile = profiles.find((p) => p.deviceId === this.deviceId) ?? this.profile;
        } else if (this.status === 'connected' || this.status === 'needs-calibration') {
          // Within the 0.25 s grace window keep the current status/profile.
          if (this.profile) this.status = 'connected';
          else if (this.status === 'needs-calibration') this.status = 'needs-calibration';
          else this.status = 'no-device';
        }
      } else {
        this.status = 'no-device';
        this.deviceId = null;
        this.profile = null;
      }
    }

    if (this.profileJustSaved && this.status === 'connected') {
      connected = true;
      this.profileJustSaved = false;
    } else if (this.profileJustSaved) {
      this.profileJustSaved = false;
    }
    const changed =
      prevStatus !== this.status ||
      prevDevice !== this.deviceId ||
      connected ||
      disconnected ||
      needsCalibration ||
      prevProfile !== this.lastProfileUpdatedAt;
    return {
      status: this.status,
      deviceId: this.deviceId,
      profile: this.profile,
      pad: this.pad,
      slot: this.slot,
      connected,
      disconnected,
      needsCalibration,
      changed,
      connectedDevices: this.connectedDevices
    };
  }

  /** Apply a newly saved profile immediately without waiting for the next frame. */
  setProfile(profile: RadioProfile): void {
    if (this.deviceId === profile.deviceId) {
      this.profile = profile;
      this.status = 'connected';
      this.lastProfileUpdatedAt = profile.updatedAt;
      this.profileJustSaved = true;
    }
  }

  clearProfileForDevice(deviceId: string): void {
    if (this.deviceId === deviceId) {
      this.profile = null;
      this.status = 'needs-calibration';
      this.lastProfileUpdatedAt = null;
    }
  }
}
