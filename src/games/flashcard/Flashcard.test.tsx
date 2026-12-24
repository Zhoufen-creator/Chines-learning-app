import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryProgressStore } from '../../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../../data/progress/ProgressContext';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { FlashcardQuestion } from '../../lib/session/types';
import { SRS_RATING } from '../../lib/srs';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';
import Flashcard from './Flashcard';

afterEach(cleanup);

const word: Word = {
  id: 'h1-0001',
  hanzi: '苹果',
  pinyin: 'píngguǒ',
  tones: [2, 3],
  hanViet: 'bình quả',
  meaningVi: ['quả táo', 'táo tây'],
  pos: 'n',
  level: 1,
  example: {
    zh: '我想吃苹果。',
    pinyin: 'Wǒ xiǎng chī píngguǒ.',
    vi: 'Tôi muốn ăn táo.',
  },
  emoji: '🍎',
  mnemonic: 'Bình an, quả ngọt.',
  reviewed: false,
};

const question: FlashcardQuestion = {
  id: 'q1',
  game: 'flashcard',
  wordId: word.id,
};

let speaker: FakeSpeaker;

function setup() {
  const onAnswer = vi.fn();
  speaker = new FakeSpeaker();
  const store = new MemoryProgressStore();
  const view = render(
    <ProgressProvider store={store}>
      <SpeakerProvider speaker={speaker}>
        <Flashcard question={question} word={word} onAnswer={onAnswer} />
      </SpeakerProvider>
    </ProgressProvider>,
  );
  return { onAnswer, store, ...view };
}

const t = viText.games.flashcard;

/** Pinyin renders each syllable in its own span, so match on joined text. */
function pinyinTexts(): string[] {
  return Array.from(document.querySelectorAll('[lang="zh-Latn-pinyin"]')).map(
    (el) => el.textContent ?? '',
  );
}

