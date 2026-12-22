import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import { createRng } from '../../lib/session';
import type { SpeedQuestion } from '../../lib/session/types';
import Speed from './Speed';

beforeEach(() => {
  vi.useFakeTimers();
});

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
const [first, ...rest] = words as [Word, ...Word[]];
const byHanzi = new Map(words.map((w) => [w.hanzi, w]));

const question: SpeedQuestion = {
  id: 'q1',
  game: 'speed',
  wordId: first.id,
  poolIds: words.map((w) => w.id),
};

const t = viText.games.speed;

function setup(poolWords: readonly Word[] = words) {
  const onAnswer = vi.fn();
  const [head, ...others] = poolWords as [Word, ...Word[]];
  render(
    <Speed
      question={{ ...question, wordId: head.id }}
      word={head}
      extraWords={others}
      onAnswer={onAnswer}
      rng={createRng(11)}
    />,
  );
  return onAnswer;
}

/** The Word whose hanzi is on screen. */
function current(): Word {
  const hanzi = document.querySelector('[lang="zh-Hans"]')?.textContent ?? '';
  const w = byHanzi.get(hanzi);
  if (w === undefined) throw new Error(`unknown hanzi ${hanzi}`);
  return w;
}

function pickRight(): void {
  fireEvent.click(screen.getByRole('button', { name: meaningName(current()) }));
}

function pickWrong(): void {
  const wrong = words.find((w) => w.id !== current().id);
  if (wrong === undefined) throw new Error('no wrong word');
  fireEvent.click(screen.getByRole('button', { name: meaningName(wrong) }));
}

function meaningName(w: Word): RegExp {
  return new RegExp(`${w.meaningVi[0] ?? ''}$`);
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('Speed', () => {
  it('shows a start screen and no timer before Bắt đầu', () => {
    setup();
    expect(screen.getByRole('button', { name: t.start })).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('shows the timer and a 2x2 grid of four choices after start', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    expect(screen.getByRole('timer').textContent).toContain('60');
    const group = screen.getByRole('group', { name: t.choicesLabel });
    expect(group.className).toContain('grid-cols-2');
    expect(group.querySelectorAll('button')).toHaveLength(4);
    advance(5000);
    expect(screen.getByRole('timer').textContent).toContain('55');
  });

  it('answers with keys 1-4 and moves to a different word without a continue step', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    const before = current().id;
    fireEvent.keyDown(window, { key: '1' });
    expect(current().id).not.toBe(before);
    expect(screen.getByRole('status').textContent).toMatch(
      new RegExp(`${t.right}|${t.wrong}`),
    );
    expect(
      screen.queryByRole('button', {
        name: viText.gameCommon.feedback.continue,
      }),
    ).toBeNull();
    fireEvent.keyDown(window, { key: '4' });
    fireEvent.keyDown(window, { key: '5' });
    advance(60_000);
    // Two answers were accepted; key 5 is not an answer.
    expect(
      screen.getByText(`${t.answeredLabel}: 2`, { exact: false }),
    ).toBeTruthy();
  });

  it('stops accepting answers after 60 s and calls onAnswer once', () => {
    const onAnswer = setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    pickRight();
    pickRight();
    pickWrong();
    advance(59_000);
    expect(onAnswer).not.toHaveBeenCalled();
    advance(1000);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    const result = onAnswer.mock.calls[0]?.[0];
    expect(result.score).toBe(2);
    expect(result.correct).toBe(true);
    expect(result.durationMs).toBe(60_000);
    expect(result.items).toHaveLength(3);
    expect(result.items.map((i: { correct: boolean }) => i.correct)).toEqual([
      true,
      true,
      false,
    ]);
    expect(result.items[0].wordId).toMatch(/^h1-/);

    // Late input and more time change nothing.
    fireEvent.keyDown(window, { key: '1' });
    advance(10_000);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.getByText(t.timeUp)).toBeTruthy();
  });

  it('reports correct false and score 0 when nothing was right', () => {
    const onAnswer = setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    pickWrong();
    pickWrong();
    advance(60_000);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    const result = onAnswer.mock.calls[0]?.[0];
    expect(result.correct).toBe(false);
    expect(result.score).toBe(0);
    expect(result.items).toHaveLength(2);
  });

  it('reports score 0 and no items when nothing was answered', () => {
    const onAnswer = setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    advance(60_000);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    const result = onAnswer.mock.calls[0]?.[0];
    expect(result).toMatchObject({ correct: false, score: 0, items: [] });
  });

  it('does not accept an answer or call twice when both land in the same tick', () => {
    const onAnswer = setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    pickRight();
    // Move the clock past the deadline without letting the interval fire.
    vi.setSystemTime(Date.now() + 60_000);
    pickRight();
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0].items).toHaveLength(1);
    advance(5000);
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it('stops the timer on unmount', () => {
    const onAnswer = setup();
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    cleanup();
    advance(120_000);
    expect(onAnswer).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses an injected clock', () => {
    let now = 5000;
    const onAnswer = vi.fn();
    render(
      <Speed
        question={question}
        word={first}
        extraWords={rest}
        onAnswer={onAnswer}
        clock={() => now}
        rng={createRng(2)}
        durationMs={10_000}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t.start }));
    now = 16_000;
    advance(100);
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer.mock.calls[0]?.[0].durationMs).toBe(10_000);
  });

  it('shows a notice instead of Bắt đầu when the pool is too small', () => {
    const lone = [first];
    setup(lone);
    expect(screen.queryByRole('button', { name: t.start })).toBeNull();
    expect(screen.getByText(t.noPool)).toBeTruthy();
  });
});
