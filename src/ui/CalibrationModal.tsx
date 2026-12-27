import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import {
  CALIBRATION_ORDER,
  CENTER_AVERAGE_SECONDS,
  CalibrationWizard,
  isRadioMasterT8LDevice,
  type GamepadLike,
  type WizardSnapshot
} from '../input/RadioProfile';
import { RadioProfileSchema } from '../data/schemas';
import { useAppStore } from './store';

const AXIS_PROMPTS: Record<string, string> = {
  throttle: 'Move THROTTLE from LOW to HIGH, then pause at the top.',
  yaw: 'Move YAW from LEFT to RIGHT, then pause at the right.',
  pitch: 'Move PITCH from FORWARD to BACK, then pause at the back.',
  roll: 'Move ROLL from LEFT to RIGHT, then pause at the right.'
};

const T8L_NOTE =
  'RadioMaster T8L detected: USB joystick mode sends only channels 1–8 to the PC. SD (CH9) and SA (CH10) are not reported by the browser until you remap them into channels 1–8 in the RadioMaster Web UI (VCP mode). For flight mode, use Three-position switch with SB, SC or a remapped switch axis.';

function findPad(deviceId: string): GamepadLike | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  const pads = navigator.getGamepads();
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected !== false && p.id === deviceId) return p as unknown as GamepadLike;
  }
  return null;
}

