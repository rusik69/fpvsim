# AGENTS.md — ROTORFIELD

Important working notes for agents and maintainers. See `README.md` for the full user documentation and runbook.

## Scope and constraints
- ROTORFIELD is an original, client-only FPV simulator. No server API, accounts, CDN, external assets, analytics, or runtime network requests.
- **Track Editor and custom tracks are intentionally out of scope.** Do not reintroduce `src/editor`, track persistence, or track-editor UI.
- Radio input is **Gamepad API only**. Do not add raw WebHID/HID parsers unless the user explicitly changes this constraint.
- Flight simulation state lives outside React/Zustand. Only settings/progress/profiles use Zustand + guarded localStorage.
- Deployment includes local TLS and strict CSP. Do not commit certificates or private keys.

## Useful commands
```sh
npm run typecheck
npm run test
npm run build
npm run test:e2e
./deploy/deploy.sh
```
- Unit tests run with Vitest; e2e uses Playwright against `http://127.0.0.1:4173`.
- E2E injects a fake Gamepad via `navigator.getGamepads()` in test init and uses Chromium software WebGL flags.
- After edits, run typecheck, the relevant/unit suite, build, and full e2e before deploying.

## Calibration and profile behaviour notes
- Axis calibration order: throttle, yaw, pitch, roll. Each axis requires ≥0.80 full raw travel.
- **Centre capture is explicit**: after `Capture axis`, the pilot clicks `Capture centre`; nothing is sampled automatically. Averaging lasts 1.2 s and requires the axis near the captured midpoint; `Restart axis` returns to the sweep step without closing the wizard.
- Mode-button capture accepts a rising press or a 0.25 s hold and exposes pressed button indices. It also reports exposed button count. Mode choices can be changed from `mode-button` / mode-axis steps with `Use 3-position switch` / `Back to flight-mode choices`; do not force a full recalibration for that.
- If the browser exposes 0 Gamepad buttons, the momentary cycle-button choice is disabled. Use a three-position switch axis or remap controls in the radio.
- Parsed profiles persist at `rotorfield:v1:profiles`; active controller at `rotorfield:v1:settings` (`controls.activeDeviceId`). Saving a profile updates `updatedAt` so `RadioTracker` and `Game` notice edits.
- `Edit Profile` (`src/ui/ProfileEditorModal.tsx`) supports per-axis reverse (`inverted`), per-axis centre averaging (`rawCentre`, 1.2 s explicit `Centre axis`), and ARM/mode button reassignment without re-sweeping sticks. Axis switch bindings are kept unless replaced; recalibration binds a different switch. Centre edits must stay strictly inside the captured `rawMin`/`rawMax`; cancel/disconnect leaves the saved profile untouched until Save.
- Button capture is press-to-bind, rejects shared ARM/mode buttons, and ignores initial held state except the deliberate 0.25 s hold capture in calibration.

