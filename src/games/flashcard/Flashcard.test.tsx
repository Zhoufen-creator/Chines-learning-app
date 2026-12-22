import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { FlashcardQuestion } from '../../lib/session/types';
import { SRS_RATING } from '../../lib/srs';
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

function setup() {
  const onAnswer = vi.fn();
  const view = render(
    <Flashcard question={question} word={word} onAnswer={onAnswer} />,
  );
  return { onAnswer, ...view };
}

const t = viText.games.flashcard;

describe('Flashcard', () => {
  it('shows hanzi and emoji but hides pinyin until flipped', () => {
    setup();
    expect(screen.getByText('苹果')).toBeInTheDocument();
    expect(screen.getByText('🍎')).toBeInTheDocument();
    expect(screen.queryByText('píngguǒ')).not.toBeInTheDocument();
    expect(screen.queryByText(t.grades.good)).not.toBeInTheDocument();
  });

  it('shows pinyin, Hán Việt, meanings, example and mnemonic after flipping', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    expect(screen.getByText('píngguǒ')).toBeInTheDocument();
    expect(screen.getByText('bình quả')).toBeInTheDocument();
    expect(screen.getByText('quả táo; táo tây')).toBeInTheDocument();
    expect(screen.getByText('我想吃苹果。')).toBeInTheDocument();
    expect(screen.getByText('Wǒ xiǎng chī píngguǒ.')).toBeInTheDocument();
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
    expect(screen.getByText('píngguǒ')).toBeInTheDocument();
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
    expect(screen.queryByText('píngguǒ')).not.toBeInTheDocument();

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: ' ', bubbles: true });
    expect(screen.queryByText('píngguǒ')).not.toBeInTheDocument();
    input.remove();

    fireEvent.keyDown(window, { key: ' ' });
    expect(screen.getByText('píngguǒ')).toBeInTheDocument();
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
    const { rerender } = render(
      <Flashcard question={question} word={word} onAnswer={onAnswer} />,
    );
    await userEvent.click(screen.getByRole('button', { name: t.flip }));
    rerender(
      <Flashcard
        question={{ ...question, id: 'q2' }}
        word={word}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.queryByText('píngguǒ')).not.toBeInTheDocument();
  });
});