describe('Flashcard', () => {
  it('shows hanzi and emoji but hides pinyin until flipped', () => {
    setup();
    expect(screen.getByText('苹果')).toBeInTheDocument();
    expect(screen.getByText('🍎')).toBeInTheDocument();
    expect(pinyinTexts()).toEqual([]);
    expect(screen.queryByText(t.grades.good)).not.toBeInTheDocument();
  });

  it('shows pinyin, Hán Việt, meanings, example and mnemonic after flipping', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    expect(pinyinTexts()).toEqual(['píngguǒ', 'Wǒ xiǎng chī píngguǒ.']);
    expect(screen.getByText('bình quả')).toBeInTheDocument();
    expect(screen.getByText('quả táo; táo tây')).toBeInTheDocument();
    expect(screen.getByText('我想吃苹果。')).toBeInTheDocument();
    expect(screen.getByText('Tôi muốn ăn táo.')).toBeInTheDocument();
    expect(screen.getByText('Bình an, quả ngọt.')).toBeInTheDocument();
  });

  it('Nhớ gives correct true with rating Good', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    await userEvent.click(screen.getByRole('button', { name: t.grades.good }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({
      correct: true,
      rating: SRS_RATING.Good,
    });
  });

  it('Quên gives correct false with rating Again', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    await userEvent.click(screen.getByRole('button', { name: t.grades.again }));
    expect(onAnswer).toHaveBeenCalledWith({
      correct: false,
      rating: SRS_RATING.Again,
    });
  });

  it('works with the keyboard only: Space flips, 4 grades Easy', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    await user.keyboard('4');
    expect(onAnswer).not.toHaveBeenCalled();
    await user.keyboard(' ');
    expect(pinyinTexts()).toContain('píngguǒ');
    await user.keyboard('4');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({
      correct: true,
      rating: SRS_RATING.Easy,
    });
  });

  it('Enter flips and keys 1-3 map to Again, Hard, Good', async () => {
    for (const [key, rating] of [
      ['1', SRS_RATING.Again],
      ['2', SRS_RATING.Hard],
      ['3', SRS_RATING.Good],
    ] as const) {
      const { onAnswer } = setup();
      const user = userEvent.setup();
      await user.keyboard('{Enter}');
      await user.keyboard(key);
      expect(onAnswer).toHaveBeenCalledWith({
        correct: rating !== SRS_RATING.Again,
        rating,
      });
      cleanup();
    }
  });

  it('answers only once per card', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    await user.keyboard(' ');
    await user.keyboard('3');
    await user.keyboard('4');
    await user.click(screen.getByRole('button', { name: t.grades.good }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('ignores key repeats and keys typed in inputs', () => {
    const { onAnswer } = setup();
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    expect(pinyinTexts()).toEqual([]);

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: ' ', bubbles: true });
    expect(pinyinTexts()).toEqual([]);
    input.remove();

    fireEvent.keyDown(window, { key: ' ' });
    expect(pinyinTexts()).toContain('píngguǒ');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('removes its key listener on unmount', async () => {
    const { onAnswer, unmount } = setup();
    const user = userEvent.setup();
    await user.keyboard(' ');
    unmount();
    await user.keyboard('3');
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('resets to the front when the question changes', async () => {
    const onAnswer = vi.fn();
    const store = new MemoryProgressStore();
    const { rerender } = render(
      <ProgressProvider store={store}>
        <Flashcard question={question} word={word} onAnswer={onAnswer} />
      </ProgressProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    rerender(
      <ProgressProvider store={store}>
        <Flashcard
          question={{ ...question, id: 'q2' }}
          word={word}
          onAnswer={onAnswer}
        />
      </ProgressProvider>,
    );
    expect(pinyinTexts()).toEqual([]);
  });

  it('FR-5: word Nghe and Nghe chậm speak the hanzi on both sides', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: t.listen }));
    await user.click(screen.getByRole('button', { name: t.listenSlow }));
    await user.click(screen.getByRole('button', { name: t.flip }));
    await user.click(screen.getByRole('button', { name: t.listen }));
    await user.click(screen.getByRole('button', { name: t.listenSlow }));
    expect(speaker.spoken).toEqual([
      { text: '苹果', rate: 'normal' },
      { text: '苹果', rate: 'slow' },
      { text: '苹果', rate: 'normal' },
      { text: '苹果', rate: 'slow' },
    ]);
  });

  it('FR-5: the example Nghe button speaks the example sentence', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    expect(
      screen.queryByRole('button', { name: t.listenExampleLabel }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.flip }));
    await user.click(
      screen.getByRole('button', { name: t.listenExampleLabel }),
    );
    expect(speaker.spoken).toEqual([{ text: '我想吃苹果。', rate: 'normal' }]);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('colours the back pinyin by tone through the Pinyin component', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    const [wordPinyin, examplePinyin] = Array.from(
      document.querySelectorAll('[lang="zh-Latn-pinyin"]'),
    );
    expect(
      Array.from(wordPinyin.querySelectorAll('[data-tone]')).map((el) =>
        el.getAttribute('data-tone'),
      ),
    ).toEqual(['2', '3']);
    const colored = examplePinyin.querySelectorAll('[data-tone]');
    expect(colored.length).toBe(5);
    expect((colored[0] as HTMLElement).style.color).toBe('var(--tone-3)');
  });

  it('Space or Enter on a listen button plays audio without flipping', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    const listen = screen.getByRole('button', { name: t.listen });
    listen.focus();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');
    expect(speaker.spoken).toHaveLength(2);
    expect(pinyinTexts()).toEqual([]);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('Enter on a link outside the card follows the link and does not flip', async () => {
    const onAnswer = vi.fn();
    const onLink = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    render(
      <ProgressProvider store={new MemoryProgressStore()}>
        <SpeakerProvider speaker={new FakeSpeaker()}>
          <a href="#tu-dien" onClick={onLink}>
            Tra từ
          </a>
          <Flashcard question={question} word={word} onAnswer={onAnswer} />
        </SpeakerProvider>
      </ProgressProvider>,
    );
    const user = userEvent.setup();
    screen.getByRole('link', { name: 'Tra từ' }).focus();
    await user.keyboard('{Enter}');
    expect(onLink).toHaveBeenCalledTimes(1);
    expect(pinyinTexts()).toEqual([]);
    screen.getByRole('button', { name: t.flip }).focus();
    await user.keyboard('{Enter}');
    expect(pinyinTexts()).not.toEqual([]);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('Space or Enter on a listen button after flipping does not grade', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    await user.keyboard(' ');
    const example = screen.getByRole('button', { name: t.listenExampleLabel });
    example.focus();
    await user.keyboard(' ');
    await user.keyboard('{Enter}');
    expect(speaker.spoken).toEqual([
      { text: '我想吃苹果。', rate: 'normal' },
      { text: '我想吃苹果。', rate: 'normal' },
    ]);
    expect(onAnswer).not.toHaveBeenCalled();
    await user.keyboard('3');
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('FR-17: Báo lỗi từ này saves a report for the current word without grading', async () => {
    const { onAnswer, store } = setup();
    const user = userEvent.setup();
    expect(
      screen.queryByRole('button', { name: viText.wordReport.open }),
    ).not.toBeInTheDocument();
    await user.keyboard(' ');
    const opener = screen.getByRole('button', { name: viText.wordReport.open });
    await user.click(opener);

    const dialog = screen.getByRole('dialog');
    const note = within(dialog).getByRole('textbox', {
      name: viText.wordReport.noteLabel,
    });
    expect(note).toHaveFocus();
    await user.keyboard('12 sai nghĩa 34 ');
    expect(note).toHaveValue('12 sai nghĩa 34 ');
    expect(onAnswer).not.toHaveBeenCalled();
    expect(pinyinTexts()).toContain('píngguǒ');

    await user.click(
      within(dialog).getByRole('button', { name: viText.wordReport.submit }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(screen.getByText(viText.wordReport.saved)).toBeInTheDocument();

    const reports = await store.getWordReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      wordId: 'h1-0001',
      note: '12 sai nghĩa 34',
      resolved: false,
    });
    expect(onAnswer).not.toHaveBeenCalled();

    // Shortcuts work again once the dialog is closed.
    await user.keyboard('3');
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('FR-17: shortcuts stay off while the dialog is open and Huỷ closes it', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    await user.keyboard(' ');
    await user.click(
      screen.getByRole('button', { name: viText.wordReport.open }),
    );
    const dialog = screen.getByRole('dialog');
    const cancel = within(dialog).getByRole('button', {
      name: viText.wordReport.cancel,
    });
    cancel.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