## Aircraft, wings and 3D model notes
- Unified catalog: `src/content/aircraft.ts` exports 45 specs (40 multirotors + 5 wings) via `AIRCRAFT_LIST`, class order/labels, `getAircraftSpec` and `getDefaultAircraftSpec`/`getDefaultMultirotorSpec`. There is no separate `src/content/drones.ts` or `src/ui/DroneSelect.tsx`. Wing link ranges are TBS Chupito 1200 m, TBS Mojito 2400 m, AtomRC Penguin 900 m, AtomRC Dolphin Pro 1600 m, SonicModell AR Wing Pro 1400 m; multirotor class ranges stay 80/140/260/420 m.
- `src/sim/aircraft.ts` defines the `AircraftModel` interface and `createAircraftModel` factory; `src/sim/wingFlight.ts` implements `WingFlightModel` (hand launch + 12° launch assist until trim speed, lift/drag/stall, inertia-scaled rate control with damping feed-forward, belly landing classification, battery/thrust fade, NaN guard).
- `Run.swapAircraft` preserves pose, race state and battery SOC. `Game` exposes `swapAircraft`/`cycleAircraft` (`V`) and the top-right FlightView selector. `src/game/aircraftRules.ts` is the source of truth: School always uses the default multirotor; wings are rejected on indoor maps and on tracks where any gate has `scale < 4`.
- Aircraft visuals live in `src/render/models/`: `MultirotorModel.ts` (class kits for whoop/cine/freestyle/long-range, carbon frame, camera pods, ducts/bumpers, battery wrap, GPS/antennas), `WingModel.ts` (lofted cylindrical airfoil wings with liveries, fuselage/pod lofts, V-tails, winglets, nacelles, propellers), `geometry.ts`, `textures.ts` and `types.ts`. `src/render/aircraftModels.ts` only re-exports `AircraftVisual` and `createAircraftVisual`. Static parts are merged per material for the draw-call budget; propellers stay separate meshes and spin from motor speeds. Multirotor geometry is scaled from `wheelbaseMm`, wing geometry from real length/wingspan/chord. Own aircraft geometry is hidden in FPV; `AircraftVisual` has no `setFromState` (use `setPose`). Do not re-add the deleted `DroneVisual` from `MapScene`.
- Legacy settings `flight.droneId` migrate to `flight.aircraftId` on load; new saves persist `flight.aircraftId`.

## RadioMaster T8L hardware notes (important)
User hardware is a **RadioMaster T8L** appearing in Chromium as `RadioMaster Joystick (Vendor: 03eb Product: 6200)` (Atmel VID/PID `03eb:6200`).
- T8L simulator mode must boot **normally** with Power only. Do not boot via M+Power (that enters VCP/WebUI mode, where simulator joystick is unavailable).
- **USB joystick mode only sends channels 1–8 to the PC.** Default switch/channel mapping is commonly:
  - CH1–CH4: gimbals (AIL/ELE/THR/RUD)
  - CH5: SE (2-position latching)
  - CH6: S1 dial
  - CH7: SB (3-position switch)
  - CH8: SC (3-position switch)
  - CH9: SD (momentary button)
  - CH10: SA (momentary button)
- Therefore **SD and SA are not visible to `navigator.getGamepads()` by default even when pressed**. This is a T8L USB-channel/firmware limitation, not a missing browser event in the app. The red `SD` control cannot be bound until its channel is moved into CH1–CH8 in the RadioMaster Web UI (or another physically exposed control is used).
- To configure the T8L: power it off, hold **M + Power** to enter VCP mode, connect USB-C, open `https://radiomaster-rc.github.io/RM-Web-Page/Connection.html` in Chromium/Edge, select the radio port, and change channel mapping so the desired switch/button is on CH1–CH8 (community workarounds swap SB and SD or otherwise move SD/SA into exposed slots). Save, disconnect, power-cycle normally, and reconnect USB for simulator use.
- T8L controls: SA/SD are momentary buttons (can be configured as Click/Single/Double in WebUI Device settings); SB/SC are 3-position switches; SE is 2-position; S1 is a dial. Physical momentary buttons are not latching unless configured.
- Browser Gamepad axes/buttons vary by firmware. An exposed switch can appear as an **axis**, not a button. ARM supports a two-position axis switch; flight mode supports a three-position axis switch. A momentary mode-cycle control requires a real exposed Gamepad button.
- The calibration UI shows `N axes · M buttons exposed`, live axis bars, pressed button indexes, and a T8L warning when VID/PID `03eb:6200` is detected. If the count is 0 buttons, use `Three-position switch` (SB/SC or a remapped axis) instead of `Momentary cycle button`.
- Physical hardware validation is still a release gate; synthetic fake-pad Playwright tests are not a substitute for the T8L.

