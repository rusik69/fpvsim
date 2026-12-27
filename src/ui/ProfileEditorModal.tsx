import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { useAppStore } from './store';
import {
  CALIBRATION_ORDER,
  bindingSummary,
  readButtonStates,
  setAxisInverted,
  validateProfileDistinctControls,
  type CalibrationAxisName,
  type GamepadLike
} from '../input/RadioProfile';
import {
  RadioProfileSchema,
  type ArmBinding,
  type ModeBinding,
  type RadioProfile
} from '../data/schemas';

const AXIS_LABELS: Record<CalibrationAxisName, string> = {
  throttle: 'Throttle',
  yaw: 'Yaw',
  pitch: 'Pitch',
  roll: 'Roll'
};

type CaptureTarget = 'arm' | 'mode';

function findPad(deviceId: string): GamepadLike | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected !== false && p.id === deviceId) return p as unknown as GamepadLike;
  }
  return null;
}

function cloneProfile(profile: RadioProfile): RadioProfile {
  return {
    ...profile,
    axes: {
      throttle: { ...profile.axes.throttle },
      yaw: { ...profile.axes.yaw },
      pitch: { ...profile.axes.pitch },
      roll: { ...profile.axes.roll }
    },
    arm:
      profile.arm.kind === 'button'
        ? { kind: 'button', button: profile.arm.button }
        : {
            kind: 'axis',
            axis: profile.arm.axis,
            offValue: profile.arm.offValue,
            onValue: profile.arm.onValue
          },
    mode:
      profile.mode.kind === 'none'
        ? { kind: 'none' }
        : profile.mode.kind === 'button'
          ? { kind: 'button', button: profile.mode.button }
          : {
              kind: 'axis',
              axis: profile.mode.axis,
              acroValue: profile.mode.acroValue,
              horizonValue: profile.mode.horizonValue,
              angleValue: profile.mode.angleValue
            }
  };
}

function nextUpdatedAt(previous: string): string {
  const previousMs = Date.parse(previous);
  const now = Date.now();
  const next = Number.isFinite(previousMs) && now <= previousMs ? previousMs + 1 : now;
  return new Date(next).toISOString();
}

function describeArm(arm: ArmBinding): string {
  if (arm.kind === 'button') return `Button ${arm.button}`;
  return `Switch axis A${arm.axis} (off ${arm.offValue.toFixed(2)} → on ${arm.onValue.toFixed(2)})`;
}

function describeMode(mode: ModeBinding): string {
  if (mode.kind === 'none') return 'M key cycles mode (no button)';
  if (mode.kind === 'button') return `Button ${mode.button} cycles Acro → Horizon → Angle`;
  return `3-position switch A${mode.axis}`;
}

