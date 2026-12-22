import { describe, expect, it } from 'vitest';
import type { Word } from '../../../data/schema';
import { createRng } from '../index';
import type { MakerContext } from '../types';
import { matchMaker, shuffleStable } from './match';

function makeWord(
  n: number,
  hanzi: string,
  meaning: string,
  level: 1 | 2 | 3 = 1,
): Word {
  return {
    id: `h${level}-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: [meaning],
    pos: 'n',
    level,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

function context(words: readonly Word[], seed: number): MakerContext {
  return {
    words: new Map(words.map((w) => [w.id, w])),
    rng: createRng(seed),
    knownHanzi: words.map((w) => w.hanzi),
  };
}

const pool: Word[] = [
  makeWord(1, '苹果', 'quả táo'),
  makeWord(2, '水', 'nước'),
  makeWord(3, '茶', 'trà'),
  makeWord(4, '书', 'sách'),
  makeWord(5, '猫', 'mèo'),
  makeWord(6, '狗', 'chó'),
  makeWord(7, '电脑', 'máy tính', 2),
];

describe('matchMaker', () => {
  it('makes five distinct word ids that include the question word', () => {
    const q = matchMaker('h1-0001', 'q1', context(pool, 7));
    expect(q?.game).toBe('match');
    expect(q?.wordId).toBe('h1-0001');
    expect(q?.wordIds).toHaveLength(5);
    expect(new Set(q?.wordIds).size).toBe(5);
    expect(q?.wordIds).toContain('h1-0001');
  });

  it('is deterministic for the same rng seed', () => {
    expect(matchMaker('h1-0001', 'q', context(pool, 42))).toEqual(
      matchMaker('h1-0001', 'q', context(pool, 42)),
    );
  });

  it('prefers the same level', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const q = matchMaker('h1-0001', 'q', context(pool, seed));
      expect(q?.wordIds).not.toContain('h2-0007');
    }
  });

  it('skips words repeating a hanzi or a first meaning', () => {
    const dup = [
      ...pool,
      makeWord(8, '苹果', 'khác'),
      makeWord(9, '饭', 'nước'),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const q = matchMaker('h1-0001', 'q', context(dup, seed));
      expect(q?.wordIds).not.toContain('h1-0008');
      expect(q?.wordIds).not.toContain('h1-0009');
    }
  });

  it('returns null with fewer than four other usable words', () => {
    expect(matchMaker('h1-0001', 'q', context(pool.slice(0, 4), 1))).toBeNull();
    const dups = [...pool.slice(0, 4), makeWord(8, '苹果', 'khác')];
    expect(matchMaker('h1-0001', 'q', context(dups, 1))).toBeNull();
    const sameMeaning = [...pool.slice(0, 4), makeWord(8, '饭', 'nước')];
    expect(matchMaker('h1-0001', 'q', context(sameMeaning, 1))).toBeNull();
  });

  it('returns null when the word is not in the pool', () => {
    expect(matchMaker('h1-9999', 'q', context(pool, 1))).toBeNull();
  });
});

describe('shuffleStable', () => {
  it('gives the same order for the same seed text', () => {
    const items = [1, 2, 3, 4, 5];
    expect(shuffleStable(items, 'a')).toEqual(shuffleStable(items, 'a'));
    expect([...shuffleStable(items, 'a')].sort()).toEqual(items);
  });
});
