import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { ListenPickQuestion } from '../../lib/session/types';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';
import ListenPick from './ListenPick';

afterEach(cleanup);

function makeWord(n: number, hanzi: string, pinyin: string, vi: string): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin,
    hanViet: 'hv',
    tones: [1],
    meaningVi: [vi],
    pos: 'n',
    level: 1,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

const words = [
  makeWord(1, '苹果', 'píngguǒ', 'quả táo'),
  makeWord(2, '水', 'shuǐ', 'nước'),
  makeWord(3, '茶', 'chá', 'trà'),
  makeWord(4, '书', 'shū', 'sách'),
];
const [answer, ...others] = words as [Word, ...Word[]];

// The answer sits at position 2 so key 2 is right and key 1 is wrong.
const question: ListenPickQuestion = {
  id: 'q1',
  game: 'listen-pick',
  wordId: answer.id,
  choiceIds: [others[0]!.id, answer.id, others[1]!.id, others[2]!.id],
};

const t = viText.games['listen-pick'];
const fb = viText.gameCommon.feedback;

function setup() {
  const speaker = new FakeSpeaker();
  const onAnswer = vi.fn();
  render(
    <SpeakerProvider speaker={speaker}>
      <ListenPick
        question={question}
        word={answer}
        extraWords={others}
        onAnswer={onAnswer}
      />
    </SpeakerProvider>,
  );
  return { speaker, onAnswer };
}

describe('ListenPick', () => {
  it('speaks the hanzi on mount and shows four choices', () => {
    const { speaker } = setup();
    expect(speaker.spoken).toEqual([{ text: '苹果', rate: 'normal' }]);
    const group = screen.getByRole('group', { name: t.choicesLabel });
    expect(group.querySelectorAll('button')).toHaveLength(4);
    expect(screen.getByRole('button', { name: '苹果' })).toBeInTheDocument();
  });

  it('replays at normal and slow rate', async () => {
    const { speaker } = setup();
    await userEvent.click(screen.getByRole('button', { name: t.replay }));
    await userEvent.click(screen.getByRole('button', { name: t.slow }));
    expect(speaker.spoken.slice(1)).toEqual([
      { text: '苹果', rate: 'normal' },
      { text: '苹果', rate: 'slow' },
    ]);
  });

  it('right pick shows positive feedback and answers once on continue', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: '苹果' }));
    expect(screen.getByText(fb.correct)).toBeInTheDocument();
    expect(screen.getByText(/píngguǒ/)).toBeInTheDocument();
    expect(screen.getByText(/quả táo/)).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({ correct: true });
  });

  it('wrong pick leads to one call with correct false', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: '水' }));
    expect(screen.getByText(fb.incorrect)).toBeInTheDocument();
    // A second pick after answering is ignored.
    await userEvent.click(screen.getByRole('button', { name: '苹果' }));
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
