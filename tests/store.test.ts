import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useAppStore } from '../src/ui/store';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type RadioProfile } from '../src/data/schemas';
import type { RaceResult } from '../src/game/Run';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

const mem = new MemoryStorage();

beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: mem, configurable: true });
});

beforeEach(() => {
  mem.map.clear();
  useAppStore.setState({
    settings: structuredClone(DEFAULT_SETTINGS),
    profiles: [],
    records: {},
    school: {
      'throttle-hover': { completed: false, bestTimeMs: null },
      'precision-rings': { completed: false, bestTimeMs: null },
      'yaw-headings': { completed: false, bestTimeMs: null },
      'turns-gates': { completed: false, bestTimeMs: null },
      'acro-roll-flip': { completed: false, bestTimeMs: null },
      'race-ready': { completed: false, bestTimeMs: null, bestLapMs: null }
    },
    storageWarning: null,
    screen: 'menu',
    settingsOpen: false,
    calibrationOpen: false,
    profileEditorOpen: false,
    profileEditorDeviceId: null,
    flightRequest: null
  });
});

const result: RaceResult = {
  trackId: 'apron-sprint',
  trackName: 'Apron Sprint',
  totalMs: 42000,
  lapTimesMs: [15000, 14000, 13000],
  bestLapMs: 13000,
  isTotalPB: true,
  isLapPB: true,
  kind: 'race'
};

describe('app data actions', () => {
  it('persists settings and profiles and updates the active controller', () => {
    const s = useAppStore.getState();
    const next = {
      ...DEFAULT_SETTINGS,
      flight: { ...DEFAULT_SETTINGS.flight, rollPitchRate: 900 }
    };
    expect(s.updateSettings(next).ok).toBe(true);
    expect(useAppStore.getState().settings.flight.rollPitchRate).toBe(900);
    expect(JSON.parse(mem.map.get(STORAGE_KEYS.settings)!).flight.rollPitchRate).toBe(900);

    const profile: RadioProfile = {
      id: 'pad-1',
      deviceId: 'pad-1',
      name: 'Pad One',
      axes: {
        throttle: { axis: 1, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        yaw: { axis: 0, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        pitch: { axis: 2, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false },
        roll: { axis: 3, rawMin: -1, rawMax: 1, rawCentre: 0, inverted: false }
      },
      arm: { kind: 'button', button: 0 },
      mode: { kind: 'none' },
      updatedAt: '2025-01-01T00:00:00.000Z'
    };
    expect(useAppStore.getState().saveProfile(profile).ok).toBe(true);
    expect(useAppStore.getState().profiles).toHaveLength(1);
    expect(useAppStore.getState().settings.controls.activeDeviceId).toBe('pad-1');
    expect(JSON.parse(mem.map.get(STORAGE_KEYS.profiles)!)).toHaveLength(1);
    // Saving the same device replaces instead of duplicating.
    useAppStore.getState().saveProfile({ ...profile, updatedAt: '2025-01-02T00:00:00.000Z' });
    expect(useAppStore.getState().profiles).toHaveLength(1);
    expect(useAppStore.getState().profiles[0].updatedAt).toBe('2025-01-02T00:00:00.000Z');
    // Reset profile removes it but keeps stored data consistent.
    useAppStore.getState().resetProfile('pad-1');
    expect(useAppStore.getState().profiles).toHaveLength(0);
    expect(JSON.parse(mem.map.get(STORAGE_KEYS.profiles)!)).toEqual([]);
  });

  it('opens the profile editor and clears it when calibration, settings or profile changes', () => {
    const s = useAppStore.getState();
    s.openProfileEditor('pad-1');
    expect(useAppStore.getState().profileEditorOpen).toBe(true);
    expect(useAppStore.getState().profileEditorDeviceId).toBe('pad-1');
    s.openCalibration('pad-1');
    expect(useAppStore.getState().profileEditorOpen).toBe(false);
    expect(useAppStore.getState().calibrationOpen).toBe(true);
    s.closeCalibration();
    s.openProfileEditor('pad-1');
    s.closeSettings();
    expect(useAppStore.getState().profileEditorOpen).toBe(false);
    expect(useAppStore.getState().profileEditorDeviceId).toBeNull();
  });

  it('updates best total and best lap immediately and keeps the faster values', () => {
    useAppStore.getState().recordRaceResult(result);
    let rec = useAppStore.getState().records['apron-sprint'];
    expect(rec.bestTotalMs).toBe(42000);
    expect(rec.bestLapMs).toBe(13000);
    expect(JSON.parse(mem.map.get(STORAGE_KEYS.records)!)['apron-sprint'].bestTotalMs).toBe(42000);

    // Slower total but faster lap: total stays, lap updates.
    useAppStore.getState().recordRaceResult({
      ...result,
      totalMs: 50000,
      lapTimesMs: [18000, 16000, 12500],
      bestLapMs: 12500,
      isTotalPB: false,
      isLapPB: true
    });
    rec = useAppStore.getState().records['apron-sprint'];
    expect(rec.bestTotalMs).toBe(42000);
    expect(rec.bestLapMs).toBe(12500);
  });

  it('stores lesson completion and school best lap only for the lap lesson', () => {
    useAppStore.getState().recordLessonResult('throttle-hover', { timeMs: 9000 });
    useAppStore.getState().recordLessonResult('throttle-hover', { timeMs: 8000 });
    useAppStore.getState().recordLessonResult('race-ready', { timeMs: 12000, lapMs: 12000 });
    useAppStore.getState().recordLessonResult('race-ready', { timeMs: 15000, lapMs: 11000 });
    const school = useAppStore.getState().school;
    expect(school['throttle-hover']).toMatchObject({ completed: true, bestTimeMs: 8000 });
    expect(school['race-ready'].bestLapMs).toBe(11000);
    expect(school['race-ready'].bestTimeMs).toBe(12000);
    expect(JSON.parse(mem.map.get(STORAGE_KEYS.school)!)).toHaveProperty('race-ready');
  });

  it('hydrates all slices and preserves a corrupt-slice warning from storage', () => {
    mem.map.set(STORAGE_KEYS.settings, JSON.stringify({ ...DEFAULT_SETTINGS, flight: { ...DEFAULT_SETTINGS.flight, expo: 99 } }));
    mem.map.set(STORAGE_KEYS.records, JSON.stringify({ 'apron-sprint': { bestTotalMs: 30000, bestLapMs: 9500, updatedAt: 'x' } }));
    useAppStore.getState().hydrate();
    expect(useAppStore.getState().settings).toEqual(DEFAULT_SETTINGS);
    expect(useAppStore.getState().records['apron-sprint'].bestTotalMs).toBe(30000);
    expect(useAppStore.getState().storageWarning).toMatch(/Settings/);
  });
});
