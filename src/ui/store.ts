import { create } from 'zustand';
import { storage, type WriteResult } from '../data/storage';
import {
  DEFAULT_SETTINGS,
  LESSON_IDS,
  type LessonId,
  type LessonProgress,
  type MapId,
  type RadioProfile,
  type RecordEntry,
  type Settings,
  type TrackDef
} from '../data/schemas';
import { BUILTIN_TRACKS } from '../content/tracks';
import { MAP_NAMES } from '../data/constants';
import type { RaceResult } from '../game/Run';
import type { FlightRequest } from '../game/Game';

export type AppScreen = 'menu' | 'free' | 'races' | 'school' | 'flight';
export type SettingsTab = 'controls' | 'flight' | 'camera' | 'video' | 'display' | 'audio';

export interface SchoolUiState {
  completed: boolean;
  bestTimeMs: number | null;
  bestLapMs: number | null;
}

interface AppStore {
  hydrated: boolean;
  screen: AppScreen;
  settings: Settings;
  profiles: RadioProfile[];
  records: Record<string, RecordEntry>;
  school: Record<LessonId, LessonProgress>;
  storageWarning: string | null;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  calibrationOpen: boolean;
  calibrationDeviceId: string | null;
  profileEditorOpen: boolean;
  profileEditorDeviceId: string | null;
  flightRequest: FlightRequest | null;
  flightNonce: number;

  hydrate: () => void;
  setStorageWarning: (warning: string | null) => void;
  goScreen: (screen: Exclude<AppScreen, 'flight'>) => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  openCalibration: (deviceId: string | null) => void;
  closeCalibration: () => void;
  openProfileEditor: (deviceId: string) => void;
  closeProfileEditor: () => void;
  updateSettings: (next: Settings) => WriteResult;
  saveProfile: (profile: RadioProfile) => WriteResult;
  resetProfile: (deviceId: string) => WriteResult;
  recordRaceResult: (result: RaceResult) => void;
  recordLessonResult: (lessonId: LessonId, info: { timeMs: number; lapMs?: number }) => void;
  startFlight: (request: FlightRequest) => void;
  startRace: (trackId: string) => void;
  retryFlight: () => void;
  startLesson: (lessonId: LessonId) => void;
}

function defaultSchool(): Record<LessonId, LessonProgress> {
  const out = {} as Record<LessonId, LessonProgress>;
  for (const id of LESSON_IDS) out[id] = { completed: false, bestTimeMs: null, ...(id === 'race-ready' ? { bestLapMs: null } : {}) };
  return out;
}

