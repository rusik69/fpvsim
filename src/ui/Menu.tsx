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
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
  'twenty-one',
  'twenty-two',
  'twenty-three',
  'twenty-four',
  'twenty-five',
  'twenty-six',
  'twenty-seven',
  'twenty-eight',
  'twenty-nine',
  'thirty'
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
    body: 'Concrete apron, fly-through hangars, an unfinished concrete shell, elevated footbridge and a 20-gate national-style race course.',
    facts: ['Playable bounds X ±200 m · Z ±160 m', '20-gate course mixing hairpins, esses and a slalom finish', 'Spawn (0, 0), facing north']
  },
  'harbor-terminal': {
    kicker: 'DUSK QUAY',
    body: 'An open quay edge over water, stacked containers, a gantry frame, fly-through bays, an unfinished transit shed and a footbridge over the container gap.',
    facts: ['Playable bounds X ±190 m · Z ±150 m', 'Open quay edge north of the pad', 'Spawn (0, 0), facing north']
  },
  'metro-plaza': {
    kicker: 'CITY SQUARE',
    body: 'Downtown towers, plaza shelter, fountain, cross streets, an outer unfinished tower frame and a pedestrian bridge over the north street.',
    facts: ['Playable bounds X ±180 m · Z ±145 m', 'Open plaza loop through city canyons', 'Spawn (0, 0), facing north']
  },
  'cedar-park': {
    kicker: 'AUTUMN PARK',
    body: 'Rolling lawn, tree groves, pavilion, pond with a long footbridge, garden paths and a back-lot unfinished shelter.',
    facts: ['Playable bounds X ±175 m · Z ±140 m', 'Open park loop around the lawn', 'Spawn (0, 0), facing north']
  },
  'freight-depot': {
    kicker: 'LOGISTICS YARD',
    body: 'Three open-ended warehouse hangars, loading lanes, containers, yard lamps, an unfinished loading bay and a service-road bridge.',
    facts: ['Playable bounds X ±185 m · Z ±150 m', 'Central hangar tunnel and side bays', 'Spawn (0, 0), facing north']
  },
  'parking-deck': {
    kicker: 'DUSK PARKING',
    body: 'Covered parking deck with open sides, canopy, columns, an unfinished stair core and a bridge over the access lane.',
    facts: ['Playable bounds X ±150 m · Z ±125 m', 'Deck roof and open lanes', 'Spawn (0, 0), facing north']
  },
  'ruin-works': {
    kicker: 'ABANDONED WORKS',
    body: 'Roofless ruined halls, broken walls, rubble, a chimney, a far ruin shell and a broken-span bridge over the sunken yard.',
    facts: ['Playable bounds X ±185 m · Z ±145 m', 'Open ruin courtyards and broken-wall portals', 'Spawn (0, 0), facing north']
  },
  'alpine-valley': {
    kicker: 'VALLEY AIRFIELD',
    body: 'Grass strip, farm sheds, wind turbines, bridges, lake, unfinished barn frame and hills in a wide valley.',
    facts: ['Playable bounds X ±750 m · Z ±560 m', 'Long-range plane and drone flying', 'Spawn (0, 0), facing north']
  },
  'desert-mesa': {
    kicker: 'DESERT CANYON',
    body: 'Red-rock mesa tunnel, stepped pyramids, rock spires, desert airstrip, abandoned adobe shell and a rail bridge over the wash.',
    facts: ['Playable bounds X ±750 m · Z ±560 m', 'Long-range plane and drone flying', 'Spawn (0, 0), facing north']
  },
  'suburb-village': {
    kicker: 'VILLAGE GREEN',
    body: 'Clapboard houses, church, shop, hedged gardens, roads, a bridge across the pond and an outlying unfinished barn.',
    facts: ['Playable bounds X ±400 m · Z ±300 m', 'Plane and drone village loop', 'Spawn (0, 0), facing north']
  },
  'tiny-house': {
    kicker: 'INDOOR HOUSE',
    body: 'Four-room house with open windows, exterior doors and interior doorways, kitchen, living room, bedroom and bathroom.',
    facts: ['Playable bounds X ±9 m · Z ±8 m', 'Tiny Whoop window and doorway flying', 'Free Flight only']
  },
  'tiny-flat': {
    kicker: 'INDOOR FLAT',
    body: 'One-bedroom apartment with open windows and exterior doors, kitchen, living room, bath and narrow doorways.',
    facts: ['Playable bounds X ±7.5 m · Z ±6.5 m', 'Tiny Whoop window and doorway flying', 'Free Flight only']
  },
  'alpine-fjord': {
    kicker: '10 KM FJORD · FIXED-WING',
    body: 'A 10×10 km alpine valley with a long runway, steep snow-dusted peaks, a carved fjord, bridges, villages and pine forests.',
    facts: ['Playable bounds X ±5 km · Z ±5 km', 'Fixed-wing aircraft only', 'Runway spawn facing north']
  },
  'canyon-coast': {
    kicker: '10 KM CANYON · FIXED-WING',
    body: 'Canyon walls cut across high desert plateau, opening to a broad coast with adobe villages, rail bridges and rock towers.',
    facts: ['Playable bounds X ±5 km · Z ±5 km', 'Fixed-wing aircraft only', 'Runway spawn facing north']
  },
  riverlands: {
    kicker: '10 KM RIVERLANDS · FIXED-WING',
    body: 'Farmland patchwork split by a winding river, with timber villages, barns, bridges, wind turbines and scattered woodlands.',
    facts: ['Playable bounds X ±5 km · Z ±5 km', 'Fixed-wing aircraft only', 'Runway spawn facing north']
  },
  'granite-ridge': {
    kicker: 'ALPINE MASSIF · FIXED-WING',
    body: 'Detailed alpine massif with a long runway, granite peaks, a mountain tarn, switchback road, villages, forests and ridge huts.',
    facts: [
      'Playable bounds X ±5 km · Z ±5 km',
      'Detailed alpine massif · long-range mountain flight',
      'Fixed-wing aircraft only · runway spawn'
    ]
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
  const mapIds = Object.keys(MAP_DEFS) as MapId[];
  const standardMapIds = mapIds.filter((id) => !MAP_DEFS[id].planeOnly);
  const planeMapIds = mapIds.filter((id) => MAP_DEFS[id].planeOnly);
  const renderMapCard = (id: MapId) => {
    const map = MAP_DEFS[id];
    const blurb = MAP_BLURBS[id];
    const indoor = map.render.indoor === true;
    const planeOnly = map.planeOnly === true;
    const indoorBlocked = indoor && wingSelected;
    const planeBlocked = planeOnly && !wingSelected;
    const blocked = indoorBlocked || planeBlocked;
    const blockedTitle = indoorBlocked
      ? 'Indoor maps are for multirotors'
      : planeBlocked
        ? 'Choose a fixed-wing aircraft to fly long-range maps'
        : undefined;
    return (
      <article
        key={id}
        className={`map-card map-${id}${indoor ? ' map-indoor' : ''}${planeOnly ? ' map-plane' : ''}`}
      >
        <div className="map-card-art" aria-hidden="true">
          <span className="map-card-sky" />
          <span className="map-card-horizon" />
          <span className="map-card-marker">{blurb.kicker}</span>
          {indoor ? <span className="map-card-badge">Tiny Whoop</span> : null}
          {planeOnly ? <span className="map-card-badge">Fixed-wing</span> : null}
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
            disabled={blocked}
            title={blockedTitle}
            onClick={() => startFlight({ kind: 'free', mapId: id })}
          >
            Start Free Flight
          </button>
        </div>
      </article>
    );
  };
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
            ) : (
              <p className="field-hint" data-testid="plane-wing-hint">
                Long-range maps are for fixed-wing aircraft — pick a wing to fly the 10×10 km maps.
              </p>
            )}
          </div>
        )}
        <div className="map-grid">
          {standardMapIds.map(renderMapCard)}
        </div>
        {planeMapIds.length > 0 ? (
          <section className="plane-map-section" data-testid="plane-map-section">
            <div className="plane-section-head">
              <div>
                <p className="eyebrow">LONG-RANGE FIXED-WING</p>
                <h2>10 × 10 km landscapes</h2>
              </div>
              <p className="plane-section-note">
                Wide-open airfields, mountain ridges, canyons and rivers built for wings. Select a
                fixed-wing aircraft to unlock these maps.
              </p>
            </div>
            <div className="map-grid plane-map-grid">
              {planeMapIds.map(renderMapCard)}
            </div>
          </section>
        ) : null}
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