## Weather, signal and flight realism notes
- Procedural textures/materials, terrain detail, clouds, weather presets/particles/lightning/fog and deterministic wind/turbulence are map-driven; quality presets scale texture size, terrain detail, cloud/weather density and signal target size. No external assets or runtime network requests.
- `SignalPipeline` implements digital and NTSC modes (`settings.video.signalMode`). Digital/NTSC bursts are gated by signal degradation so strong links stay clean; weak/critical/lost links add noise/dropouts and HUD warnings. Automatic failsafe/return-to-home is currently disabled via `FAILSAFE_ENABLED = false` in `Run.ts`; F3 reports signal/link/wind/turbulence diagnostics.
- Flight environment is sampled per fixed step from `WindField` and passed to both multirotor and wing models; wind-relative aerodynamics, Acro PI/inertia/coast, bank-turn coupling, wing coordination/adverse yaw, turbulence/thermals and stall buffet are covered by unit/stability tests.

## Deployment notes
- Host: `root@192.168.178.41` (Proxmox). Target CT: `134`, hostname `fpv-sim`, static IP `192.168.178.238`, nginx HTTPS.
- On this workstation, SSH may need `env -u SSH_AUTH_SOCK ssh ...` to bypass a stale local agent/socket that hangs auth.
- Deploy with `./deploy/deploy.sh`. It preflights CT 134/TLS, runs `npm ci` + build, uploads a UTC-stamped release under `/srv/rotorfield/releases/`, atomically updates `/srv/rotorfield/current`, reloads nginx, retains the last three releases, and smoke-tests CA/HTTP/HTTPS/assets.
- Local CA fingerprint (do not regenerate on routine deploys):
  `SHA256 Fingerprint=C6:81:B3:1F:2D:07:A7:E7:87:16:DB:B7:40:A8:A0:F8:74:33:64:47:0A:A6:2B:DC:90:AC:BD:65:DB:0E:C2:07`
- Trusted test browser setup for HTTPS checks lives outside the repo under `/tmp/rf-clean-home` and a fresh profile directory; do not commit those artifacts.
- **CSP caveat:** deployed HTTPS enforces CSP without `'unsafe-eval'`. Playwright `page.waitForFunction(...)` can fail inside the deployed page. For live HTTPS checks, poll with locators (`textContent`, `isDisabled`, `waitForSelector`) and use locator-based Playwright actions instead of injected eval polling. `page.evaluate` for DOM/localStorage/pad setup has been used successfully, but prefer locator polling for wait loops.
- Release assets must keep `/assets/` immutable caching, SPA fallback, WASM MIME, and the strict CSP headers in `deploy/host/headers.conf`.
- Rollback procedure is documented in `README.md` (switch `/srv/rotorfield/current` symlink atomically, nginx reload; never regenerate the CA).
- GitHub Pages workflow is `.github/workflows/pages.yml`; it builds and pushes `dist/` to the `gh-pages` branch with `peaceiris/actions-gh-pages@v4`. Vite uses base `/fpvsim/` only when `GITHUB_ACTIONS` is set, `/` for local/CT builds. `public/.nojekyll` must stay tracked. GitHub Pages must be enabled once for the repo using the `gh-pages` branch as source; the actions `GITHUB_TOKEN` can push the branch but cannot create the Pages site (`configure-pages enablement: true` requires a repo-admin/PAT token).

