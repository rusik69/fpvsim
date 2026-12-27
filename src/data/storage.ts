import type { z } from 'zod';
import {
  DEFAULT_SETTINGS,
  LessonProgressSchema,
  RadioProfilesSchema,
  RecordsSchema,
  SchoolProgressSchema,
  SettingsSchema,
  STORAGE_KEYS,
  type LessonId,
  type LessonProgress,
  type RadioProfile,
  type RecordEntry,
  type Settings
} from './schemas';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type WriteResult = { ok: true } | { ok: false; error: string };
export type SliceKey = keyof typeof STORAGE_KEYS;
export type StorageListener = (warning: string | null) => void;

const SLICE_LABELS: Record<SliceKey, string> = {
  settings: 'Settings',
  profiles: 'Radio profiles',
  records: 'Records',
  school: 'Flight school progress'
};

export const DEFAULT_SCHOOL: Record<LessonId, LessonProgress> = {
  'throttle-hover': { completed: false, bestTimeMs: null },
  'precision-rings': { completed: false, bestTimeMs: null },
  'yaw-headings': { completed: false, bestTimeMs: null },
  'turns-gates': { completed: false, bestTimeMs: null },
  'acro-roll-flip': { completed: false, bestTimeMs: null },
  'race-ready': { completed: false, bestTimeMs: null, bestLapMs: null }
};

function clone<T>(value: T): T {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value)) as T;
}

function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(e.message ?? '')
  );
}

export class SafeStorage {
  private backend: StorageLike | null | undefined;
  private memory = new Map<string, string>();
  private degraded = false;
  private listeners = new Set<StorageListener>();
  private _warning: string | null = null;

  constructor(backend?: StorageLike | null) {
    this.backend = backend;
  }

  get warning(): string | null {
    return this._warning;
  }

  get usingMemoryFallback(): boolean {
    return this.degraded;
  }

  subscribe(listener: StorageListener): () => void {
    this.listeners.add(listener);
    listener(this._warning);
    return () => this.listeners.delete(listener);
  }

  private setWarning(message: string | null): void {
    this._warning = message;
    for (const listener of this.listeners) listener(message);
  }

  private resolveBackend(): StorageLike | null {
    if (this.backend !== undefined) return this.backend;
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
        this.backend = (globalThis as unknown as { localStorage: StorageLike }).localStorage;
      } else {
        this.backend = null;
      }
    } catch {
      this.backend = null;
    }
    return this.backend;
  }

  private degrade(reason: string): void {
    if (!this.degraded) {
      this.degraded = true;
      this.backend = null;
      this.setWarning(`${reason} Progress will be kept for this session only.`);
    }
  }

  private rawGet(key: string): string | null {
    if (this.degraded) return this.memory.get(key) ?? null;
    const backend = this.resolveBackend();
    if (!backend) return this.memory.get(key) ?? null;
    try {
      return backend.getItem(key);
    } catch {
      this.degrade('Browser storage is unavailable.');
      return this.memory.get(key) ?? null;
    }
  }

  private rawSet(key: string, value: string): WriteResult {
    if (this.degraded) {
      this.memory.set(key, value);
      this.setWarning('Browser storage is unavailable. Progress will be kept for this session only.');
      return { ok: true };
    }
    const backend = this.resolveBackend();
    if (!backend) {
      this.memory.set(key, value);
      this.degrade('Browser storage is unavailable.');
      return { ok: true };
    }
    try {
      backend.setItem(key, value);
      return { ok: true };
    } catch (error) {
      if (isQuotaError(error)) {
        return { ok: false, error: 'Browser storage is full. Free some space and try again.' };
      }
      this.degrade('Browser storage is unavailable.');
      this.memory.set(key, value);
      return { ok: true };
    }
  }

  private readSlice<T>(slice: SliceKey, schema: z.ZodType<T, z.ZodTypeDef, unknown>, fallback: T): T {
    const key = STORAGE_KEYS[slice];
    const raw = this.rawGet(key);
    if (raw === null) return clone(fallback);
    try {
      const parsedJson: unknown = JSON.parse(raw);
      const parsed = schema.safeParse(parsedJson);
      if (!parsed.success) {
        this.setWarning(`${SLICE_LABELS[slice]} data was invalid; defaults used for that section.`);
        return clone(fallback);
      }
      return parsed.data;
    } catch {
      this.setWarning(`${SLICE_LABELS[slice]} data could not be read; defaults used for that section.`);
      return clone(fallback);
    }
  }

  private writeSlice<T>(slice: SliceKey, schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: T): WriteResult {
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      return { ok: false, error: `Refusing to save invalid ${SLICE_LABELS[slice].toLowerCase()} data.` };
    }
    return this.rawSet(STORAGE_KEYS[slice], JSON.stringify(parsed.data));
  }

  readSettings(): Settings {
    const key = STORAGE_KEYS.settings;
    const raw = this.rawGet(key);
    if (raw === null) return clone(DEFAULT_SETTINGS);
    try {
      const parsedJson: unknown = JSON.parse(raw);
      let candidate: unknown = parsedJson;
      if (parsedJson && typeof parsedJson === 'object' && 'flight' in parsedJson) {
        const flight = parsedJson.flight;
        if (flight && typeof flight === 'object') {
          if ('droneId' in flight && !('aircraftId' in flight)) {
            const migrated: Record<string, unknown> = { ...flight, aircraftId: flight.droneId };
            candidate = { ...parsedJson, flight: migrated };
          }
        }
      }
      const parsed = SettingsSchema.safeParse(candidate);
      if (!parsed.success) {
        this.setWarning(`${SLICE_LABELS.settings} data was invalid; defaults used for that section.`);
        return clone(DEFAULT_SETTINGS);
      }
      return parsed.data;
    } catch {
      this.setWarning(`${SLICE_LABELS.settings} data could not be read; defaults used for that section.`);
      return clone(DEFAULT_SETTINGS);
    }
  }

  writeSettings(settings: Settings): WriteResult {
    return this.writeSlice('settings', SettingsSchema, settings);
  }

  readProfiles(): RadioProfile[] {
    return this.readSlice('profiles', RadioProfilesSchema, []);
  }

  writeProfiles(profiles: RadioProfile[]): WriteResult {
    return this.writeSlice('profiles', RadioProfilesSchema, profiles);
  }

  readRecords(): Record<string, RecordEntry> {
    return this.readSlice('records', RecordsSchema, {});
  }

  writeRecords(records: Record<string, RecordEntry>): WriteResult {
    return this.writeSlice('records', RecordsSchema, records);
  }

  readSchool(): Record<LessonId, LessonProgress> {
    const stored = this.readSlice('school', SchoolProgressSchema, {});
    const merged = clone(DEFAULT_SCHOOL);
    for (const id of Object.keys(merged) as LessonId[]) {
      const entry = stored[id];
      if (entry) merged[id] = { ...merged[id], ...entry };
    }
    return merged;
  }

  writeSchool(school: Record<LessonId, LessonProgress>): WriteResult {
    return this.writeSlice('school', SchoolProgressSchema, school);
  }

}

export const storage = new SafeStorage();

export function describeZodError(error: { issues: { path: (string | number)[]; message: string }[] }): string {
  const first = error.issues[0];
  if (!first) return 'Invalid data';
  const path = first.path.length ? `${first.path.join('.')}: ` : '';
  return `${path}${first.message}`;
}
