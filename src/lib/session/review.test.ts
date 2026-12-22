import { describe, expect, it } from 'vitest';
import type { Word } from '../../data/schema';
import { createCard, type SrsCard } from '../srs';
import {
  MAX_REVIEW_WORDS,
  cardedWords,
  dueWords,
  planReview,
  reviewMakers,
} from './review';

const NOW = new Date('2026-03-10T12:00:00.000Z');

function makeWord(n: number): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi: String.fromCodePoint(0x4e00 + n),
    pinyin: 'mā',
    tones: [1],
    hanViet: `hv${n}`,
    meaningVi: [`nghĩa ${n}`],
    pos: 'n',
    level: 1,
    example: { zh: '例', pinyin: 'lì', vi: 'ví dụ' },
    reviewed: false,
  };
}

function cardDue(word: Word, due: string): SrsCard {
  return { ...createCard(word.id, NOW), due };
}

const words = Array.from({ length: 30 }, (_, i) => makeWord(i + 1));
const wordMap = new Map(words.map((w) => [w.id, w]));

describe('FR-4: review planning', () => {
  it('FR-4: takes at most 20 due words, earliest due first', () => {
    // Word n is due n hours before now, so word 30 is the most overdue.
    const cards = words.map((w, i) =>
      cardDue(w, new Date(NOW.getTime() - (i + 1) * 3_600_000).toISOString()),
    );
    const plan = planReview({
      cards,
      words: wordMap,
      now: NOW,
      hasVoice: true,
    });
    expect(plan.due).toHaveLength(30);
    expect(plan.words).toHaveLength(MAX_REVIEW_WORDS);
    expect(plan.words.map((w) => w.id)).toEqual(
      [...words]
        .reverse()
        .slice(0, MAX_REVIEW_WORDS)
        .map((w) => w.id),
    );
  });

  it('FR-4: leaves out cards due later, cards without a word and bad dates', () => {
    const [a, b, c, d] = words as [Word, Word, Word, Word];
    const cards = [
      cardDue(a, NOW.toISOString()),
      cardDue(b, '2026-03-10T12:00:00.001Z'),
      cardDue(c, 'not a date'),
      { ...cardDue(d, '2026-03-01T00:00:00.000Z'), wordId: 'h9-9999' },
    ];
    const due = dueWords(cards, wordMap, NOW);
    expect(due.map((w) => w.id)).toEqual([a.id]);
  });

  it('FR-4: keeps the card order for equal due times', () => {
    const [a, b, c] = words as [Word, Word, Word];
    const at = '2026-03-09T00:00:00.000Z';
    const cards = [cardDue(c, at), cardDue(a, at), cardDue(b, at)];
    expect(dueWords(cards, wordMap, NOW).map((w) => w.id)).toEqual([
      c.id,
      a.id,
      b.id,
    ]);
  });

  it('FR-4: drops listen-pick and tone without a voice, and never uses fill or build', () => {
    expect(Object.keys(reviewMakers(false)).sort()).toEqual([
      'flashcard',
      'hanviet',
      'match',
    ]);
    expect(Object.keys(reviewMakers(true)).sort()).toEqual([
      'flashcard',
      'hanviet',
      'listen-pick',
      'match',
      'tone',
    ]);
  });

  it('FR-4: carded words keep the card order and skip unknown words', () => {
    const [a, b] = words as [Word, Word];
    const cards = [
      cardDue(b, NOW.toISOString()),
      { ...cardDue(a, NOW.toISOString()), wordId: 'missing' },
      cardDue(a, NOW.toISOString()),
    ];
    expect(cardedWords(cards, wordMap).map((w) => w.id)).toEqual([b.id, a.id]);
  });
});
