import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { ToneQuestion } from '../../lib/session/types';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';
import Tone from './Tone';

afterEach(cleanup);

const t = viText.games.tone;
const fb = viText.gameCommon.feedback;

const word: Word = {
  id: 'h1-0002',
  hanzi: '朋友',
  pinyin: 'péng you',
  tones: [2, 0],
  hanViet: 'bằng hữu',
  meaningVi: ['bạn bè'],
  pos: 'n',
  level: 1,
  example: {
    zh: '他是我的朋友。',
    pinyin: 'Tā shì wǒ de péngyou.',
    vi: 'Anh ấy là bạn tôi.',
  },
  reviewed: false,
};

const question: ToneQuestion = {
  id: 'q1',
  game: 'tone',
  wordId: word.id,
  syllableIndex: 0,
};

function setup(q: ToneQuestion = question) {
  const onAnswer = vi.fn();
  const speaker = new FakeSpeaker();
  const wrap = ({ children }: { children: ReactNode }) => (
    <SpeakerProvider speaker={speaker}>{children}</SpeakerProvider>
  );
  const view = render(<Tone question={q} word={word} onAnswer={onAnswer} />, {
    wrapper: wrap,
  });
  return { onAnswer, speaker, ...view };
}

describe('Tone game', () => {
  it('speaks the whole word on mount and slowly on Nghe chậm', async () => {
    const { speaker } = setup();
    expect(speaker.spoken).toEqual([{ text: '朋友', rate: 'normal' }]);
    await userEvent.click(screen.getByRole('button', { name: t.replaySlow }));
    expect(speaker.spoken.at(-1)).toEqual({ text: '朋友', rate: 'slow' });
    await userEvent.click(screen.getByRole('button', { name: t.replay }));
    expect(speaker.spoken.at(-1)).toEqual({ text: '朋友', rate: 'normal' });
  });

  it('shows the meaning and highlights the asked character', () => {
    const { container } = setup({ ...question, syllableIndex: 1 });
    expect(screen.getByText('bạn bè')).toBeInTheDocument();
    const marks = container.querySelectorAll('mark');
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveTextContent('友');
    expect(marks[0]).toHaveTextContent(t.askedCharSr);
  });

  it('offers five tone buttons', () => {
    setup();
    for (const label of Object.values(t.choices)) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    }
  });

  it('correct tone gives onAnswer once with correct true after Tiếp tục', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: t.choices[2] }));
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    await userEvent.keyboard('{Enter}');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });

  it('another tone gives correct false', async () => {
    const { onAnswer } = setup();
    await userEvent.click(screen.getByRole('button', { name: t.choices[4] }));
    await userEvent.click(screen.getByRole('button', { name: fb.continue }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: false });
  });

  it('keys 1-5 pick tones and Enter continues', async () => {
    const { onAnswer } = setup({ ...question, syllableIndex: 1 });
    // Second syllable is neutral: key 5.
    await userEvent.keyboard('5');
    expect(screen.getByText(fb.correct)).toBeInTheDocument();
    await userEvent.keyboard('1');
    expect(onAnswer).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });

  it.each([
    ['1', false],
    ['2', true],
    ['3', false],
    ['4', false],
    ['5', false],
  ])('key %s on a tone-2 syllable gives correct %s', async (key, correct) => {
    const { onAnswer } = setup();
    await userEvent.keyboard(key);
    await userEvent.keyboard('{Enter}');
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct });
  });

  it('hides pinyin before the answer and shows it tone-coloured after', async () => {
    const { container } = setup();
    expect(container).not.toHaveTextContent('péng');
    expect(container.querySelector('[data-tone]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: t.choices[1] }));
    const syllables = container.querySelectorAll('[data-tone]');
    expect(syllables).toHaveLength(2);
    expect(syllables[0]).toHaveTextContent('péng');
    expect(syllables[0]).toHaveAttribute('data-tone', '2');
    expect(syllables[0]?.getAttribute('style')).toContain('--tone-2');
    expect(syllables[1]).toHaveAttribute('data-tone', '0');
  });
});
