# ROTORFIELD

ROTORFIELD is an original, client-only FPV simulator with **45 aircraft** (40 multirotors across whoop, cinewhoop/micro, freestyle and long-range classes, plus 5 FPV wings), **16 procedural maps** including four 10×10 km fixed-wing landscapes, **15 timed race tracks**, six flight-school lessons, free flight with in-flight aircraft switching, and USB-radio mapping through the browser Gamepad API.

This build implements the core simulator. The Canvas track editor and custom tracks are intentionally out of scope.

- **Aircraft:** 45 selectable models in `src/content/aircraft.ts`, each with a class-specific procedural 3D model built in `src/render/models/` (carbon/duct/camera-kit geometry, merged static parts, separate spinning props, cylindrical wing airfoil lofts and procedural liveries). Multirotors range from tiny whoops (BetaFPV Air65 II) through cinewhoops, 5-inch freestyle quads and long-range cruisers; wings are TBS Chupito, TBS Mojito, AtomRC Penguin, AtomRC Dolphin Pro and SonicModell AR Wing Pro. Each has its own mass, thrust, drag, battery, camera mount, link range and visual kit. The first-person camera hides the pilot's own model.
- **Maps (16):** Foundry Yard, Harbor Terminal, Metro Plaza, Cedar Park, Freight Depot, Parking Deck, Ruin Works, Alpine Valley, Desert Mesa, Suburb Village, Tiny House (indoor), Tiny Flat (indoor), plus the fixed-wing-only **Alpine Fjord**, **Canyon Coast**, **Riverlands** and **Granite Ridge** 10×10 km maps. Outdoor maps use shared procedural terrain heightfields (hills, ridges, basins, ponds/fjord/ocean/river water, beaches, snowlines and farm fields), local terrain contact and water crashes. Map bounds include the outer scenery, forests, villages, abandoned/unfinished frames, bridges and gaps. Classic outdoor maps are densely populated with real colliding outer-ring hangars, unfinished shells, covered pavilions, arches, container rows and field barns; backdrop scatter skips structural footprints. Tiny House and Tiny Flat have open windows and exterior doors (plus interior doorways) passable for tiny whoops, with extended exterior bounds. Pad at `(0, 0)` facing north (`-Z`) except the two indoor spawns and the four runway starts. Indoor maps are gated to multirotors; the four 10×10 km maps are gated to winged aircraft. Tiny whoops bounce off obstacles instead of resetting on collision.
- **Races (15, all 3 laps):** Apron Sprint, Container Run, Foundry Loop, Foundry Nationals (20-gate MultiGP-style circuit with hairpins, esses and a slalom finish) on Foundry Yard; Quay Dash, Stack Slalom, Harbor Long Haul (Harbor Terminal); Plaza Circuit (Metro Plaza); Cedar Park Loop (Cedar Park); Freight Run (Freight Depot); Deck Dash (Parking Deck); Ruin Run (Ruin Works); Valley Run (Alpine Valley), Mesa Run (Desert Mesa) and Village Loop (Suburb Village). The three large-gate courses are open to wings; the Races screen filters the track list for the selected aircraft.
- **Flight School:** Throttle & Hover, Precision Rings, Heading Control, Coordinated Turns, Acro Roll & Flip, First Lap. All are unlocked from the start; lessons use Foundry Yard's training apron and the default multirotor.
- **Visuals, weather and signal:** procedural textures/materials, terrain detail and mountain relief, layered animated clouds and cloud shadows, per-map weather presets (clear, rain, snow, storm, fog/cloud cover), rain/snow particles, lightning and wet atmosphere, and deterministic wind/turbulence. A post-process signal pipeline renders a clean digital HD link or an NTSC analog feed; weak/critical/lost links add noise/dropouts and HUD warnings, automatic failsafe/return-to-home is disabled for now (`FAILSAFE_ENABLED = false`), and F3 exposes link obstruction and wind/turbulence telemetry.
- **Flight realism:** wind-relative multirotor/wing aerodynamics, propeller advance-ratio thrust loss, Acro PI rate tracking with inertia/coasting and roll-bank turn coupling, wing coordination/adverse yaw, turbulence torques/thermals and stall buffet, all covered by 45-aircraft stability sweeps.
- **Stack:** Vite + React + TypeScript (strict), Three.js, `@dimforge/rapier3d-compat` (static collision sweeps only), Zustand (UI/settings only), Zod (persisted/imported data). No server API, accounts, analytics, CDN, web fonts, external models/textures/audio, or runtime network requests.

