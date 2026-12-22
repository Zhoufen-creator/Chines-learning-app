import { describe, expect, it } from 'vitest';
import type { Word } from '../../../data/schema';
import { createRng } from '../index';
import type { MakerContext } from '../types';
import { hanvietMaker } from './hanviet';

function makeWord(n: number, meaning: string, hanViet = 'hv'): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi: `字${n}`,
    pinyin: 'pin',
    hanViet,
    tones: [1],
    meaningVi: [meaning, `phụ ${n}`],
    pos: 'n',
    level: 1,
    example: { zh: '我', pinyin: 'wǒ', vi: 'tôi' },
    reviewed: false,
  };
}

const words = [
  makeWord(1, 'học sinh', 'học sinh'),
  makeWord(2, 'nước'),
  makeWord(3, 'trà'),
  makeWord(4, 'sách'),
  makeWord(5, 'nước'), // same first meaning as word 2
  makeWord(6, 'học sinh'), // same first meaning as the answer
  makeWord(7, 'bàn'),
  makeWord(8, 'không có', ''),
];

function context(seed: number, list: Word[] = words): MakerContext {
  return {
    words: new Map(list.map((w) => [w.id, w])),
    rng: createRng(seed),
    knownHanzi: [],
  };
}

describe('hanvietMaker', () => {
  it('returns null for a word with empty hanViet', () => {
    expect(hanvietMaker('h1-0008', 'q1', context(1))).toBeNull();
  });

  it('returns null for an unknown word', () => {
    expect(hanvietMaker('h1-9999', 'q1', context(1))).toBeNull();
  });

  it('makes four choices with distinct first meanings', () => {
    for (let seed = 0; seed < 30; seed++) {
      const ctx = context(seed);
      const q = hanvietMaker('h1-0001', 'q1', ctx);
      expect(q).not.toBeNull();
      expect(q?.game).toBe('hanviet');
      expect(q?.wordId).toBe('h1-0001');
      expect(q?.choiceIds).toHaveLength(4);
      expect(q?.choiceIds).toContain('h1-0001');
      const meanings = q?.choiceIds.map(
        (id) => ctx.words.get(id)?.meaningVi[0],
      );
      expect(new Set(meanings).size).toBe(4);
      expect(q?.choiceIds).not.toContain('h1-0006');
    }
  });

  it('is deterministic for a seed', () => {
    expect(hanvietMaker('h1-0001', 'q1', context(7))).toEqual(
      hanvietMaker('h1-0001', 'q1', context(7)),
    );
  });

  it('returns null when fewer than three distinct meanings remain', () => {
    const few = words.slice(0, 4).concat(words.slice(4, 6));
    // Meanings left besides the answer: nước, trà, sách -> still enough.
    expect(hanvietMaker('h1-0001', 'q1', context(1, few))).not.toBeNull();
    expect(
      hanvietMaker(
        'h1-0001',
        'q1',
        context(1, [words[0]!, words[1]!, words[4]!, words[5]!]),
      ),
    ).toBeNull();
  });
});
