import { expect, type Page } from '@playwright/test';

export const PAD_ID = 'Fake USB Radio';

export interface FakePadData {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  axes: number[];
  buttons: { pressed: boolean; value: number; touched: boolean }[];
  timestamp: number;
  vibrationActuator: null;
}

export const DEFAULT_AXES = [0, -1, 0, 0, -1, 1, 0, 0];

export const TEST_PROFILE = {
  id: PAD_ID,
  deviceId: PAD_ID,
  name: PAD_ID,
  axes: {
    throttle: { axis: 1, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
    yaw: { axis: 0, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
    pitch: { axis: 2, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
    roll: { axis: 3, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false }
  },
  arm: { kind: 'axis', axis: 4, offValue: -1, onValue: 1 },
  mode: { kind: 'axis', axis: 5, acroValue: -1, horizonValue: 0, angleValue: 1 },
  updatedAt: '2025-01-01T00:00:00.000Z'
};

export const LOW_SETTINGS = {
  controls: { activeDeviceId: PAD_ID },
  flight: {
    rollPitchRate: 800,
    yawRate: 600,
    superRate: 0.35,
    expo: 0.55,
    deadband: 0.04,
    defaultMode: 'angle',
    aircraftId: 'geprc-vapor-d5'
  },
  camera: { mode: 'fpv', fov: 90, tilt: 25, chaseDistance: 3 },
  video: { signalMode: 'digital', quality: 'low', renderScale: 50, shadows: false, antialias: false, dprCap: 1 },
  display: { hudHints: true, sticks: true, gateMarker: true, osd: true },
  audio: { master: 70, motors: 60, cues: 60, muted: false }
};

export interface InstallOptions {
  seedProfile?: boolean;
  seedSettings?: boolean;
  profile?: unknown;
  settings?: unknown;
  axes?: number[];
  connected?: boolean;
  rawStorage?: Record<string, string>;
}

/** Test-only fake gamepad installed through navigator.getGamepads in test initialization. */
export async function installFakeRadio(page: Page, options: InstallOptions = {}): Promise<void> {
  const arg = {
    deviceId: PAD_ID,
    seedProfile: options.seedProfile ?? false,
    seedSettings: options.seedSettings ?? false,
    profile: options.profile ?? TEST_PROFILE,
    settings: options.settings ?? LOW_SETTINGS,
    axes: options.axes ?? DEFAULT_AXES,
    connected: options.connected ?? true,
    rawStorage: options.rawStorage ?? null
  };
  await page.addInitScript((a) => {
    if (a.rawStorage) {
      for (const [k, v] of Object.entries(a.rawStorage)) {
        try {
          localStorage.setItem(k, v);
        } catch {
          /* ignore */
        }
      }
    } else {
      try {
        if (a.seedProfile && !localStorage.getItem('rotorfield:v1:profiles')) {
          localStorage.setItem('rotorfield:v1:profiles', JSON.stringify([a.profile]));
        }
        if (a.seedSettings && !localStorage.getItem('rotorfield:v1:settings')) {
          localStorage.setItem('rotorfield:v1:settings', JSON.stringify(a.settings));
        }
      } catch {
        /* ignore */
      }
    }
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false }));
    const axes = [...a.axes];
    const pad: FakePadData = {
      id: a.deviceId,
      index: 0,
      connected: a.connected,
      mapping: 'standard',
      axes,
      buttons,
      timestamp: 0,
      vibrationActuator: null
    };
    navigator.getGamepads = () => [pad as unknown as Gamepad];
    (window as unknown as { __fakePad: FakePadData }).__fakePad = pad;
  }, arg);
}

export async function setPad(
  page: Page,
  patch: {
    axes?: Record<number, number>;
    buttons?: Record<number, { pressed?: boolean; value?: number }>;
    connected?: boolean;
  }
): Promise<void> {
  await page.evaluate((p) => {
    const pad = (window as unknown as { __fakePad?: FakePadData }).__fakePad;
    if (!pad) throw new Error('Fake pad is not installed');
    if (p.connected !== undefined) pad.connected = p.connected;
    if (p.axes) {
      for (const key of Object.keys(p.axes)) {
        pad.axes[Number(key)] = p.axes[Number(key)];
      }
    }
    if (p.buttons) {
      for (const key of Object.keys(p.buttons)) {
        const idx = Number(key);
        const b = pad.buttons[idx];
        if (p.buttons[idx].pressed !== undefined) b.pressed = p.buttons[idx].pressed!;
        if (p.buttons[idx].value !== undefined) b.value = p.buttons[idx].value!;
      }
    }
  }, patch);
}

export async function waitRaf(page: Page, frames = 2): Promise<void> {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const step = () => {
          i++;
          if (i >= n) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames
  );
}

export async function waitGameReady(page: Page): Promise<void> {
  await page.waitForSelector('.game-canvas', { timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="flight-loading"]'), null, {
    timeout: 20000
  });
}

export async function hudText(page: Page, testId: string): Promise<string> {
  return (await page.getByTestId(testId).textContent()) ?? '';
}

export async function armWithRadio(page: Page): Promise<void> {
  await setPad(page, { axes: { 1: -1, 4: -1 } });
  await waitRaf(page, 5);
  await page.waitForTimeout(120);
  await setPad(page, { axes: { 4: 1 } });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="hud-armed"] .hud-value')?.textContent === 'ARMED',
    null,
    { timeout: 12000 }
  );
}

export function timerSeconds(text: string): number {
  const parts = text.trim().split(':');
  if (parts.length !== 2) return NaN;
  return Number(parts[0]) * 60 + Number(parts[1]);
}

export interface Diagnostics {
  consoleErrors: string[];
  pageErrors: string[];
  requests: string[];
}

export function attachDiagnostics(page: Page): Diagnostics {
  const diag: Diagnostics = { consoleErrors: [], pageErrors: [], requests: [] };
  page.on('console', (msg) => {
    if (msg.type() === 'error') diag.consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => diag.pageErrors.push(err.message));
  page.on('request', (req) => diag.requests.push(req.url()));
  return diag;
}

export async function assertCleanDiagnostics(diag: Diagnostics, baseOrigin = 'http://127.0.0.1:4173'): Promise<void> {
  expect(diag.pageErrors, `page errors: ${diag.pageErrors.join('; ')}`).toEqual([]);
  expect(diag.consoleErrors, `console errors: ${diag.consoleErrors.join('; ')}`).toEqual([]);
  const external = diag.requests.filter((url) => !url.startsWith(baseOrigin) && !url.startsWith('data:') && !url.startsWith('blob:'));
  expect(external, `external requests: ${external.join(', ')}`).toEqual([]);
}