## Local development

Requires Node 20+ and npm.

```sh
npm ci
npm run dev        # Vite on http://127.0.0.1:5173
```

Production preview and checks:

```sh
npm run build
npm run preview    # http://127.0.0.1:4173
npm run typecheck
npm run test       # Vitest: flight, race, input, lesson, storage, collision, track-corridor tests
npm run test:e2e   # Playwright against the production preview on 127.0.0.1:4173
```

Install Playwright Chromium once if needed: `npx playwright install chromium`. The e2e suite injects a standards-shaped mutable fake gamepad through `navigator.getGamepads` only in test initialization; it uses Chromium software rendering flags for headless WebGL2.

## Controls and flight behaviour

### Keyboard fallback

Keyboard flight is always available when no calibrated radio source is valid. Flight keys are ignored while a form field has focus, and default scrolling is prevented only during active flight.

| Input | Action |
| --- | --- |
| `W` / `S` | Adjust held throttle setpoint at 1.0 full-scale per second |
| `A` / `D` | Yaw left / right |
| Arrow keys | Roll and pitch with a 0.15 s ramp to full and 0.10 s return to centre |
| `Space` | Arm (fresh off→on press, throttle below 5%); wings hand-launch when armed and throttle is raised |
| `M` | Cycle flight mode when no radio mode binding exists |
| `V` | Cycle to the next compatible aircraft in flight (blocked in School; see aircraft rules below) |
| `R` | Safe reset to pad/spawn, disarmed |
| `C` | Cycle camera (FPV → Chase → Ground → Overview) |
| `Esc` | Pause (freezes simulation, disarms) |
| `H` | Open Settings via Pause |
| `F3` | Toggle display-only debug overlay (FPS, draw calls, triangles, sim steps, position) |

Keyboard controls are disabled while paused, while a modal is open, or outside an active flight. The same aircraft can also be selected in flight from the top-right **Aircraft** selector. Swapping preserves the current pose, race progress and battery state but is rejected for incompatible aircraft: School always uses the default multirotor; wings are rejected on indoor maps and on tracks without large gates; wing races require every gate `scale >= 4`; the four 10×10 km maps accept fixed-wing aircraft only (entering one with a multirotor falls back to TBS Chupito and updates the stored selection).

### Flight model

