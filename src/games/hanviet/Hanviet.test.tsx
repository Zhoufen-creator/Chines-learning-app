import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { HanvietQuestion } from '../../lib/session/types';
import Hanviet from './Hanviet';

afterEach(cleanup);

function makeWord(
  n: number,
  hanzi: string,
  hanViet: string,
  meaning: string,
): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'xuéshēng',
    hanViet,
    tones: [1],
    meaningVi: [meaning],
    pos: 'n',
    level: 1,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

const words = [
  makeWord(1, '学生', 'học sinh', 'học sinh (người)'),
  makeWord(2, '水', 'thủy', 'nước'),
  makeWord(3, '茶', 'trà', 'trà uống'),
  makeWord(4, '书', 'thư', 'sách'),
];
const [answer, ...others] = words as [Word, ...Word[]];

// The answer sits at position 2 so key 2 is right and key 1 is wrong.
const question: HanvietQuestion = {
  id: 'q1',
  game: 'hanviet',
  wordId: answer.id,
  choiceIds: [others[0]!.id, answer.id, others[1]!.id, others[2]!.id],
};

const t = viText.games.hanviet;
const fb = viText.gameCommon.feedback;

function setup() {
  const onAnswer = vi.fn();
  render(
    <Hanviet
      question={question}
      word={answer}
      extraWords={others}
      onAnswer={onAnswer}
    />,
  );
  return { onAnswer };
}

describe('Hanviet', () => {
  it('shows the hanzi and each character reading', () => {
    setup();
    expect(screen.getByText('学生')).toBeInTheDocument();
    expect(screen.getByText('học · sinh')).toBeInTheDocument();
    const group = screen.getByRole('group', { name: t.choicesLabel });
    expect(group.querySelectorAll('button')).toHaveLength(4);
    for (const button of group.querySelectorAll('button')) {
      expect(button.className).toContain('min-h-11');
    }
  });

  it('right pick shows feedback and answers once on continue', async () => {
    const { onAnswer } = setup();
    await userEvent.click(
      screen.getByRole('button', { name: /học sinh \(người\)/ }),
    );
    expect(screen.getByText(fb.correct)).toBeInTheDocument();
    expect(screen.getByText(/xuéshēng/)).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({ correct: true });
  });

  it('wrong pick leads to one call with correct false', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: /nước/ }));
    expect(screen.getByText(fb.incorrect)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: /học sinh \(người\)/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({ correct: false });
  });

  it('keys 1-4 pick and Enter continues', async () => {
    const { onAnswer } = setup();
    await userEvent.keyboard('2');
    expect(screen.getByText(fb.correct)).toBeInTheDocument();
    await userEvent.keyboard('1');
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({ correct: true });
  });

  it('key 4 picks the fourth choice as a wrong answer', async () => {
    const { onAnswer } = setup();
    await userEvent.keyboard('4{Enter}');
    expect(onAnswer).toHaveBeenCalledWith({ correct: false });
  });
});
