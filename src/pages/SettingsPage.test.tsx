import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi as viText } from '../i18n/vi';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import SettingsPage from './SettingsPage';

const text = viText.pages.settings.preferences;

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});
afterEach(cleanup);

describe('SettingsPage', () => {
  it('keeps the Cài đặt heading', () => {
    render(<SettingsPage />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Cài đặt' }),
    ).toBeInTheDocument();
  });

  it('FR-13: every control has an accessible label and shows the current value', () => {
    render(<SettingsPage />);
    expect(
      screen.getByRole('group', { name: text.dailyGoal }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('radio', { name: /XP$/ })).toHaveLength(4);
    expect(screen.getByRole('radio', { name: '50 XP' })).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: text.toneColors }),
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: text.showPinyin }),
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: text.soundEffects }),
    ).toBeChecked();
    const rate = screen.getByRole('group', { name: text.speechRate });
    expect(rate).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: text.speechRateOptions.normal }),
    ).toBeChecked();
    expect(screen.getByRole('group', { name: text.theme })).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: text.themeOptions.system }),
    ).toBeChecked();
    for (const label of Object.values(text.themeOptions)) {
      expect(screen.getByRole('radio', { name: label })).toBeInTheDocument();
    }
  });

  it('FR-13: every control can be changed by keyboard', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);

    screen.getByRole('radio', { name: '50 XP' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(useSettingsStore.getState().dailyGoal).toBe(100);

    screen.getByRole('checkbox', { name: text.toneColors }).focus();
    await user.keyboard(' ');
    expect(useSettingsStore.getState().toneColors).toBe(false);

    screen.getByRole('checkbox', { name: text.showPinyin }).focus();
    await user.keyboard(' ');
    expect(useSettingsStore.getState().showPinyin).toBe(false);

    screen.getByRole('checkbox', { name: text.soundEffects }).focus();
    await user.keyboard(' ');
    expect(useSettingsStore.getState().soundEffects).toBe(false);

    screen.getByRole('radio', { name: text.speechRateOptions.normal }).focus();
    await user.keyboard('{ArrowRight}');
    expect(useSettingsStore.getState().speechRate).toBe('fast');

    screen.getByRole('radio', { name: text.themeOptions.system }).focus();
    await user.keyboard('{ArrowLeft}');
    expect(useSettingsStore.getState().theme).toBe('dark');
  });
});