- Fixed simulation step `dt = 1/120 s`, maximum 6 steps per animation frame, excess backlog dropped. Inputs are sampled once per animation frame and held across that frame's fixed steps. Paused simulation does not step.
- Every catalog aircraft carries its own mass, max thrust, inertia, drag and camera mount. Multirotor translational drag scales with mass and propeller load; angular drag is inertia-scaled and damped, with a finite-state guard after integration.
- Multirotor allocation builds a 4×4 mix matrix from arm geometry and yaw reaction torque (`kYaw = 0.02 m`, alternating signs). Requested wrench `[thrust, body torque]` is solved, clamped to `[0,1]` per motor, square-rooted to motor speed, then passed through a first-order `τ = 0.03 s` motor lag. Actual force/torque comes from lagged speeds, so saturation never bypasses limits. Thrust follows the throttle curve (`maxThrustN * t²` with class-tuned TWR); battery voltage fades with load and remaining charge.
- Stick shaping after calibrated deadband: `c = (1-e)s + e*s³`, `ωcmd = R * c * (1 + S*c²)`. Defaults: roll/pitch `800°/s`, yaw `600°/s`, super rate `0.35`, expo `0.55`. Ranges: roll/pitch rate 300–1200 (step 25), yaw rate 200–900 (step 25), super rate 0–1 (step 0.05), expo 0–1 (step 0.05), deadband default 0.04.
- **Acro:** direct rate mode. Positive roll rolls right, forward pitch pitches the nose down, positive yaw yaws right.
- **Angle:** roll/pitch use the same expo curve to target up to 50° tilt (super rate not applied); current heading is kept rather than snapping yaw; yaw uses `ωcmd`; attitude error is driven to zero at gain `10 s⁻¹`, capped at `600°/s`.
- **Horizon:** blends self-levelling toward Acro with `w = 1 - smoothstep(0.60, 0.90, √(rollRaw² + pitchRaw²))`; yaw is always direct rate.
- Rate tracking uses `τdes = I * 20 * (ωcmd − ω) + drag compensation`, then allocation; wings additionally use damping feed-forward and inertia-scaled surfaces.
- **Wings:** hand-launched when armed; a 12° launch-assist climb holds until trim airspeed, then normal aero lift, drag, stall and control-surface response take over. Angle/Horizon/Acro behave analogously, airspeed and stall are shown in the HUD, and belly landings are classified as safe or crash. Wing rates use the same expo shaping without super-rate expansion.
- Terrain is analytic through `src/sim/terrain.ts` and per-map recipes in `src/content/terrain.ts`: `heightAt`, `waterAt`, `groundAt`, `slopeRadAt` and `surfaceAt`; colliders are lifted onto the sampled surface and a collision sphere is swept from previous to current centre against Rapier static colliders each step. Resting centre follows the aircraft's collision radius above the local ground; downward velocity is clamped and horizontal motion damped. Touching water crashes. Obstacles and gate frames crash ordinary aircraft; **whoop-class** aircraft bounce off geometry and bounds (and rebound from hard ground impacts) without resetting or disarming.
- Link quality is simulated by `src/sim/link.ts`: horizontal distance from the radio home point (spawn, antenna 1.6 m high), aircraft `linkRangeM`, line-of-sight sampling through the terrain heightfield, RSSI, distance and status (`strong`/`fair`/`weak`/`critical`/`lost`) are fed into Run telemetry and the FPV OSD.
- Gate crossing is analytic and ordered: behind→front plane crossing inside the aperture inset by the aircraft radius, scaled by each gate's `scale` (large-gate courses use 6 m frames). Reverse, wrong-order, or outside-aperture crossings do nothing.
- Free Flight, Race and School crash/OOB resets are disarmed at the map start/pad or lesson spawn after a 0.6 s crash fade. Flight input is locked during fade; race time keeps running. The race reset clears only the current lap's gate progress and keeps completed laps and elapsed time.
- Manual Reset and leaving Pause apply the same safe reset immediately:
  - **Free Flight:** map start, disarmed.
  - **Race:** pad, current-lap gate progress cleared, completed laps and elapsed race time kept. A running countdown returns to ready because the drone is disarmed.
  - **School:** lesson spawn with lesson progress cleared.
  - Pause Resume never leaves an airborne disarmed drone; a fresh arm is required.
- Simulation state never lives in React or Zustand. The loop owns state and writes only changed HUD fields imperatively.
- Render interpolates between previous/current transforms. Camera smoothing is visual only and never fed back into physics.

### Aircraft catalog and free flight

- **Free Flight:** choose any of the 16 maps and any compatible aircraft, spawn on the pad, no gates or timer. The HUD shows mode, armed state, throttle, speed, altitude, camera hint and camera mode; wings add airspeed and stall indicators. In the FPV camera a dedicated monospace OSD shows link quality, RSSI, distance, battery voltage/percent, timer, altitude, speed and throttle, with warnings for weak/critical/lost link or blocked line of sight; other cameras use the corner telemetry list. The top-right **Aircraft** selector (or `V`) swaps aircraft in flight while preserving pose, race and battery state. Indoor maps reject wings; 10 km plane maps reject multirotors. The Free Flight menu groups the four 10×10 km fixed-wing maps in a separate plane section with disabled Start buttons and a hint until a wing is selected.
- **Races:** select a map and one of the 15 tracks. Wing-eligible races are the three large-gate courses (Valley Run, Mesa Run, Village Loop); the Races screen filters to compatible tracks. Foundry Nationals is a 20-gate circuit designed around MultiGP-style elements: a start straight, technical corners, esses and a slalom finish, all corridor-checked. Entering shows the map and pad with `Arm with throttle low`. A 3.0 s countdown starts only when armed with throttle low and cancels back to ready if disarmed. At zero the accumulated simulation clock starts. Gates must be passed in route order; the last route gate completes a lap and resets the next-gate index. After lap 3 the result freezes with total time, each lap, best lap, and whether total/best lap are personal bests. Completed runs update local records immediately. Pause freezes physics and clock; Resume is a safe reset that keeps elapsed time and completed laps but clears current-lap gate progress (and returns a running countdown to ready).
- **Flight School:** all lessons run on Foundry Yard's training apron with lesson-only rings/gates and the default multirotor. Each has an instruction card, live objective checklist, hold progress, timer and Retry/Exit. Courses/rings are not present in other modes. Lesson validation details:
  - **Throttle & Hover:** armed, rise above 1.2 m, stay 1.2–2.5 m within 1.5 m horizontally of the pad with total speed <0.5 m/s and vertical speed <0.3 m/s for 3.0 continuous seconds.
  - **Precision Rings:** four 1.8 m rings (centre 2.2–3.4 m high, 11.7–12.2 m spacing, clear approach). In order, stay within 0.6 m of each ring centre at <1.0 m/s for 0.5 s.
  - **Heading Control:** maintain 1.5–3.5 m altitude; hold 90°, 180°, 270° clockwise from the initial heading within ±10° for 0.6 s each, in order.
  - **Coordinated Turns:** pass the five-gate oval in order once without crashing, using the pilot's current mode.
  - **Acro Roll & Flip:** mode locked to Acro. Reach 1.5 m, complete an inverted roll (body right vector Y < −0.7), upright recovery (body up Y > 0.95 and |ω| < 0.5 for 0.5 s), inverted pitch flip (body forward Y < −0.7), and final upright recovery. Keep altitude 1–6 m from first reaching 1.5 m until final recovery; leaving the band clears maneuver progress. A crash restarts the lesson.
  - **First Lap:** complete one lap of the five-gate school circuit; the successful lap time is recorded as the best lap.
  - Lessons 1–5 store completion time; lesson 6 stores best lap time.

