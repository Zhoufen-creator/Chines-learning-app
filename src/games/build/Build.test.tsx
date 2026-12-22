import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import { shufflePieces } from '../../lib/session/makers/build';
import type { BuildQuestion } from '../../lib/session/types';
import Build from './Build';

afterEach(cleanup);

const t = viText.games.build;
const fb = viText.gameCommon.feedback;

const word: Word = {
  id: 'h1-0001',
  hanzi: '喝',
  pinyin: 'hē',
  tones: [1],
  hanViet: 'hát',
  meaningVi: ['uống'],
  pos: 'v',
  level: 1,
  example: { zh: '我喝水。', pinyin: 'Wǒ hē shuǐ.', vi: 'Tôi uống nước.' },
  reviewed: false,
};

function makeQuestion(id: string, pieces: string[], zh: string): BuildQuestion {
  return {
    id,
    game: 'build',
    wordId: word.id,
    sentence: { zh, vi: 'Tôi uống nước.' },
    pieces,
  };
}

const question = makeQuestion('q1', ['我', '喝', '水'], '我喝水。');

function setup(q: BuildQuestion = question) {
  const onAnswer = vi.fn();
  render(<Build question={q} word={word} onAnswer={onAnswer} />);
  return { onAnswer };
}

const bank = () => within(screen.getByRole('group', { name: t.bankLabel }));
const row = () => within(screen.getByRole('group', { name: t.answerLabel }));
const checkButton = () => screen.getByRole('button', { name: t.check });

async function tapBank(...pieces: string[]) {
  for (const piece of pieces) {
    await userEvent.click(bank().getByRole('button', { name: piece }));
  }
}

describe('Build game', () => {
  it('shows the Vietnamese meaning and a bank not in the correct order', () => {
    setup();
    expect(screen.getByText('Tôi uống nước.')).toBeTruthy();
    const names = bank()
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names).toEqual(shufflePieces(question.pieces, 'q1'));
    expect(names.join('')).not.toBe('我喝水');
    expect(checkButton().hasAttribute('disabled')).toBe(true);
  });

  it('calls onAnswer once with correct true for the right order', async () => {
    const { onAnswer } = setup();
    await tapBank('我', '喝', '水');
    expect(checkButton().hasAttribute('disabled')).toBe(false);
    await userEvent.click(checkButton());
    expect(screen.getByText(fb.correct)).toBeTruthy();
    expect(screen.getByText('我喝水。')).toBeTruthy();
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });

  it('gives correct false for a wrong order', async () => {
    const { onAnswer } = setup();
    await tapBank('喝', '我', '水');
    await userEvent.click(checkButton());
    expect(screen.getByText(fb.incorrect)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: false });
  });

  it('returns a placed piece when tapped', async () => {
    setup();
    await tapBank('我', '喝');
    await userEvent.click(row().getByRole('button', { name: '我' }));
    expect(
      row()
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['喝']);
    expect(bank().getByRole('button', { name: '我' })).toBeTruthy();
    expect(checkButton().hasAttribute('disabled')).toBe(true);
  });

  it('accepts either order of identical pieces', async () => {
    const q = makeQuestion('q2', ['好', '好', '吗'], '好好吗？');
    const first = setup(q);
    const buttons = () => bank().getAllByRole('button');
    // Place the pieces by bank position so the two 好 take either slot.
    await userEvent.click(buttons().find((b) => b.textContent === '好')!);
    await userEvent.click(buttons().find((b) => b.textContent === '好')!);
    await userEvent.click(buttons().find((b) => b.textContent === '吗')!);
    await userEvent.click(checkButton());
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(first.onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });

  it('is playable by keyboard', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    // Tab lands on the first piece of the bank.
    await user.tab();
    expect(document.activeElement).toBe(bank().getAllByRole('button')[0]);
    // Place with Enter: focus the right piece each time.
    for (const piece of ['我', '喝']) {
      const target = bank().getByRole('button', { name: piece });
      target.focus();
      await user.keyboard('{Enter}');
    }
    expect(row().getAllByRole('button')).toHaveLength(2);
    // Backspace removes the last placed piece.
    await user.keyboard('{Backspace}');
    expect(
      row()
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['我']);
    // Focus moved back to the returned piece, so Space places it again.
    expect(document.activeElement?.textContent).toBe('喝');
    await user.keyboard(' ');
    expect(row().getAllByRole('button')).toHaveLength(2);
    // Focus moved on to the remaining piece, which is then placed.
    expect(document.activeElement?.textContent).toBe('水');
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(checkButton());
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });
});
