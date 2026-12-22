import { useEffect } from 'react';
import { useProgress } from '../data/progress/ProgressContext';
import type {
  ProgressStore,
  SettingValue,
} from '../data/progress/ProgressStore';
import {
  DAILY_GOALS,
  SPEECH_RATES,
  THEMES,
  useSettingsStore,
  type SettingsValues,
} from '../state/settingsStore';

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
 * Loads saved settings into settingsStore on start, then saves each later
 * change. Renders nothing. Failures keep the in-memory values.
 */
function usePersistedSettings(): void {
  const progress = useProgress();
  useEffect(() => {
    let active = true;
    let loaded = false;
    let hydrating = false;
    // Keys the user changed before the saved values arrived.
    const early = new Set<SettingKey>();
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

    const unsubscribe = useSettingsStore.subscribe((state, previous) => {
      if (hydrating) return;
      for (const key of ALL_KEYS) {
        if (state[key] === previous[key]) continue;
        if (loaded) save(key, state[key]);
        else early.add(key);
      }
    });

    void loadSaved(progress).then((saved) => {
      if (!active) return;
      const values: Partial<SettingsValues> = { ...saved };
      for (const key of early) delete values[key];
      hydrating = true;
      try {
        useSettingsStore.getState().hydrate(values);
      } finally {
        hydrating = false;
      }
      loaded = true;
      const current = useSettingsStore.getState();
      for (const key of early) save(key, current[key]);
    });

    return () => {
      active = false;
      unsubscribe();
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