### Settings and pause

Settings opens from the main menu or from Pause (`Esc`, then Settings, or `H`). Opening Settings from flight pauses and disarms first. Tabs: Controls, Flight, Camera, Video, Display, Audio. Settings apply live except flight rate curves, which take effect on the next arm. Flight includes Wind and turbulence toggles (both enabled by default; disable for calm practice). Camera settings: FPV (FOV 60–140°, tilt 0–70°), Chase (1–8 m damped follow), Ground and Overview. Video: Low/Medium/High presets (procedural texture size, terrain detail, cloud/weather density, signal target scale, shadow map size, antialiasing, DPR cap), render scale 50–125%, shadows toggle, and Signal mode (Digital clean HD or NTSC analog low-res with scanlines, chroma bleed and weak-signal noise); default Medium with shadows and antialiasing on at 100% scale, DPR cap 2. Display toggles HUD hints, stick overlay, next-gate marker and OSD (in FPV the OSD toggle shows/hides the dedicated FPV OSD with link quality, RSSI, distance, battery, timer and flight data; in other cameras it shows/hides the corner telemetry list). Audio has master (default 70%), motors/wind (60%), cues (60%) and mute; all sounds are synthesized with Web Audio after the first interaction (motor tone, wind, gate/lap/finish/lesson chimes, crash thud, countdown beeps). No music files.

Pause is a focus-trapped modal with Resume, Reset, Settings and Exit to Menu. Resume is a safe reset as described above. Reset applies the safe reset immediately and leaves the simulation paused/disarmed. Auto-pause occurs on window blur, page hidden, radio disconnect, or WebGL context loss (context loss offers reload). Dialogs trap focus, close with `Escape`, and return focus to the next dialog or the canvas.

If WebGL2 or Rapier fails to initialize, a full-screen recovery message appears; there is no software-rendered fallback. Lost WebGL context pauses/disarms and offers Reload.

## USB radio setup (USB Joystick / HID mode)

ROTORFIELD uses the browser **Gamepad API only**. No raw WebHID parser is implemented. Your radio must expose a **USB Joystick/HID device** to the OS/browser. Radios or receivers that expose only vendor HID/CRSF are out of scope.

