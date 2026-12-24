import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Character, Dialogue, Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import type { Speaker, SpeechRate } from '../../speech/Speaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';
import { DEFAULT_SETTINGS, useSettingsStore } from '../../state/settingsStore';
import { buildDialogueView } from '../../lib/dialogue';
import { DialogueReader } from './DialogueReader';

vi.mock('../../lib/dialogue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/dialogue')>();
  return { ...actual, buildDialogueView: vi.fn(actual.buildDialogueView) };
});

afterEach(() => {
  cleanup();
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});

const t = viText.dialogue;

function makeWord(id: string, hanzi: string, pinyin: string): Word {
  return {
    id,
    hanzi,
    pinyin,
    tones: [3],
    hanViet: 'hán việt ' + hanzi,
    meaningVi: ['nghĩa ' + hanzi],
    pos: 'n',
    level: 1,
    example: { zh: hanzi, pinyin, vi: 'x' },
    reviewed: false,
  };
}

const words = [
  makeWord('h1-0001', '你好', 'nǐhǎo'),
  makeWord('h1-0002', '你', 'nǐ'),
  makeWord('h1-0003', '是', 'shì'),
  makeWord('h1-0004', '吗', 'ma'),
];

const characters: Character[] = [
  { id: 'minh', hanzi: '阿明', pinyin: 'Ā Míng', nameVi: 'Minh', roleVi: 'x' },
  {
    id: 'wang',
    hanzi: '小王',
    pinyin: 'Xiǎo Wáng',
    nameVi: 'Tiểu Vương',
    roleVi: 'x',
  },
];

const dialogue: Dialogue = {
  id: 'h1-d01',
  episode: 3,
  title: 'Gặp nhau',
  characters: ['minh', 'wang'],
  lines: [
    { speaker: 'minh', zh: '你好！', pinyin: 'Nǐ hǎo!', vi: 'Xin chào!' },
    {
      speaker: 'wang',
      zh: '你是小王吗？',
      pinyin: 'Nǐ shì Xiǎo Wáng ma?',
      vi: 'Bạn là Tiểu Vương à?',
    },
    { speaker: 'minh', zh: '是。', pinyin: 'Shì.', vi: 'Đúng.' },
  ],
  properNouns: ['小王'],
};

function renderReader(speaker: Speaker = new FakeSpeaker()) {
  return render(
    <SpeakerProvider speaker={speaker}>
      <DialogueReader
        dialogue={dialogue}
        characters={characters}
        words={words}
      />
    </SpeakerProvider>,
  );
}

function pinyinRows(): number {
  return document.querySelectorAll('[lang="zh-Latn-pinyin"]').length;
}

