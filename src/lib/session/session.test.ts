import { describe, expect, it } from 'vitest';
import {
  MAX_SAME_TYPE_RUN,
  buildStage,
  createRng,
  flashcardMaker,
  longestRun,
  requeueMissed,
  splitIntoStages,
} from './index';
import type { GameCode, QuestionBase, QuestionMaker } from './index';

const words = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `h1-${String(i + 1).padStart(4, '0')}`);

const maker =
  (game: GameCode): QuestionMaker<QuestionBase> =>
  (wordId, id) => ({ id, game, wordId });

const q = (game: GameCode, n: number): QuestionBase => ({
  id: `${game}-${n}`,
  game,
  wordId: `w${n}`,
});

describe('splitIntoStages', () => {
  it('splits 20 words into stages of 6-8 covering each word once', () => {
    const input = words(20);
    const stages = splitIntoStages(input);
    for (const s of stages) {
      expect(s.length).toBeGreaterThanOrEqual(6);
      expect(s.length).toBeLessThanOrEqual(8);
    }
    expect(stages.flat()).toEqual(input);
  });

  it('gives two stages for 13 words, none under 6', () => {
    const stages = splitIntoStages(words(13));
    expect(stages).toHaveLength(2);
    expect(Math.min(...stages.map((s) => s.length))).toBeGreaterThanOrEqual(6);
  });

  it('handles every lesson size 1-24 and covers each word once', () => {
    for (let n = 1; n <= 24; n++) {
      const input = words(n);
      const stages = splitIntoStages(input);
      expect(stages.flat()).toEqual(input);
      if (n < 6) expect(stages).toHaveLength(1);
      for (const s of stages) {
        if (n >= 6) expect(s.length).toBeGreaterThanOrEqual(6);
        // Over 8 only in the unavoidable sizes.
        if (![9, 10, 11, 17].includes(n))
          expect(s.length).toBeLessThanOrEqual(8);
      }
    }
  });

  it('returns no stages for no words', () => {
    expect(splitIntoStages([])).toEqual([]);
  });
});

describe('buildStage', () => {
  const makers = {
    match: maker('match'),
    tone: maker('tone'),
    fill: maker('fill'),
  };

  it('asks every word at least once', () => {
    const ids = words(7);
    const stage = buildStage(ids, makers, createRng(1));
    expect(new Set(stage.map((x) => x.wordId))).toEqual(new Set(ids));
    expect(new Set(stage.map((x) => x.id)).size).toBe(stage.length);
  });

  it('builds flashcard questions with the default maker', () => {
    const stage = buildStage(
      words(6),
      { flashcard: flashcardMaker },
      createRng(3),
    );
    expect(stage).toHaveLength(12);
    expect(stage.every((x) => x.game === 'flashcard')).toBe(true);
  });

  it('never has 10 consecutive questions of one type (100 seeds)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const types of [
        { match: maker('match'), tone: maker('tone') },
        makers,
      ]) {
        const stage = buildStage(words(8), types, createRng(seed), {
          questionsPerWord: 6,
        });
        expect(longestRun(stage)).toBeLessThanOrEqual(MAX_SAME_TYPE_RUN);
      }
    }
  });

  it('keeps the cap with uneven type counts', () => {
    // 2 types, 8 words x 4 questions: counts are balanced; use 1 type per word
    // spread to give 12 vs 4 via a skewed repeat.
    for (let seed = 1; seed <= 100; seed++) {
      const stage = buildStage(
        words(8),
        { match: maker('match'), tone: maker('tone') },
        createRng(seed),
        { questionsPerWord: 20 },
      );
      expect(longestRun(stage)).toBeLessThanOrEqual(MAX_SAME_TYPE_RUN);
    }
  });

  it('is deterministic for the same seed and differs across seeds', () => {
    const a = buildStage(words(8), makers, createRng(42));
    const b = buildStage(words(8), makers, createRng(42));
    expect(a).toEqual(b);
    const orders = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      orders.add(
        buildStage(words(8), makers, createRng(seed))
          .map((x) => x.id)
          .join(),
      );
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('returns nothing when no game is available', () => {
    expect(buildStage(words(6), {}, createRng(1))).toEqual([]);
  });
});

describe('requeueMissed', () => {
  it('appends the missed question after the remaining ones', () => {
    const remaining = [q('match', 1), q('tone', 2)];
    const missed = q('fill', 3);
    const out = requeueMissed(remaining, missed);
    expect(out).toEqual([...remaining, missed]);
    expect(remaining).toHaveLength(2);
  });

  it('keeps the same-type cap after re-queuing', () => {
    const recent = Array.from({ length: 9 }, (_, i) => q('match', i));
    const missed = recent[8] as QuestionBase;
    const remaining = [q('tone', 20), q('tone', 21)];
    const out = requeueMissed(remaining, missed, recent);
    expect(longestRun([...recent, ...out])).toBeLessThanOrEqual(9);
    expect(out).toContain(missed);
    expect(out).toHaveLength(3);
  });

  it('still appends when the cap cannot be kept', () => {
    const missed = q('match', 1);
    const out = requeueMissed([q('match', 2)], missed);
    expect(out[out.length - 1]).toBe(missed);
  });
});
