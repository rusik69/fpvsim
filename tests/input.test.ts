import { describe, expect, it } from 'vitest';
import {
  ArmEdgeDetector,
  CALIBRATION_ORDER,
  CalibrationWizard,
  RadioTracker,
  applyProfileToSticks,
  armActive,
  bindingSummary,
  isAxisValueNearCenter,
  isButtonPressed,
  isRadioMasterT8LDevice,
  modeAxisActive,
  modeButtonPressed,
  nextFlightMode,
  normalizeAxisSigned,
  normalizeAxisThrottle,
  removeDeadband,
  setAxisCenter,
  setAxisInverted,
  validateProfileDistinctControls,
  type GamepadLike
} from '../src/input/RadioProfile';
import { KeyboardController, isEditableTarget } from '../src/input/Keyboard';
import { RadioProfileSchema, type AxisCalibration, type RadioProfile } from '../src/data/schemas';

function makePad(id = 'radio-pro', axesCount = 8, buttonsCount = 16): GamepadLike & { axes: number[]; buttons: { pressed: boolean; value: number }[] } {
  return {
    id,
    index: 0,
    connected: true,
    mapping: 'standard',
    axes: new Array<number>(axesCount).fill(0),
    buttons: Array.from({ length: buttonsCount }, () => ({ pressed: false, value: 0 }))
  };
}

