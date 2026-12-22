import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { FillQuestion } from '../../lib/session/types';
import Fill from './Fill';

afterEach(cleanup);

function makeWord(n: number, hanzi: string): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: ['nghĩa'],
    pos: 'n',
    level: 1,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

const words = [
  makeWord(1, '学生'),
  makeWord(2, '老师'),
  makeWord(3, '朋友'),
  makeWord(4, '医生'),
];
const [answer, ...others] = words as [Word, ...Word[]];

// The answer sits at position 2 so key 2 is right and key 1 is wrong.
const question: FillQuestion = {
  id: 'q1',
  game: 'fill',
  wordId: answer.id,
  line: {
    zh: '我是学生。',
    pinyin: 'Wǒ shì xuésheng.',
    vi: 'Tôi là học sinh.',
  },
  blank: '学生',
  blankOffset: 2,
  choiceIds: [others[0]!.id, answer.id, others[1]!.id, others[2]!.id],
};

const t = viText.games.fill;
const fb = viText.gameCommon.feedback;

function setup() {
  const onAnswer = vi.fn();
  render(
    <Fill
      question={question}
      word={answer}
      extraWords={others}
      onAnswer={onAnswer}
    />,
  );
  return { onAnswer };
}

describe('Fill', () => {
  it('shows the sentence with a blank, its meaning and four choices', () => {
    setup();
    expect(screen.getByRole('img', { name: t.blankLabel })).toBeInTheDocument();
    expect(screen.getByText(/^我是/)).toBeInTheDocument();
    expect(screen.queryByText(/学生。/)).not.toBeInTheDocument();
    expect(screen.getByText('Tôi là học sinh.')).toBeInTheDocument();
    const group = screen.getByRole('group', { name: t.choicesLabel });
    const buttons = group.querySelectorAll('button');
    expect(buttons).toHaveLength(4);
    expect(buttons[1]).toHaveTextContent('学生');
  });

  it('right pick shows the full sentence and answers once on continue', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: /学生/ }));
    expect(screen.getByText(fb.correct)).toBeInTheDocument();
    expect(
      screen.getByText(/我是学生。 · Wǒ shì xuésheng\./),
    ).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({ correct: true });
  });

  it('wrong pick leads to one call with correct false', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: /老师/ }));
    expect(screen.getByText(fb.incorrect)).toBeInTheDocument();
    // A second pick after answering is ignored.
    await userEvent.click(screen.getByRole('button', { name: /学生/ }));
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