## Map geometry notes
- Map structures are generated in `src/content/maps.ts` (16 maps: foundry-yard, harbor-terminal, metro-plaza, cedar-park, freight-depot, parking-deck, ruin-works, alpine-valley, desert-mesa, suburb-village, tiny-house, tiny-flat and the 10×10 km fixed-wing-only alpine-fjord, canyon-coast, riverlands and granite-ridge). Warehouse buildings are hollow hangars built by `hangar()`: 0.8 m walls, a solid roof slab, open east/west or north/south tunnels, large doorway apertures, and colliding `hangar-frame` portals. Keep interiors empty so pilots can fly through. `abandonedShell()` and `spanBridge()` add fly-through unfinished frames and bridges; `archWay()` adds signature arches; `openPavilion()` adds open-sided roofed shelters with columns; `wallWithOpenings()` splits walls around passable door/window rectangles. Every classic outdoor map carries outer-ring hangars, shells, pavilions, arches and container rows in addition to the central courses; `MapScene.buildDecor()` scatter skips structural footprints so visual-only backdrop does not intersect real buildings. `planeLayouts.ts` defines airfields, villages, forests and landmarks for plane maps; `buildPlaneColliders()` derives their colliders and adds a pavilion at each village centre. No collider is allowed on a shallow slope without checking `terrain.heightAt(x, z)` because `liftColliders()` adds sampled height per collider origin.
- Hangar roofs use the `roof` tag so `MapScene.buildDecor()` adds trusses and interior light strips. Do not turn wall segments back into single solid `warehouse` boxes.
- Scaled large-gate courses use `scale: 6`; `GateObjectSchema.scale` defaults to 1 and `gateApertureCenterY`/`gateFrameBoxes` live in `src/content/gates.ts`. Wing races require every gate `scale >= 4`.
- Shared terrain lives in `src/sim/terrain.ts` (sampler contract) and `src/content/terrain.ts` (`TERRAIN_RECIPES`: macro noise, hills/ridges/basins/craters/canyons/dunes, flattened pads, water ellipse/polyline/harbor, farm fields; `createTerrain`/`liftColliders`). `MapDef.terrain` is `null` only for the two indoor maps. Routes/gates and spawn positions are re-grounded from `heightAt`; Run detects water crashes and whoops bounce off collisions/bounds instead of resetting. `MapScene` renders heightfield chunks (plane maps) or a single heightfield (classic maps), conforming paths, fences, decor and water; all polls/decor use the sampler rather than assuming `y = 0`.
- `tests/collision.test.ts` covers doorway pass-through, wall/lintel/roof collision, new landmarks/furniture/indoor walls/ceilings/spawns, scaled gates, unfinished shells/bridges, signature arches, tiny-house/tiny-flat window and exterior-door openings for tiny whoops (live escape included), and covered-pavilion/outer-hangar fly-through; `tests/terrain.test.ts` checks terrain/water/plane maps and whoop bounce; `tests/link.test.ts` checks link quality/LOS/RSSI and Run integration; `tests/models.test.ts` checks loft/propeller geometry; `tests/tracks.test.ts` enforces the corridor on all 15 tracks (3.0 m obstacle clearance for large-gate tracks, 1.5 m gate-frame clearance preserved for Mesa Run's 59° bisector approach). Keep new visual-only decor in `MapScene.buildDecor()` out of collider definitions so the corridor tests remain meaningful. Foundry Nationals is the 20-gate MultiGP-style course (start straight, hairpins, esses, slalom finish) on Foundry Yard.
- `tiny-house` spawn is `(-3, -2.6, 0)` (not `(-3, -2, 0)`) so the default collision sphere clears the coffee table; indoor maps are gated to multirotors, and `tiny-flat` spawn stays `(-2, -2, 0)`. Tiny House outer walls are at X ±7.5 m / Z ±6.5 m with bounds X ±9 m / Z ±8 m; Tiny Flat walls are at X ±6 m / Z ±5 m with bounds X ±7.5 m / Z ±6.5 m. Outer walls use `wallWithOpenings()` with open window and exterior-door holes (plus existing interior doorway gaps); `MapScene` draws trim frames but no glass pane across passable openings.
- `MapScene` decor is heavily merged/bucketed (containers, parking railings, plaza fountain, ruins, indoor frames/windows, park furniture/pond, city parapets, column bases). Keep adding detail through the existing bucket helpers so draw calls stay far below the 250 budget.

## UI/precision notes
- Modals are stacked with priorities: Settings `20`, Edit Profile `25`, Calibration `30`. `Modal.tsx` stops immediate Escape/Tab propagation so nested dialogs close one at a time; keep this when adding dialogs.
- Profile Editor footer is sticky at 720p so Save/Cancel stay visible; check both 1280×720 and 1440×900 for modal layout changes.
- `F3` debug overlay is display-only; default scene budget is under 250 draw calls (sweeps measure roughly 60–105 across maps/aircraft; plane maps add 36 terrain chunks but still stay well below 250). Debug line includes `own model visible|hidden` for FPV checks, plus signal/wind/turbulence/failsafe readouts.
- `FlightView` top-right aircraft selector (`flight-aircraft-select`) and pause selector (`pause-aircraft-select`) plus `V` cycling must stay in sync with `aircraftSwapRejection`. Indoor map cards show an indoor badge and disable Start for wings; plane map cards (separate `.plane-map-section`, `Fixed-wing` badge) disable Start for multirotors and are fixed-wing only. `aircraftSwapRejection` takes `planeOnly` and rejects non-wings there; `Game.init` falls back to TBS Chupito and updates the stored selection if a non-wing is passed to a plane map. Races filters to 3 large-gate tracks for wings.
- FPV OSD is a dedicated `.fpv-osd` DOM overlay inside the HUD (shown only in FPV when `display.osd` is on; other cameras use `.hud-osd`). It reports link quality/RSSI/distance, battery, timer, altitude, speed and throttle, with link status warnings. `Hud.update` sets `data-camera`; `FlightView` root carries `camera-${mode}` for CSS/tests. Settings Display tab explains both OSD surfaces.
- No track editor UI should appear in the menu (`e2e` asserts its absence).

## Data invariants
- Storage keys: `rotorfield:v1:settings`, `rotorfield:v1:profiles`, `rotorfield:v1:records`, `rotorfield:v1:school`.
- Invalid/corrupt slices fall back independently; capture warning text and avoid wiping other slices. Quota failures return errors rather than claiming success.
- Fixed simulation step is `1/120 s`, max 6 steps/frame; physics never reads render-smoothing caches. Gate checks are analytic and ordered; ground contact never crashes.
- Pause/Resume and manual Reset are safe resets that disarm; Resume never leaves an airborne disarmed drone. Active profile change disarms a live run; aircraft swap preserves pose/race/battery and obeys `aircraftSwapRejection`.
- Selected aircraft is `settings.flight.aircraftId`; migrating old storage must accept legacy `flight.droneId`.

## Current verification expectations
- Current totals: 45 aircraft (40 multirotors + 5 wings), 16 maps (12 classic + 4 fixed-wing 10×10 km incl. Granite Ridge), 15 tracks (3 wing-eligible large-gate; Foundry Nationals has 20 gates), 6 school lessons; 274 unit tests across 34 files; 20 Playwright tests.
- Existing e2e flows cover menu/module absence, full calibration + profile reload, Edit Profile, reconnect/disconnect, free flight, races (count 15), school, settings persistence, 45-model selector/persistence, wing hand-launch + `V` swap, sixteen-map/fifteen-track/indoor-and-fixed-wing-gating/wing races, menu/map-card count and Granite Ridge facts at 1280×720 and 1440×900, FPV OSD visibility/camera-class switching, Digital/NTSC signal mode and analog HUD, overview screenshots for all 16 maps under 250 draw calls, four 10×10 km plane-map loads (Granite Ridge wing spawn), representative aircraft-model chase/FPV sweep, corrupt storage recovery.
- Visual verification: sweep all 16 map overviews and all 5 wings + one representative per multirotor class in Chase and FPV at 1440×900 and 1280×720; confirm zero console/page errors, HUD visible, own geometry hidden in FPV, draw calls <250, and inspect screenshots for distinct silhouettes/textures.
- Keep docs (`README.md`) and these notes updated when radio/calibration, aircraft/maps, or deployment behavior changes.
