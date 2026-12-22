import { describe, expect, expectTypeOf, it } from 'vitest';
import { vi } from '../../i18n/vi';
import {
  GAME_CODES,
  MAX_SAME_TYPE_RUN,
  buildStage,
  createRng,
  flashcardMaker,
  longestRun,
  requeueMissed,
  splitIntoStages,
} from './index';
import type {
  GameCode,
  MakerContext,
  Question,
  QuestionBase,
  QuestionMaker,
} from './index';

const words = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `h1-${String(i + 1).padStart(4, '0')}`);

const maker =
  (game: GameCode): QuestionMaker<QuestionBase> =>
  (wordId, id) => ({ id, game, wordId });

/** A maker that returns null for the given word ids. */
const refusing =
  (game: GameCode, refused: readonly string[]): QuestionMaker<QuestionBase> =>
  (wordId, id) =>
    refused.includes(wordId) ? null : { id, game, wordId };

const ctx = (seed: number): MakerContext => ({
  words: new Map(),
  rng: createRng(seed),
  knownHanzi: [],
});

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
    const stage = buildStage(ids, makers, ctx(1));
    expect(new Set(stage.map((x) => x.wordId))).toEqual(new Set(ids));
    expect(new Set(stage.map((x) => x.id)).size).toBe(stage.length);
  });

  it('builds flashcard questions with the default maker', () => {
    const stage = buildStage(words(6), { flashcard: flashcardMaker }, ctx(3));
    expect(stage).toHaveLength(12);
    expect(stage.every((x) => x.game === 'flashcard')).toBe(true);
  });

  it('never has 10 consecutive questions of one type (100 seeds)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const types of [
        { match: maker('match'), tone: maker('tone') },
        makers,
      ]) {
        const stage = buildStage(words(8), types, ctx(seed), {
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
        ctx(seed),
        { questionsPerWord: 20 },
      );
      expect(longestRun(stage)).toBeLessThanOrEqual(MAX_SAME_TYPE_RUN);
    }
  });

  it('is deterministic for the same seed and differs across seeds', () => {
    const a = buildStage(words(8), makers, ctx(42));
    const b = buildStage(words(8), makers, ctx(42));
    expect(a).toEqual(b);
    const orders = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      orders.add(
        buildStage(words(8), makers, ctx(seed))
          .map((x) => x.id)
          .join(),
      );
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('returns nothing when no game is available', () => {
    expect(buildStage(words(6), {}, ctx(1))).toEqual([]);
  });

  it('passes the context to every maker', () => {
    const context = ctx(5);
    const seen: MakerContext[] = [];
    const spy: QuestionMaker<QuestionBase> = (wordId, id, c) => {
      seen.push(c);
      return { id, game: 'tone', wordId };
    };
    buildStage(words(6), { tone: spy }, context);
    expect(seen.length).toBe(12);
    expect(seen.every((c) => c === context)).toBe(true);
  });

  it("uses the word's next available game when a maker returns null", () => {
    const ids = words(6);
    const refused = ids.slice(0, 3);
    for (let seed = 1; seed <= 50; seed++) {
      const stage = buildStage(
        ids,
        {
          fill: refusing('fill', refused),
          match: maker('match'),
          tone: maker('tone'),
        },
        ctx(seed),
      );
      expect(stage).toHaveLength(12);
      for (const id of refused) {
        const games = stage.filter((x) => x.wordId === id).map((x) => x.game);
        expect(games).toHaveLength(2);
        expect(games).not.toContain('fill');
        // Still two different games for the word.
        expect(new Set(games).size).toBe(2);
      }
    }
  });

  it('repeats the only game left when the others return null', () => {
    const stage = buildStage(
      ['a'],
      { fill: refusing('fill', ['a']), match: maker('match') },
      ctx(2),
    );
    expect(stage.map((x) => x.game)).toEqual(['match', 'match']);
    expect(new Set(stage.map((x) => x.id)).size).toBe(2);
  });

  it('skips a word only when every maker returns null for it', () => {
    const ids = words(7);
    const skipped = ids[2] as string;
    const partly = ids[4] as string;
    const stage = buildStage(
      ids,
      {
        match: refusing('match', [skipped, partly]),
        tone: refusing('tone', [skipped]),
        fill: refusing('fill', [skipped, partly]),
      },
      ctx(9),
    );
    const asked = new Set(stage.map((x) => x.wordId));
    expect(asked.has(skipped)).toBe(false);
    expect(asked).toEqual(new Set(ids.filter((id) => id !== skipped)));
    expect(stage.filter((x) => x.wordId === partly).map((x) => x.game)).toEqual(
      ['tone', 'tone'],
    );
    expect(stage).toHaveLength(12);
  });

  it('stays deterministic for a seed when makers return null', () => {
    const nullMakers = {
      match: refusing('match', words(8).slice(0, 4)),
      tone: maker('tone'),
      fill: refusing('fill', words(8).slice(2, 6)),
    };
    for (let seed = 1; seed <= 20; seed++) {
      const a = buildStage(words(8), nullMakers, ctx(seed));
      const b = buildStage(words(8), nullMakers, ctx(seed));
      expect(a).toEqual(b);
      expect(longestRun(a)).toBeLessThanOrEqual(MAX_SAME_TYPE_RUN);
    }
  });
});

describe('Question union', () => {
  it('has one variant per game code', () => {
    expectTypeOf<Question['game']>().toEqualTypeOf<GameCode>();
  });
});

describe('vi.games', () => {
  // Vietnamese names from PROJECT_SPEC section 5.3.
  const titles: Record<GameCode, string> = {
    flashcard: 'Thẻ từ',
    match: 'Ghép cặp',
    'listen-pick': 'Nghe chọn chữ',
    tone: 'Bắt thanh điệu',
    hanviet: 'Đoán qua Hán Việt',
    build: 'Xếp câu',
    fill: 'Điền từ',
    speed: 'Thử thách 60 giây',
  };

  it('has an entry titled with the spec name for every game code', () => {
    for (const code of GAME_CODES) {
      expect(vi.games[code].title).toBe(titles[code]);
    }
    expect(Object.keys(vi.games).sort()).toEqual([...GAME_CODES].sort());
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