/** Speaker whose speech only ends when the test says so. */
class ManualSpeaker implements Speaker {
  readonly spoken: string[] = [];
  cancelCount = 0;
  private pending: (() => void)[] = [];
  speak(text: string, rate?: SpeechRate): Promise<void> {
    void rate;
    this.spoken.push(text);
    return new Promise<void>((resolve) => this.pending.push(resolve));
  }
  cancel(): void {
    this.cancelCount += 1;
    this.finish();
  }
  finish(): void {
    const done = this.pending;
    this.pending = [];
    for (const resolve of done) resolve();
  }
  hasChineseVoice(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

describe('DialogueReader', () => {
  it('shows the episode, title, speaker names and Vietnamese', () => {
    renderReader();
    expect(screen.getByRole('heading', { name: 'Gặp nhau' })).toBeTruthy();
    expect(screen.getByText(`${t.episode} 3`)).toBeTruthy();
    expect(screen.getAllByText('Minh')).toHaveLength(2);
    expect(screen.getByText('Tiểu Vương')).toBeTruthy();
    expect(screen.getByText('Xin chào!')).toBeTruthy();
  });

  it('toggles the Pinyin and Nghĩa rows', () => {
    renderReader();
    expect(pinyinRows()).toBe(3);
    expect(screen.getByText('Xin chào!')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: t.pinyin }));
    expect(pinyinRows()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: t.meaning }));
    expect(screen.queryByText('Xin chào!')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t.pinyin }));
    fireEvent.click(screen.getByRole('button', { name: t.meaning }));
    expect(pinyinRows()).toBe(3);
    expect(screen.getByText('Xin chào!')).toBeTruthy();
  });

  it('does not rebuild the dialogue view when toggling pinyin', () => {
    const spy = vi.mocked(buildDialogueView);
    spy.mockClear();
    renderReader();
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: t.pinyin }));
    fireEvent.click(screen.getByRole('button', { name: t.pinyin }));
    fireEvent.click(screen.getByRole('button', { name: t.meaning }));
    fireEvent.click(screen.getAllByRole('button', { name: '你好' })[0]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('starts with pinyin hidden when settingsStore.showPinyin is false', () => {
    useSettingsStore.setState({ showPinyin: false });
    renderReader();
    expect(pinyinRows()).toBe(0);
    expect(
      screen
        .getByRole('button', { name: t.pinyin })
        .getAttribute('aria-pressed'),
    ).toBe('false');
    expect(
      screen
        .getByRole('button', { name: t.meaning })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('shows the pressed state of the toggles by more than colour', async () => {
    useSettingsStore.setState({ showPinyin: false });
    const user = userEvent.setup();
    renderReader();
    const pinyin = screen.getByRole('button', { name: t.pinyin });
    const meaning = screen.getByRole('button', { name: t.meaning });
    expect(pinyin.getAttribute('aria-pressed')).toBe('false');
    expect(meaning.getAttribute('aria-pressed')).toBe('true');
    expect(meaning.classList.contains('font-semibold')).toBe(true);
    expect(pinyin.classList.contains('font-semibold')).toBe(false);
    expect(meaning.classList.contains('underline')).toBe(true);
    expect(pinyin.classList.contains('underline')).toBe(false);
    await user.click(pinyin);
    expect(pinyin.getAttribute('aria-pressed')).toBe('true');
    expect(pinyin.classList.contains('font-semibold')).toBe(true);
    expect(pinyin.classList.contains('underline')).toBe(true);
  });

  it('renders only vocabulary words as buttons', () => {
    renderReader();
    const line = screen.getAllByRole('listitem')[1];
    const wordButtons = within(line)
      .getAllByRole('button', { name: /^[\u4e00-\u9fff]+$/ })
      .map((b) => b.textContent);
    expect(wordButtons).toEqual(['你', '是', '吗']);
  });

  it('opens the popover on click and closes it with Escape, restoring focus', async () => {
    const user = userEvent.setup();
    renderReader();
    const wordButton = screen.getAllByRole('button', { name: '你好' })[0];
    await user.click(wordButton);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('nǐhǎo');
    expect(dialog.textContent).toContain('hán việt 你好');
    expect(dialog.textContent).toContain('nghĩa 你好');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(wordButton);
  });

  it('opens the popover with Enter and closes it with the close button', async () => {
    const user = userEvent.setup();
    renderReader();
    const wordButton = screen.getAllByRole('button', { name: '是' })[0];
    wordButton.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: '是' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: t.popover.close }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(wordButton);
  });

  it('speaks the word from the popover Nghe button', () => {
    const speaker = new FakeSpeaker();
    renderReader(speaker);
    fireEvent.click(screen.getAllByRole('button', { name: '你好' })[0]);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: t.popover.listen,
      }),
    );
    expect(speaker.spoken).toEqual([{ text: '你好', rate: 'normal' }]);
  });

  it('speaks one line at normal and slow rate', () => {
    const speaker = new FakeSpeaker();
    renderReader(speaker);
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Nghe câu này/ })[1],
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: /^Nghe chậm câu này/ })[1],
    );
    expect(speaker.spoken).toEqual([
      { text: '你是小王吗？', rate: 'normal' },
      { text: '你是小王吗？', rate: 'slow' },
    ]);
  });

  it('reads every line in order with Nghe cả bài', async () => {
    const speaker = new FakeSpeaker();
    renderReader(speaker);
    fireEvent.click(screen.getByRole('button', { name: t.listenAll }));
    await waitFor(() => expect(speaker.spoken).toHaveLength(3));
    expect(speaker.spoken.map((s) => s.text)).toEqual([
      '你好！',
      '你是小王吗？',
      '是。',
    ]);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: t.listenAll })).toBeTruthy(),
    );
  });

  it('highlights the current line and Dừng cancels the remaining lines', async () => {
    const speaker = new ManualSpeaker();
    renderReader(speaker);
    fireEvent.click(screen.getByRole('button', { name: t.listenAll }));
    const items = screen.getAllByRole('listitem');
    expect(items[0].getAttribute('aria-current')).toBe('true');
    expect(speaker.spoken).toEqual(['你好！']);

    await act(async () => {
      speaker.finish();
    });
    await waitFor(() => expect(speaker.spoken).toHaveLength(2));
    expect(items[1].getAttribute('aria-current')).toBe('true');
    expect(items[0].getAttribute('aria-current')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: t.stop }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(speaker.cancelCount).toBeGreaterThan(0);
    expect(speaker.spoken).toEqual(['你好！', '你是小王吗？']);
    expect(items[1].getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('button', { name: t.listenAll })).toBeTruthy();
  });
});