function profileFixture(overrides: Partial<RadioProfile> = {}): RadioProfile {
  return {
    id: 'radio-pro',
    deviceId: 'radio-pro',
    name: 'Radio Pro',
    axes: {
      throttle: { axis: 1, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
      yaw: { axis: 0, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
      pitch: { axis: 2, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
      roll: { axis: 3, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false }
    },
    arm: { kind: 'button', button: 0 },
    mode: { kind: 'none' },
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides
  };
}

const HOLD = 0.02;

function sweepAxis(
  wizard: CalibrationWizard,
  pad: ReturnType<typeof makePad>,
  axis: number,
  first: number,
  second: number,
  centerValue: number
) {
  pad.axes[axis] = first;
  wizard.update(pad, HOLD);
  pad.axes[axis] = second;
  wizard.update(pad, HOLD);
  expect(wizard.captureAxisNow(pad), `capture axis ${axis}`).toBe(true);
  expect(wizard.stage, `axis ${axis} capture`).toBe('axis-center');
  pad.axes[axis] = centerValue;
  wizard.update(pad, HOLD);
  expect(wizard.captureCenterNow(pad), `capture centre ${axis}`).toBe(true);
  // Up to 1.4 s; stop as soon as the 1.2 s average completes.
  for (let i = 0; i < 70 && wizard.stage === 'axis-center'; i++) wizard.update(pad, HOLD);
  expect(wizard.stage).not.toBe('axis-center');
}

function calibrateFourAxes(pad: ReturnType<typeof makePad>): CalibrationWizard {
  // throttle axis 1 low at -1 initially, yaw axis 0, pitch axis 2, roll axis 3
  pad.axes[0] = 0;
  pad.axes[1] = -1;
  pad.axes[2] = 0;
  pad.axes[3] = 0;
  pad.axes[4] = -1; // ARM switch off
  pad.axes[5] = 1; // mode switch (angle default)
  const wizard = new CalibrationWizard(pad.id, 'Radio Pro');
  wizard.update(pad, HOLD); // capture baseline
  expect(wizard.stage).toBe('axis-capture');

  // Throttle: starts low, move to high.
  sweepAxis(wizard, pad, 1, -1, 1, 0.02);
  expect(wizard.axes.throttle).toMatchObject({ axis: 1, rawMin: -1, rawMax: 1, inverted: false });
  expect(wizard.axes.throttle!.rawCentre).toBeCloseTo(0.02, 2);

  // Yaw left -> right (axis 0).
  sweepAxis(wizard, pad, 0, -0.9, 0.9, 0.01);
  expect(wizard.axes.yaw).toMatchObject({ axis: 0, rawMin: -0.9, rawMax: 0.9, inverted: false });

  // Pitch forward (-0.8 raw on this reversed radio) -> back (+0.8); inverted should be true.
  sweepAxis(wizard, pad, 2, -0.8, 0.8, 0.0);
  expect(wizard.axes.pitch).toMatchObject({ axis: 2, rawMin: -0.8, rawMax: 0.8, inverted: true });

  // Roll left (-1) -> right (+1).
  sweepAxis(wizard, pad, 3, -1, 1, -0.01);
  expect(wizard.axes.roll).toMatchObject({ axis: 3, rawMin: -1, rawMax: 1, inverted: false });
  expect(wizard.stage).toBe('arm-off-stable');

  // ARM off held stable, then flipped on (axis 4).
  pad.axes[4] = -1;
  for (let i = 0; i < 12; i++) wizard.update(pad, HOLD);
  expect(wizard.stage).toBe('arm-await-on');
  pad.axes[4] = 1;
  wizard.update(pad, HOLD);
  expect(wizard.arm).toEqual({ kind: 'axis', axis: 4, offValue: -1, onValue: 1 });
  expect(wizard.stage).toBe('mode-choose');
  return wizard;
}

describe('axis normalization and deadband', () => {
  const cal: AxisCalibration = { axis: 2, rawMin: -0.8, rawMax: 0.8, rawCentre: 0.1, inverted: false };

  it('maps endpoints and centre for signed sticks', () => {
    expect(normalizeAxisSigned(-0.8, cal)).toBeCloseTo(-1);
    expect(normalizeAxisSigned(0.1, cal)).toBeCloseTo(0);
    expect(normalizeAxisSigned(0.8, cal)).toBeCloseTo(1);
    expect(normalizeAxisSigned(-5, cal)).toBe(-1);
    expect(normalizeAxisSigned(5, cal)).toBe(1);
    expect(normalizeAxisSigned(0.8, { ...cal, inverted: true })).toBeCloseTo(-1);
    expect(normalizeAxisSigned(-0.8, { ...cal, inverted: true })).toBeCloseTo(1);
    expect(normalizeAxisSigned(0.1, { ...cal, inverted: true })).toBeCloseTo(0);
  });

  it('maps throttle to 0..1 using min/max/midpoint and inversion', () => {
    expect(normalizeAxisThrottle(-0.8, cal)).toBeCloseTo(0);
    expect(normalizeAxisThrottle(0.1, cal)).toBeCloseTo(0.5);
    expect(normalizeAxisThrottle(0.8, cal)).toBeCloseTo(1);
    expect(normalizeAxisThrottle(-0.8, { ...cal, inverted: true })).toBeCloseTo(1);
    expect(normalizeAxisThrottle(0.8, { ...cal, inverted: true })).toBeCloseTo(0);
    expect(normalizeAxisThrottle(0.1, { ...cal, inverted: true })).toBeCloseTo(0.5);
  });

  it('removes and rescales deadband continuously', () => {
    expect(removeDeadband(0.04, 0.04)).toBe(0);
    expect(removeDeadband(-0.04, 0.04)).toBe(0);
    expect(removeDeadband(0.02, 0.04)).toBe(0);
    expect(removeDeadband(0.041, 0.04)).toBeGreaterThan(0);
    expect(removeDeadband(0.5, 0.04)).toBeCloseTo(0.46 / 0.96);
    expect(removeDeadband(-0.5, 0.04)).toBeCloseTo(-0.46 / 0.96);
    expect(removeDeadband(1, 0.04)).toBeCloseTo(1);
    expect(removeDeadband(-1, 0.04)).toBeCloseTo(-1);
    expect(removeDeadband(0.7, 0)).toBeCloseTo(0.7);
  });

  it('maps device axes through the profile without assuming AETR/TAER order', () => {
    const pad = makePad();
    // Distinct raw values per physical axis, and a non-AETR mapping.
    pad.axes[0] = 0.2; // physical axis 0
    pad.axes[1] = 0.5; // physical axis 1
    pad.axes[2] = -0.4;
    pad.axes[3] = -0.2;
    pad.axes[4] = 0.6;
    const profile = profileFixture({
      axes: {
        throttle: { axis: 4, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        yaw: { axis: 2, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        pitch: { axis: 1, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        roll: { axis: 0, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false }
      }
    });
    expect(RadioProfileSchema.safeParse(profile).success).toBe(true);
    expect(validateProfileDistinctControls(profile)).toBeNull();
    const v = applyProfileToSticks(pad, profile, 0.04);
    expect(v.throttle).toBeCloseTo(0.8);
    expect(v.yaw).toBeCloseTo(removeDeadband(-0.4, 0.04));
    expect(v.pitch).toBeCloseTo(removeDeadband(0.5, 0.04));
    expect(v.roll).toBeCloseTo(removeDeadband(0.2, 0.04));
    expect(v.rawRoll).toBe(v.roll);
    expect(v.rawPitch).toBe(v.pitch);
    // Small values inside deadband snap to zero.
    pad.axes[0] = 0.03;
    pad.axes[1] = -0.03;
    pad.axes[2] = 0.02;
    const centered = applyProfileToSticks(pad, profile, 0.04);
    expect(centered.roll).toBe(0);
    expect(centered.pitch).toBe(0);
    expect(centered.yaw).toBe(0);
    expect(bindingSummary(profile)).toContain('Throttle A4');
  });
});

describe('ARM edge and mode bindings', () => {
  it('requires a fresh ARM off→on edge, including when ARM is already on at entry', () => {
    const det = new ArmEdgeDetector();
    det.reset(false);
    expect(det.update(false)).toBe(false);
    expect(det.update(true)).toBe(true);
    expect(det.update(true)).toBe(false);
    expect(det.update(false)).toBe(false);
    expect(det.update(true)).toBe(true);

    det.reset(true); // entering/resuming with ARM already on
    expect(det.update(true)).toBe(false);
    expect(det.update(false)).toBe(false);
    expect(det.update(true)).toBe(true);
  });

  it('reads ARM button/axis bindings and 3-position mode bindings', () => {
    const pad = makePad();
    pad.buttons[2] = { pressed: true, value: 1 };
    expect(armActive(pad, { kind: 'button', button: 2 })).toBe(true);
    expect(armActive(pad, { kind: 'button', button: 3 })).toBe(false);

    pad.axes[4] = -1;
    expect(armActive(pad, { kind: 'axis', axis: 4, offValue: -1, onValue: 1 })).toBe(false);
    pad.axes[4] = 0.1; // above midpoint 0
    expect(armActive(pad, { kind: 'axis', axis: 4, offValue: -1, onValue: 1 })).toBe(true);
    // Reversed switch polarity works through thresholds.
    expect(armActive(pad, { kind: 'axis', axis: 4, offValue: 1, onValue: -1 })).toBe(false);
    pad.axes[4] = -0.5;
    expect(armActive(pad, { kind: 'axis', axis: 4, offValue: 1, onValue: -1 })).toBe(true);

    const modeBinding = { kind: 'axis' as const, axis: 5, acroValue: -1, horizonValue: 0, angleValue: 1 };
    pad.axes[5] = -0.9;
    expect(modeAxisActive(pad, modeBinding)).toBe('acro');
    pad.axes[5] = 0.1;
    expect(modeAxisActive(pad, modeBinding)).toBe('horizon');
    pad.axes[5] = 0.8;
    expect(modeAxisActive(pad, modeBinding)).toBe('angle');

    pad.buttons[4] = { pressed: true, value: 1 };
    expect(modeButtonPressed(pad, { kind: 'button', button: 4 })).toBe(true);
    expect(isButtonPressed(pad, 5)).toBe(false);
    expect(nextFlightMode('acro')).toBe('horizon');
    expect(nextFlightMode('horizon')).toBe('angle');
    expect(nextFlightMode('angle')).toBe('acro');
  });

  it('reverses a saved profile axis without changing other axes or calibration bounds', () => {
    const base = profileFixture();
    const pad = makePad();
    pad.axes[1] = 0.7;
    pad.axes[0] = 0.6;
    pad.axes[3] = 0.5;
    const before = applyProfileToSticks(pad, base, 0);
    expect(before.throttle).toBeGreaterThan(0.8);
    expect(before.yaw).toBeCloseTo(0.6);
    expect(before.roll).toBeCloseTo(0.5);

    const edited = setAxisInverted(setAxisInverted(base, 'throttle', true), 'roll', true);
    expect(base.axes.throttle.inverted).toBe(false);
    expect(base.axes.roll.inverted).toBe(false);
    expect(edited.axes.throttle).toEqual({ ...base.axes.throttle, inverted: true });
    expect(edited.axes.roll).toEqual({ ...base.axes.roll, inverted: true });
    expect(edited.axes.yaw).toEqual(base.axes.yaw);
    expect(edited.arm).toEqual(base.arm);
    expect(edited.mode).toEqual(base.mode);
    const after = applyProfileToSticks(pad, edited, 0);
    expect(after.throttle).toBeCloseTo(1 - before.throttle);
    expect(after.roll).toBeCloseTo(-before.roll);
    expect(after.yaw).toBeCloseTo(before.yaw);
    expect(RadioProfileSchema.safeParse(edited).success).toBe(true);
  });

  it('updates a saved profile axis centre without changing endpoints, polarity or other axes', () => {
    const base = profileFixture();
    const edited = setAxisCenter(base, 'throttle', 0.08);
    expect(base.axes.throttle.rawCentre).toBe(0);
    expect(edited.axes.throttle).toEqual({ ...base.axes.throttle, rawCentre: 0.08 });
    expect(edited.axes.yaw).toEqual(base.axes.yaw);
    expect(edited.axes.throttle.rawMin).toBe(-1);
    expect(edited.axes.throttle.rawMax).toBe(1);
    expect(edited.axes.throttle.inverted).toBe(false);
    expect(edited.arm).toEqual(base.arm);
    expect(edited.mode).toEqual(base.mode);
    expect(normalizeAxisThrottle(0.08, edited.axes.throttle)).toBeCloseTo(0.5);
    expect(RadioProfileSchema.safeParse(edited).success).toBe(true);
    expect(isAxisValueNearCenter(0.08, -1, 1)).toBe(true);
    expect(isAxisValueNearCenter(-0.25, -1, 1)).toBe(true);
    expect(isAxisValueNearCenter(0.26, -1, 1)).toBe(false);
    expect(isAxisValueNearCenter(1, -1, 1)).toBe(false);
  });

  it('rejects profiles that reuse controls or have short travel', () => {
    const p = profileFixture({
      arm: { kind: 'axis', axis: 1, offValue: -1, onValue: 1 } // axis 1 is throttle
    });
    expect(validateProfileDistinctControls(p)).toMatch(/stick axes/);
    expect(RadioProfileSchema.safeParse(p).success).toBe(false);

    const p2 = profileFixture({
      arm: { kind: 'axis', axis: 4, offValue: -1, onValue: 1 },
      mode: { kind: 'axis', axis: 4, acroValue: -1, horizonValue: 0, angleValue: 1 }
    });
    expect(validateProfileDistinctControls(p2)).toMatch(/separate controls/);
    expect(RadioProfileSchema.safeParse(p2).success).toBe(false);

    const p3 = profileFixture({ arm: { kind: 'button', button: 3 }, mode: { kind: 'button', button: 3 } });
    expect(validateProfileDistinctControls(p3)).toMatch(/differ/);
    expect(RadioProfileSchema.safeParse(p3).success).toBe(false);

    const p4 = profileFixture();
    p4.axes.roll = { ...p4.axes.roll, rawCentre: 1.2 };
    expect(validateProfileDistinctControls(p4)).toMatch(/centre/);
  });
});

describe('calibration wizard', () => {
  it('detects the RadioMaster T8L and counts exposed buttons', () => {
    const t8lId = 'RadioMaster Joystick (Vendor: 03eb Product: 6200)';
    expect(isRadioMasterT8LDevice(t8lId)).toBe(true);
    expect(isRadioMasterT8LDevice('Fake USB Radio')).toBe(false);
    expect(isRadioMasterT8LDevice(null)).toBe(false);
    const pad = makePad(t8lId, 8, 0);
    const wizard = new CalibrationWizard(pad.id);
    wizard.update(pad, HOLD);
    expect(wizard.snapshot().buttonCount).toBe(0);
    expect(wizard.snapshot().pressedButtons).toEqual([]);
    pad.buttons = [
      { pressed: true, value: 1 },
      { pressed: false, value: 0 }
    ];
    wizard.update(pad, HOLD);
    expect(wizard.snapshot().buttonCount).toBe(2);
    expect(wizard.snapshot().pressedButtons).toEqual([0]);
  });

  it('calibrates four axes, ARM switch and a 3-position mode switch with live working copy', () => {
    const pad = makePad();
    const wizard = calibrateFourAxes(pad);
    wizard.chooseMode('axis', pad);
    expect(wizard.stage).toBe('mode-axis-acro');
    pad.axes[5] = -1;
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('mode-axis-horizon');
    pad.axes[5] = 0;
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('mode-axis-angle');
    expect(wizard.error).toBeNull();
    pad.axes[5] = 1;
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('complete');
    expect(wizard.mode).toEqual({ kind: 'axis', axis: 5, acroValue: -1, horizonValue: 0, angleValue: 1 });
    expect(wizard.readyToSave).toBe(true);
    const profile = wizard.buildProfile('2025-02-02T00:00:00.000Z');
    expect(profile).not.toBeNull();
    const parsed = RadioProfileSchema.safeParse(profile);
    expect(parsed.success).toBe(true);
    expect(validateProfileDistinctControls(profile!)).toBeNull();
    expect(profile!.deviceId).toBe('radio-pro');
    expect(profile!.name).toBe('Radio Pro');
    expect(profile!.axes.pitch.inverted).toBe(true);

    // End-to-end normalization from captured profile: physical directions match.
    pad.axes[0] = 0.9; // yaw right
    pad.axes[1] = 1; // throttle high
    pad.axes[2] = 0.8; // pitch back
    pad.axes[3] = 1; // roll right
    const sticks = applyProfileToSticks(pad, profile!, 0.04);
    expect(sticks.throttle).toBeCloseTo(1);
    expect(sticks.yaw).toBeCloseTo(1);
    expect(sticks.pitch).toBeCloseTo(-1); // pitch back is negative
    expect(sticks.roll).toBeCloseTo(1);

    pad.axes[2] = -0.8; // pitch forward => positive
    expect(applyProfileToSticks(pad, profile!, 0.04).pitch).toBeCloseTo(1);
    pad.axes[0] = -0.9; // yaw left => negative
    expect(applyProfileToSticks(pad, profile!, 0.04).yaw).toBeCloseTo(-1);
    // Reuse axis 5 as mode mapping should round-trip at all three positions.
    pad.axes[5] = -1;
    expect(modeAxisActive(pad, profile!.mode as Extract<RadioProfile['mode'], { kind: 'axis' }>)).toBe('acro');
    pad.axes[5] = 0;
    expect(modeAxisActive(pad, profile!.mode as Extract<RadioProfile['mode'], { kind: 'axis' }>)).toBe('horizon');
    pad.axes[5] = 1;
    expect(modeAxisActive(pad, profile!.mode as Extract<RadioProfile['mode'], { kind: 'axis' }>)).toBe('angle');
  });

  it('rejects a short axis until at least 0.8 raw travel is observed', () => {
    const pad = makePad();
    pad.axes[0] = 0;
    pad.axes[1] = -1;
    const wizard = new CalibrationWizard(pad.id);
    wizard.update(pad, HOLD);
    // Short movement 0.5 (<0.8) is rejected even if capture is requested.
    pad.axes[1] = -0.5;
    for (let i = 0; i < 5; i++) wizard.update(pad, HOLD);
    expect(wizard.captureAxisNow(pad)).toBe(false);
    expect(wizard.stage).toBe('axis-capture');
    expect(wizard.error).toMatch(/0.80/);
    expect(wizard.axes.throttle).toBeUndefined();
    expect(wizard.readyToSave).toBe(false);
    expect(wizard.buildProfile()).toBeNull();
    // Continue to full travel; now it captures.
    pad.axes[1] = 1;
    wizard.update(pad, HOLD);
    expect(wizard.captureAxisNow(pad)).toBe(true);
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.capture).toMatchObject({ axis: 1 });
  });

  it('waits for Capture centre, requires the stick near centre, and averages for 1.2 s', () => {
    const pad = makePad();
    pad.axes[1] = -1;
    const wizard = new CalibrationWizard(pad.id);
    wizard.update(pad, HOLD);
    pad.axes[1] = 1;
    wizard.update(pad, HOLD);
    expect(wizard.captureAxisNow(pad)).toBe(true);
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.snapshot().centerNear).toBe(false);
    // Nothing starts until the centre button is clicked; the stick still at +1 is rejected.
    for (let i = 0; i < 75; i++) wizard.update(pad, HOLD); // 1.5 s
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.snapshot().centerElapsed).toBe(0);
    expect(wizard.captureCenterNow(pad)).toBe(false);
    expect(wizard.error).toMatch(/Centre and release/);
    // Centre the stick; progress only starts after explicit click and does not finish early.
    pad.axes[1] = 0.02;
    wizard.update(pad, HOLD);
    expect(wizard.snapshot().centerNear).toBe(true);
    expect(wizard.captureCenterNow(pad)).toBe(true);
    expect(wizard.snapshot().centerStarted).toBe(true);
    for (let i = 0; i < 40; i++) wizard.update(pad, HOLD); // 0.8 s
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.snapshot().centerElapsed).toBeCloseTo(0.8, 2);
    // Moving off centre during averaging cancels the average and asks for a retry.
    pad.axes[1] = 1;
    wizard.update(pad, HOLD);
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.snapshot().centerStarted).toBe(false);
    expect(wizard.snapshot().centerElapsed).toBe(0);
    expect(wizard.error).toMatch(/Keep the stick centred/);
    // Recentre, click Capture centre, and complete the 1.2 s average.
    pad.axes[1] = 0.02;
    wizard.update(pad, HOLD);
    expect(wizard.captureCenterNow(pad)).toBe(true);
    for (let i = 0; i < 70; i++) wizard.update(pad, HOLD); // 1.4 s > 1.2 s
    expect(wizard.stage).toBe('axis-capture');
    expect(wizard.axes.throttle?.rawCentre).toBeCloseTo(0.02, 2);
  });

  it('rejects an off-centre one-sided sweep and lets the pilot restart the axis', () => {
    const pad = makePad();
    pad.axes[0] = 0;
    pad.axes[1] = 0;
    const wizard = new CalibrationWizard(pad.id);
    wizard.update(pad, HOLD);
    // Move throttle only from centre to +1 (half range, still >= 0.8 travel).
    pad.axes[1] = 1;
    wizard.update(pad, HOLD);
    expect(wizard.captureAxisNow(pad)).toBe(true);
    expect(wizard.capture).toMatchObject({ rawMin: 0, rawMax: 1 });
    // Released centre equals the captured min; Capture centre is refused, not hung.
    pad.axes[1] = 0;
    wizard.update(pad, HOLD);
    expect(wizard.snapshot().centerNear).toBe(false);
    expect(wizard.captureCenterNow(pad)).toBe(false);
    expect(wizard.stage).toBe('axis-center');
    expect(wizard.error).toMatch(/Centre and release/);
    // Restart Axis returns to a fresh sweep for the same stick.
    expect(wizard.restartAxisCapture(pad)).toBe(true);
    expect(wizard.stage).toBe('axis-capture');
    expect(wizard.error).toBeNull();
    expect(wizard.axes.throttle).toBeUndefined();
    expect(wizard.restartAxisCapture(pad)).toBe(false);
  });

  it('rejects reusing an axis for a second stick control', () => {
    const pad = makePad();
    pad.axes[0] = 0;
    pad.axes[1] = -1;
    const wizard = new CalibrationWizard(pad.id);
    wizard.update(pad, HOLD);
    sweepAxis(wizard, pad, 1, -1, 1, 0);
    expect(wizard.axes.throttle?.axis).toBe(1);
    expect(wizard.stage).toBe('axis-capture');
    // Try to use axis 1 again for yaw.
    pad.axes[1] = -1;
    wizard.update(pad, HOLD);
    pad.axes[1] = 1;
    wizard.update(pad, HOLD);
    expect(wizard.captureAxisNow(pad)).toBe(false);
    expect(wizard.axes.yaw).toBeUndefined();
    expect(wizard.stage).toBe('axis-capture');
    expect(wizard.error).toMatch(/already assigned to throttle/);
    // A different axis works.
    sweepAxis(wizard, pad, 0, -1, 1, 0);
    expect(wizard.axes.yaw?.axis).toBe(0);
  });

  it('supports ARM button and mode cycle button, rejecting duplicate buttons', () => {
    const pad = makePad();
    const wizard = calibrateFourAxes(pad);
    // Reset to test button ARM flow separately: recalibrate using buttons? Instead verify mode button rejection
    // is impossible for axis ARM; arm button flow follows.
    wizard.chooseMode('none');
    expect(wizard.stage).toBe('complete');
    expect(wizard.mode).toEqual({ kind: 'none' });

    const pad2 = makePad('button-pad');
    pad2.axes[0] = 0;
    pad2.axes[1] = -1;
    pad2.axes[4] = -1;
    const w2 = new CalibrationWizard(pad2.id, 'Button Pad');
    w2.update(pad2, HOLD);
    sweepAxis(w2, pad2, 1, -1, 1, 0);
    sweepAxis(w2, pad2, 0, -1, 1, 0);
    sweepAxis(w2, pad2, 2, -1, 1, 0);
    sweepAxis(w2, pad2, 3, -1, 1, 0);
    expect(w2.stage).toBe('arm-off-stable');
    for (let i = 0; i < 12; i++) w2.update(pad2, HOLD);
    expect(w2.stage).toBe('arm-await-on');
    pad2.buttons[5] = { pressed: true, value: 1 };
    w2.update(pad2, HOLD);
    expect(w2.arm).toEqual({ kind: 'button', button: 5 });
    expect(w2.stage).toBe('mode-choose');
    pad2.buttons[5] = { pressed: false, value: 0 };
    w2.chooseMode('button', pad2);
    expect(w2.stage).toBe('mode-button');
    // Same button as ARM is rejected.
    pad2.buttons[5] = { pressed: true, value: 1 };
    w2.update(pad2, HOLD);
    expect(w2.stage).toBe('mode-button');
    expect(w2.error).toMatch(/ARM/);
    pad2.buttons[5] = { pressed: false, value: 0 };
    w2.update(pad2, HOLD);
    // Different button works.
    pad2.buttons[6] = { pressed: true, value: 1 };
    w2.update(pad2, HOLD);
    expect(w2.stage).toBe('complete');
    expect(w2.mode).toEqual({ kind: 'button', button: 6 });
    const profile = w2.buildProfile();
    expect(profile).not.toBeNull();
    expect(RadioProfileSchema.safeParse(profile).success).toBe(true);
    expect(profile!.arm).toEqual({ kind: 'button', button: 5 });

    // A mode-cycle button held while choosing the option is captured after 0.25 s.
    const heldPad = makePad('held-pad');
    const w3 = calibrateFourAxes(heldPad);
    heldPad.buttons[4] = { pressed: true, value: 1 };
    w3.chooseMode('button', heldPad);
    expect(w3.stage).toBe('mode-button');
    expect(w3.snapshot().pressedButtons).toEqual([4]);
    for (let i = 0; i < 12; i++) w3.update(heldPad, HOLD);
    expect(w3.stage).toBe('mode-button');
    w3.update(heldPad, HOLD); // 0.26 s total
    expect(w3.stage).toBe('complete');
    expect(w3.mode).toEqual({ kind: 'button', button: 4 });

    // A momentary-button choice can be changed to a 3-position switch without restarting calibration.
    const switchPad = makePad('switch-pad');
    const w4 = calibrateFourAxes(switchPad);
    w4.chooseMode('button', switchPad);
    expect(w4.stage).toBe('mode-button');
    expect(w4.changeModeChoice()).toBe(true);
    expect(w4.stage).toBe('mode-choose');
    expect(w4.mode).toEqual({ kind: 'none' });
    w4.chooseMode('axis', switchPad);
    expect(w4.stage).toBe('mode-axis-acro');
    switchPad.axes[5] = -1;
    w4.captureModePosition(switchPad);
    switchPad.axes[5] = 0;
    w4.captureModePosition(switchPad);
    switchPad.axes[5] = 1;
    w4.captureModePosition(switchPad);
    expect(w4.stage).toBe('complete');
    expect(w4.mode).toEqual({ kind: 'axis', axis: 5, acroValue: -1, horizonValue: 0, angleValue: 1 });
  });

  it('rejects mode axis positions closer than 0.5 or sharing a stick/ARM axis', () => {
    const pad = makePad();
    const wizard = calibrateFourAxes(pad);
    wizard.chooseMode('axis', pad);
    pad.axes[5] = -1;
    wizard.captureModePosition(pad);
    pad.axes[5] = -0.7; // only 0.3 from Acro
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('mode-axis-horizon');
    expect(wizard.error).toMatch(/at least 0.5/);
    pad.axes[5] = 0;
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('mode-axis-angle');
    pad.axes[5] = 0.4; // <0.5 from Horizon
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('mode-axis-angle');
    expect(wizard.error).toMatch(/at least 0.5/);
    pad.axes[5] = 1;
    wizard.captureModePosition(pad);
    expect(wizard.stage).toBe('complete');

    // Sharing a stick axis is rejected when selecting the mode axis.
    const pad2 = makePad('pad2');
    const w2 = calibrateFourAxes(pad2);
    w2.chooseMode('axis', pad2);
    pad2.axes[0] = -1; // stick yaw axis
    w2.captureModePosition(pad2);
    pad2.axes[0] = 1;
    w2.captureModePosition(pad2);
    expect(w2.stage).toBe('mode-axis-horizon');
    expect(w2.error).toMatch(/stick axis/);
  });
});

describe('radio connection tracker', () => {
  const profiles = [profileFixture()];

  it('reports needs-calibration for unknown pads and connected when a matching profile exists', () => {
    const tracker = new RadioTracker();
    let u = tracker.update([null], profiles, 0.1);
    expect(u.status).toBe('no-device');
    expect(u.connected).toBe(false);
    const pad = makePad('unknown-pad');
    u = tracker.update([pad], profiles, 0.016);
    expect(u.status).toBe('needs-calibration');
    expect(u.profile).toBeNull();
    expect(u.pad).toBe(pad);
    expect(u.needsCalibration).toBe(true);
    expect(u.changed).toBe(true);
    // Unknown pad still does not map (profile null).
    expect(u.profile).toBeNull();

    const good = makePad('radio-pro');
    u = tracker.update([good], profiles, 0.016);
    expect(u.status).toBe('connected');
    expect(u.profile?.deviceId).toBe('radio-pro');
    expect(u.connected).toBe(true);
    // Repeated frame does not re-emit connected.
    u = tracker.update([good], profiles, 0.016);
    expect(u.connected).toBe(false);
    expect(u.status).toBe('connected');
  });

  it('applies only the selected active device', () => {
    const tracker = new RadioTracker();
    const a = makePad('radio-pro');
    const b = makePad('other-pad');
    b.index = 1;
    let u = tracker.update([b, a], profiles, 0.016, 'radio-pro');
    expect(u.deviceId).toBe('radio-pro');
    expect(u.pad?.id).toBe('radio-pro');
    expect(u.slot).toBe(1);
    expect(u.status).toBe('connected');
    expect(u.connectedDevices.map((d) => d.id)).toEqual(['other-pad', 'radio-pro']);

    const tracker2 = new RadioTracker();
    u = tracker2.update([b, a], profiles, 0.016, 'missing-pad');
    expect(u.pad).toBeNull();
    expect(u.status).toBe('no-device');
    expect(u.connectedDevices).toHaveLength(2);
  });

  it('waits 0.25 s of absence before disconnect, retains profile, and re-applies on reconnect', () => {
    const tracker = new RadioTracker();
    const pad = makePad('radio-pro');
    let u = tracker.update([pad], profiles, 0.016);
    expect(u.status).toBe('connected');
    u = tracker.update([null], profiles, 0.2);
    expect(u.status).toBe('connected'); // inside grace window
    expect(u.pad).toBeNull();
    expect(u.disconnected).toBe(false);
    expect(u.profile?.deviceId).toBe('radio-pro');
    u = tracker.update([null], profiles, 0.06);
    expect(u.status).toBe('disconnected');
    expect(u.disconnected).toBe(true);
    expect(u.deviceId).toBe('radio-pro');
    expect(u.profile?.deviceId).toBe('radio-pro');
    u = tracker.update([null], profiles, 0.5);
    expect(u.disconnected).toBe(false); // only once
    expect(u.status).toBe('disconnected');

    u = tracker.update([pad], profiles, 0.016);
    expect(u.status).toBe('connected');
    expect(u.connected).toBe(true);
    expect(u.profile?.deviceId).toBe('radio-pro');
    expect(u.pad).toBe(pad);
  });

  it('updates immediately when a saved profile is supplied', () => {
    const tracker = new RadioTracker();
    const pad = makePad('custom-pad');
    let u = tracker.update([pad], [], 0.016);
    expect(u.status).toBe('needs-calibration');
    const saved = profileFixture({ id: 'custom-pad', deviceId: 'custom-pad', name: 'Custom' });
    tracker.setProfile(saved);
    expect(tracker.status).toBe('connected');
    u = tracker.update([pad], [saved], 0.016);
    expect(u.status).toBe('connected');
    expect(u.profile?.id).toBe('custom-pad');
    expect(u.connected).toBe(true);
  });
});

describe('keyboard fallback', () => {
  it('is disabled outside flight and ignores keys; prevents default only while active', () => {
    const kb = new KeyboardController();
    expect(kb.handleKeyDown('KeyW')).toBe(false);
    const out = kb.update(0.5);
    expect(out.input.throttle).toBe(0);
    kb.setEnabled(true);
    expect(kb.handleKeyDown('KeyW')).toBe(true);
    expect(kb.handleKeyDown('KeyQ')).toBe(false);
    kb.setEnabled(false);
    expect(kb.update(1).input.throttle).toBe(0);
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false);
  });

  it('adjusts held throttle setpoint at 1.0 full-scale/s', () => {
    const kb = new KeyboardController();
    kb.setEnabled(true);
    kb.handleKeyDown('KeyW');
    for (let i = 0; i < 5; i++) expect(kb.update(0.1).input.throttle).toBeCloseTo((i + 1) * 0.1, 5);
    expect(kb.update(0.2).input.throttle).toBeCloseTo(0.7, 5);
    kb.handleKeyUp('KeyW');
    expect(kb.update(0.5).input.throttle).toBeCloseTo(0.7, 5); // held setpoint
    kb.handleKeyDown('KeyS');
    for (let i = 0; i < 10; i++) kb.update(0.1);
    expect(kb.update(0.1).input.throttle).toBe(0);
  });

  it('maps A/D yaw and arrows roll/pitch with 0.15 s ramp and 0.10 s return', () => {
    const kb = new KeyboardController();
    kb.setEnabled(true);
    kb.handleKeyDown('KeyD');
    expect(kb.update(0.01).input.yaw).toBe(1);
    kb.handleKeyUp('KeyD');
    kb.handleKeyDown('KeyA');
    expect(kb.update(0.01).input.yaw).toBe(-1);
    kb.handleKeyUp('KeyA');
    expect(kb.update(0.01).input.yaw).toBe(0);

    kb.handleKeyDown('ArrowRight');
    kb.update(0.075);
    const mid = kb.update(0.0).input.roll;
    expect(mid).toBeCloseTo(0.5, 2);
    kb.update(0.075);
    expect(kb.update(0).input.roll).toBeCloseTo(1, 5);
    kb.handleKeyUp('ArrowRight');
    kb.update(0.05);
    expect(kb.update(0).input.roll).toBeCloseTo(0.5, 2);
    kb.update(0.05);
    expect(kb.update(0).input.roll).toBeCloseTo(0, 5);

    kb.handleKeyDown('ArrowUp');
    kb.update(0.15);
    expect(kb.update(0).input.pitch).toBeCloseTo(1, 5);
    kb.handleKeyUp('ArrowUp');
    kb.update(0.1);
    expect(kb.update(0).input.pitch).toBeCloseTo(0, 5);
    kb.handleKeyDown('ArrowDown');
    kb.update(0.15);
    expect(kb.update(0).input.pitch).toBeCloseTo(-1, 5);
  });

  it('emits Space/M/R/C/Esc/H edges once per press and ignores repeats', () => {
    const kb = new KeyboardController();
    kb.setEnabled(true);
    kb.handleKeyDown('Space');
    expect(kb.handleKeyDown('Space', true)).toBe(true);
    let out = kb.update(0.016);
    expect(out.armEdge).toBe(true);
    out = kb.update(0.016);
    expect(out.armEdge).toBe(false);
    kb.handleKeyUp('Space');
    kb.handleKeyDown('Space');
    expect(kb.update(0).armEdge).toBe(true);

    for (const [code, field] of [
      ['KeyM', 'modeCycleEdge'],
      ['KeyR', 'resetEdge'],
      ['KeyC', 'cameraEdge'],
      ['Escape', 'pauseEdge'],
      ['KeyH', 'settingsEdge']
    ] as const) {
      kb.handleKeyDown(code);
      out = kb.update(0);
      expect(out[field]).toBe(true);
      out = kb.update(0);
      expect(out[field]).toBe(false);
      kb.handleKeyUp(code);
    }
    kb.handleKeyDown('Space');
    kb.reset();
    out = kb.update(0.5);
    expect(out.armEdge).toBe(false);
    expect(out.input.throttle).toBe(0);
  });
});
