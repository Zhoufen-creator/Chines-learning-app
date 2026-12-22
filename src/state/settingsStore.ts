import { create } from 'zustand';

export type SpeechRate = 'slow' | 'normal' | 'fast';
export type DailyGoal = 20 | 50 | 100 | 150;
export type Theme = 'light' | 'dark' | 'system';

export const SPEECH_RATES: readonly SpeechRate[] = ['slow', 'normal', 'fast'];
export const DAILY_GOALS: readonly DailyGoal[] = [20, 50, 100, 150];
export const THEMES: readonly Theme[] = ['light', 'dark', 'system'];

export interface SettingsValues {
  toneColors: boolean;
  showPinyin: boolean;
  speechRate: SpeechRate;
  soundEffects: boolean;
  dailyGoal: DailyGoal;
  theme: Theme;
}

export interface SettingsState extends SettingsValues {
  setToneColors: (value: boolean) => void;
  setShowPinyin: (value: boolean) => void;
  setSpeechRate: (value: SpeechRate) => void;
  setSoundEffects: (value: boolean) => void;
  setDailyGoal: (value: DailyGoal) => void;
  setTheme: (value: Theme) => void;
  /** Replaces the given values at once (used to restore saved settings). */
  hydrate: (values: Partial<SettingsValues>) => void;
}

export const DEFAULT_SETTINGS: SettingsValues = {
  toneColors: true,
  showPinyin: true,
  speechRate: 'normal',
  soundEffects: true,
  dailyGoal: 50,
  theme: 'system',
};

/** In-memory settings; persistence is added in M6. */
export const useSettingsStore = create<SettingsState>()((set) => ({
  ...DEFAULT_SETTINGS,
  setToneColors: (toneColors) => set({ toneColors }),
  setShowPinyin: (showPinyin) => set({ showPinyin }),
  setSpeechRate: (speechRate) => set({ speechRate }),
  setSoundEffects: (soundEffects) => set({ soundEffects }),
  setDailyGoal: (dailyGoal) => set({ dailyGoal }),
  setTheme: (theme) => set({ theme }),
  hydrate: (values) => set({ ...values }),
}));
