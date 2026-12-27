import { useAppStore } from './store';
import { useRadioStatus } from './useRadioStatus';
import { BUILTIN_TRACKS } from '../content/tracks';
import { LESSONS } from '../content/lessons';
import { MAP_DEFS } from '../content/maps';
import {
  AIRCRAFT_CLASS_LABELS,
  AIRCRAFT_LIST,
  getAircraftSpec
} from '../content/aircraft';
import { wingRaceAllowed } from '../game/aircraftRules';
import { formatTime } from '../game/Hud';
import { AircraftSelect } from './AircraftSelect';
import type { MapId } from '../data/schemas';

export function ControllerPill() {
  const profiles = useAppStore((s) => s.profiles);
  const selected = useAppStore((s) => s.settings.controls.activeDeviceId);
  const openSettings = useAppStore((s) => s.openSettings);
  const radio = useRadioStatus(profiles, selected);
  let label = 'No controller · keyboard ready';
  if (radio.status === 'connected') label = `Controller ready${radio.profileName ? ` · ${radio.profileName.slice(0, 28)}` : ''}`;
  else if (radio.status === 'needs-calibration') label = 'Controller: needs calibration';
  else if (radio.status === 'disconnected') label = 'Controller disconnected';
  return (
    <button
      type="button"
      className="controller-pill"
      data-testid="controller-pill"
      data-status={radio.status}
      onClick={() => openSettings('controls')}
      title="Open controller settings. Radios must be in USB Joystick/HID mode."
    >
      <span className="status-dot" data-status={radio.status} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

function TopBar({ onBack, backLabel = 'Back' }: { onBack?: () => void; backLabel?: string }) {
  return (
    <header className="screen-topbar">
      <div className="brand brand-small" aria-label="ROTORFIELD">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-word">ROTORFIELD</span>
      </div>
      <div className="topbar-actions">
        <ControllerPill />
        {onBack ? (
          <button type="button" className="btn" onClick={onBack}>
            {backLabel}
          </button>
        ) : null}
      </div>
    </header>
  );
}

const SMALL_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen'
];

function countWord(n: number, capitalized = false): string {
  const word = SMALL_WORDS[n] ?? String(n);
  return capitalized ? word.charAt(0).toUpperCase() + word.slice(1) : word;
}

export function MenuScreen() {
  const goScreen = useAppStore((s) => s.goScreen);
  const openSettings = useAppStore((s) => s.openSettings);
  const storageWarning = useAppStore((s) => s.storageWarning);
  const records = useAppStore((s) => s.records);
  const school = useAppStore((s) => s.school);
  const completedLessons = Object.values(school).filter((l) => l.completed).length;
  const racedTracks = Object.keys(records).length;
  const mapCount = Object.keys(MAP_DEFS).length;
  const trackCount = BUILTIN_TRACKS.length;
  const lessonCount = LESSONS.length;
  const aircraftCount = AIRCRAFT_LIST.length;

  return (
    <div className="screen menu-screen">
      <TopBar />
      {storageWarning ? (
        <div className="storage-banner" role="status">
          {storageWarning}
        </div>
      ) : null}
      <main className="menu-main">
        <section className="menu-hero">
          <p className="eyebrow">ORIGINAL FPV FLIGHT SIMULATOR</p>
          <h1 className="wordmark">
            ROTOR<span>FIELD</span>
          </h1>
          <p className="menu-lead">
            A tight, physical quad and fixed-wing feel. {countWord(mapCount, true)} maps,{' '}
            {countWord(trackCount)} timed tracks, {countWord(lessonCount)} flight-school lessons and{' '}
            {aircraftCount} aircraft — controlled with your real FPV radio over USB or the keyboard.
          </p>
          <div className="menu-stats">
            <div>
              <strong>{mapCount}</strong>
              <span>maps</span>
            </div>
            <div>
              <strong>{trackCount}</strong>
              <span>timed tracks</span>
            </div>
            <div>
              <strong>{lessonCount}</strong>
              <span>school lessons</span>
            </div>
            <div>
              <strong>{racedTracks + completedLessons}</strong>
              <span>local bests set</span>
            </div>
          </div>
          <p className="menu-note">
            Everything is local to this browser: no accounts, no network requests, no leaderboards. A
            radio is optional — keyboard flight is always available.
          </p>
        </section>
        <nav className="menu-actions" aria-label="Main menu">
          <button type="button" className="menu-tile primary" onClick={() => goScreen('free')}>
            <span className="menu-tile-kicker">01</span>
            <strong>Free Flight</strong>
            <span>Pick a map and fly without gates. No timer, no damage readouts.</span>
          </button>
          <button type="button" className="menu-tile" onClick={() => goScreen('races')}>
            <span className="menu-tile-kicker">02</span>
            <strong>Races</strong>
            <span>{countWord(trackCount, true)} three-lap tracks. Beat the clock and set local bests.</span>
          </button>
          <button type="button" className="menu-tile" onClick={() => goScreen('school')}>
            <span className="menu-tile-kicker">03</span>
            <strong>Flight School</strong>
            <span>Hover, rings, headings, coordinated turns, Acro and your first lap.</span>
          </button>
          <button type="button" className="menu-tile" onClick={() => openSettings('controls')}>
            <span className="menu-tile-kicker">04</span>
            <strong>Settings</strong>
            <span>Radio calibration, rates, camera, video, HUD and audio.</span>
          </button>
        </nav>
      </main>
      <footer className="menu-footer">
        <span>USB Joystick/HID mode radios are supported through the browser Gamepad API.</span>
        <span>Desktop, keyboard + radio · 1280×720 or larger</span>
      </footer>
    </div>
  );
}

const MAP_BLURBS: Record<MapId, { kicker: string; body: string; facts: string[] }> = {
  'foundry-yard': {
    kicker: 'DAYLIGHT OVERCAST',
    body: 'Concrete training apron, container lanes, an open steel shed frame, fly-through warehouse hangars, pipe racks and floodlights.',
    facts: ['Playable bounds X ±140 m · Z ±110 m', '40×40 m training apron south of the pad', 'Spawn (0, 0), facing north']
  },
  'harbor-terminal': {
    kicker: 'DUSK QUAY',
    body: 'An open quay edge over water, stacked containers, a gantry frame, fly-through warehouse bays, bollards and warm lamps.',
    facts: ['Playable bounds X ±130 m · Z ±100 m', 'Open quay edge north of the pad', 'Spawn (0, 0), facing north']
  },
  'metro-plaza': {
    kicker: 'CITY SQUARE',
    body: 'Downtown towers, plaza shelter, fly-through street canopy, fountain and cross streets.',
    facts: ['Playable bounds X ±120 m · Z ±95 m', 'Open plaza loop through city canyons', 'Spawn (0, 0), facing north']
  },
  'cedar-park': {
    kicker: 'AUTUMN PARK',
    body: 'Open lawn, tree groves, pavilion, pond and garden paths.',
    facts: ['Playable bounds X ±120 m · Z ±95 m', 'Open park loop around the lawn', 'Spawn (0, 0), facing north']
  },
  'freight-depot': {
    kicker: 'LOGISTICS YARD',
    body: 'Three open-ended warehouse hangars, loading lanes, containers and yard lamps.',
    facts: ['Playable bounds X ±125 m · Z ±100 m', 'Central hangar tunnel and side bays', 'Spawn (0, 0), facing north']
  },
  'parking-deck': {
    kicker: 'DUSK PARKING',
    body: 'Covered parking deck with open sides, canopy, columns and overhead bay lighting.',
    facts: ['Playable bounds X ±95 m · Z ±85 m', 'Deck roof and open lanes', 'Spawn (0, 0), facing north']
  },
  'ruin-works': {
    kicker: 'ABANDONED WORKS',
    body: 'Roofless ruined halls, broken walls, rubble and tall chimney over open ground.',
    facts: ['Playable bounds X ±125 m · Z ±95 m', 'Open ruin courtyards and broken-wall portals', 'Spawn (0, 0), facing north']
  },
  'alpine-valley': {
    kicker: 'VALLEY AIRFIELD',
    body: 'Grass strip, farm sheds, wind turbines, railway bridge and lake in a wide valley.',
    facts: ['Playable bounds X ±600 m · Z ±450 m', 'Long-range plane and drone flying', 'Spawn (0, 0), facing north']
  },
  'desert-mesa': {
    kicker: 'DESERT CANYON',
    body: 'Red-rock mesa tunnel, stepped pyramids, rock spires and desert airstrip.',
    facts: ['Playable bounds X ±600 m · Z ±450 m', 'Long-range plane and drone flying', 'Spawn (0, 0), facing north']
  },
  'suburb-village': {
    kicker: 'VILLAGE GREEN',
    body: 'Clapboard houses, church, shop, hedged gardens, roads, pond and trees.',
    facts: ['Playable bounds X ±300 m · Z ±240 m', 'Plane and drone village loop', 'Spawn (0, 0), facing north']
  },
  'tiny-house': {
    kicker: 'INDOOR HOUSE',
    body: 'Four-room house interior with doors, kitchen, living room, bedroom and bathroom.',
    facts: ['Playable bounds X ±7.5 m · Z ±6.5 m', 'Tiny Whoop indoor flying', 'Free Flight only']
  },
  'tiny-flat': {
    kicker: 'INDOOR FLAT',
    body: 'One-bedroom apartment with kitchen, living room, bath and narrow doorways.',
    facts: ['Playable bounds X ±6 m · Z ±5 m', 'Tiny Whoop indoor flying', 'Free Flight only']
  }
};

export function FreeFlightScreen() {
  const goScreen = useAppStore((s) => s.goScreen);
  const startFlight = useAppStore((s) => s.startFlight);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const aircraft = getAircraftSpec(settings.flight.aircraftId);
  const wingSelected = aircraft.kind === 'wing';
  return (
    <div className="screen">
      <TopBar onBack={() => goScreen('menu')} />
      <main className="page-main">
        <p className="eyebrow">FREE FLIGHT</p>
        <h1>Choose a map</h1>
        <p className="page-lead">
          Spawn on the map pad and fly the map with no gates or timer. Entering a flight disarms the
          drone; arm with throttle low. Press R for a safe reset, C to change camera, Esc to pause.
        </p>
        {settingsOpen ? null : (
          <div className="aircraft-picker">
            <label htmlFor="aircraft-select" className="field-label">
              Aircraft
            </label>
            <AircraftSelect
              value={settings.flight.aircraftId}
              onChange={(aircraftId) =>
                updateSettings({ ...settings, flight: { ...settings.flight, aircraftId } })
              }
            />
            <p className="field-hint" data-testid="selected-aircraft-name">
              {`Selected: ${aircraft.name} · ${AIRCRAFT_CLASS_LABELS[aircraft.class]}`}
            </p>
            {wingSelected ? (
              <p className="field-hint" data-testid="indoor-wing-hint">
                Indoor maps are for multirotors — pick a drone or tiny whoop to fly inside.
              </p>
            ) : null}
          </div>
        )}
        <div className="map-grid">
          {(Object.keys(MAP_DEFS) as MapId[]).map((id) => {
            const map = MAP_DEFS[id];
            const blurb = MAP_BLURBS[id];
            const indoor = map.render.indoor === true;
            const indoorBlocked = indoor && wingSelected;
            return (
              <article key={id} className={`map-card map-${id}${indoor ? ' map-indoor' : ''}`}>
                <div className="map-card-art" aria-hidden="true">
                  <span className="map-card-sky" />
                  <span className="map-card-horizon" />
                  <span className="map-card-marker">{blurb.kicker}</span>
                  {indoor ? <span className="map-card-badge">Tiny Whoop</span> : null}
                </div>
                <div className="map-card-body">
                  <h2>{map.name}</h2>
                  <p>{blurb.body}</p>
                  <ul className="fact-list">
                    {blurb.facts.map((fact) => (
                      <li key={fact}>{fact}</li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="btn btn-primary"
                    data-testid={`start-free-${id}`}
                    disabled={indoorBlocked}
                    title={indoorBlocked ? 'Indoor maps are for multirotors' : undefined}
                    onClick={() => startFlight({ kind: 'free', mapId: id })}
                  >
                    Start Free Flight
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}

export function RacesScreen() {
  const goScreen = useAppStore((s) => s.goScreen);
  const startRace = useAppStore((s) => s.startRace);
  const records = useAppStore((s) => s.records);
  const settings = useAppStore((s) => s.settings);
  const selectedAircraft = getAircraftSpec(settings.flight.aircraftId);
  const tracks =
    selectedAircraft.kind === 'wing'
      ? BUILTIN_TRACKS.filter((track) =>
          wingRaceAllowed(
            track.objects.filter((obj) => obj.type === 'gate')
          )
        )
      : BUILTIN_TRACKS;
  return (
    <div className="screen">
      <TopBar onBack={() => goScreen('menu')} />
      <main className="page-main">
        <p className="eyebrow">TIMED RACES</p>
        <h1>{countWord(tracks.length, true)} tracks. Three laps each.</h1>
        <p className="page-lead">
          Arm with throttle low to start the 3.0 s countdown. Gates must be crossed in order; crossing
          the last gate completes a lap. Crashes and safe resets clear only the current lap's gate
          progress while the clock keeps running. Leaving pause is a safe reset.
        </p>
        {selectedAircraft.kind === 'wing' ? (
          <p className="field-hint" data-testid="wing-races-note">
            Large-gate courses only — switch to a drone for all tracks
          </p>
        ) : null}
        <div className="track-grid">
          {tracks.map((track) => {
            const rec = records[track.id];
            const gateCount = track.route.length;
            return (
              <article key={track.id} className="track-card" data-testid={`track-card-${track.id}`}>
                <div className="track-card-head">
                  <span className="track-map-tag">{MAP_DEFS[track.mapId].name}</span>
                  <span className="track-meta">
                    {gateCount} gates · {track.laps} laps
                  </span>
                </div>
                <h2>{track.name}</h2>
                <dl className="record-list">
                  <div>
                    <dt>Best total</dt>
                    <dd data-testid={`record-total-${track.id}`}>
                      {rec?.bestTotalMs != null ? formatTime(rec.bestTotalMs) : 'No record'}
                    </dd>
                  </div>
                  <div>
                    <dt>Best lap</dt>
                    <dd data-testid={`record-lap-${track.id}`}>
                      {rec?.bestLapMs != null ? formatTime(rec.bestLapMs) : 'No record'}
                    </dd>
                  </div>
                </dl>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid={`start-race-${track.id}`}
                  onClick={() => startRace(track.id)}
                >
                  Start Race
                </button>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}

export function SchoolScreen() {
  const goScreen = useAppStore((s) => s.goScreen);
  const startLesson = useAppStore((s) => s.startLesson);
  const school = useAppStore((s) => s.school);
  return (
    <div className="screen">
      <TopBar onBack={() => goScreen('menu')} />
      <main className="page-main">
        <p className="eyebrow">FLIGHT SCHOOL · FOUNDRY YARD TRAINING APRON</p>
        <h1>Six lessons. All unlocked.</h1>
        <p className="page-lead">
          Every lesson opens on Foundry Yard's training apron with its own rings or gates. Retry any
          lesson freely; completion never gates other content. Lessons 1–5 record your completion
          time, and First Lap records your best lap.
        </p>
        <div className="lesson-grid">
          {LESSONS.map((lesson, idx) => {
            const prog = school[lesson.id];
            return (
              <article key={lesson.id} className="lesson-card" data-testid={`lesson-card-${lesson.id}`}>
                <div className="lesson-card-top">
                  <span className="lesson-number">{String(idx + 1).padStart(2, '0')}</span>
                  <span className={`tag${prog?.completed ? ' tag-done' : ''}`}>
                    {prog?.completed ? 'Completed' : 'Not completed'}
                  </span>
                  {lesson.lockedMode ? <span className="tag tag-lock">Acro locked</span> : null}
                </div>
                <h2>{lesson.name}</h2>
                <p>{lesson.tagline}</p>
                <p className="lesson-record">
                  {lesson.storesLapBest
                    ? `Best lap: ${prog?.bestLapMs != null ? formatTime(prog.bestLapMs) : '—'}`
                    : `Best time: ${prog?.bestTimeMs != null ? formatTime(prog.bestTimeMs) : '—'}`}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  data-testid={`start-lesson-${lesson.id}`}
                  onClick={() => startLesson(lesson.id)}
                >
                  Start Lesson
                </button>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
}
