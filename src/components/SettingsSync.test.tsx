import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import { vi as viText } from '../i18n/vi';
import { FakeSpeaker } from '../speech/FakeSpeaker';
import { SpeakerProvider, useSpeaker } from '../speech/SpeakerContext';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import { useSyncStore } from '../state/syncStore';
import PreferencesSection from './settings/PreferencesSection';
import SettingsSync from './SettingsSync';

const text = viText.pages.settings.preferences;

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('dark');
  document.documentElement.style.colorScheme = '';
});

function Speak() {
  const speaker = useSpeaker();
  return (
    <button type="button" onClick={() => void speaker.speak('你好')}>
      speak
    </button>
  );
}

function renderSync(store: MemoryProgressStore, speaker = new FakeSpeaker()) {
  render(
    <ProgressProvider store={store}>
      <SpeakerProvider speaker={speaker}>
        <SettingsSync />
        <PreferencesSection />
        <Speak />
      </SpeakerProvider>
    </ProgressProvider>,
  );
  return speaker;
}

async function loaded(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('SettingsSync', () => {
  it('FR-13: loads saved settings into the store without writing them back', async () => {
    const store = new MemoryProgressStore();
    await store.putSetting('dailyGoal', 100);
    await store.putSetting('toneColors', false);
    await store.putSetting('theme', 'dark');
    await store.putLocalSetting('speechRate', 'slow');
    const outboxBefore = (await store.getOutbox()).length;
    renderSync(store);
    await waitFor(() =>
      expect(useSettingsStore.getState()).toMatchObject({
        dailyGoal: 100,
        toneColors: false,
        theme: 'dark',
        speechRate: 'slow',
        showPinyin: true,
      }),
    );
    await loaded();
    expect(screen.getByRole('radio', { name: '100 XP' })).toBeChecked();
    expect(
      screen.getByRole('radio', { name: text.speechRateOptions.slow }),
    ).toBeChecked();
    expect(await store.getOutbox()).toHaveLength(outboxBefore);
    expect(await store.getSettings()).toHaveLength(3);
  });

  it('does not overwrite saved values with defaults before loading', async () => {
    const store = new MemoryProgressStore();
    await store.putSetting('showPinyin', false);
    renderSync(store);
    await loaded();
    expect(useSettingsStore.getState().showPinyin).toBe(false);
    const saved = await store.getSettings();
    expect(saved.map((s) => s.key)).toEqual(['showPinyin']);
  });

  it('ignores invalid saved values and keeps the defaults', async () => {
    const store = new MemoryProgressStore();
    await store.putSetting('theme', 'neon');
    await store.putSetting('dailyGoal', 37);
    await store.putSetting('toneColors', 'yes');
    await store.putLocalSetting('speechRate', 3);
    renderSync(store);
    await loaded();
    expect(useSettingsStore.getState()).toMatchObject(DEFAULT_SETTINGS);
  });

  it('keeps in-memory values when storage fails', async () => {
    const store = new MemoryProgressStore();
    vi.spyOn(store, 'getSettings').mockRejectedValue(new Error('boom'));
    vi.spyOn(store, 'getLocalSetting').mockRejectedValue(new Error('boom'));
    vi.spyOn(store, 'putSetting').mockRejectedValue(new Error('boom'));
    renderSync(store);
    await loaded();
    expect(useSettingsStore.getState()).toMatchObject(DEFAULT_SETTINGS);
    await userEvent.click(screen.getByRole('radio', { name: '20 XP' }));
    expect(useSettingsStore.getState().dailyGoal).toBe(20);
  });

  it('FR-13: each change updates the store and is saved (synced via putSetting, speech rate locally)', async () => {
    const store = new MemoryProgressStore();
    renderSync(store);
    await loaded();
    const user = userEvent.setup();

    await user.click(screen.getByRole('radio', { name: '150 XP' }));
    await user.click(screen.getByRole('checkbox', { name: text.toneColors }));
    await user.click(screen.getByRole('checkbox', { name: text.showPinyin }));
    await user.click(screen.getByRole('checkbox', { name: text.soundEffects }));
    await user.click(
      screen.getByRole('radio', { name: text.themeOptions.dark }),
    );
    await user.click(
      screen.getByRole('radio', { name: text.speechRateOptions.fast }),
    );

    expect(useSettingsStore.getState()).toMatchObject({
      dailyGoal: 150,
      toneColors: false,
      showPinyin: false,
      soundEffects: false,
      theme: 'dark',
      speechRate: 'fast',
    });
    await waitFor(async () =>
      expect(await store.getLocalSetting('speechRate')).toBe('fast'),
    );
    const saved = Object.fromEntries(
      (await store.getSettings()).map((s) => [s.key, s.value]),
    );
    expect(saved).toEqual({
      dailyGoal: 150,
      toneColors: false,
      showPinyin: false,
      soundEffects: false,
      theme: 'dark',
    });
    expect(await store.getLocalSetting('speechRate')).toBe('fast');
    expect(await store.getOutbox()).toHaveLength(5);
  });

  it('writes only the key that changed', async () => {
    const store = new MemoryProgressStore();
    const put = vi.spyOn(store, 'putSetting');
    renderSync(store);
    await loaded();
    await userEvent.click(screen.getByRole('radio', { name: '20 XP' }));
    await loaded();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith('dailyGoal', 20);
  });

  it('keeps a change made before loading finished and saves it', async () => {
    const store = new MemoryProgressStore();
    await store.putSetting('dailyGoal', 100);
    await store.putSetting('theme', 'dark');
    renderSync(store);
    act(() => useSettingsStore.getState().setDailyGoal(20));
    await loaded();
    expect(useSettingsStore.getState()).toMatchObject({
      dailyGoal: 20,
      theme: 'dark',
    });
    const goal = (await store.getSettings()).find((s) => s.key === 'dailyGoal');
    expect(goal?.value).toBe(20);
  });

  it('FR-19: reads the settings again when a sync wrote to the store, without saving them', async () => {
    const store = new MemoryProgressStore();
    renderSync(store);
    await loaded();
    await store.putSetting('dailyGoal', 100);
    await store.putSetting('theme', 'dark');
    const outboxBefore = (await store.getOutbox()).length;
    expect(useSettingsStore.getState().dailyGoal).toBe(50);

    act(() => useSyncStore.getState().bumpRemoteVersion());
    await waitFor(() =>
      expect(useSettingsStore.getState()).toMatchObject({
        dailyGoal: 100,
        theme: 'dark',
      }),
    );
    await loaded();
    expect(screen.getByRole('radio', { name: '100 XP' })).toBeChecked();
    expect(await store.getOutbox()).toHaveLength(outboxBefore);
  });

  it('keeps changes the user makes around a second read', async () => {
    const store = new MemoryProgressStore();
    renderSync(store);
    await loaded();
    await store.putSetting('theme', 'dark');
    act(() => {
      useSettingsStore.getState().setShowPinyin(false);
      useSyncStore.getState().bumpRemoteVersion();
      useSettingsStore.getState().setDailyGoal(20);
    });
    await loaded();
    await loaded();
    expect(useSettingsStore.getState()).toMatchObject({
      showPinyin: false,
      dailyGoal: 20,
      theme: 'dark',
    });
    const saved = Object.fromEntries(
      (await store.getSettings()).map((s) => [s.key, s.value]),
    );
    expect(saved).toEqual({ showPinyin: false, dailyGoal: 20, theme: 'dark' });
  });

  it('FR-13: theme dark adds the dark class and light removes it', async () => {
    renderSync(new MemoryProgressStore());
    const root = document.documentElement;
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('radio', { name: text.themeOptions.dark }),
    );
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
    await user.click(
      screen.getByRole('radio', { name: text.themeOptions.light }),
    );
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('');
  });

  it('FR-13: theme system follows prefers-color-scheme and its changes, then stops listening', async () => {
    const listeners = new Set<() => void>();
    const media = {
      matches: true,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
    vi.stubGlobal('matchMedia', () => media);
    renderSync(new MemoryProgressStore());
    const root = document.documentElement;
    expect(root.classList.contains('dark')).toBe(true);
    expect(listeners.size).toBe(1);

    media.matches = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(root.classList.contains('dark')).toBe(false);

    await userEvent.click(
      screen.getByRole('radio', { name: text.themeOptions.light }),
    );
    expect(listeners.size).toBe(0);
    await userEvent.click(
      screen.getByRole('radio', { name: text.themeOptions.system }),
    );
    expect(listeners.size).toBe(1);
    cleanup();
    expect(listeners.size).toBe(0);
  });

  it('FR-13: the speech rate setting changes the rate passed to the speaker', async () => {
    const speaker = renderSync(new MemoryProgressStore());
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'speak' }));
    await user.click(
      screen.getByRole('radio', { name: text.speechRateOptions.slow }),
    );
    await user.click(screen.getByRole('button', { name: 'speak' }));
    await user.click(
      screen.getByRole('radio', { name: text.speechRateOptions.fast }),
    );
    await user.click(screen.getByRole('button', { name: 'speak' }));
    expect(speaker.spoken).toEqual([
      { text: '你好', rate: 'normal' },
      { text: '你好', rate: 'normal', rateFactor: 0.8 },
      { text: '你好', rate: 'normal', rateFactor: 1.2 },
    ]);
  });
});
