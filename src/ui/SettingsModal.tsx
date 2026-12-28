import type { ReactNode } from 'react';
import { Modal } from './Modal';
import { useAppStore, type SettingsTab } from './store';
import { useRadioStatus } from './useRadioStatus';
import { AircraftSelect } from './AircraftSelect';
import {
  DEFAULT_SETTINGS,
  QUALITY_PRESETS,
  type CameraMode,
  type FlightMode,
  type Quality,
  type Settings
} from '../data/schemas';
import {
  bindingSummary,
  isRadioMasterT8LDevice,
  validateProfileDistinctControls
} from '../input/RadioProfile';

const TABS: { id: SettingsTab; label: string }[] = [
  { id: 'controls', label: 'Controls' },
  { id: 'flight', label: 'Flight' },
  { id: 'camera', label: 'Camera' },
  { id: 'video', label: 'Video' },
  { id: 'display', label: 'Display' },
  { id: 'audio', label: 'Audio' }
];

function Field({
  label,
  htmlFor,
  hint,
  children
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={htmlFor} className="field-label">
        {label}
      </label>
      <div className="field-control">{children}</div>
      {hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

function Toggle({
  id,
  label,
  checked,
  onChange
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="checkbox-row" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function SettingsModal() {
  const settings = useAppStore((s) => s.settings);
  const open = useAppStore((s) => s.settingsOpen);
  const tab = useAppStore((s) => s.settingsTab);
  const openSettings = useAppStore((s) => s.openSettings);
  const closeSettings = useAppStore((s) => s.closeSettings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const profiles = useAppStore((s) => s.profiles);
  const openCalibration = useAppStore((s) => s.openCalibration);
  const openProfileEditor = useAppStore((s) => s.openProfileEditor);
  const resetProfile = useAppStore((s) => s.resetProfile);
  const storageWarning = useAppStore((s) => s.storageWarning);

  const selectedDeviceId = settings.controls.activeDeviceId;
  const radio = useRadioStatus(profiles, selectedDeviceId);

  if (!open) return null;

  const patch = (next: Settings) => {
    updateSettings(next);
  };

  const setFlight = (partial: Partial<Settings['flight']>) => {
    patch({ ...settings, flight: { ...settings.flight, ...partial } });
  };
  const setWeather = (partial: Partial<Settings['weather']>) => {
    patch({ ...settings, weather: { ...settings.weather, ...partial } });
  };
  const setCamera = (partial: Partial<Settings['camera']>) => {
    patch({ ...settings, camera: { ...settings.camera, ...partial } });
  };
  const setVideo = (partial: Partial<Settings['video']>) => {
    patch({ ...settings, video: { ...settings.video, ...partial } });
  };
  const setDisplay = (partial: Partial<Settings['display']>) => {
    patch({ ...settings, display: { ...settings.display, ...partial } });
  };
  const setAudio = (partial: Partial<Settings['audio']>) => {
    patch({ ...settings, audio: { ...settings.audio, ...partial } });
  };

  const connectedIds = radio.connectedDevices.map((d) => d.id);
  const activePresent = selectedDeviceId ? connectedIds.includes(selectedDeviceId) : false;
  const calibrationTarget = activePresent
    ? selectedDeviceId
    : radio.connectedDevices[0]?.id ?? null;
  const profileForDisplay =
    radio.profile && (!selectedDeviceId || radio.profile.deviceId === selectedDeviceId || !activePresent)
      ? radio.profile
      : profiles.find((p) => p.deviceId === (calibrationTarget ?? selectedDeviceId)) ?? null;
  const targetProfile = calibrationTarget ? profiles.find((p) => p.deviceId === calibrationTarget) ?? null : null;
  const targetName =
    radio.connectedDevices.find((d) => d.id === calibrationTarget)?.label ?? calibrationTarget ?? '';
  const calibrationButtonLabel = targetProfile ? 'Recalibrate' : 'Setup radio';

  const chooseQuality = (quality: Quality) => {
    const preset = QUALITY_PRESETS[quality];
    setVideo({
      quality,
      shadows: preset.shadows,
      antialias: preset.antialias,
      dprCap: preset.dprCap
    });
  };

  const resetAllSettings = () => {
    const defaults: Settings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings;
    defaults.controls.activeDeviceId = settings.controls.activeDeviceId;
    patch(defaults);
  };

  const currentDeviceForReset = targetProfile?.deviceId ?? profileForDisplay?.deviceId ?? selectedDeviceId;
  const t8lDetected = isRadioMasterT8LDevice(calibrationTarget ?? selectedDeviceId);
  const resetTargetProfile = currentDeviceForReset
    ? profiles.find((p) => p.deviceId === currentDeviceForReset) ?? null
    : null;

  const profileError = profileForDisplay ? validateProfileDistinctControls(profileForDisplay) : null;

  return (
    <Modal
      title="Settings"
      subtitle="Changes apply live. Flight rate curves take effect on your next arm."
      onClose={closeSettings}
      className="settings-modal"
      priority={20}
    >
      <div className="tabs" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`settings-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`settings-panel-${t.id}`}
            className={`tab-btn${tab === t.id ? ' active' : ''}`}
            onClick={() => openSettings(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {storageWarning ? (
        <p className="form-warning" role="status">
          {storageWarning}
        </p>
      ) : null}

      <div
        className="tab-panel"
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
      >
        {tab === 'controls' ? (
          <div className="settings-section">
            <div className="settings-hints">
              <p>
                <strong>USB radio.</strong> Use the Gamepad API only — put your radio in{' '}
                <strong>USB Joystick / HID mode</strong>, not vendor HID/CRSF. Keep this page focused:
                Chromium/Firefox may expose a pad only after its first stick movement or button press.
                Firefox requires a secure HTTPS context.
              </p>
            </div>

            <div className="controller-status-card" data-testid="controller-status-card">
              <div>
                <span className="status-dot" data-status={radio.status} />
                <strong>
                  {radio.status === 'connected'
                    ? 'Connected'
                    : radio.status === 'needs-calibration'
                      ? 'Needs calibration'
                      : radio.status === 'disconnected'
                        ? 'Disconnected'
                        : 'No controller'}
                </strong>
              </div>
              <div className="muted">
                {radio.connectedDevices.length === 0
                  ? 'No gamepads reported by navigator.getGamepads(). Keyboard remains available.'
                  : `${radio.connectedDevices.length} controller${radio.connectedDevices.length === 1 ? '' : 's'} detected.`}
              </div>
              {t8lDetected ? (
                <p className="controller-hardware-note" data-testid="t8l-settings-note">
                  RadioMaster T8L: USB joystick mode exposes channels 1–8 only. SD (CH9) and SA
                  (CH10) need remapping in the RadioMaster Web UI to reach the browser. Use SB/SC or
                  a remapped axis for the three-position flight-mode switch.
                </p>
              ) : null}
              {radio.connectedDevices.length > 0 ? (
                <ul className="device-list">
                  {radio.connectedDevices.map((d) => (
                    <li key={d.id}>
                      <span>{d.label}</span>
                      <span className="muted">
                        {profiles.some((p) => p.deviceId === d.id) ? 'Profile saved' : 'Needs calibration'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <Field
              label="Active controller"
              htmlFor="active-device"
              hint="Only the selected active gamepad is applied. Choose Auto to use the first connected controller."
            >
              <select
                id="active-device"
                value={selectedDeviceId ?? ''}
                onChange={(e) => {
                  const value = e.target.value || null;
                  patch({ ...settings, controls: { activeDeviceId: value } });
                }}
              >
                <option value="">Auto — first connected</option>
                {selectedDeviceId && !activePresent ? (
                  <option value={selectedDeviceId}>{selectedDeviceId} (not connected)</option>
                ) : null}
                {radio.connectedDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </Field>

            <div className="button-row">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!calibrationTarget}
                onClick={() => calibrationTarget && openCalibration(calibrationTarget)}
                title={!calibrationTarget ? 'Connect a USB joystick-mode radio first' : undefined}
              >
                {calibrationButtonLabel}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!targetProfile}
                title={
                  !targetProfile
                    ? 'Save a calibrated profile first'
                    : 'Reverse axes or reassign ARM and flight-mode buttons'
                }
                onClick={() => {
                  if (targetProfile) openProfileEditor(targetProfile.deviceId);
                }}
              >
                Edit Profile
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!resetTargetProfile}
                onClick={() => {
                  if (resetTargetProfile) resetProfile(resetTargetProfile.deviceId);
                }}
              >
                Reset Profile
              </button>
            </div>
            {!calibrationTarget ? (
              <p className="field-hint">
                Connect a radio in USB Joystick mode and move a stick to wake it. Calibration is only
                available outside an active armed run.
              </p>
            ) : (
              <p className="field-hint">Selected controller: {targetName}</p>
            )}

            {profileForDisplay ? (
              <div className="binding-summary" data-testid="binding-summary">
                <h3>Binding summary</h3>
                <p>{bindingSummary(profileForDisplay)}</p>
                {profileError ? (
                  <p className="form-error" role="alert">
                    {profileError}
                  </p>
                ) : (
                  <p className="field-hint">
                    Edit Profile reverses individual axes or reassigns buttons without resweeping the
                    sticks. Recalibrating replaces this profile; cancelling, disconnecting mid-wizard
                    or closing this dialog keeps the old profile.
                  </p>
                )}
              </div>
            ) : (
              <p className="field-hint">No profile saved for the selected controller yet.</p>
            )}

            <div className="keyboard-map">
              <h3>Keyboard fallback</h3>
              <dl>
                <dt>W / S</dt>
                <dd>Throttle setpoint (held, 1.0 full-scale per second)</dd>
                <dt>A / D</dt>
                <dd>Yaw left / right</dd>
                <dt>Arrow keys</dt>
                <dd>Roll and pitch (0.15 s ramp to full, 0.10 s return to centre)</dd>
                <dt>Space</dt>
                <dd>ARM (fresh edge, throttle below 5%)</dd>
                <dt>M</dt>
                <dd>Cycle flight mode when no radio mode binding exists</dd>
                <dt>R</dt>
                <dd>Safe reset to pad, disarmed</dd>
                <dt>C</dt>
                <dd>Cycle camera</dd>
                <dt>V</dt>
                <dd>Cycle to the next compatible aircraft in flight</dd>
                <dt>Esc / H</dt>
                <dd>Pause / Settings via pause</dd>
                <dt>F3</dt>
                <dd>Toggle display-only debug overlay</dd>
              </dl>
            </div>
          </div>
        ) : null}

        {tab === 'flight' ? (
          <div className="settings-section">
            <Field
              label="Aircraft"
              htmlFor="aircraft-select"
              hint="Applies immediately in flight. 40 drones + 5 FPV wings."
            >
              <AircraftSelect
                value={settings.flight.aircraftId}
                onChange={(aircraftId) => setFlight({ aircraftId })}
              />
            </Field>
            <p className="field-hint">
              Defaults: roll/pitch rate 800°/s, yaw rate 600°/s, super rate 0.35, expo 0.55, deadband
              0.04. Curves apply on the next arm; deadband applies immediately.
            </p>
            <Field label={`Roll / pitch rate: ${settings.flight.rollPitchRate} °/s`} htmlFor="flight-roll-rate" hint="300–1200 °/s, step 25">
              <input
                id="flight-roll-rate"
                type="range"
                min={300}
                max={1200}
                step={25}
                value={settings.flight.rollPitchRate}
                onChange={(e) => setFlight({ rollPitchRate: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Yaw rate: ${settings.flight.yawRate} °/s`} htmlFor="flight-yaw-rate" hint="200–900 °/s, step 25">
              <input
                id="flight-yaw-rate"
                type="range"
                min={200}
                max={900}
                step={25}
                value={settings.flight.yawRate}
                onChange={(e) => setFlight({ yawRate: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Super rate: ${settings.flight.superRate.toFixed(2)}`} htmlFor="flight-super-rate" hint="0–1, step 0.05">
              <input
                id="flight-super-rate"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.flight.superRate}
                onChange={(e) => setFlight({ superRate: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Expo: ${settings.flight.expo.toFixed(2)}`} htmlFor="flight-expo" hint="0–1, step 0.05">
              <input
                id="flight-expo"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.flight.expo}
                onChange={(e) => setFlight({ expo: Number(e.target.value) })}
              />
            </Field>
            <Field
              label={`Stick deadband: ${settings.flight.deadband.toFixed(2)}`}
              htmlFor="flight-deadband"
              hint="Default 0.04. Removed and rescaled continuously on roll, pitch and yaw."
            >
              <input
                id="flight-deadband"
                type="range"
                min={0}
                max={0.25}
                step={0.01}
                value={settings.flight.deadband}
                onChange={(e) => setFlight({ deadband: Number(e.target.value) })}
              />
            </Field>
            <Field label="Default flight mode" htmlFor="flight-default-mode">
              <select
                id="flight-default-mode"
                value={settings.flight.defaultMode}
                onChange={(e) => setFlight({ defaultMode: e.target.value as FlightMode })}
              >
                <option value="angle">Angle</option>
                <option value="horizon">Horizon</option>
                <option value="acro">Acro</option>
              </select>
            </Field>
            <Field
              label="Weather"
              htmlFor="weather-wind"
              hint="Wind and turbulence affect flight; disable for calm practice."
            >
              <Toggle
                id="weather-wind"
                label="Wind"
                checked={settings.weather.wind}
                onChange={(v) => setWeather({ wind: v })}
              />
              <Toggle
                id="weather-turbulence"
                label="Turbulence"
                checked={settings.weather.turbulence}
                onChange={(v) => setWeather({ turbulence: v })}
              />
            </Field>
          </div>
        ) : null}

        {tab === 'camera' ? (
          <div className="settings-section">
            <Field label="Camera mode" htmlFor="camera-mode" hint="FPV is the default. C cycles cameras in flight.">
              <select
                id="camera-mode"
                value={settings.camera.mode}
                onChange={(e) => setCamera({ mode: e.target.value as CameraMode })}
              >
                <option value="fpv">FPV</option>
                <option value="chase">Chase</option>
                <option value="ground">Ground</option>
                <option value="overview">Overview</option>
              </select>
            </Field>
            <Field label={`FPV field of view: ${settings.camera.fov}°`} htmlFor="camera-fov" hint="60–140°, applies to FPV">
              <input
                id="camera-fov"
                type="range"
                min={60}
                max={140}
                step={1}
                value={settings.camera.fov}
                onChange={(e) => setCamera({ fov: Number(e.target.value) })}
              />
            </Field>
            <Field label={`FPV camera tilt: ${settings.camera.tilt}°`} htmlFor="camera-tilt" hint="0–70° above body level">
              <input
                id="camera-tilt"
                type="range"
                min={0}
                max={70}
                step={1}
                value={settings.camera.tilt}
                onChange={(e) => setCamera({ tilt: Number(e.target.value) })}
              />
            </Field>
            <Field label={`Chase distance: ${settings.camera.chaseDistance.toFixed(1)} m`} htmlFor="camera-chase" hint="1–8 m damped follow">
              <input
                id="camera-chase"
                type="range"
                min={1}
                max={8}
                step={0.5}
                value={settings.camera.chaseDistance}
                onChange={(e) => setCamera({ chaseDistance: Number(e.target.value) })}
              />
            </Field>
          </div>
        ) : null}

        {tab === 'video' ? (
          <div className="settings-section">
            <Field label="Quality preset" htmlFor="video-quality" hint="Presets adjust shadow map resolution, antialiasing and DPR cap. Medium is the default.">
              <select id="video-quality" value={settings.video.quality} onChange={(e) => chooseQuality(e.target.value as Quality)}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <p className="field-hint">
              Current preset: shadow map {QUALITY_PRESETS[settings.video.quality].shadowMapSize}px ·{' '}
              {settings.video.antialias ? 'antialias on' : 'antialias off'} · DPR cap {settings.video.dprCap}
            </p>
            <Field label={`Render scale: ${settings.video.renderScale}%`} htmlFor="video-scale" hint="50–125%, step 5">
              <input
                id="video-scale"
                type="range"
                min={50}
                max={125}
                step={5}
                value={settings.video.renderScale}
                onChange={(e) => setVideo({ renderScale: Number(e.target.value) })}
              />
            </Field>
            <Field
              label="Signal mode"
              htmlFor="video-signal-mode"
              hint="Digital is a clean HD link. NTSC analog adds scanlines, chroma bleed and weak-signal noise."
            >
              <select
                id="video-signal-mode"
                data-testid="video-signal-mode"
                value={settings.video.signalMode}
                onChange={(e) =>
                  setVideo({ signalMode: e.target.value as Settings['video']['signalMode'] })
                }
              >
                <option value="digital">Digital — clean HD link</option>
                <option value="ntsc">NTSC analog — low quality</option>
              </select>
            </Field>
            <Toggle id="video-shadows" label="Shadows" checked={settings.video.shadows} onChange={(v) => setVideo({ shadows: v })} />
            <p className="field-hint">Signal processing applies live. WebGL2 is required.</p>
          </div>
        ) : null}

        {tab === 'display' ? (
          <div className="settings-section">
            <Toggle id="display-hints" label="HUD hints" checked={settings.display.hudHints} onChange={(v) => setDisplay({ hudHints: v })} />
            <Toggle id="display-sticks" label="Stick overlay" checked={settings.display.sticks} onChange={(v) => setDisplay({ sticks: v })} />
            <Toggle id="display-marker" label="Next-gate marker" checked={settings.display.gateMarker} onChange={(v) => setDisplay({ gateMarker: v })} />
            <Toggle id="display-osd" label="OSD telemetry" checked={settings.display.osd} onChange={(v) => setDisplay({ osd: v })} />
            <p className="field-hint">
              OSD telemetry shows a dedicated FPV OSD (link quality, RSSI, distance, battery, timer and
              flight data) in the FPV camera, and the corner telemetry list in other cameras. All
              display options default to on; gate state is always shown with numbers as well as colour.
            </p>
          </div>
        ) : null}

        {tab === 'audio' ? (
          <div className="settings-section">
            <p className="field-hint">
              All audio is synthesized with Web Audio after your first interaction. No music files. Defaults:
              master 70%, motors 60%, cues 60%.
            </p>
            <Field label={`Master volume: ${settings.audio.master}%`} htmlFor="audio-master">
              <input id="audio-master" type="range" min={0} max={100} step={1} value={settings.audio.master} onChange={(e) => setAudio({ master: Number(e.target.value) })} />
            </Field>
            <Field label={`Motors and wind: ${settings.audio.motors}%`} htmlFor="audio-motors">
              <input id="audio-motors" type="range" min={0} max={100} step={1} value={settings.audio.motors} onChange={(e) => setAudio({ motors: Number(e.target.value) })} />
            </Field>
            <Field label={`Cues and chimes: ${settings.audio.cues}%`} htmlFor="audio-cues">
              <input id="audio-cues" type="range" min={0} max={100} step={1} value={settings.audio.cues} onChange={(e) => setAudio({ cues: Number(e.target.value) })} />
            </Field>
            <Toggle id="audio-muted" label="Mute all audio" checked={settings.audio.muted} onChange={(v) => setAudio({ muted: v })} />
          </div>
        ) : null}
      </div>

      <footer className="modal-actions">
        <button type="button" className="btn" onClick={resetAllSettings}>
          Reset Settings
        </button>
        <button type="button" className="btn btn-primary" onClick={closeSettings}>
          Done
        </button>
      </footer>
    </Modal>
  );
}