1. Put the radio in **USB Joystick / HID mode** and connect it over USB.
2. Open the deployed HTTPS origin (or `http://127.0.0.1:5173` locally) in Chromium or Firefox and keep the page focused. Browsers may expose a pad only after its first stick movement or button press.
3. Firefox requires a secure context for the Gamepad API — use the HTTPS deployment or localhost. Chromium is more permissive on plain LAN HTTP, but use HTTPS for consistency.
4. Open **Settings → Controls**. The controller status pill/card shows No controller, Needs calibration, Connected or Disconnected. Select the active controller if more than one is detected.
5. Click **Setup radio** (or **Recalibrate**). The guided wizard shows live raw bars:
   - Four axes in order: throttle (low→high), yaw (left→right), pitch (forward→back), roll (left→right). Move the full range, wait for the raw travel to reach at least 0.80, then click **Capture axis**. Centre and release the stick; averaging does not start automatically. Once the stick is near the captured midpoint, click **Capture centre** and hold still for 1.2 s. Moving off centre cancels the average; **Restart axis** returns to the sweep step.
   - ARM binding: put ARM off and hold still, then flip/press ARM on. A button or two-position axis is accepted. It must not reuse a stick axis.
   - Flight mode (optional): Skip (M key cycles mode), a momentary cycle button (cycles Acro → Horizon → Angle), or a three-position axis captured at Acro, Horizon and Angle positions (values at least 0.5 apart). The momentary option accepts a fresh press or a 0.25 s hold and shows the pressed button indexes reported by the browser. If chosen by mistake, **Use 3-position switch** or **Back to flight-mode choices** switches without restarting calibration; the axis steps also offer **Back to flight-mode choices**.
   - Axis reuse, short travel, shared ARM/mode controls and too-close mode positions are rejected inline. Cancelling, closing the dialog or disconnecting the radio during calibration keeps the previously stored profile.
6. **Save Profile**. Saving requires all four axes and ARM; flight mode is optional. The profile is keyed by the gamepad `id` string, stored in this browser, and loaded automatically on reconnect.
7. **Edit Profile** (Settings → Controls, with a saved profile) changes a stored profile without resweeping the sticks:
   - **Axis direction**: tick Reverse for Throttle, Yaw, Pitch or Roll. Throttle reverse swaps low/high; the other reverses swap stick direction. Each axis keeps its captured travel and centre.
   - **Axis centres**: move a stick to its neutral midpoint (throttle is not spring-centred, so centre it manually) and click **Centre axis** on its row. The current reading is averaged for 1.2 s and replaces only that axis's `rawCentre`; captured endpoints, Reverse and other axes stay unchanged. Moving outside the allowed centre band or disconnecting cancels with an inline error; Cancel centre stops without changing the centre. **Save Profile** applies the new centre on the next arm or resume.
   - **Buttons**: click Assign/Reassign ARM button or Assign/Reassign mode button, then press that controller button. A fresh press is captured; a button already used by the other control is rejected inline. Use M key clears the flight-mode button binding. Axis switch bindings are preserved unless replaced; use Recalibrate to bind a different switch.
   - **Cancel** discards edits; **Save Profile** validates bindings, bumps the profile and applies on the next arm or resume. An active run is disarmed when its profile changes.
8. Entering a flight disarms the drone. Arming requires a fresh ARM off→on edge with throttle below 5%. If the radio's ARM is already on at entry/resume, release it first. A bound three-position mode switch selects the mode on entry and updates as it moves; a bound cycle button starts at the default mode and advances on each press; with no mode binding, `M` cycles modes.
9. Disconnecting (absent from `navigator.getGamepads()` for 0.25 s) cancels calibration, pauses and disarms a flight, and retains the stored profile. Reconnect re-applies it; Resume still performs the safe pad reset.

Debug note: the Gamepad API is sampled once per animation frame. No raw HID or timers are used for radio input.

### RadioMaster T8L note

The RadioMaster T8L appears as `RadioMaster Joystick (Vendor: 03eb Product: 6200)`. In normal USB **Joystick** mode it sends only **channels 1–8** to the PC. Its default SD and SA momentary buttons are on **CH9 and CH10**, so they are not present in `navigator.getGamepads()` and cannot be registered by any browser simulator until they are remapped into channels 1–8. The calibration screen reports `N axes · M buttons exposed`, pressed button indexes, and shows a T8L warning when this VID/PID is detected.

- Configure while powered off: hold **M + Power** to enter VCP mode, connect USB-C, open `https://radiomaster-rc.github.io/RM-Web-Page/Connection.html` in Chromium/Edge, connect the radio, and move SD/SA into an exposed channel slot in Channel Setup (a common workaround is swapping SB and SD). Save and disconnect.
- For simulator use, power off and start normally with **Power only** (not M+Power), then connect USB-C; VCP mode is configuration-only and does not present the simulator joystick.
- SB and SC are 3-position switches; SE is 2-position; SA/SD are momentary but can be configured as Click/Single/Double in the Web UI. Depending on firmware/browser, exposed switches can appear as **axes**, not buttons. ARM supports a 2-position axis switch; flight mode supports a 3-position axis switch. A momentary flight-mode cycle requires a real exposed Gamepad button.
- In calibration, choose **Three-position switch** for SB/SC (or a remapped switch axis), and **Capture centre** explicitly for each stick.