export function ProfileEditorModal() {
  const deviceId = useAppStore((s) => s.profileEditorDeviceId);
  const profiles = useAppStore((s) => s.profiles);
  const closeProfileEditor = useAppStore((s) => s.closeProfileEditor);
  const saveProfile = useAppStore((s) => s.saveProfile);

  const [draft, setDraft] = useState<RadioProfile | null>(() => {
    if (!deviceId) return null;
    const profile = profiles.find((p) => p.deviceId === deviceId);
    return profile ? cloneProfile(profile) : null;
  });
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const draftRef = useRef<RadioProfile | null>(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!captureTarget || !deviceId) return;
    let raf = 0;
    let prevButtons: boolean[] | null = null;
    let disconnectedNotice = false;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const pad = findPad(deviceId);
      if (!pad) {
        if (!disconnectedNotice) {
          disconnectedNotice = true;
          setCaptureError('Controller disconnected. Reconnect it and press a button.');
        }
        return;
      }
      disconnectedNotice = false;
      const current = readButtonStates(pad);
      if (!prevButtons) {
        prevButtons = current;
        return;
      }
      for (let i = 0; i < current.length; i++) {
        if (!current[i] || prevButtons[i]) continue;
        prevButtons = current;
        const working = draftRef.current;
        if (!working) {
          setCaptureTarget(null);
          return;
        }
        if (
          captureTarget === 'arm' &&
          working.mode.kind === 'button' &&
          working.mode.button === i
        ) {
          setCaptureError(
            `Button ${i} is already assigned to flight mode. Press a different button for ARM.`
          );
          return;
        }
        if (
          captureTarget === 'mode' &&
          working.arm.kind === 'button' &&
          working.arm.button === i
        ) {
          setCaptureError(
            `Button ${i} is already assigned to ARM. Press a different button for flight mode.`
          );
          return;
        }
        const next: RadioProfile =
          captureTarget === 'arm'
            ? { ...working, arm: { kind: 'button', button: i } }
            : { ...working, mode: { kind: 'button', button: i } };
        draftRef.current = next;
        setDraft(next);
        setCaptureError(null);
        setSaveError(null);
        setCaptureTarget(null);
        return;
      }
      prevButtons = current;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [captureTarget, deviceId]);

  if (!draft) {
    return (
      <Modal
        title="Edit Controller Profile"
        subtitle={deviceId ?? 'Controller profile unavailable'}
        onClose={closeProfileEditor}
        className="profile-editor-modal"
        priority={25}
      >
        <p className="form-error" role="alert">
          No saved profile is available for this controller.
        </p>
        <footer className="modal-actions">
          <button type="button" className="btn" onClick={closeProfileEditor}>
            Close
          </button>
        </footer>
      </Modal>
    );
  }

  const validationError = validateProfileDistinctControls(draft);
  const activeCapture = captureTarget;

  const toggleAxisInverted = (axis: CalibrationAxisName, inverted: boolean) => {
    setSaveError(null);
    setDraft((prev) => (prev ? setAxisInverted(prev, axis, inverted) : prev));
  };

  const beginCapture = (target: CaptureTarget) => {
    setCaptureError(null);
    setSaveError(null);
    setCaptureTarget(target);
  };

  const cancelCapture = () => {
    setCaptureTarget(null);
    setCaptureError(null);
  };

  const clearModeBinding = () => {
    cancelCapture();
    setSaveError(null);
    setDraft((prev) => (prev ? { ...prev, mode: { kind: 'none' } } : prev));
  };

  const handleSave = () => {
    if (!draft) return;
    const next: RadioProfile = { ...draft, updatedAt: nextUpdatedAt(draft.updatedAt) };
    const distinctError = validateProfileDistinctControls(next);
    if (distinctError) {
      setSaveError(distinctError);
      return;
    }
    const parsed = RadioProfileSchema.safeParse(next);
    if (!parsed.success) {
      setSaveError(parsed.error.issues[0]?.message ?? 'Profile is not valid.');
      return;
    }
    const result = saveProfile(parsed.data);
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    closeProfileEditor();
  };

  return (
    <Modal
      title="Edit Controller Profile"
      subtitle={`${draft.name} · ${draft.deviceId}`}
      onClose={closeProfileEditor}
      className="profile-editor-modal"
      priority={25}
    >
      <div className="profile-editor-section">
        <h3>Axis direction</h3>
        <p className="field-hint">
          Tick Reverse to invert a stick axis without recalibrating. Throttle reverse swaps low and
          high; yaw, pitch and roll reverse that stick direction. Changes apply on the next arm or
          resume.
        </p>
        <div className="profile-axis-list">
          {CALIBRATION_ORDER.map((name) => {
            const cal = draft.axes[name];
            const inputId = `reverse-axis-${name}`;
            return (
              <label className="profile-axis-row" htmlFor={inputId} key={name}>
                <input
                  id={inputId}
                  data-testid={inputId}
                  type="checkbox"
                  aria-label={`Reverse ${AXIS_LABELS[name]}`}
                  checked={cal.inverted}
                  onChange={(e) => toggleAxisInverted(name, e.target.checked)}
                />
                <span className="profile-axis-name">Reverse {AXIS_LABELS[name]}</span>
                <span className="muted" data-testid={`axis-direction-${name}`}>
                  Axis A{cal.axis} · {cal.inverted ? 'Reversed' : 'Normal'}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      <div className="profile-editor-section">
        <h3>Button assignments</h3>
        <p className="field-hint">
          Choose an assign button, then press that button on the controller. ARM and flight mode
          must use different buttons. Switch axes can be kept as they are; recalibrating can bind a
          different switch or replace it.
        </p>

        <div className="profile-binding-row">
          <div className="profile-binding-info">
            <strong>ARM</strong>
            <span data-testid="profile-arm-binding">{describeArm(draft.arm)}</span>
          </div>
          <div className="profile-binding-actions">
            <button
              type="button"
              className="btn"
              onClick={() => beginCapture('arm')}
              disabled={activeCapture !== null}
            >
              {draft.arm.kind === 'button' ? 'Reassign ARM button' : 'Assign ARM button'}
            </button>
          </div>
        </div>

        <div className="profile-binding-row">
          <div className="profile-binding-info">
            <strong>Flight mode</strong>
            <span data-testid="profile-mode-binding">{describeMode(draft.mode)}</span>
          </div>
          <div className="profile-binding-actions">
            <button
              type="button"
              className="btn"
              onClick={() => beginCapture('mode')}
              disabled={activeCapture !== null}
            >
              {draft.mode.kind === 'button' ? 'Reassign mode button' : 'Assign mode button'}
            </button>
            {draft.mode.kind !== 'none' ? (
              <button
                type="button"
                className="btn"
                onClick={clearModeBinding}
                disabled={activeCapture !== null}
              >
                Use M key
              </button>
            ) : null}
          </div>
        </div>

        {activeCapture ? (
          <div className="profile-capture" data-testid="profile-capture" role="status">
            <p>
              <strong>
                {activeCapture === 'arm'
                  ? 'Press the ARM button now.'
                  : 'Press the flight-mode cycle button now.'}
              </strong>{' '}
              Waiting for a fresh press on {deviceId}.
            </p>
            <button type="button" className="btn" onClick={cancelCapture}>
              Cancel capture
            </button>
          </div>
        ) : null}
        {captureError ? (
          <p className="form-error" role="alert" data-testid="profile-capture-error">
            {captureError}
          </p>
        ) : null}
      </div>

      {validationError || saveError ? (
        <p className="form-error" role="alert" data-testid="profile-editor-error">
          {saveError ?? validationError}
        </p>
      ) : null}

      <div className="profile-current-summary" data-testid="profile-editor-summary">
        {bindingSummary(draft)}
      </div>

      <footer className="modal-actions">
        <button type="button" className="btn" onClick={closeProfileEditor}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSave}
          disabled={validationError !== null || activeCapture !== null}
        >
          Save Profile
        </button>
      </footer>
    </Modal>
  );
}
