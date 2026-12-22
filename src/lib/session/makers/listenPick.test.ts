import { describe, expect, it } from 'vitest';
import type { Word } from '../../../data/schema';
import { createRng } from '../index';
import type { MakerContext } from '../types';
import { listenPickMaker } from './listenPick';

function makeWord(n: number, hanzi: string, level: 1 | 2 | 3 = 1): Word {
  return {
    id: `h${level}-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: ['nghĩa'],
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
  makeWord(1, '苹果'),
  makeWord(2, '水'),
  makeWord(3, '茶'),
  makeWord(4, '书'),
  makeWord(5, '猫'),
  makeWord(6, '电脑', 2),
];

describe('listenPickMaker', () => {
  it('makes four distinct choices that include the answer', () => {
    const q = listenPickMaker('h1-0001', 'q1', context(pool, 7));
    expect(q).not.toBeNull();
    expect(q?.game).toBe('listen-pick');
    expect(q?.wordId).toBe('h1-0001');
    expect(q?.choiceIds).toHaveLength(4);
    expect(new Set(q?.choiceIds).size).toBe(4);
    expect(q?.choiceIds).toContain('h1-0001');
  });

  it('is deterministic for the same rng seed', () => {
    const a = listenPickMaker('h1-0001', 'q1', context(pool, 42));
    const b = listenPickMaker('h1-0001', 'q1', context(pool, 42));
    expect(a).toEqual(b);
  });

  it('prefers distractors of the same level', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const q = listenPickMaker('h1-0001', 'q', context(pool, seed));
      expect(q?.choiceIds).not.toContain('h2-0006');
    }
  });

  it('falls back to other levels when same-level words run short', () => {
    const small = [pool[0], pool[1], pool[2], pool[5]] as Word[];
    const q = listenPickMaker('h1-0001', 'q', context(small, 3));
    expect(q?.choiceIds).toHaveLength(4);
    expect(q?.choiceIds).toContain('h2-0006');
  });

  it('never offers a distractor with the same hanzi as the answer', () => {
    const dup = [...pool, makeWord(7, '苹果')];
    for (let seed = 1; seed <= 20; seed++) {
      const q = listenPickMaker('h1-0001', 'q', context(dup, seed));
      expect(q?.choiceIds).not.toContain('h1-0007');
    }
  });

  it('returns null with fewer than three other words', () => {
    expect(
      listenPickMaker('h1-0001', 'q', context(pool.slice(0, 3), 1)),
    ).toBeNull();
    const dups = [pool[0], makeWord(7, '苹果'), pool[1], pool[2]] as Word[];
    expect(listenPickMaker('h1-0001', 'q', context(dups, 1))).toBeNull();
  });

  it('returns null when the word is not in the pool', () => {
    expect(listenPickMaker('h1-9999', 'q', context(pool, 1))).toBeNull();
  });
});