### Physical-radio acceptance checklist

A synthetic gamepad in automated tests is **not** a substitute for this check. On a physical workstation with a real radio:

1. Put the radio in USB Joystick/HID mode, connect it over USB, focus Chromium/Firefox on `https://192.168.178.238/` (after trusting the local CA below). For a T8L, remap SD/SA into channels 1–8 first if those buttons are needed (see the T8L note above).
2. Complete calibration: full travel on throttle/yaw/pitch/roll, ARM switch, and (if present) mode switch.
3. Arm and hover in Free Flight. Verify rolls, pitch, yaw, throttle and mode switch respond in the correct directions.
4. Pause and verify disarm + safe pad reset on Resume. Unplug the radio in flight and verify auto-pause/disarm and a safe disarmed pad state. Reconnect and verify the stored profile is reapplied and a fresh arm works.

## Local data and privacy

Everything is browser-local. Keys used by the guarded storage adapter (`src/data/storage.ts`):

- `rotorfield:v1:settings`
- `rotorfield:v1:profiles`
- `rotorfield:v1:records`
- `rotorfield:v1:school`

A missing or invalid slice falls back to that slice's defaults without affecting other slices; a storage exception falls back to in-memory storage for the session and shows a non-blocking warning; quota failures are reported instead of claiming success. Records store best total and best lap per track. School progress stores completion/best time per lesson (and best lap for First Lap). Profiles are keyed by gamepad `id`.

The selected aircraft persists in `rotorfield:v1:settings` as `flight.aircraftId`; legacy `flight.droneId` values migrate on load. There are no accounts, network APIs, analytics, leaderboards, multiplayer, ghost replays, damage or progression locks. Battery voltage/fade and radio/video link quality are simulated for every aircraft. Clearing site data/browser storage resets local progress and radio profiles.

## Deployment

### Proxmox LXC, TLS and nginx

Target: unprivileged LXC `134` named `fpv-sim` on Proxmox host `root@192.168.178.41`, static `192.168.178.238/24`, gateway `192.168.178.1`, bridge `vmbr0`, 2 cores, 2048 MiB RAM, 512 MiB swap, 8 GiB rootfs on `local-lvm`, `onboot=1`, no nesting, CT firewall entry off. Only `nginx`, `openssl`, `ca-certificates` and `curl` are installed in the CT.

Artifacts live in `deploy/host/`:

- `provision.sh` — idempotent preflight, CT creation, packages, directories, TLS setup, nginx config, renewal timer. It stops without changes if preconditions fail (PVE firewall enabled, CT 134 has wrong hostname/IP, another guest uses `.238`, initial `.238` responds to ping or has a real neighbour entry, template/storage missing). Re-running reuses an existing CT/CA and never regenerates the CA.
- `ct-tls.sh` — creates `ROTORFIELD Local CA` (RSA 4096, 10 years, CA:TRUE keyCertSign/cRLSign) only once; issues a 397-day RSA-2048 leaf with CN/SAN `IP:192.168.178.238`, serverAuth EKU and keys at mode `0600`; copies only the public CA to `/srv/rotorfield/public/rotorfield-ca.crt`.
- `nginx.conf`, `headers.conf` — port 80 serves `/rotorfield-ca.crt` and returns `308` to HTTPS for every other request. Port 443 serves `/srv/rotorfield/current` with SPA fallback, immutable one-year caching for hashed `/assets/`, no-cache for `index.html`, gzip, `application/wasm`, TLS 1.2/1.3 only, and `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and the required CSP (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`).
- `rotorfield-renew-cert` + `.service` + `.timer` — weekly systemd timer. Renews the leaf only when less than 30 days remain, using the existing CA key via `openssl x509 -req`, verifies chain/SAN, validates with `nginx -t`, reloads nginx, and restores the old leaf if validation/reload fails. It refuses to regenerate or replace the CA.

Initial provisioning (once; safe to re-run):

