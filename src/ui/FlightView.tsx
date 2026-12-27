import { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { useAppStore, nextBuiltinTrackAfter } from './store';
import { Game, type PauseReason } from '../game/Game';
import { getAircraftSpec } from '../content/aircraft';
import { AircraftSelect } from './AircraftSelect';
import type { RaceResult } from '../game/Run';
import { formatTime } from '../game/Hud';

const PAUSE_REASON_TEXT: Record<PauseReason, string> = {
  manual: 'Paused with Esc.',
  blur: 'Auto-paused because the window lost focus.',
  hidden: 'Auto-paused because the page was hidden.',
  disconnect: 'Auto-paused because the radio disconnected. The stored profile is kept and reapplied on reconnect.',
  settings: 'Paused while Settings is open.',
  webgl: 'Paused because the graphics context was interrupted.'
};

interface FatalInfo {
  message: string;
  kind: 'wasm' | 'webgl' | 'context-lost';
}

export function FlightView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Game | null>(null);
  const nonce = useAppStore((s) => s.flightNonce);
  const settings = useAppStore((s) => s.settings);
  const profiles = useAppStore((s) => s.profiles);
  const records = useAppStore((s) => s.records);
  const request = useAppStore((s) => s.flightRequest);

  const [loading, setLoading] = useState(true);
  const [fatal, setFatal] = useState<FatalInfo | null>(null);
  const [paused, setPaused] = useState(false);
  const [pauseReason, setPauseReason] = useState<PauseReason | null>(null);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [, setAircraftTick] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    const st = useAppStore.getState();
    const req = st.flightRequest;
    if (!container || !req) return;
    setLoading(true);
    setFatal(null);
    setPaused(false);
    setPauseReason(null);
    setResult(null);

    const game = new Game({
      container,
      request: req,
      settings: st.settings,
      profiles: st.profiles,
      records: st.records,
      aircraft: getAircraftSpec(st.settings.flight.aircraftId),
      callbacks: {
        onReady: () => {
          setLoading(false);
          requestAnimationFrame(() => {
            container.querySelector<HTMLCanvasElement>('canvas')?.focus({ preventScroll: true });
          });
        },
        onFatal: (message, kind) => {
          setLoading(false);
          setFatal({ message, kind });
        },
        onPauseChange: (isPaused, reason) => {
          setPaused(isPaused);
          setPauseReason(reason);
        },
        onRaceFinished: (raceResult) => {
          useAppStore.getState().recordRaceResult(raceResult);
          setPaused(false);
          setPauseReason(null);
          setResult(raceResult);
        },
        onCameraModeChange: (mode) => {
          const current = useAppStore.getState().settings;
          useAppStore.getState().updateSettings({
            ...current,
            camera: { ...current.camera, mode }
          });
        },
        onRequestSettings: () => {
          useAppStore.getState().openSettings();
        },
        onLessonComplete: (lessonId, info) => {
          useAppStore.getState().recordLessonResult(lessonId, info);
        },
        onAircraftChange: (aircraftId) => {
          const current = useAppStore.getState().settings;
          useAppStore.getState().updateSettings({
            ...current,
            flight: { ...current.flight, aircraftId }
          });
        },
        onExitToMenu: () => {
          useAppStore.getState().goScreen('menu');
        }
      }
    });
    gameRef.current = game;
    void game.init();

    return () => {
      game.destroy();
      if (gameRef.current === game) gameRef.current = null;
    };
  }, [nonce]);

  useEffect(() => {
    gameRef.current?.setSettings(settings);
  }, [settings]);

  useEffect(() => {
    gameRef.current?.setProfiles(profiles);
  }, [profiles]);

  useEffect(() => {
    gameRef.current?.setRecords(records);
  }, [records]);

  const resume = () => {
    gameRef.current?.resumeFromPause();
  };

  const reset = () => {
    gameRef.current?.requestManualReset();
  };

  const exitToMenu = () => {
    useAppStore.getState().goScreen('menu');
  };

  const openSettings = () => {
    useAppStore.getState().openSettings();
  };

  const switchAircraft = (aircraftId: string) => {
    const ok = gameRef.current?.swapAircraft(aircraftId);
    if (!ok) setAircraftTick((n) => n + 1);
  };

  const nextTrack = result ? nextBuiltinTrackAfter(result.trackId) : null;
  const trackName = request?.track?.name ?? '';

  return (
    <div className={`flight-screen camera-${settings.camera.mode}`}>
      <div
        className="game-host"
        ref={containerRef}
        data-testid="game-host"
        aria-label={trackName ? `Flight view: ${trackName}` : 'Flight view'}
      />

      {!loading && !fatal && !result && !paused ? (
        <div className="flight-switcher">
          <label className="field-label" htmlFor="flight-aircraft-select">
            Aircraft
          </label>
          <AircraftSelect
            id="flight-aircraft-select"
            testId="flight-aircraft-select"
            summaryTestId="flight-aircraft-summary"
            showSummary={false}
            value={settings.flight.aircraftId}
            onChange={(aircraftId) => switchAircraft(aircraftId)}
          />
        </div>
      ) : null}

      {loading && !fatal ? (
        <div className="flight-loading" role="status" data-testid="flight-loading">
          <div className="loading-mark" aria-hidden="true" />
          <p className="eyebrow">ROTORFIELD</p>
          <h1>Preparing flight…</h1>
          <p className="muted">Building map geometry and calibrating the flight model.</p>
        </div>
      ) : null}

      {fatal ? (
        <div className="fatal-screen" role="alertdialog" aria-modal="true" aria-labelledby="fatal-title" data-testid="fatal-screen">
          <div className="fatal-card">
            <p className="eyebrow">RENDERER RECOVERY</p>
            <h1 id="fatal-title">
              {fatal.kind === 'context-lost' ? 'Graphics context lost' : 'Flight renderer unavailable'}
            </h1>
            <p>{fatal.message}</p>
            <p className="muted">
              ROTORFIELD requires WebGL2 and WebAssembly (Rapier). There is no software-rendered
              fallback. Reload to restart from the menu; your saved profile and records stay in this
              browser.
            </p>
            <div className="modal-actions">
              <button type="button" className="btn btn-primary" autoFocus onClick={() => window.location.reload()}>
                Reload
              </button>
              <button type="button" className="btn" onClick={exitToMenu}>
                Exit to Menu
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {paused && !result && !fatal ? (
        <Modal
          title="Paused"
          subtitle={pauseReason ? PAUSE_REASON_TEXT[pauseReason] : undefined}
          onClose={resume}
          className="pause-modal"
          priority={10}
        >
          <div className="pause-aircraft">
            <label className="field-label" htmlFor="pause-aircraft-select">
              Aircraft
            </label>
            <AircraftSelect
              id="pause-aircraft-select"
              testId="pause-aircraft-select"
              summaryTestId="pause-aircraft-summary"
              showSummary={false}
              value={settings.flight.aircraftId}
              onChange={(aircraftId) => switchAircraft(aircraftId)}
            />
          </div>
          <div className="pause-note">
            <strong>Resume is a safe reset.</strong> Leaving pause respawns the drone on the pad
            disarmed, clears the current lap's gate progress and requires a fresh arm. Completed laps
            and elapsed race time are kept; a countdown that was running returns to ready. An airborne
            disarmed drone is never left in the air.
          </div>
          <div className="pause-actions">
            <button type="button" className="btn btn-primary" data-autofocus data-testid="pause-resume" onClick={resume}>
              Resume
            </button>
            <button type="button" className="btn" data-testid="pause-reset" onClick={reset}>
              Reset
            </button>
            <button type="button" className="btn" data-testid="pause-settings" onClick={openSettings}>
              Settings
            </button>
            <button type="button" className="btn btn-danger" data-testid="pause-exit" onClick={exitToMenu}>
              Exit to Menu
            </button>
          </div>
          <p className="field-hint">
            Reset applies the same safe pad reset immediately and leaves the drone disarmed. Esc also
            resumes; Settings stays paused when closed.
          </p>
        </Modal>
      ) : null}

      {result ? (
        <Modal
          title={`${result.trackName} — Complete`}
          subtitle={`${result.lapTimesMs.length} laps · total and lap records saved locally`}
          onClose={exitToMenu}
          className="result-modal"
          priority={15}
        >
          <div className="result-hero">
            <div>
              <span className="hud-label">TOTAL TIME</span>
              <div className="result-total" data-testid="result-total">
                {formatTime(result.totalMs)}
              </div>
              <div className="result-badges">
                {result.isTotalPB ? (
                  <span className="tag tag-done" data-testid="result-pb-total">
                    Total personal best
                  </span>
                ) : null}
                {result.isLapPB ? (
                  <span className="tag tag-done" data-testid="result-pb-lap">
                    Lap personal best
                  </span>
                ) : null}
              </div>
            </div>
            <div className="result-best">
              <span className="hud-label">BEST LAP</span>
              <strong data-testid="result-best-lap">{formatTime(result.bestLapMs)}</strong>
            </div>
          </div>
          <ol className="lap-list" data-testid="result-laps">
            {result.lapTimesMs.map((lapMs, i) => (
              <li key={i} className={lapMs === result.bestLapMs ? 'best-lap' : ''}>
                <span>Lap {i + 1}</span>
                <span className="mono">{formatTime(lapMs)}</span>
                {lapMs === result.bestLapMs ? <span className="tag tag-done">Best lap</span> : null}
              </li>
            ))}
          </ol>
          <p className="field-hint">
            Completed runs update records immediately. Crashes and resets never stop the race clock;
            they only clear the current lap's gate progress at the pad.
          </p>
          <div className="modal-actions result-actions">
            <button type="button" className="btn" data-testid="result-retry" onClick={() => useAppStore.getState().retryFlight()}>
              Retry
            </button>
            {nextTrack ? (
              <button
                type="button"
                className="btn"
                data-testid="result-next"
                onClick={() =>
                  useAppStore.getState().startFlight({
                    kind: 'race',
                    mapId: nextTrack.mapId,
                    track: nextTrack
                  })
                }
              >
                Next Track: {nextTrack.name}
              </button>
            ) : null}
            <button type="button" className="btn btn-primary" data-autofocus data-testid="result-exit" onClick={exitToMenu}>
              Exit to Menu
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
