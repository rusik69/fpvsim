import { describe, expect, it } from 'vitest';
import { SafeStorage, type StorageLike } from '../src/data/storage';
import { DEFAULT_SETTINGS, STORAGE_KEYS, type RadioProfile } from '../src/data/schemas';
import { DEFAULT_AIRCRAFT_ID } from '../src/data/constants';

class FakeStorage implements StorageLike {
  map = new Map<string, string>();
  throwOnGet = false;
  throwOnSet: 'none' | 'quota' | 'security' = 'none';
  getItem(key: string): string | null {
    if (this.throwOnGet) throw new Error('denied');
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.throwOnSet === 'quota') {
      const err = new Error('quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    if (this.throwOnSet === 'security') throw new Error('denied');
    this.map.set(key, value);
  }
}

const profile: RadioProfile = {
  id: 'p1',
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

describe('SafeStorage', () => {
  it('returns defaults for missing slices', () => {
    const s = new SafeStorage(new FakeStorage());
    expect(s.readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(s.readProfiles()).toEqual([]);
    expect(s.readRecords()).toEqual({});
    expect(s.warning).toBeNull();
  });

  it('falls back per-slice on corrupt JSON without touching other slices', () => {
    const backend = new FakeStorage();
    backend.map.set(STORAGE_KEYS.profiles, JSON.stringify([profile]));
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(DEFAULT_SETTINGS));
    backend.map.set(STORAGE_KEYS.records, '{not json');
    const s = new SafeStorage(backend);
    expect(s.readProfiles()).toHaveLength(1);
    expect(s.readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(s.readRecords()).toEqual({});
    expect(s.warning).toContain('Records');
    // other slices remain intact and readable
    expect(s.readProfiles()[0].deviceId).toBe('pad-1');
    expect(backend.map.get(STORAGE_KEYS.profiles)).toContain('Pad One');
  });

  it('rejects structurally invalid slice data and keeps defaults', () => {
    const backend = new FakeStorage();
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify({ ...DEFAULT_SETTINGS, flight: { ...DEFAULT_SETTINGS.flight, rollPitchRate: 99999 } }));
    backend.map.set(STORAGE_KEYS.records, JSON.stringify({ 'apron-sprint': { bestTotalMs: 1234, bestLapMs: 400, updatedAt: 'now' } }));
    const s = new SafeStorage(backend);
    expect(s.readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(s.readRecords()['apron-sprint'].bestTotalMs).toBe(1234);
    expect(s.warning).toContain('Settings');
  });

  it('defaults weather and signal mode settings for legacy stored settings', () => {
    const backend = new FakeStorage();
    const legacy = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown> & {
      video: Record<string, unknown>;
    };
    delete legacy.weather;
    delete legacy.video.signalMode;
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(legacy));
    const s = new SafeStorage(backend);
    const read = s.readSettings();
    expect(read.weather).toEqual({ wind: true, turbulence: true });
    expect(read.video.signalMode).toBe('digital');
    expect(s.warning).toBeNull();
  });

  it('hydrates old settings without aircraftId to the default aircraft and preserves other fields', () => {
    const backend = new FakeStorage();
    const old = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown> & {
      flight: Record<string, unknown>;
    };
    delete old.flight.aircraftId;
    old.flight.rollPitchRate = 950;
    old.flight.defaultMode = 'acro';
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(old));
    const s = new SafeStorage(backend);
    const read = s.readSettings();
    expect(read.flight.aircraftId).toBe(DEFAULT_AIRCRAFT_ID);
    expect(read.flight.rollPitchRate).toBe(950);
    expect(read.flight.defaultMode).toBe('acro');
    expect(read.camera).toEqual(DEFAULT_SETTINGS.camera);
    expect(s.warning).toBeNull();
  });

  it('migrates a legacy flight.droneId into aircraftId without wiping other fields', () => {
    const backend = new FakeStorage();
    const legacy = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as {
      flight: Record<string, unknown>;
      audio: { master: number };
    };
    delete legacy.flight.aircraftId;
    legacy.flight.droneId = 'betafpv-air65-ii';
    legacy.flight.rollPitchRate = 925;
    legacy.audio.master = 44;
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(legacy));
    const s = new SafeStorage(backend);
    const read = s.readSettings();
    expect(read.flight.aircraftId).toBe('betafpv-air65-ii');
    expect(read.flight.rollPitchRate).toBe(925);
    expect(read.audio.master).toBe(44);
    expect(s.warning).toBeNull();
  });

  it('rejects an unknown stored aircraftId and falls back to defaults with a warning', () => {
    const backend = new FakeStorage();
    const bad = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as {
      flight: { aircraftId: string };
      audio: { master: number };
    };
    bad.flight.aircraftId = 'unknown-aircraft';
    bad.audio.master = 33;
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(bad));
    const s = new SafeStorage(backend);
    expect(s.readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(s.warning).toContain('Settings');
  });

  it('also rejects a legacy unknown droneId when migrating', () => {
    const backend = new FakeStorage();
    const legacy = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as {
      flight: Record<string, unknown>;
    };
    delete legacy.flight.aircraftId;
    legacy.flight.droneId = 'unknown-drone';
    backend.map.set(STORAGE_KEYS.settings, JSON.stringify(legacy));
    const s = new SafeStorage(backend);
    expect(s.readSettings()).toEqual(DEFAULT_SETTINGS);
    expect(s.warning).toContain('Settings');
  });

  it('degrades to memory when storage access throws and reports a warning', () => {
    const backend = new FakeStorage();
    backend.throwOnGet = true;
    const s = new SafeStorage(backend);
    expect(s.readProfiles()).toEqual([]);
    expect(s.usingMemoryFallback).toBe(true);
    expect(s.warning).toMatch(/unavailable/);
    expect(s.writeProfiles([profile]).ok).toBe(true);
    expect(s.readProfiles()).toHaveLength(1);
  });

  it('surfaces quota failure without claiming success or erasing valid data', () => {
    const backend = new FakeStorage();
    const s = new SafeStorage(backend);
    expect(s.writeProfiles([profile]).ok).toBe(true);
    backend.throwOnSet = 'quota';
    const result = s.writeProfiles([]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/full/i);
    backend.throwOnSet = 'none';
    expect(s.readProfiles()).toHaveLength(1);
  });
});