```sh
scp -r deploy/host root@192.168.178.41:/root/rotorfield-deploy/
ssh root@192.168.178.41 'bash /root/rotorfield-deploy/host/provision.sh'
```

The script prints the CA SHA-256 fingerprint. Current deployment CA fingerprint for reference (verified after provisioning; re-provisioning keeps it):

```text
SHA256 Fingerprint=C6:81:B3:1F:2D:07:A7:E7:87:16:DB:B7:40:A8:A0:F8:74:33:64:47:0A:A6:2B:DC:90:AC:BD:65:DB:0E:C2:07
```

Do not commit certificates or keys; `.gitignore` excludes `*.pem`, `*.key`, `*.crt`, `*.csr`, `*.srl`. The private CA and leaf keys remain only in `/etc/rotorfield/tls` inside the CT (directory mode 700, keys mode 600).

### Deploying a release

From the repository root:

```sh
./deploy/deploy.sh
```

The script preflights CT 134 and TLS/nginx provisioning **before uploading**, runs `npm ci` and `npm run build`, tars `dist/`, uploads to the Proxmox host, `pct push`es into a new UTC-stamped directory under `/srv/rotorfield/releases/`, fixes ownership/modes, atomically switches the `/srv/rotorfield/current` symlink, reloads nginx, keeps the last three releases, and smoke-tests: CA download over HTTP, 308 redirect, HTTPS root with `curl --cacert` (no `-k`), certificate SAN, hashed JS/CSS MIME types and immutable caching. No Node runtime is required in the CT.

If preflight fails, no upload happens. If smoke tests fail, the script exits non-zero; inspect the release and roll back if needed.

### GitHub Pages

`.github/workflows/pages.yml` builds the same client-only site and publishes `dist/` to the `gh-pages` branch, which GitHub Pages serves as a branch source. Vite selects base `/fpvsim/` when `GITHUB_ACTIONS=true` (local builds and the CT deployment use `/`), and `public/.nojekyll` keeps pages assets intact. GitHub Pages must be enabled once for the repository with the **`gh-pages` branch** as the source; the workflow's `GITHUB_TOKEN` can push the branch but cannot create the Pages site itself (GitHub requires a personal token or repo-admin action for `enablement`). Publishing requires push credentials for `origin`.

### Rollback

List releases and point `current` at the previous UTC-stamped release atomically:

```sh
ssh root@192.168.178.41 'pct exec 134 -- ls -1dt /srv/rotorfield/releases/*/'
ssh root@192.168.178.41 "pct exec 134 -- bash -c 'set -euo pipefail
  ln -sfn /srv/rotorfield/releases/<PREVIOUS_RELEASE> /srv/rotorfield/.current.new
  mv -Tf /srv/rotorfield/.current.new /srv/rotorfield/current
  nginx -t
  systemctl reload nginx'"
```

Rollback never regenerates the CA or TLS keys. Use the same smoke checks (`curl --cacert`) after switching.

## Downloading and trusting the local CA

The CA certificate is available over HTTP for enrollment only:

```sh
curl -fsS http://192.168.178.238/rotorfield-ca.crt -o rotorfield-ca.crt
openssl x509 -in rotorfield-ca.crt -noout -fingerprint -sha256
```

Compare the fingerprint with the value printed by provisioning. Trusting the local CA is a **one-time per pilot machine and per browser trust store** step. Certificate-warning bypassing (`-k` or browser "proceed anyway") is not an accepted deployment mode. Browsers and OS stores are separate, so each must import the CA.

- **Debian/Ubuntu system store:** `sudo cp rotorfield-ca.crt /usr/local/share/ca-certificates/rotorfield-local-ca.crt && sudo update-ca-certificates` (then restart the browser).
- **Fedora/RHEL:** copy to `/etc/pki/ca-trust/source/anchors/rotorfield-local-ca.crt` and run `sudo update-ca-trust`.
- **Chromium/Chrome on Linux (NSS):** use the browser's certificate manager (Settings → Privacy and security → Security → Manage certificates → Authorities → Import, trust for websites) or NSS `certutil`:

  ```sh
  certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n "ROTORFIELD Local CA" -i rotorfield-ca.crt
  ```

