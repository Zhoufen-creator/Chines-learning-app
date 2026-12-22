import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { MatchQuestion } from '../../lib/session/types';
import Match from './Match';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function makeWord(n: number, hanzi: string, meaning: string): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: [meaning],
    pos: 'n',
    level: 1,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

const words = [
  makeWord(1, '苹果', 'quả táo'),
  makeWord(2, '水', 'nước'),
  makeWord(3, '茶', 'trà'),
  makeWord(4, '书', 'sách'),
  makeWord(5, '猫', 'mèo'),
];
const [answer, ...others] = words as [Word, ...Word[]];

const question: MatchQuestion = {
  id: 'q1',
  game: 'match',
  wordId: answer.id,
  wordIds: words.map((w) => w.id),
};

const t = viText.games.match;

function setup(clockValues: number[] = [1000, 4500]) {
  const onAnswer = vi.fn();
  const values = [...clockValues];
  const clock = vi.fn(() => values.shift() ?? 0);
  render(
    <Match
      question={question}
      word={answer}
      extraWords={others}
      onAnswer={onAnswer}
      clock={clock}
    />,
  );
  return { onAnswer, clock };
}

function hanziButton(w: Word): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(w.hanzi) });
}
function meaningButton(w: Word): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(w.meaningVi[0] ?? '') });
}

describe('Match', () => {
  it('shows two columns of five buttons', () => {
    setup();
    const hanzi = screen.getByRole('group', { name: t.hanziColumn });
    const meanings = screen.getByRole('group', { name: t.meaningColumn });
    expect(hanzi.querySelectorAll('button')).toHaveLength(5);
    expect(meanings.querySelectorAll('button')).toHaveLength(5);
  });

  it('answers once with correct true and the clock duration', async () => {
    const { onAnswer } = setup([1000, 4500]);
    for (const w of words) {
      await userEvent.click(hanziButton(w));
      await userEvent.click(meaningButton(w));
    }
    expect(onAnswer).toHaveBeenCalledTimes(1);
    const result = onAnswer.mock.calls[0]?.[0] as {
      correct: boolean;
      durationMs: number;
      items: { wordId: string; correct: boolean }[];
    };
    expect(result.correct).toBe(true);
    expect(result.durationMs).toBe(3500);
    expect(result.items).toHaveLength(5);
    expect(result.items.every((i) => i.correct)).toBe(true);
    expect(screen.getByText(t.done)).toBeInTheDocument();
    expect(screen.getAllByText(t.matchedLabel)).toHaveLength(10);
  });

  it('a wrong first attempt on the question word gives correct false', async () => {
    // fireEvent: user-event hangs under vitest fake timers.
    vi.useFakeTimers();
    const { onAnswer } = setup([0, 9000]);
    fireEvent.click(hanziButton(answer));
    fireEvent.click(meaningButton(others[0] as Word));
    expect(screen.getAllByText(t.wrongLabel)).toHaveLength(2);
    // Input is ignored while the wrong pair is shown.
    fireEvent.click(meaningButton(answer));
    expect(screen.getAllByText(t.wrongLabel)).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByText(t.wrongLabel)).toBeNull();
    for (const w of words) {
      fireEvent.click(hanziButton(w));
      fireEvent.click(meaningButton(w));
    }
    expect(onAnswer).toHaveBeenCalledTimes(1);
    const result = onAnswer.mock.calls[0]?.[0] as {
      correct: boolean;
      items: { wordId: string; correct: boolean }[];
    };
    expect(result.correct).toBe(false);
    const bad = result.items.filter((i) => !i.correct).map((i) => i.wordId);
    expect(bad.sort()).toEqual([answer.id, (others[0] as Word).id].sort());
  });

  it('a mistake on another word keeps correct true but flags the items', async () => {
    // fireEvent: user-event hangs under vitest fake timers.
    vi.useFakeTimers();
    const { onAnswer } = setup();
    fireEvent.click(hanziButton(others[0] as Word));
    fireEvent.click(meaningButton(others[1] as Word));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    for (const w of words) {
      fireEvent.click(hanziButton(w));
      fireEvent.click(meaningButton(w));
    }
    const result = onAnswer.mock.calls[0]?.[0] as {
      correct: boolean;
      items: { correct: boolean }[];
    };
    expect(result.correct).toBe(true);
    expect(result.items.filter((i) => !i.correct)).toHaveLength(2);
  });

  it('can be finished with the keyboard only', async () => {
    const { onAnswer } = setup();
    const user = userEvent.setup();
    for (const w of words) {
      // Focus the hanzi button by tabbing until it has focus.
      const h = hanziButton(w);
      for (let i = 0; i < 30 && document.activeElement !== h; i++) {
        await user.tab();
      }
      expect(h).toHaveFocus();
      await user.keyboard('{Enter}');
      const m = meaningButton(w);
      for (let i = 0; i < 30 && document.activeElement !== m; i++) {
        await user.tab();
      }
      expect(m).toHaveFocus();
      await user.keyboard(' ');
    }
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0]).toMatchObject({ correct: true });
  });
});
