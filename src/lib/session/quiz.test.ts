import { describe, expect, it } from 'vitest';
import type { Dialogue, Word } from '../../data/schema';
import { createRng } from './index';
import { buildQuiz, scoreQuiz, QUIZ_SIZE } from './quiz';

/** Hanzi of word n: a distinct CJK character. */
function hanziOf(n: number): string {
  return String.fromCodePoint(0x4e00 + n);
}

function makeWord(n: number, overrides: Partial<Word> = {}): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi: hanziOf(n),
    pinyin: 'mā',
    tones: [1],
    hanViet: `hv${n}`,
    meaningVi: [`nghĩa ${n}`],
    pos: 'n',
    level: 1,
    // Two known words, so the build game can split it into two pieces.
    example: {
      zh: `${hanziOf(n)}${hanziOf(n === 1 ? 2 : n - 1)}`,
      pinyin: 'mā mā',
      vi: `ví dụ ${n}`,
    },
    reviewed: false,
    ...overrides,
  };
}

function makeWords(count: number): Word[] {
  return Array.from({ length: count }, (_, i) => makeWord(i + 1));
}

function makeDialogue(words: readonly Word[]): Dialogue {
  return {
    id: 'h1-d01',
    episode: 1,
    title: 'Tiêu đề',
    characters: ['minh'],
    lines: words.map((w, i) => ({
      speaker: 'minh',
      zh: `${w.hanzi}${(words[(i + 1) % words.length] as Word).hanzi}`,
      pinyin: 'mā mā',
      vi: `câu ${i}`,
    })),
    properNouns: [],
  };
}

describe('FR-7: buildQuiz', () => {
  const words = makeWords(24);
  const dialogue = makeDialogue(words);

  it('FR-7: makes 10 questions for a 24-word lesson, never flashcard or speed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const quiz = buildQuiz({
        words,
        dialogue,
        hasVoice: true,
        rng: createRng(seed),
      });
      expect(quiz).toHaveLength(QUIZ_SIZE);
      for (const q of quiz) {
        expect(q.game).not.toBe('flashcard');
        expect(q.game).not.toBe('speed');
      }
      expect(new Set(quiz.map((q) => q.id)).size).toBe(QUIZ_SIZE);
    }
  });

  it('FR-7: without a voice there is no listen-pick or tone question', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const quiz = buildQuiz({
        words,
        dialogue,
        hasVoice: false,
        rng: createRng(seed),
      });
      expect(quiz).toHaveLength(QUIZ_SIZE);
      const games = new Set(quiz.map((q) => q.game));
      expect(games.has('listen-pick')).toBe(false);
      expect(games.has('tone')).toBe(false);
    }
  });

  it('FR-7: spreads games and words', () => {
    const quiz = buildQuiz({
      words,
      dialogue,
      hasVoice: true,
      rng: createRng(7),
    });
    expect(new Set(quiz.map((q) => q.wordId)).size).toBe(QUIZ_SIZE);
    const counts = new Map<string, number>();
    for (const q of quiz) counts.set(q.game, (counts.get(q.game) ?? 0) + 1);
    // Six games share ten questions: none gets more than two.
    expect(counts.size).toBe(6);
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });

  it('FR-7: is deterministic for the same seed', () => {
    const make = () =>
      buildQuiz({ words, dialogue, hasVoice: true, rng: createRng(42) });
    expect(make()).toEqual(make());
  });

  it('FR-7: falls through to other games for words some makers reject', () => {
    // Half the words have no Hán Việt reading and a two-syllable pinyin that
    // the tone game cannot ask; the quiz still reaches ten questions.
    const mixed = words.map((w, i) =>
      i % 2 === 0 ? { ...w, hanViet: '', tones: [1, 1], pinyin: 'mā mā' } : w,
    );
    for (let seed = 1; seed <= 20; seed++) {
      const quiz = buildQuiz({
        words: mixed,
        dialogue,
        hasVoice: true,
        rng: createRng(seed),
      });
      expect(quiz).toHaveLength(QUIZ_SIZE);
      for (const q of quiz) {
        if (q.game === 'hanviet') {
          expect(mixed.find((w) => w.id === q.wordId)?.hanViet).not.toBe('');
        }
      }
    }
  });

  it('FR-7: reuses words with another game when the lesson has few words', () => {
    const quiz = buildQuiz({
      words: makeWords(4),
      hasVoice: false,
      rng: createRng(3),
    });
    // Four words give hanviet only (match needs five, no dialogue for fill);
    // build uses the example sentences.
    expect(quiz).toHaveLength(QUIZ_SIZE);
    expect(new Set(quiz.map((q) => q.wordId)).size).toBe(4);
    expect(new Set(quiz.map((q) => q.id)).size).toBe(QUIZ_SIZE);
  });

  it('FR-7: returns fewer questions when the words cannot supply ten', () => {
    expect(buildQuiz({ words: [], hasVoice: true, rng: createRng(1) })).toEqual(
      [],
    );
    const quiz = buildQuiz({
      words: makeWords(4),
      hasVoice: false,
      rng: createRng(1),
      size: 3,
    });
    expect(quiz).toHaveLength(3);
  });
});

describe('FR-7: scoreQuiz', () => {
  const answers = (correct: number, total: number): boolean[] =>
    Array.from({ length: total }, (_, i) => i < correct);

  it('FR-7: passes 8 of 10 and fails 7 of 10', () => {
    expect(scoreQuiz(answers(8, 10))).toEqual({
      correct: 8,
      total: 10,
      percent: 80,
      pass: true,
    });
    expect(scoreQuiz(answers(7, 10))).toEqual({
      correct: 7,
      total: 10,
      percent: 70,
      pass: false,
    });
  });

  it('FR-7: 100 percent passes, an empty quiz does not', () => {
    expect(scoreQuiz(answers(10, 10)).pass).toBe(true);
    expect(scoreQuiz([])).toEqual({
      correct: 0,
      total: 0,
      percent: 0,
      pass: false,
    });
  });

  it('FR-7: rounding never lifts a score over the bar', () => {
    // 79.5 percent displays as 80 but is not a pass.
    const score = scoreQuiz(answers(159, 200));
    expect(score.percent).toBe(80);
    expect(score.pass).toBe(false);
  });
});