export const useAppStore = create<AppStore>((set, get) => ({
  hydrated: false,
  screen: 'menu',
  settings: DEFAULT_SETTINGS,
  profiles: [],
  records: {},
  school: defaultSchool(),
  storageWarning: null,
  settingsOpen: false,
  settingsTab: 'controls',
  calibrationOpen: false,
  calibrationDeviceId: null,
  profileEditorOpen: false,
  profileEditorDeviceId: null,
  flightRequest: null,
  flightNonce: 0,

  hydrate: () => {
    const settings = storage.readSettings();
    const profiles = storage.readProfiles();
    const records = storage.readRecords();
    const school = storage.readSchool();
    set({
      settings,
      profiles,
      records,
      school,
      storageWarning: storage.warning,
      hydrated: true
    });
  },

  setStorageWarning: (warning) => set({ storageWarning: warning }),

  goScreen: (screen) => {
    set({
      screen,
      settingsOpen: false,
      calibrationOpen: false,
      profileEditorOpen: false,
      profileEditorDeviceId: null
    });
  },

  openSettings: (tab) => {
    const state = get();
    set({ settingsOpen: true, settingsTab: tab ?? state.settingsTab });
  },

  closeSettings: () =>
    set({
      settingsOpen: false,
      calibrationOpen: false,
      profileEditorOpen: false,
      profileEditorDeviceId: null
    }),

  openCalibration: (deviceId) =>
    set({
      calibrationOpen: true,
      calibrationDeviceId: deviceId,
      profileEditorOpen: false,
      profileEditorDeviceId: null
    }),
  closeCalibration: () => set({ calibrationOpen: false, calibrationDeviceId: null }),

  openProfileEditor: (deviceId) =>
    set({ profileEditorOpen: true, profileEditorDeviceId: deviceId, calibrationOpen: false }),
  closeProfileEditor: () => set({ profileEditorOpen: false, profileEditorDeviceId: null }),

  updateSettings: (next) => {
    const result = storage.writeSettings(next);
    if (!result.ok) {
      set({ storageWarning: result.error });
    }
    set({ settings: next });
    return result;
  },

  saveProfile: (profile) => {
    const state = get();
    const exists = state.profiles.some((p) => p.deviceId === profile.deviceId);
    const profiles = exists
      ? state.profiles.map((p) => (p.deviceId === profile.deviceId ? profile : p))
      : [...state.profiles, profile];
    const result = storage.writeProfiles(profiles);
    if (!result.ok) set({ storageWarning: result.error });
    const nextSettings: Settings = {
      ...state.settings,
      controls: { ...state.settings.controls, activeDeviceId: profile.deviceId }
    };
    const settingsResult = storage.writeSettings(nextSettings);
    if (!settingsResult.ok) set({ storageWarning: settingsResult.error });
    set({ profiles, settings: nextSettings });
    return result.ok ? settingsResult : result;
  },

  resetProfile: (deviceId) => {
    const state = get();
    const profiles = state.profiles.filter((p) => p.deviceId !== deviceId);
    const result = storage.writeProfiles(profiles);
    if (!result.ok) set({ storageWarning: result.error });
    set({
      profiles,
      profileEditorOpen:
        state.profileEditorOpen && state.profileEditorDeviceId !== deviceId,
      profileEditorDeviceId:
        state.profileEditorOpen && state.profileEditorDeviceId !== deviceId
          ? state.profileEditorDeviceId
          : null
    });
    return result;
  },

  recordRaceResult: (result) => {
    const state = get();
    const prev = state.records[result.trackId];
    const bestTotalMs =
      prev?.bestTotalMs == null ? result.totalMs : Math.min(prev.bestTotalMs, result.totalMs);
    const bestLapMs = prev?.bestLapMs == null ? result.bestLapMs : Math.min(prev.bestLapMs, result.bestLapMs);
    const next: Record<string, RecordEntry> = {
      ...state.records,
      [result.trackId]: {
        bestTotalMs,
        bestLapMs,
        updatedAt: new Date().toISOString()
      }
    };
    const write = storage.writeRecords(next);
    if (!write.ok) set({ storageWarning: write.error });
    set({ records: next });
  },

  recordLessonResult: (lessonId, info) => {
    const state = get();
    const prev = state.school[lessonId];
    const bestTimeMs = prev.bestTimeMs == null ? info.timeMs : Math.min(prev.bestTimeMs, info.timeMs);
    const bestLapMs =
      lessonId === 'race-ready' && info.lapMs !== undefined
        ? prev.bestLapMs == null
          ? info.lapMs
          : Math.min(prev.bestLapMs, info.lapMs)
        : prev.bestLapMs ?? null;
    const nextSchool: Record<LessonId, LessonProgress> = {
      ...state.school,
      [lessonId]: { completed: true, bestTimeMs, ...(lessonId === 'race-ready' ? { bestLapMs } : {}) }
    };
    const write = storage.writeSchool(nextSchool);
    if (!write.ok) set({ storageWarning: write.error });
    set({ school: nextSchool });
  },

  startFlight: (request) => {
    set((state) => ({
      screen: 'flight',
      flightRequest: request,
      flightNonce: state.flightNonce + 1,
      settingsOpen: false,
      settingsTab: state.settingsTab,
      calibrationOpen: false,
      profileEditorOpen: false,
      profileEditorDeviceId: null
    }));
  },

  startRace: (trackId) => {
    const track = BUILTIN_TRACKS.find((t) => t.id === trackId);
    if (!track) return;
    get().startFlight({ kind: 'race', mapId: track.mapId, track });
  },

  retryFlight: () => {
    set((state) => ({ flightNonce: state.flightNonce + 1 }));
  },

  startLesson: (lessonId) => {
    get().startFlight({ kind: 'school', mapId: 'foundry-yard', lessonId });
  }
}));

export function activeBuiltinTrack(): TrackDef | undefined {
  const req = useAppStore.getState().flightRequest;
  return req?.track;
}

export function nextBuiltinTrackAfter(trackId: string): TrackDef | null {
  const idx = BUILTIN_TRACKS.findIndex((t) => t.id === trackId);
  if (idx < 0) return null;
  return BUILTIN_TRACKS[(idx + 1) % BUILTIN_TRACKS.length];
}

export function mapIdToName(mapId: MapId): string {
  return MAP_NAMES[mapId];
}
