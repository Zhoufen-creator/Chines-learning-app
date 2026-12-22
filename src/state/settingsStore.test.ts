import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, useSettingsStore } from './settingsStore';

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});

describe('settingsStore', () => {
  it('starts with the defaults', () => {
    const s = useSettingsStore.getState();
    expect(s.toneColors).toBe(true);
    expect(s.showPinyin).toBe(true);
    expect(s.speechRate).toBe('normal');
    expect(s.soundEffects).toBe(true);
    expect(s.dailyGoal).toBe(50);
    expect(s.theme).toBe('system');
  });

  it('setters change a single value', () => {
    const { setToneColors, setSpeechRate, setDailyGoal, setTheme } =
      useSettingsStore.getState();
    setToneColors(false);
    expect(useSettingsStore.getState()).toMatchObject({
      ...DEFAULT_SETTINGS,
      toneColors: false,
    });
    setSpeechRate('slow');
    setDailyGoal(150);
    setTheme('dark');
    expect(useSettingsStore.getState()).toMatchObject({
      toneColors: false,
      speechRate: 'slow',
      dailyGoal: 150,
      theme: 'dark',
      showPinyin: true,
      soundEffects: true,
    });
    useSettingsStore.getState().setShowPinyin(false);
    useSettingsStore.getState().setSoundEffects(false);
    expect(useSettingsStore.getState().showPinyin).toBe(false);
    expect(useSettingsStore.getState().soundEffects).toBe(false);
  });

  it('hydrate replaces several values at once and keeps the rest', () => {
    useSettingsStore
      .getState()
      .hydrate({ theme: 'light', dailyGoal: 100, toneColors: false });
    expect(useSettingsStore.getState()).toMatchObject({
      theme: 'light',
      dailyGoal: 100,
      toneColors: false,
      showPinyin: true,
      speechRate: 'normal',
      soundEffects: true,
    });
  });
});
