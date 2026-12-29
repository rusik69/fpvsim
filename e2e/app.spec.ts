import { expect, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import {
  LOW_SETTINGS,
  PAD_ID,
  armWithRadio,
  assertCleanDiagnostics,
  attachDiagnostics,
  hudText,
  installFakeRadio,
  setPad,
  timerSeconds,
  waitGameReady,
  waitRaf
} from './helpers';

test.describe('ROTORFIELD core flows', () => {
  test('menu loads cleanly with no errors or non-origin requests', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page).toHaveTitle(/ROTORFIELD/);
    await expect(page.locator('h1').first()).toContainText('ROTORFIELD');
    await expect(page.getByRole('button', { name: /Free Flight/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Races/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Flight School/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Settings/ })).toBeVisible();
    await expect(page.locator('.menu-lead')).toContainText(
      'Sixteen maps, fifteen timed tracks, six flight-school lessons and 45 aircraft'
    );
    await expect(page.getByTestId('controller-pill')).toContainText('No controller');
    await expect(page.getByText('Track Editor')).toHaveCount(0);
    const noticeDisplay = await page.locator('.desktop-notice').evaluate((el) => getComputedStyle(el).display);
    expect(noticeDisplay).toBe('none');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await assertCleanDiagnostics(diag);
  });

  test('calibration wizard completes four axes, ARM and three-position mode, and profile survives reload', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, { seedProfile: false, seedSettings: false });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('controller-pill')).toContainText('needs calibration');
    await page.getByTestId('controller-pill').click();
    await page.waitForSelector('.settings-modal');
    await expect(page.getByTestId('controller-status-card')).toContainText('Needs calibration');
    await page.getByRole('button', { name: /Setup radio/ }).click();
    await page.waitForSelector('.calibration-modal');
    const waitCal = async (text: string) => {
      await page.waitForFunction(
        (t) => document.querySelector('.calibration-modal')?.textContent?.includes(t),
        text,
        { timeout: 15000 }
      );
    };
    const waitAxis = async (axis: number, value: number, travel: number) => {
      await page.waitForFunction(
        ([a, v, tr]) => {
          const modal = document.querySelector('.calibration-modal');
          if (!modal) return false;
          const rows = Array.from(modal.querySelectorAll('.cal-axis-row'));
          const txt = rows[a]?.querySelector('.cal-axis-value')?.textContent ?? '';
          if (!txt || Math.abs(parseFloat(txt) - v) > 0.03) return false;
          const small = modal.querySelector('.cal-small')?.textContent ?? '';
          const m = small.match(/Raw travel ([0-9.]+)/);
          return m ? parseFloat(m[1]) >= tr - 0.02 : false;
        },
        [axis, value, travel] as [number, number, number],
        { timeout: 8000 }
      );
    };
    await waitCal('Step 1 of 4 · Axis: THROTTLE');
    // Throttle: baseline is low (-1), sweep to high (+1), capture, centre at 0.02.
    await setPad(page, { axes: { 1: 1 } });
    await waitAxis(1, 1, 2);
    await page.getByRole('button', { name: 'Capture axis', exact: true }).click();
    await waitCal('Centre and release all sticks');
    const captureCentreButton = page.getByRole('button', { name: 'Capture centre', exact: true });
    await expect(page.getByRole('button', { name: 'Restart axis', exact: true })).toBeVisible();
    await expect(captureCentreButton).toBeDisabled();
    await setPad(page, { axes: { 1: 0.02 } });
    await expect(captureCentreButton).toBeEnabled();
    await captureCentreButton.click();
    await waitCal('Hold still for 1.2 s');
    await waitCal('Step 2 of 4 · Axis: YAW');

    const sweepAxis = async (axis: number, centerVal: number, nextText: string) => {
      await setPad(page, { axes: { [axis]: -1 } });
      await waitAxis(axis, -1, 1);
      await setPad(page, { axes: { [axis]: 1 } });
      await waitAxis(axis, 1, 2);
      await page.getByRole('button', { name: 'Capture axis', exact: true }).click();
      await waitCal('Centre and release all sticks');
      await expect(captureCentreButton).toBeDisabled();
      await setPad(page, { axes: { [axis]: centerVal } });
      await expect(captureCentreButton).toBeEnabled();
      await captureCentreButton.click();
      await waitCal(nextText);
    };
    await sweepAxis(0, 0.01, 'Step 3 of 4 · Axis: PITCH');
    await sweepAxis(2, 0, 'Step 4 of 4 · Axis: ROLL');
    await sweepAxis(3, -0.01, 'Flip ARM ON now.');
    // ARM two-position switch axis 4 off -> on.
    await setPad(page, { axes: { 4: 1 } });
    await waitCal('Flight-mode control (optional)');
    // Start on the momentary-button choice, then switch directly to the 3-position switch.
    await page.getByRole('button', { name: 'Momentary cycle button' }).click();
    await waitCal('Press the mode-cycle button once.');
    await expect(page.getByTestId('cal-pressed-buttons')).toContainText('none');
    await page.getByRole('button', { name: 'Use 3-position switch' }).click();
    await waitCal('Move the mode switch to ACRO');
    await setPad(page, { axes: { 5: -1 } });
    await page.getByRole('button', { name: /Capture Acro/ }).click();
    await waitCal('Move the mode switch to HORIZON');
    await setPad(page, { axes: { 5: 0 } });
    await page.getByRole('button', { name: /Capture Horizon/ }).click();
    await waitCal('Move the mode switch to ANGLE');
    await setPad(page, { axes: { 5: 1 } });
    await page.getByRole('button', { name: /Capture Angle/ }).click();
    await waitCal('Calibration captured.');
    await page.getByRole('button', { name: 'Save Profile' }).click();
    await page.waitForSelector('.calibration-modal', { state: 'detached' });
    const summary = page.getByTestId('binding-summary');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('Throttle A1');
    await expect(summary).toContainText('Yaw A0');
    await expect(summary).toContainText('Pitch A2 inv');
    await expect(summary).toContainText('Roll A3');
    await expect(summary).toContainText('ARM A4');
    await expect(summary).toContainText('Mode 3-pos A5');
    const stored = await page.evaluate(() => ({
      profiles: JSON.parse(localStorage.getItem('rotorfield:v1:profiles') ?? '[]'),
      settings: JSON.parse(localStorage.getItem('rotorfield:v1:settings') ?? '{}')
    }));
    expect(stored.profiles).toHaveLength(1);
    expect(stored.profiles[0].deviceId).toBe(PAD_ID);
    expect(stored.settings.controls.activeDeviceId).toBe(PAD_ID);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('controller-pill')).toContainText('Controller ready');
    await page.getByTestId('controller-pill').click();
    await expect(page.getByTestId('binding-summary')).toContainText('Throttle A1');
    await expect(page.getByTestId('binding-summary')).toContainText('Mode 3-pos A5');
    await assertCleanDiagnostics(diag);
  });

  test('edit profile centers and reverses axes and reassigns ARM and mode buttons', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('controller-pill').click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.waitForSelector('.profile-editor-modal');
    await expect(page.getByTestId('profile-arm-binding')).toContainText('Switch axis A4');
    await expect(page.getByTestId('profile-mode-binding')).toContainText('3-position switch A5');

    // Cancel discards edits.
    await page.getByLabel('Reverse Throttle').check();
    await expect(page.getByTestId('axis-direction-throttle')).toHaveText('Axis A1 · Reversed');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForSelector('.profile-editor-modal', { state: 'detached' });
    await expect(page.getByTestId('binding-summary')).toContainText('Throttle A1');
    await expect(page.getByTestId('binding-summary')).not.toContainText('Throttle A1 inv');

    await page.getByRole('button', { name: 'Edit Profile' }).click();
    await page.waitForSelector('.profile-editor-modal');
    // An off-centre stick is rejected; a near-centre sample updates only the centre.
    await setPad(page, { axes: { 1: 0.9 } });
    await page.getByTestId('center-axis-throttle').click();
    await expect(page.getByTestId('profile-center-error')).toContainText('near its current midpoint');
    await expect(page.getByTestId('axis-center-throttle')).toHaveText('Centre 0.000');
    await setPad(page, { axes: { 1: 0.08 } });
    await page.getByTestId('center-axis-throttle').click();
    await expect(page.getByTestId('profile-center-capture')).toBeVisible();
    await expect(page.getByTestId('axis-center-throttle')).toHaveText('Centre 0.080', {
      timeout: 6000
    });
    await expect(page.getByTestId('profile-center-notice')).toContainText(
      'Throttle centre updated to 0.080'
    );
    await page.getByLabel('Reverse Throttle').check();
    await page.getByLabel('Reverse Yaw').check();
    await expect(page.getByTestId('axis-direction-throttle')).toHaveText('Axis A1 · Reversed');
    await expect(page.getByTestId('axis-direction-yaw')).toHaveText('Axis A0 · Reversed');

    // Assign ARM to button 2.
    await page.getByRole('button', { name: 'Assign ARM button' }).click();
    await expect(page.getByTestId('profile-capture')).toContainText('Press the ARM button now');
    await waitRaf(page, 3);
    await setPad(page, { buttons: { 2: { pressed: true, value: 1 } } });
    await expect(page.getByTestId('profile-arm-binding')).toHaveText('Button 2');
    await expect(page.getByTestId('profile-capture')).toHaveCount(0);
    await setPad(page, { buttons: { 2: { pressed: false, value: 0 } } });

    // Mode capture rejects the ARM button, then accepts button 3.
    await page.getByRole('button', { name: 'Assign mode button' }).click();
    await expect(page.getByTestId('profile-capture')).toContainText('Press the flight-mode cycle button now');
    await waitRaf(page, 3);
    await setPad(page, { buttons: { 2: { pressed: true, value: 1 } } });
    await expect(page.getByTestId('profile-capture-error')).toContainText('already assigned to ARM');
    await expect(page.getByTestId('profile-mode-binding')).toContainText('3-position switch A5');
    await setPad(page, { buttons: { 2: { pressed: false, value: 0 } } });
    await waitRaf(page, 3);
    await setPad(page, { buttons: { 3: { pressed: true, value: 1 } } });
    await expect(page.getByTestId('profile-mode-binding')).toHaveText(
      'Button 3 cycles Acro → Horizon → Angle'
    );
    await setPad(page, { buttons: { 3: { pressed: false, value: 0 } } });
    await page.getByRole('button', { name: 'Save Profile' }).click();
    await page.waitForSelector('.profile-editor-modal', { state: 'detached' });

    const summary = page.getByTestId('binding-summary');
    await expect(summary).toContainText('Throttle A1 inv');
    await expect(summary).toContainText('Yaw A0 inv');
    await expect(summary).toContainText('ARM B2');
    await expect(summary).toContainText('Mode cycle B3');
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('rotorfield:v1:profiles') ?? '[]')
    );
    expect(stored[0].axes.throttle.inverted).toBe(true);
    expect(stored[0].axes.throttle.rawCentre).toBeCloseTo(0.08, 4);
    expect(stored[0].axes.yaw.inverted).toBe(true);
    expect(stored[0].arm).toEqual({ kind: 'button', button: 2 });
    expect(stored[0].mode).toEqual({ kind: 'button', button: 3 });

    // Persisted reassignments work in flight: arm with button 2, cycle mode with button 3.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('controller-pill')).toContainText('Controller ready');
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await setPad(page, { axes: { 1: 1 } });
    await waitRaf(page, 3);
    await expect(page.getByTestId('hud-throttle')).toHaveText('0%');
    await setPad(page, { buttons: { 2: { pressed: true, value: 1 } } });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-armed"] .hud-value')?.textContent === 'ARMED',
      null,
      { timeout: 8000 }
    );
    await setPad(page, { buttons: { 2: { pressed: false, value: 0 } } });
    await setPad(page, { buttons: { 3: { pressed: true, value: 1 } } });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-mode"]')?.textContent?.trim() === 'ACRO',
      null,
      { timeout: 5000 }
    );
    await setPad(page, { buttons: { 3: { pressed: false, value: 0 } } });
    await assertCleanDiagnostics(diag);
  });

  test('cancelling or disconnecting during recalibration keeps the old profile', async ({ page }) => {
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByTestId('controller-pill').click();
    await page.waitForSelector('.settings-modal');
    const before = await page.evaluate(() => localStorage.getItem('rotorfield:v1:profiles'));
    await page.getByRole('button', { name: /Recalibrate/ }).click();
    await page.waitForSelector('.calibration-modal');
    await page.waitForFunction(() => document.querySelector('.calibration-modal')?.textContent?.includes('Step 1 of 4 · Axis: THROTTLE'));
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForSelector('.calibration-modal', { state: 'detached' });
    await expect(page.getByTestId('binding-summary')).toContainText('Throttle A1');
    expect(await page.evaluate(() => localStorage.getItem('rotorfield:v1:profiles'))).toBe(before);
    await page.getByRole('button', { name: /Recalibrate/ }).click();
    await page.waitForSelector('.calibration-modal');
    await page.waitForFunction(() => document.querySelector('.calibration-modal')?.textContent?.includes('Step 1 of 4 · Axis: THROTTLE'));
    await setPad(page, { connected: false });
    await page.waitForSelector('.calibration-modal', { state: 'detached', timeout: 8000 });
    await setPad(page, { connected: true });
    await expect(page.getByTestId('binding-summary')).toContainText('Throttle A1');
    expect(await page.evaluate(() => localStorage.getItem('rotorfield:v1:profiles'))).toBe(before);
  });

  test('free flight arms with the calibrated switch, rises above 0.5 m, pauses and resumes disarmed on the pad', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('controller-pill')).toContainText('Controller ready');
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    await expect(page.getByTestId('hud-mode')).toHaveText('ANGLE');
    await armWithRadio(page);
    await expect(page.getByTestId('hud-armed')).toContainText('ARMED');
    await setPad(page, { axes: { 1: 0.65 } });
    await page.waitForFunction(
      () => parseFloat(document.querySelector('[data-testid="hud-altitude"]')?.textContent ?? '0') > 0.5,
      null,
      { timeout: 15000 }
    );
    const altitudeBefore = await hudText(page, 'hud-altitude');
    expect(parseFloat(altitudeBefore)).toBeGreaterThan(0.5);
    // Pause via Esc, then resume applies the safe pad reset.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-resume"]');
    await expect(page.locator('.pause-modal')).toContainText('Resume is a safe reset');
    await page.getByTestId('pause-resume').click();
    await page.waitForSelector('.pause-modal', { state: 'detached' });
    await page.waitForFunction(
      () => parseFloat(document.querySelector('[data-testid="hud-altitude"]')?.textContent ?? '99') < 0.05,
      null,
      { timeout: 5000 }
    );
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    const altAfter = parseFloat(await hudText(page, 'hud-altitude'));
    expect(altAfter).toBeLessThan(0.05);
    await page.keyboard.press('F3');
    await expect(page.getByTestId('hud-debug')).toContainText('link q=');
    await expect(page.getByTestId('hud-debug')).toContainText('signal=digital');
    await expect(page.getByTestId('hud-debug')).toContainText('WIND');
    await expect(page.getByTestId('hud-debug')).toContainText('SIGNAL');
    await expect(page.getByTestId('hud-debug')).toContainText('TURB');
    await expect(page.getByTestId('hud-debug')).toContainText('camera fpv · own model hidden');
    await assertCleanDiagnostics(diag);
  });

  test('FPV OSD shows link telemetry and follows camera and OSD settings', async ({ page }) => {
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await expect(page.locator('.game-host')).toHaveAttribute('data-signal-mode', 'digital');
    await expect(page.locator('.hud-root')).toHaveAttribute('data-signal-mode', 'digital');
    await expect(page.getByTestId('video-loss')).toBeHidden();
    await expect(page.locator('.flight-screen')).toHaveClass(/camera-fpv/);
    await expect(page.getByTestId('fpv-osd')).toBeVisible();
    await expect(page.getByTestId('hud-osd')).toBeVisible();
    await expect(page.getByTestId('fpv-link')).toContainText('LQ 100%');
    await expect(page.getByTestId('fpv-rssi')).toContainText('RSSI');
    await expect(page.getByTestId('fpv-distance')).toContainText('DIS 0 m');
    await expect(page.getByTestId('fpv-battery')).toContainText('BAT');
    await expect(page.getByTestId('fpv-timer')).toContainText('T 00:');
    await expect(page.getByTestId('fpv-altitude')).toContainText('ALT');
    await expect(page.getByTestId('fpv-speed')).toContainText('SPD');
    await expect(page.getByTestId('fpv-throttle')).toContainText('THR');

    await page.keyboard.press('c');
    await expect(page.locator('.flight-screen')).toHaveClass(/camera-chase/);
    await expect(page.getByTestId('fpv-osd')).toBeHidden();
    await expect(page.getByTestId('hud-osd')).toBeVisible();
    await assertCleanDiagnostics(diag);
  });

  test('signal mode NTSC applies analog HUD styling, keeps video loss hidden at spawn, and persists', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, {
      seedProfile: true,
      seedSettings: true,
      settings: { ...LOW_SETTINGS, controls: { activeDeviceId: PAD_ID } }
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('tab', { name: 'Video' }).click();
    await expect(page.locator('.settings-modal')).toContainText('NTSC analog');
    await expect(page.getByTestId('video-signal-mode')).toHaveValue('digital');
    await page.getByTestId('video-signal-mode').selectOption('ntsc');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings-modal', { state: 'detached' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await expect(page.locator('.game-host')).toHaveAttribute('data-signal-mode', 'ntsc');
    await expect(page.locator('.hud-root')).toHaveAttribute('data-signal-mode', 'ntsc');
    await expect(page.getByTestId('video-loss')).toBeHidden();
    await page.screenshot({ path: 'test-results/signal-ntsc.png' });
    expect(existsSync('test-results/signal-ntsc.png')).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('tab', { name: 'Video' }).click();
    await expect(page.getByTestId('video-signal-mode')).toHaveValue('ntsc');
    await page.getByTestId('video-signal-mode').selectOption('digital');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings-modal', { state: 'detached' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await expect(page.locator('.game-host')).toHaveAttribute('data-signal-mode', 'digital');
    await expect(page.locator('.hud-root')).toHaveAttribute('data-signal-mode', 'digital');
    await expect(page.getByTestId('video-loss')).toBeHidden();
    await assertCleanDiagnostics(diag);
  });

  test('new maps and races appear and load', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('.menu-stats')).toContainText('16');
    await expect(page.locator('.menu-stats')).toContainText('15');
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await expect(page.locator('.map-card')).toHaveCount(16);
    await expect(page.getByTestId('start-free-metro-plaza')).toBeVisible();
    await expect(page.getByTestId('start-free-granite-ridge')).toBeVisible();
    await expect(page.getByTestId('start-free-alpine-valley')).toBeVisible();
    await expect(page.getByTestId('start-free-tiny-house')).toBeVisible();
    await page.getByTestId('start-free-metro-plaza').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-prompt')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-exit"]');
    await page.getByTestId('pause-exit').click();
    await page.waitForSelector('.menu-screen');
    await page.getByRole('button', { name: /Races/ }).click();
    await expect(page.locator('.track-card')).toHaveCount(15);
    await expect(page.getByTestId('track-card-plaza-circuit')).toBeVisible();
    await page.getByTestId('start-race-plaza-circuit').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-lap')).toHaveText('1/3');
    await expect(page.getByTestId('hud-next-gate')).toContainText('GATE 1');
    await assertCleanDiagnostics(diag);
  });

  test('menu and map grid show sixteen maps and Granite Ridge facts without overflow', async ({ page }) => {
    const diag = attachDiagnostics(page);
    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1440, height: 900 }
    ]) {
      await page.setViewportSize(viewport);
      await page.goto('/', { waitUntil: 'networkidle' });
      await expect(page.locator('.menu-lead')).toContainText('Sixteen maps');
      await expect(page.locator('.menu-lead')).not.toContainText('Fifteen maps');
      await expect(page.locator('.menu-stats')).toContainText('16');
      await page.getByRole('button', { name: /Free Flight/ }).click();
      await expect(page.locator('.map-card')).toHaveCount(16);
      const granite = page.locator('.map-card').filter({ hasText: 'Granite Ridge' });
      await expect(granite).toBeVisible();
      await expect(granite).toContainText('Playable bounds X ±5 km · Z ±5 km');
      await expect(granite).toContainText('Detailed alpine massif · long-range mountain flight');
      await expect(granite).toContainText('Fixed-wing aircraft only · runway spawn');
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(overflow, `${viewport.width}x${viewport.height} overflow`).toBeLessThanOrEqual(0);
    }
    await assertCleanDiagnostics(diag);
  });

  test('radio disconnect auto-pauses and reconnect restores the stored profile', async ({ page }) => {
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-harbor-terminal').click();
    await waitGameReady(page);
    await armWithRadio(page);
    await expect(page.getByTestId('hud-armed')).toContainText('ARMED');
    await setPad(page, { connected: false });
    await page.waitForSelector('[data-testid="pause-resume"]', { timeout: 8000 });
    await expect(page.locator('.pause-modal .modal-subtitle')).toContainText('radio disconnected');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-armed"] .hud-value')?.textContent === 'DISARMED',
      null,
      { timeout: 5000 }
    );
    // Reconnect while paused; profile should be reapplied and pause retained.
    await setPad(page, { connected: true });
    await waitRaf(page, 6);
    await page.waitForTimeout(300);
    await expect(page.locator('[data-testid="pause-resume"]')).toBeVisible();
    await page.getByTestId('pause-resume').click();
    await page.waitForSelector('.pause-modal', { state: 'detached' });
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    // Arming again through the calibrated switch proves the restored profile is active.
    await armWithRadio(page);
    await expect(page.getByTestId('hud-armed')).toContainText('ARMED');
  });

  test('race countdown requires armed+low throttle, freezes while paused, and resume safely resets to the pad', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, { seedProfile: true, seedSettings: true, axes: [0, -1, 0, 0, -1, 1, 0, 0] });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Races/ }).click();
    await expect(page.locator('.track-card')).toHaveCount(15);
    await expect(page.getByTestId('record-total-apron-sprint')).toHaveText('No record');
    await page.getByTestId('start-race-apron-sprint').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-lap')).toHaveText('1/3');
    await expect(page.getByTestId('hud-timer')).toHaveText('00:00.000');
    await expect(page.getByTestId('hud-next-gate')).toContainText('GATE 1');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    // High throttle: ARM edge must be rejected and countdown must not start.
    await setPad(page, { axes: { 1: 0.5, 4: -1 } });
    await waitRaf(page, 5);
    await setPad(page, { axes: { 4: 1 } });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-prompt"]')?.textContent?.includes('Throttle must be below 5%'),
      null,
      { timeout: 6000 }
    );
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('hud-countdown')).toHaveText('');
    // Low throttle + fresh arm starts 3.0 s countdown.
    await setPad(page, { axes: { 1: -1, 4: -1 } });
    await waitRaf(page, 5);
    await page.waitForTimeout(120);
    await setPad(page, { axes: { 4: 1 } });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-countdown"]')?.textContent?.trim() === '3',
      null,
      { timeout: 8000 }
    );
    await expect(page.getByTestId('hud-armed')).toContainText('ARMED');
    await expect(page.getByTestId('hud-timer')).toHaveText('00:00.000');
    // Pause freezes countdown and timer.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-resume"]');
    const pausedCountdown = await hudText(page, 'hud-countdown');
    await page.waitForTimeout(700);
    expect(await hudText(page, 'hud-countdown')).toBe(pausedCountdown);
    expect(await hudText(page, 'hud-timer')).toBe('00:00.000');
    await page.getByTestId('pause-resume').click();
    await page.waitForSelector('.pause-modal', { state: 'detached' });
    // Resume resets to the pad disarmed, cancels countdown back to ready, no airborne disarmed drone.
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('hud-countdown')).toHaveText('');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    await expect(page.getByTestId('hud-timer')).toHaveText('00:00.000');
    expect(parseFloat(await hudText(page, 'hud-altitude'))).toBeLessThan(0.05);
    // Re-arm and let countdown finish into a running clock.
    await setPad(page, { axes: { 4: -1 } });
    await waitRaf(page, 5);
    await page.waitForTimeout(120);
    await setPad(page, { axes: { 4: 1 } });
    await page.waitForFunction(
      () => {
        const t = document.querySelector('[data-testid="hud-timer"]')?.textContent ?? '';
        const p = t.split(':');
        const sec = p.length === 2 ? Number(p[0]) * 60 + Number(p[1]) : 0;
        return sec > 0.05;
      },
      null,
      { timeout: 45000 }
    );
    // Pause freezes the running clock.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-resume"]');
    const pausedTime = await hudText(page, 'hud-timer');
    expect(timerSeconds(pausedTime)).toBeGreaterThan(0.05);
    await page.waitForTimeout(600);
    expect(await hudText(page, 'hud-timer')).toBe(pausedTime);
    await page.getByTestId('pause-resume').click();
    await page.waitForSelector('.pause-modal', { state: 'detached' });
    // Running race: elapsed time and completed laps kept; drone back on pad disarmed.
    await expect(page.getByTestId('hud-prompt')).toHaveText('Re-arm with throttle low');
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    expect(parseFloat(await hudText(page, 'hud-altitude'))).toBeLessThan(0.05);
    expect(timerSeconds(await hudText(page, 'hud-timer'))).toBeGreaterThanOrEqual(timerSeconds(pausedTime) - 0.001);
    await assertCleanDiagnostics(diag);
  });

  test('flight school lessons open with the correct checklist, lock Acro, and Retry/Exit work', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, { seedProfile: true, seedSettings: true });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Flight School/ }).click();
    await expect(page.locator('.lesson-card')).toHaveCount(6);
    await page.getByTestId('start-lesson-precision-rings').click();
    await waitGameReady(page);
    await page.waitForSelector('[data-testid="lesson-panel"]');
    await expect(page.getByTestId('lesson-title')).toHaveText('Precision Rings');
    await expect(page.locator('.lesson-checks li span:last-child')).toHaveText([
      'Ring 1 — hold 0.5 s',
      'Ring 2 — hold 0.5 s',
      'Ring 3 — hold 0.5 s',
      'Ring 4 — hold 0.5 s'
    ]);
    await expect(page.locator('.lesson-instruction')).toContainText('0.6 m');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    // Arm and check the lesson timer starts.
    await armWithRadio(page);
    await page.waitForFunction(
      () => document.querySelector('[data-testid="lesson-timer"]')?.textContent !== '00:00.000',
      null,
      { timeout: 8000 }
    );
    await page.getByTestId('lesson-retry').click();
    await expect(page.getByTestId('hud-armed')).toContainText('DISARMED');
    await expect(page.getByTestId('lesson-timer')).toHaveText('00:00.000');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Arm with throttle low');
    await page.getByTestId('lesson-exit').click();
    await page.waitForSelector('.menu-screen', { timeout: 5000 });
    // Acro lesson: checklist plus locked Acro mode.
    await page.getByRole('button', { name: /Flight School/ }).click();
    await page.getByTestId('start-lesson-acro-roll-flip').click();
    await waitGameReady(page);
    await page.waitForSelector('[data-testid="lesson-panel"]');
    await expect(page.getByTestId('lesson-title')).toHaveText('Acro Roll & Flip');
    await expect(page.locator('.lesson-checks li span:last-child')).toHaveText([
      'Reach 1.5 m',
      'Inverted roll (right vector down)',
      'Upright recovery 0.5 s',
      'Inverted pitch flip (forward vector down)',
      'Final upright recovery 0.5 s · keep 1–6 m throughout'
    ]);
    await expect(page.locator('.lesson-tags')).toContainText('MODE LOCKED · ACRO');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="hud-mode"]')?.textContent === 'ACRO',
      null,
      { timeout: 5000 }
    );
    await assertCleanDiagnostics(diag);
  });

  test('settings tabs edit live, persist across reload, and Reset Settings keeps profiles', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await installFakeRadio(page, {
      seedProfile: true,
      seedSettings: true,
      settings: { ...LOW_SETTINGS, controls: { activeDeviceId: PAD_ID } }
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    for (const tab of ['Controls', 'Flight', 'Camera', 'Video', 'Display', 'Audio']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.locator('.tab-panel')).toBeVisible();
    }
    const setRange = async (selector: string, value: string) => {
      await page.locator(selector).evaluate((el, v) => {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    };
    await page.getByRole('tab', { name: 'Flight' }).click();
    await expect(page.locator('.settings-modal')).toContainText('Wind and turbulence affect flight');
    await expect(page.getByTestId('aircraft-select')).toHaveValue('geprc-vapor-d5');
    await expect(page.getByTestId('aircraft-select').locator('option')).toHaveCount(45);
    await setRange('#flight-roll-rate', '900');
    await page.locator('#weather-wind').uncheck();
    await page.locator('#weather-turbulence').uncheck();
    await page.getByRole('tab', { name: 'Video' }).click();
    await expect(page.getByTestId('video-signal-mode')).toHaveValue('digital');
    await page.getByTestId('video-signal-mode').selectOption('ntsc');
    await page.getByRole('tab', { name: 'Audio' }).click();
    await setRange('#audio-master', '55');
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('rotorfield:v1:settings') ?? '{}');
      return (
        s.flight?.rollPitchRate === 900 &&
        s.audio?.master === 55 &&
        s.weather?.wind === false &&
        s.weather?.turbulence === false &&
        s.video?.signalMode === 'ntsc'
      );
    });
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('tab', { name: 'Flight' }).click();
    await expect(page.locator('#flight-roll-rate')).toHaveValue('900');
    await expect(page.locator('#weather-wind')).not.toBeChecked();
    await expect(page.locator('#weather-turbulence')).not.toBeChecked();
    await page.getByRole('tab', { name: 'Video' }).click();
    await expect(page.getByTestId('video-signal-mode')).toHaveValue('ntsc');
    await page.getByRole('button', { name: 'Reset Settings' }).click();
    await page.getByRole('tab', { name: 'Flight' }).click();
    await expect(page.locator('#flight-roll-rate')).toHaveValue('800');
    await expect(page.locator('#weather-wind')).toBeChecked();
    await expect(page.locator('#weather-turbulence')).toBeChecked();
    await page.getByRole('tab', { name: 'Video' }).click();
    await expect(page.getByTestId('video-signal-mode')).toHaveValue('digital');
    await page.getByRole('tab', { name: 'Controls' }).click();
    await expect(page.getByTestId('binding-summary')).toContainText('Throttle A1');
    const profileCount = await page.evaluate(() => JSON.parse(localStorage.getItem('rotorfield:v1:profiles') ?? '[]').length);
    expect(profileCount).toBe(1);
    await assertCleanDiagnostics(diag);
  });

  test('aircraft catalog selector groups 45 models, persists selection and applies it to the next flight', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    const select = page.getByTestId('aircraft-select');
    await expect(select).toBeVisible();
    await expect(select.locator('option')).toHaveCount(45);
    await expect(select.locator('optgroup')).toHaveCount(5);
    await expect(page.getByTestId('aircraft-summary')).toHaveText(
      'mass 0.74 kg · 42.0 N · 6S 1300 mAh · 230 mm'
    );
    await select.selectOption('betafpv-air65-ii');
    await expect(page.getByTestId('aircraft-summary')).toHaveText(
      'mass 0.03 kg · 0.8 N · 1S 300 mAh · 65 mm'
    );
    await expect(page.getByTestId('selected-aircraft-name')).toContainText('BetaFPV Air65 II');
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('rotorfield:v1:settings') ?? '{}').flight?.aircraftId ===
        'betafpv-air65-ii'
    );
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await expect(page.getByTestId('aircraft-select')).toHaveValue('betafpv-air65-ii');
    await expect(page.getByTestId('aircraft-summary')).toHaveText(
      'mass 0.03 kg · 0.8 N · 1S 300 mAh · 65 mm'
    );
    await page.getByTestId('aircraft-select').selectOption('geprc-moz7-v2');
    await expect(page.getByTestId('aircraft-summary')).toHaveText(
      'mass 1.12 kg · 35.2 N · 6S 6000 mAh · 330 mm'
    );
    await expect(page.getByTestId('selected-aircraft-name')).toContainText('GEPRC MOZ7 V2');
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await page.keyboard.press('F3');
    await expect(page.getByTestId('hud-debug')).toContainText('GEPRC MOZ7 V2');
    await assertCleanDiagnostics(diag);
  });

  test('wing hand-launch, V cycling and in-flight aircraft swap preserve finite flight state', async ({
    page
  }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('aircraft-select').selectOption('tbs-chupito');
    await expect(page.getByTestId('selected-aircraft-name')).toContainText('TBS Chupito');
    await expect(page.getByTestId('aircraft-summary')).toContainText('0.70 kg');
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await page.keyboard.press('F3');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('hud-armed')).toContainText('ARMED');
    await expect(page.getByTestId('hud-prompt')).toHaveText('Throttle up to hand-launch');
    await expect(page.getByTestId('hud-airspeed')).toBeVisible();
    await expect(page.getByTestId('hud-stall')).toBeHidden();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => parseFloat(document.querySelector('[data-testid="hud-altitude"]')?.textContent ?? '0') > 0.3,
      null,
      { timeout: 30000 }
    );
    await page.keyboard.up('KeyW');
    await expect(page.getByTestId('hud-prompt')).not.toHaveText('Throttle up to hand-launch');
    await expect(page.getByTestId('hud-debug')).toContainText('TBS Chupito');
    await expect(page.getByTestId('hud-debug')).toContainText('wing');
    const finitePos = async () => {
      const text = (await page.getByTestId('hud-debug').textContent()) ?? '';
      const match = text.match(/pos (-?[\d.]+), (-?[\d.]+), (-?[\d.]+)/);
      expect(match, text).not.toBeNull();
      for (let i = 1; i <= 3; i++) expect(Number.isFinite(Number(match![i]))).toBe(true);
    };
    await finitePos();
    await expect(page.getByTestId('flight-aircraft-select')).toHaveValue('tbs-chupito');

    // V cycles to the next compatible aircraft.
    await page.keyboard.press('KeyV');
    await expect(page.getByTestId('hud-debug')).toContainText('TBS Mojito');
    await expect(page.getByTestId('flight-aircraft-select')).toHaveValue('tbs-mojito');
    await finitePos();

    // Selector swaps to a multirotor and back while airborne.
    await page.getByTestId('flight-aircraft-select').selectOption('geprc-vapor-d5');
    await expect(page.getByTestId('hud-debug')).toContainText('GEPRC Vapor-D5 O4 Pro');
    await expect(page.getByTestId('flight-aircraft-select')).toHaveValue('geprc-vapor-d5');
    await expect(page.getByTestId('hud-airspeed')).toBeHidden();
    await finitePos();
    await page.getByTestId('flight-aircraft-select').selectOption('tbs-chupito');
    await expect(page.getByTestId('hud-debug')).toContainText('TBS Chupito');
    await expect(page.getByTestId('flight-aircraft-select')).toHaveValue('tbs-chupito');
    await finitePos();

    // Pause modal selector changes aircraft and persists after reload.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-aircraft-select"]');
    await expect(page.getByTestId('pause-aircraft-select')).toHaveValue('tbs-chupito');
    await page.getByTestId('pause-aircraft-select').selectOption('tbs-mojito');
    await expect(page.getByTestId('pause-aircraft-select')).toHaveValue('tbs-mojito');
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('rotorfield:v1:settings') ?? '{}').flight?.aircraftId ===
        'tbs-mojito'
    );
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('tab', { name: 'Flight' }).click();
    await expect(page.getByTestId('aircraft-select')).toHaveValue('tbs-mojito');
    await assertCleanDiagnostics(diag);
  });

  test('sixteen maps, fifteen tracks, indoor/plane gating and wing races work end to end', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await expect(page.locator('.map-card')).toHaveCount(16);
    await expect(page.getByTestId('plane-map-section')).toBeVisible();
    await expect(page.getByTestId('start-free-alpine-fjord')).toBeDisabled();
    await expect(page.getByTestId('start-free-granite-ridge')).toBeDisabled();
    await expect(page.getByTestId('plane-wing-hint')).toBeVisible();
    await expect(page.getByTestId('start-free-tiny-house')).toBeEnabled();
    await page.getByTestId('aircraft-select').selectOption('betafpv-air65-ii');
    await page.getByTestId('start-free-tiny-house').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-prompt')).toBeVisible();
    await expect(page.getByTestId('hud-airspeed')).toBeHidden();
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-exit"]');
    await page.getByTestId('pause-exit').click();
    await page.waitForSelector('.menu-screen');

    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('aircraft-select').selectOption('tbs-chupito');
    await expect(page.getByTestId('indoor-wing-hint')).toBeVisible();
    await expect(page.getByTestId('start-free-alpine-fjord')).toBeEnabled();
    await expect(page.getByTestId('start-free-granite-ridge')).toBeEnabled();
    await expect(page.getByTestId('start-free-tiny-house')).toBeDisabled();
    await expect(page.getByTestId('start-free-tiny-house')).toHaveAttribute(
      'title',
      'Indoor maps are for multirotors'
    );
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: /Races/ }).click();
    await expect(page.locator('.track-card')).toHaveCount(3);
    await expect(page.getByTestId('wing-races-note')).toContainText('Large-gate courses only');
    await expect(page.getByTestId('track-card-valley-run')).toBeVisible();
    await expect(page.getByTestId('track-card-mesa-run')).toBeVisible();
    await expect(page.getByTestId('track-card-village-loop')).toBeVisible();
    await page.getByTestId('start-race-valley-run').click();
    await waitGameReady(page);
    await expect(page.getByTestId('hud-lap')).toHaveText('1/3');
    await expect(page.getByTestId('hud-next-gate')).toContainText('GATE 1');
    await expect(page.getByTestId('hud-airspeed')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-exit"]');
    await page.getByTestId('pause-exit').click();
    await page.waitForSelector('.menu-screen');
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('aircraft-select').selectOption('geprc-vapor-d5');
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByRole('button', { name: /Races/ }).click();
    await expect(page.locator('.track-card')).toHaveCount(15);
    await assertCleanDiagnostics(diag);
  });

  test('overview screenshots for all 16 maps stay under the draw-call budget', async ({ page }) => {
    test.setTimeout(900000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFakeRadio(page, {
      seedProfile: true,
      seedSettings: true,
      settings: {
        ...LOW_SETTINGS,
        camera: { ...LOW_SETTINGS.camera, mode: 'overview' },
        video: { ...LOW_SETTINGS.video, quality: 'medium', renderScale: 100, shadows: true, antialias: true, dprCap: 1 }
      }
    });
    const diag = attachDiagnostics(page);
    const standardMaps = [
      'foundry-yard',
      'harbor-terminal',
      'metro-plaza',
      'cedar-park',
      'freight-depot',
      'parking-deck',
      'ruin-works',
      'alpine-valley',
      'desert-mesa',
      'suburb-village',
      'tiny-house',
      'tiny-flat'
    ];
    const planeMaps = ['alpine-fjord', 'canyon-coast', 'riverlands', 'granite-ridge'];
    for (const mapId of [...standardMaps, ...planeMaps]) {
      await page.goto('/', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Free Flight/ }).click();
      if (planeMaps.includes(mapId)) {
        await page.getByTestId('aircraft-select').selectOption('tbs-chupito');
      }
      await page.getByTestId(`start-free-${mapId}`).click();
      await waitGameReady(page);
      await page.keyboard.press('F3');
      await expect(page.getByTestId('hud-debug')).toContainText('draw calls');
      await expect(page.getByTestId('hud-debug')).toContainText('exposure');
      const debug = (await page.getByTestId('hud-debug').textContent()) ?? '';
      const calls = Number(debug.match(/draw calls (\d+)/)?.[1] ?? '999');
      expect(calls, `${mapId} draw calls`).toBeGreaterThan(0);
      expect(calls, `${mapId} draw calls`).toBeLessThan(250);
      await page.screenshot({ path: `test-results/overview-${mapId}.png` });
    }
    expect(existsSync('test-results/overview-granite-ridge.png')).toBe(true);
    await assertCleanDiagnostics(diag);
  });

  test('aircraft models render all classes and wings in chase and FPV under budget', async ({
    page
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width: 1280, height: 720 });
    await installFakeRadio(page, {
      seedProfile: true,
      seedSettings: true,
      settings: {
        ...LOW_SETTINGS,
        video: { ...LOW_SETTINGS.video, quality: 'low', renderScale: 75, shadows: false, antialias: false, dprCap: 1 }
      }
    });
    const diag = attachDiagnostics(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Free Flight/ }).click();
    await page.getByTestId('start-free-foundry-yard').click();
    await waitGameReady(page);
    await page.keyboard.press('F3');
    await expect(page.locator('.flight-screen')).toHaveClass(/camera-fpv/);
    await expect(page.getByTestId('hud-debug')).toContainText('camera fpv · own model hidden');
    await expect(page.getByTestId('fpv-osd')).toBeVisible();
    await page.screenshot({ path: 'test-results/model-fpv-no-own-model.png' });
    await page.keyboard.press('c');
    await expect(page.locator('.flight-screen')).toHaveClass(/camera-chase/);
    await expect(page.getByTestId('hud-debug')).toContainText('draw calls');
    const ids = [
      'betafpv-meteor75-pro-2-o4',
      'betafpv-pavo-pico-ii',
      'geprc-vapor-d5',
      'geprc-moz7-v2',
      'tbs-chupito',
      'tbs-mojito',
      'atomrc-penguin',
      'atomrc-dolphin-pro',
      'sonicmodell-ar-wing-pro'
    ];
    for (const id of ids) {
      await page.getByTestId('flight-aircraft-select').selectOption(id);
      await expect(page.getByTestId('hud-debug')).toContainText(`(${id})`);
      await waitRaf(page, 2);
      const debug = (await page.getByTestId('hud-debug').textContent()) ?? '';
      const calls = Number(debug.match(/draw calls (\d+)/)?.[1] ?? '999');
      expect(calls, `${id} draw calls`).toBeLessThan(250);
      await expect(page.getByTestId('hud-debug')).toContainText('own model visible');
      await page.screenshot({ path: `test-results/model-${id}-chase.png` });
    }
    await assertCleanDiagnostics(diag);
  });

  test('four 10 km plane maps load for wings under the draw-call budget', async ({ page }) => {
    test.setTimeout(420000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await installFakeRadio(page, {
      seedProfile: true,
      seedSettings: true,
      settings: {
        ...LOW_SETTINGS,
        flight: { ...LOW_SETTINGS.flight, aircraftId: 'tbs-chupito' },
        camera: { ...LOW_SETTINGS.camera, mode: 'chase' },
        video: { ...LOW_SETTINGS.video, quality: 'low', renderScale: 75, shadows: false, antialias: false, dprCap: 1 }
      }
    });
    const diag = attachDiagnostics(page);
    for (const mapId of ['alpine-fjord', 'canyon-coast', 'riverlands', 'granite-ridge']) {
      await page.goto('/', { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: /Free Flight/ }).click();
      await expect(page.getByTestId(`start-free-${mapId}`)).toBeEnabled();
      await page.getByTestId(`start-free-${mapId}`).click();
      await waitGameReady(page);
      await expect(page.getByTestId('hud-airspeed')).toBeVisible();
      await page.keyboard.press('F3');
      await expect(page.getByTestId('hud-debug')).toContainText('draw calls');
      const debug = (await page.getByTestId('hud-debug').textContent()) ?? '';
      const calls = Number(debug.match(/draw calls (\d+)/)?.[1] ?? '999');
      expect(calls, `${mapId} draw calls`).toBeGreaterThan(0);
      expect(calls, `${mapId} draw calls`).toBeLessThan(250);
      if (mapId === 'granite-ridge') {
        await expect(page.getByTestId('hud-debug')).toContainText('aircraft TBS Chupito');
        await expect(page.getByTestId('hud-debug')).toContainText('wing');
        await expect(page.getByTestId('hud-debug')).toContainText('3600.00');
        await armWithRadio(page);
        await expect(page.getByTestId('hud-prompt')).toHaveText('Throttle up to hand-launch');
      }
      await page.screenshot({ path: `test-results/plane-${mapId}.png` });
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="pause-exit"]');
      await page.getByTestId('pause-exit').click();
      await page.waitForSelector('.menu-screen');
    }
    await assertCleanDiagnostics(diag);
  });

  test('corrupt stored JSON falls back to defaults without crashing', async ({ page }) => {
    const diag = attachDiagnostics(page);
    await page.addInitScript(() => {
      localStorage.setItem('rotorfield:v1:settings', '{broken settings');
      localStorage.setItem('rotorfield:v1:profiles', '{"not":"an array"}');
      localStorage.setItem('rotorfield:v1:records', 'null');
      localStorage.setItem('rotorfield:v1:school', '[oops');
    });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('h1').first()).toContainText('ROTORFIELD');
    await expect(page.locator('.storage-banner')).toBeVisible();
    await expect(page.locator('.storage-banner')).toContainText('defaults used');
    await page.getByRole('button', { name: /Settings/ }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('tab', { name: 'Flight' }).click();
    await expect(page.locator('#flight-roll-rate')).toHaveValue('800');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.settings-modal', { state: 'detached' });
    expect(diag.pageErrors).toEqual([]);
    expect(diag.consoleErrors).toEqual([]);
  });

});