- **Firefox:** Settings → Privacy & Security → View Certificates → Authorities → Import `rotorfield-ca.crt`, tick "Trust this CA to identify websites" (Firefox uses its own NSS store, separate from Chromium/OS).
- **macOS:** import into Keychain Access, open the certificate, set "When using this certificate" to Always Trust (or use `security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain rotorfield-ca.crt`).
- **Windows:** import into `certmgr.msc` → Trusted Root Certification Authorities (or `certutil -addstore -f Root rotorfield-ca.crt`).

After trusting the CA, verify without `-k`:

```sh
curl --cacert rotorfield-ca.crt https://192.168.178.238/
openssl s_client -connect 192.168.178.238:443 -CAfile rotorfield-ca.crt </dev/null
```

Open `https://192.168.178.238/` in the browser, check `window.isSecureContext === true` (required for Firefox's Gamepad API), and complete a keyboard takeoff (`Space` to arm, hold `W` to raise throttle) or radio takeoff before relying on the deployment.

## Verification commands

```sh
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

- Unit tests (274 across 34 files) cover deterministic flight, hover drift after spool-up, Acro rate step response (90% in 100–180 ms, ≤10% overshoot), Angle recovery from 30° tilt, Horizon blend, motor saturation/thrust limits, terrain/water contact and crashes, link quality/LOS/RSSI and Run link integration, tiny-whoop bounce and ordinary collisions, tiny-house/tiny-flat window and exterior-door pass-through (including a live whoop flying out a window), covered-pavilion and double-ended outer-hangar fly-through, ordered/reverse/out-of-order/high-speed tunnelled gates, lap 3 timer freeze, crash fade and current-lap progress clearing, safe pause reset, per-class TWR/hover/top-speed bounds, 45-aircraft catalog integrity, wing launch/aero/stall/landing/stability, wind/turbulence and Acro/wing realism bounds, signal degradation/NTSC sizing/pulse gating, procedural textures/materials/clouds/weather/terrain patch/water/atmosphere/ground paths, deterministic property regressions across all 16 maps, procedural wing/fuselage/propeller geometry and loft bounds, radio axis normalization/deadband/inversion, T8L VID/PID detection and exposed-button counts, profile axis reversal editing, calibration rejection and bindings, ARM edge rules, disconnect/reconnect, keyboard fallback, lesson validators, scaled gate bisectors and corridor clearance on all 15 tracks.
- Playwright (20 tests) covers menu boot with no console errors/non-origin requests, full calibration wizard and profile reload persistence, Edit Profile axis reversal, ARM/mode button reassignment (including duplicate-button rejection), cancellation, persisted flight use of reassigned buttons, cancel/disconnect during recalibration keeps old profile, free-flight takeoff + pause/resume safe reset, radio disconnect auto-pause and reconnect profile restoration, race countdown/arm rules/pause freeze/safe resume, school lesson checklists and Acro lock, settings tabs/edit/persist/reset, 45-model aircraft selector persistence, wing hand-launch and `V` in-flight swap, sixteen-map/fifteen-track/indoor-and-fixed-wing-gating/wing-race flow, menu/map-card count and Granite Ridge facts at 1280×720 and 1440×900, FPV OSD visibility and camera-class switching, Digital/NTSC signal mode switching and analog HUD styling, all 16 map overview screenshots under the 250 draw-call budget, four 10×10 km plane-map loads (including Granite Ridge wing spawn), weather/settings hints, representative aircraft-model chase/FPV sweep, and corrupt storage recovery.
- Visual checks use the `F3` debug overlay; all 16 map overviews were captured at 1440×900 on the Medium preset with zero console/page errors and every scene remains far below the 250 draw-call budget (measured roughly 60–105 calls across maps). The aircraft-model sweep captures all five wings and one representative per multirotor class in Chase at 1280×720 and verifies the FPV own-model hidden state. The F3 debug line includes `own model visible|hidden` as display-only confirmation.
- Manual/deployed checks: the Proxmox CT, CA download, certificate SAN (`IP Address:192.168.178.238`), valid HTTPS via `curl --cacert`, hashed asset MIME/cache headers, nginx + renewal timer enabled, restart persistence, and a clean browser profile with the CA imported loading `https://192.168.178.238/` with `window.isSecureContext === true` and a keyboard-controlled takeoff.

Physical USB-radio acceptance (real hardware) is a release-gate check that must be performed on a workstation with an actual FPV radio in USB Joystick/HID mode; see the checklist above.
