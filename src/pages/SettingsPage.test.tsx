import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadTextFile } from '../components/settings/download';
import { ContentProvider } from '../data/content/ContentContext';
import type { ContentRepository } from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type { Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import SettingsPage from './SettingsPage';

vi.mock('../components/settings/download', () => ({
  downloadTextFile: vi.fn(),
}));

const text = viText.pages.settings.preferences;
const backup = viText.pages.settings.backup;
const reports = viText.pages.settings.reports;

const APPLE = { id: 'h1-0001', hanzi: '苹果' } as Word;

const content: ContentRepository = {
  getLevel: async () => null,
  getLessons: async () => [],
  getLesson: async () => null,
  getWords: async (ids) => [APPLE].filter((w) => ids.includes(w.id)),
  getDialogue: async () => null,
  getCharacters: async () => [],
  getSearchIndex: async () => [],
};

function fixture(name: string): string {
  return readFileSync(
    resolve(process.cwd(), 'tests/fixtures/backup', name),
    'utf8',
  );
}

function jsonFile(content: string, name = 'backup.json'): File {
  return new File([content], name, { type: 'application/json' });
}

function renderSettings(store = new MemoryProgressStore()) {
  render(
    <ContentProvider repository={content}>
      <ProgressProvider store={store}>
        <SettingsPage />
      </ProgressProvider>
    </ContentProvider>,
  );
  return { store, user: userEvent.setup() };
}

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
  vi.mocked(downloadTextFile).mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('SettingsPage', () => {
  it('keeps the Cài đặt heading', () => {
    renderSettings();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Cài đặt' }),
    ).toBeInTheDocument();
  });

  it('stacks the account, preferences, backup and report sections in order', () => {
    renderSettings();
    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      viText.account.section.title,
      text.title,
      backup.title,
      reports.title,
    ]);
  });

  it('FR-13: every control has an accessible label and shows the current value', () => {
    renderSettings();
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
    const { user } = renderSettings();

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

describe('BackupSection', () => {
  it('FR-12: Xuất file sao lưu downloads hoc-tieng-trung-backup-YYYY-MM-DD.json', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 5, 12, 0, 0) });
    const { user, store } = renderSettings();
    await store.addWordReport('h1-0001', 'sai');
    await user.click(screen.getByRole('button', { name: backup.export }));
    await waitFor(() => expect(downloadTextFile).toHaveBeenCalledTimes(1));
    const [fileName, body] = vi.mocked(downloadTextFile).mock.calls[0] ?? [];
    expect(fileName).toBe('hoc-tieng-trung-backup-2026-03-05.json');
    expect(JSON.parse(String(body))).toMatchObject({
      app: 'hoc-tieng-trung',
    });
    expect(String(body)).toContain('"sai"');
    expect(
      await screen.findByText(
        backup.exportDone.replace('{fileName}', String(fileName)),
      ),
    ).toBeInTheDocument();
  });

  it('imports a valid file, shows counts and keeps the file input usable', async () => {
    const { user, store } = renderSettings();
    const input = screen.getByLabelText(backup.importLabel);
    expect(input).toHaveAttribute('type', 'file');
    expect(input).toHaveAttribute('accept', 'application/json,.json');
    await user.upload(input, jsonFile(fixture('v1-valid.json')));

    const status = await screen.findByText(/^Đã nhập: /);
    expect(status).toHaveTextContent(
      'Đã nhập: 3 lượt trả lời, 3 thẻ, 2 tiến độ bài học, 2 huy hiệu, 1 kỷ lục, 1 báo lỗi từ, 2 cài đặt.',
    );
    expect(screen.getByText(backup.importReloadHint)).toBeInTheDocument();
    expect(await store.getAllCards()).toHaveLength(3);
    expect(input).toHaveValue('');
    expect(input).toBeEnabled();
  });

  it.each([
    ['corrupt.json', backup.errors['not-json']],
    ['wrong-app.json', backup.errors['wrong-app']],
    ['future-version.json', backup.errors['newer-version']],
  ])(
    '%s shows a Vietnamese error and leaves data unchanged',
    async (name, message) => {
      const { user, store } = renderSettings();
      const before = await store.exportAll();
      await user.upload(
        screen.getByLabelText(backup.importLabel),
        jsonFile(fixture(name), name),
      );
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent(backup.unchanged);
      expect(await store.exportAll()).toEqual(before);
      expect(await store.getOutbox()).toEqual([]);
    },
  );

  it('names the table for invalid data and leaves data unchanged', async () => {
    const { user, store } = renderSettings();
    await user.upload(
      screen.getByLabelText(backup.importLabel),
      jsonFile(fixture('invalid-row.json')),
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Dữ liệu trong file không hợp lệ/);
    expect(await store.getOutbox()).toEqual([]);
  });

  it('shows the store-failed message when saving fails', async () => {
    const { user, store } = renderSettings();
    store.importMerge = () => Promise.reject(new Error('boom'));
    await user.upload(
      screen.getByLabelText(backup.importLabel),
      jsonFile(fixture('v1-valid.json')),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      backup.errors['store-failed'],
    );
  });
});

describe('ReportsSection', () => {
  it('FR-17: lists reports, Đã sửa resolves one and Xuất báo lỗi downloads JSON', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 5, 12, 0, 0) });
    const store = new MemoryProgressStore();
    await store.addWordReport('h1-0001', 'pinyin sai');
    await store.addWordReport('h9-9999', '');
    const { user } = renderSettings(store);

    const list = await screen.findByRole('list', { name: reports.listLabel });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(list).getByText('苹果')).toBeInTheDocument();
    expect(within(list).getByText('h9-9999')).toBeInTheDocument();
    expect(within(list).getByText('pinyin sai')).toBeInTheDocument();
    expect(within(list).getByText(reports.noNote)).toBeInTheDocument();
    expect(within(list).getAllByText('05/03/2026')).toHaveLength(2);
    expect(within(list).getAllByText(reports.open)).toHaveLength(2);

    await user.click(
      within(list).getByRole('button', {
        name: `${reports.markResolved}: 苹果`,
      }),
    );
    await waitFor(() =>
      expect(within(list).getAllByText(reports.resolved)).toHaveLength(1),
    );
    expect(
      (await store.getWordReports()).find((r) => r.wordId === 'h1-0001')
        ?.resolved,
    ).toBe(true);
    expect(within(list).getAllByRole('button')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: reports.export }));
    expect(downloadTextFile).toHaveBeenCalledTimes(1);
    const [fileName, body] = vi.mocked(downloadTextFile).mock.calls[0] ?? [];
    expect(fileName).toBe('hoc-tieng-trung-bao-loi-2026-03-05.json');
    const parsed: unknown = JSON.parse(String(body));
    expect(parsed).toHaveLength(2);
    expect(parsed).toEqual(await store.getWordReports());
  });

  it('shows an empty state and disables the export without reports', async () => {
    renderSettings();
    expect(await screen.findByText(reports.empty)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: reports.export })).toBeDisabled();
  });
});
