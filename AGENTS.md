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

## Map geometry notes
- Map structures are generated in `src/content/maps.ts`. Warehouse buildings are hollow hangars built by `hangar()`: 0.8 m walls, a solid roof slab, open east/west or north/south tunnels, large doorway apertures, and colliding `hangar-frame` portals. Keep interiors empty so pilots can fly through.
- Hangar roofs use the `roof` tag so `MapScene.buildDecor()` adds trusses and interior light strips. Do not turn wall segments back into single solid `warehouse` boxes.
- `tests/collision.test.ts` covers doorway pass-through, wall/lintel/roof collision and both maps; `tests/tracks.test.ts` enforces the 3 m race corridor against map colliders.

## UI/precision notes
- Modals are stacked with priorities: Settings `20`, Edit Profile `25`, Calibration `30`. `Modal.tsx` stops immediate Escape/Tab propagation so nested dialogs close one at a time; keep this when adding dialogs.
- Profile Editor footer is sticky at 720p so Save/Cancel stay visible; check both 1280×720 and 1440×900 for modal layout changes.
- `F3` debug overlay is display-only; default scene budget is under 250 draw calls.
- No track editor UI should appear in the menu (`e2e` asserts its absence).

## Data invariants
- Storage keys: `rotorfield:v1:settings`, `rotorfield:v1:profiles`, `rotorfield:v1:records`, `rotorfield:v1:school`.
- Invalid/corrupt slices fall back independently; capture warning text and avoid wiping other slices. Quota failures return errors rather than claiming success.
- Fixed simulation step is `1/120 s`, max 6 steps/frame; physics never reads render-smoothing caches. Gate checks are analytic and ordered; ground contact never crashes.
- Pause/Resume and manual Reset are safe resets that disarm; Resume never leaves an airborne disarmed drone. Active profile change disarms a live run.

## Current verification expectations
- Existing e2e flows cover menu/module absence, full calibration + profile reload, Edit Profile, reconnect/disconnect, free flight, races, school, settings persistence, corrupt storage recovery.
- Keep docs (`README.md`) and these notes updated when radio/calibration or deployment behavior changes.