export function CalibrationModal() {
  const calibrationDeviceId = useAppStore((s) => s.calibrationDeviceId);
  const closeCalibration = useAppStore((s) => s.closeCalibration);
  const saveProfile = useAppStore((s) => s.saveProfile);
  const [deviceId, setDeviceId] = useState<string | null>(calibrationDeviceId);
  const [snap, setSnap] = useState<WizardSnapshot | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const wizardRef = useRef<CalibrationWizard | null>(null);
  const missingRef = useRef(0);
  const hadPadRef = useRef(false);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      let id = deviceId;
      if (!id) {
        if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
          const pads = navigator.getGamepads();
          for (let i = 0; i < pads.length; i++) {
            const p = pads[i];
            if (p && p.connected !== false) {
              id = p.id;
              setDeviceId(id);
              break;
            }
          }
        }
      }
      if (!id) {
        setWaiting(true);
        return;
      }
      const pad = findPad(id);
      if (!pad) {
        if (hadPadRef.current) {
          missingRef.current += dt;
          if (missingRef.current >= 0.25) {
            // Disconnection cancels calibration; the previously stored profile is left untouched.
            closeCalibration();
            return;
          }
        }
        setWaiting(true);
        return;
      }
      setWaiting(false);
      missingRef.current = 0;
      hadPadRef.current = true;
      if (!wizardRef.current) {
        wizardRef.current = new CalibrationWizard(pad.id, pad.id);
      }
      try {
        wizardRef.current.update(pad, dt);
        setSnap(wizardRef.current.snapshot());
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Calibration read failed');
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [deviceId, closeCalibration]);

  const handleSave = () => {
    const wizard = wizardRef.current;
    if (!wizard) return;
    const profile = wizard.buildProfile(new Date().toISOString());
    if (!profile) {
      setSaveError(wizard.error ?? 'Complete all four axes and the ARM binding first.');
      return;
    }
    const parsed = RadioProfileSchema.safeParse(profile);
    if (!parsed.success) {
      setSaveError(parsed.error.issues[0]?.message ?? 'Calibration is not valid.');
      return;
    }
    const result = saveProfile(parsed.data);
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }
    setSaveError(null);
    setSavedNotice(true);
    closeCalibration();
  };

  const captureAxis = () => {
    const wizard = wizardRef.current;
    if (!wizard || !deviceId) return;
    const pad = findPad(deviceId);
    if (!pad) return;
    wizard.captureAxisNow(pad);
    setSnap(wizard.snapshot());
  };

  const captureCentre = () => {
    const wizard = wizardRef.current;
    if (!wizard || !deviceId) return;
    const pad = findPad(deviceId);
    if (!pad) return;
    wizard.captureCenterNow(pad);
    setSnap(wizard.snapshot());
  };

  const restartAxis = () => {
    const wizard = wizardRef.current;
    if (!wizard || !deviceId) return;
    const pad = findPad(deviceId);
    if (!pad) return;
    wizard.restartAxisCapture(pad);
    setSnap(wizard.snapshot());
  };

  const captureMode = () => {
    const wizard = wizardRef.current;
    if (!wizard || !deviceId) return;
    const pad = findPad(deviceId);
    if (!pad) return;
    wizard.captureModePosition(pad);
    setSnap(wizard.snapshot());
  };

  const chooseMode = (choice: 'none' | 'button' | 'axis') => {
    const wizard = wizardRef.current;
    if (!wizard || !deviceId) return;
    const pad = findPad(deviceId);
    if (!pad) return;
    wizard.chooseMode(choice, pad);
    setSnap(wizard.snapshot());
  };

  const returnToModeChoice = () => {
    const wizard = wizardRef.current;
    if (!wizard) return;
    wizard.changeModeChoice();
    setSnap(wizard.snapshot());
  };

  const liveAxes = snap?.liveAxes ?? [];
  const barCount = Math.max(4, liveAxes.length);
  const stage = snap?.stage;
  const axisName = snap?.axisName ?? 'throttle';

  return (
    <Modal
      title="Calibrate Radio"
      subtitle={deviceId ?? 'Waiting for controller'}
      onClose={closeCalibration}
      className="modal-wide calibration-modal"
      priority={30}
    >
      <div className="calibration-hints">
        <p>
          Radio must be in <strong>USB Joystick / HID mode</strong> (not vendor HID/CRSF). Keep this page
          focused. Chromium and Firefox may only expose a pad after its first stick movement or button
          press. Firefox requires HTTPS.
        </p>
        {isRadioMasterT8LDevice(deviceId) ? (
          <p className="calibration-hardware-note" data-testid="cal-t8l-note">
            <strong>{T8L_NOTE}</strong>
          </p>
        ) : null}
      </div>

      {waiting ? (
        <p className="calibration-waiting" role="status">
          Waiting for controller… move a stick or press a button to wake it. The old profile is kept if
          calibration is cancelled or the radio disconnects.
        </p>
      ) : null}

      <div className="calibration-layout">
        <div className="calibration-bars" aria-label="Live raw axis values">
          <div className="cal-live-counts" data-testid="cal-live-counts">
            {barCount} axes · {snap?.buttonCount ?? 0} buttons exposed
          </div>
          {Array.from({ length: barCount }, (_, i) => {
            const raw = liveAxes[i] ?? 0;
            const clamped = Math.max(-1, Math.min(1, raw));
            const pct = ((clamped + 1) / 2) * 100;
            const used = snap?.usedAxes.find((u) => u.axis === i);
            return (
              <div className={`cal-axis-row${used ? ' used' : ''}`} key={i}>
                <span className="cal-axis-label">A{i}</span>
                <div className="cal-axis-track">
                  <span className="cal-axis-zero" />
                  <span className="cal-axis-fill" style={{ left: `${Math.min(50, pct)}%`, width: `${Math.abs(pct - 50)}%` }} />
                </div>
                <span className="cal-axis-value">{raw.toFixed(2)}</span>
                <span className="cal-axis-used">{used ? used.name : ''}</span>
              </div>
            );
          })}
        </div>

        <div className="calibration-panel" aria-live="polite">
          {!snap ? (
            <p className="calibration-waiting" role="status">
              Reading controller… keep it still for a moment while the starting position is sampled.
            </p>
          ) : (
            <div className="calibration-step">
              Step {Math.min(4, (snap?.axisIndex ?? 0) + 1)} of 4 ·{' '}
              {stage?.startsWith('mode')
                ? 'Flight mode'
                : stage?.startsWith('arm')
                  ? 'ARM binding'
                  : stage === 'complete'
                    ? 'Done'
                    : `Axis: ${axisName.toUpperCase()}`}
            </div>
          )}

          {stage === 'axis-capture' ? (
            <>
              <h3>{AXIS_PROMPTS[axisName]}</h3>
              <p>Move the full range smoothly, then hold still at the end so the axis settles.</p>
              <div className="cal-progress">
                <div className="cal-progress-fill" style={{ width: `${Math.min(100, ((snap?.maxTravel ?? 0) / 0.8) * 100)}%` }} />
              </div>
              <p className="cal-small">
                Raw travel {Math.min(2, snap?.maxTravel ?? 0).toFixed(2)} / 0.80 required. Move the full
                range, then capture. Reusing an axis from an earlier step is rejected.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={captureAxis}
                disabled={(snap?.maxTravel ?? 0) < 0.8 - 1e-6 || waiting}
              >
                Capture axis
              </button>
            </>
          ) : null}

          {stage === 'axis-center' ? (
            <>
              <h3>Centre and release all sticks.</h3>
              {snap?.centerStarted ? (
                <>
                  <p>Hold still for {CENTER_AVERAGE_SECONDS.toFixed(1)} s while the centre is averaged.</p>
                  <div className="cal-progress">
                    <div
                      className="cal-progress-fill"
                      style={{
                        width: `${Math.min(100, ((snap?.centerElapsed ?? 0) / CENTER_AVERAGE_SECONDS) * 100)}%`
                      }}
                    />
                  </div>
                  <p className="cal-small">
                    {(snap?.centerElapsed ?? 0).toFixed(2)} / {CENTER_AVERAGE_SECONDS.toFixed(2)} s
                  </p>
                </>
              ) : (
                <>
                  <p>
                    Release the stick so this axis returns to the middle of its travel, then click
                    Capture centre. Take your time — averaging does not start on its own.
                  </p>
                  <p className="cal-small">
                    {snap?.centerNear
                      ? 'Stick is near centre — ready to capture.'
                      : 'Move this stick nearer centre to enable Capture centre.'}
                  </p>
                </>
              )}
              <div className="button-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={captureCentre}
                  disabled={waiting || !snap?.centerNear || Boolean(snap?.centerStarted)}
                >
                  Capture centre
                </button>
                <button type="button" className="btn" onClick={restartAxis} disabled={waiting}>
                  Restart axis
                </button>
              </div>
            </>
          ) : null}

          {stage === 'arm-off-stable' ? (
            <>
              <h3>Put ARM in the OFF position and hold still.</h3>
              <p>Release ARM button/switch so the wizard can capture the off state.</p>
              <div className="cal-progress">
                <div className="cal-progress-fill" style={{ width: `${Math.min(100, ((snap?.armStableElapsed ?? 0) / 0.2) * 100)}%` }} />
              </div>
              <p className="cal-small">{(snap?.armStableElapsed ?? 0).toFixed(2)} / 0.20 s</p>
            </>
          ) : null}

          {stage === 'arm-await-on' ? (
            <>
              <h3>Flip ARM ON now.</h3>
              <p>Press the ARM button or flip the two-position ARM switch. It must differ from the four stick axes.</p>
            </>
          ) : null}

          {stage === 'mode-choose' ? (
            <>
              <h3>Flight-mode control (optional)</h3>
              <p>
                A three-position switch selects a mode on entry and when moved. A momentary button
                cycles the default mode. Skipping leaves mode changes on the M key.
              </p>
              <div className="cal-mode-choices">
                <button type="button" className="btn" onClick={() => chooseMode('none')}>
                  Skip — use M key
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => chooseMode('button')}
                  disabled={(snap?.buttonCount ?? 0) === 0}
                  title={
                    (snap?.buttonCount ?? 0) === 0
                      ? 'The browser reports no gamepad buttons for this controller'
                      : undefined
                  }
                >
                  Momentary cycle button
                </button>
                <button type="button" className="btn" onClick={() => chooseMode('axis')}>
                  Three-position switch
                </button>
              </div>
            </>
          ) : null}

          {stage === 'mode-button' ? (
            <>
              <h3>Press the mode-cycle button once.</h3>
              <p>
                Use a momentary button different from the ARM control. It cycles Acro → Horizon →
                Angle. Holding a button for 0.25 s also captures it.
              </p>
              <p className="cal-small" data-testid="cal-pressed-buttons">
                {snap?.pressedButtons.length
                  ? `${snap?.buttonCount ?? 0} buttons exposed; pressed: ${snap.pressedButtons.map((b) => `B${b}`).join(', ')}`
                  : `${snap?.buttonCount ?? 0} buttons exposed; pressed: none`}
              </p>
              <div className="button-row">
                <button type="button" className="btn btn-primary" onClick={() => chooseMode('axis')}>
                  Use 3-position switch
                </button>
                <button type="button" className="btn" onClick={returnToModeChoice}>
                  Back to flight-mode choices
                </button>
              </div>
            </>
          ) : null}

          {stage === 'mode-axis-acro' || stage === 'mode-axis-horizon' || stage === 'mode-axis-angle' ? (
            <>
              <h3>
                {stage === 'mode-axis-acro'
                  ? 'Move the mode switch to ACRO.'
                  : stage === 'mode-axis-horizon'
                    ? 'Move the mode switch to HORIZON.'
                    : 'Move the mode switch to ANGLE.'}
              </h3>
              <p>Each of the three positions must be at least 0.5 raw units apart.</p>
              <div className="button-row">
                <button type="button" className="btn btn-primary" onClick={captureMode}>
                  Capture {stage === 'mode-axis-acro' ? 'Acro' : stage === 'mode-axis-horizon' ? 'Horizon' : 'Angle'} position
                </button>
                <button type="button" className="btn" onClick={returnToModeChoice}>
                  Back to flight-mode choices
                </button>
              </div>
            </>
          ) : null}

          {stage === 'complete' ? (
            <>
              <h3>Calibration captured.</h3>
              <p>
                Saving replaces the stored profile for this controller. You must return throttle to low
                and release ARM before arming the next flight. Old profiles stay intact if you cancel.
              </p>
            </>
          ) : null}

          {snap?.error ? (
            <p className="form-error" role="alert">
              {snap.error}
            </p>
          ) : null}
          {saveError ? (
            <p className="form-error" role="alert">
              {saveError}
            </p>
          ) : null}
          {savedNotice ? <p role="status">Profile saved.</p> : null}

          {snap?.usedAxes.length ? (
            <div className="cal-summary">
              {CALIBRATION_ORDER.map((name) => {
                const cal = snap.axes[name];
                return (
                  <span key={name} className={`cal-chip${cal ? ' done' : ''}`}>
                    {name}: {cal ? `A${cal.axis}${cal.inverted ? ' inv' : ''}` : '—'}
                  </span>
                );
              })}
              <span className={`cal-chip${snap.arm ? ' done' : ''}`}>
                ARM: {snap.arm ? (snap.arm.kind === 'button' ? `B${snap.arm.button}` : `A${snap.arm.axis}`) : '—'}
              </span>
              <span className={`cal-chip${snap.mode.kind !== 'none' ? ' done' : ''}`}>
                Mode: {snap.mode.kind === 'none' ? 'M key' : snap.mode.kind === 'button' ? `B${snap.mode.button}` : `A${snap.mode.axis}`}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <footer className="modal-actions">
        <button type="button" className="btn" onClick={closeCalibration}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSave}
          disabled={!snap?.readyToSave || waiting}
        >
          Save Profile
        </button>
      </footer>
    </Modal>
  );
}
