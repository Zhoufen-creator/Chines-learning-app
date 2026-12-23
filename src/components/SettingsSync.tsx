/* eslint-disable react-refresh/only-export-components */
import { useEffect } from 'react';
import { useProgress } from '../data/progress/ProgressContext';
import type {
  ProgressStore,
  SettingValue,
} from '../data/progress/ProgressStore';
import {
  DAILY_GOALS,
  DEFAULT_SETTINGS,
  SPEECH_RATES,
  THEMES,
  useSettingsStore,
  type SettingsValues,
} from '../state/settingsStore';
import { useSyncStore } from '../state/syncStore';

type SettingKey = keyof SettingsValues;

/** Saved per account (synced); speech rate stays on this device. */
const SYNCED_KEYS = [
  'dailyGoal',
  'toneColors',
  'showPinyin',
  'soundEffects',
  'theme',
] as const satisfies readonly SettingKey[];
const LOCAL_KEYS = ['speechRate'] as const satisfies readonly SettingKey[];
const ALL_KEYS: readonly SettingKey[] = [...SYNCED_KEYS, ...LOCAL_KEYS];

function pick<T extends SettingValue>(
  value: SettingValue | undefined,
  allowed: readonly T[],
): T | undefined {
  return allowed.find((option) => option === value);
}

/** Keeps only values that are valid for their setting; anything else is ignored. */
function validate(key: SettingKey, value: SettingValue | undefined) {
  switch (key) {
    case 'dailyGoal':
      return pick(value, DAILY_GOALS);
    case 'theme':
      return pick(value, THEMES);
    case 'speechRate':
      return pick(value, SPEECH_RATES);
    default:
      return typeof value === 'boolean' ? value : undefined;
  }
}

/** True while values are put into settingsStore that must not be saved as user changes. */
let replacing = false;

function replaceSettings(values: Partial<SettingsValues>): void {
  replacing = true;
  try {
    useSettingsStore.getState().hydrate(values);
  } finally {
    replacing = false;
  }
}

/**
 * Put the defaults in settingsStore without saving them: a saved default would count as a new
 * change and later win over the settings of the account.
 */
export function resetSettings(): void {
  replaceSettings(DEFAULT_SETTINGS);
}

async function loadSaved(
  store: ProgressStore,
): Promise<Partial<SettingsValues>> {
  const loaded: Record<string, SettingValue | undefined> = {};
  try {
    for (const record of await store.getSettings()) {
      loaded[record.key] = record.value;
    }
  } catch {
    // Keep in-memory values when the synced settings cannot be read.
  }
  try {
    for (const key of LOCAL_KEYS)
      loaded[key] = await store.getLocalSetting(key);
  } catch {
    // Same for the device-only settings.
  }
  const result: Record<string, SettingValue> = {};
  for (const key of ALL_KEYS) {
    const value = validate(key, loaded[key]);
    if (value !== undefined) result[key] = value;
  }
  return result as Partial<SettingsValues>;
}

function applyTheme(dark: boolean): void {
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : '';
}

/**
 * Loads saved settings into settingsStore on start and after a sync wrote to
 * the store, and saves each change the user makes. Renders nothing. Failures
 * keep the in-memory values.
 */
function usePersistedSettings(): void {
  const progress = useProgress();
  useEffect(() => {
    let active = true;
    // Per read that has not been applied: the keys the user changed since it was requested.
    const reads = new Set<Set<SettingKey>>();
    // Reads and saves run one at a time, so a read sees every earlier change.
    let queue: Promise<void> = Promise.resolve();

    const save = (key: SettingKey, value: SettingValue): void => {
      queue = queue
        .then(async () => {
          if ((LOCAL_KEYS as readonly SettingKey[]).includes(key)) {
            await progress.putLocalSetting(key, value);
          } else {
            await progress.putSetting(key, value);
          }
        })
        .catch(() => undefined);
    };

    const load = (): void => {
      const changed = new Set<SettingKey>();
      reads.add(changed);
      queue = queue
        .then(() => loadSaved(progress))
        .then((values) => {
          reads.delete(changed);
          if (!active) return;
          for (const key of changed) delete values[key];
          replaceSettings(values);
        })
        .catch(() => undefined);
    };

    const unsubscribeSettings = useSettingsStore.subscribe(
      (state, previous) => {
        if (replacing) return;
        for (const key of ALL_KEYS) {
          if (state[key] === previous[key]) continue;
          for (const changed of reads) changed.add(key);
          save(key, state[key]);
        }
      },
    );
    const unsubscribeSync = useSyncStore.subscribe((state, previous) => {
      if (state.remoteVersion > previous.remoteVersion) load();
    });
    load();

    return () => {
      active = false;
      unsubscribeSettings();
      unsubscribeSync();
    };
  }, [progress]);
}

function useThemeEffect(): void {
  const theme = useSettingsStore((s) => s.theme);
  useEffect(() => {
    if (theme !== 'system') {
      applyTheme(theme === 'dark');
      return undefined;
    }
    if (typeof window.matchMedia !== 'function') {
      applyTheme(false);
      return undefined;
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (): void => applyTheme(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [theme]);
}

export default function SettingsSync() {
  usePersistedSettings();
  useThemeEffect();
  return null;
}
