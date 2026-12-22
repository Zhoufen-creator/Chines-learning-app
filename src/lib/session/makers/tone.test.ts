import { describe, expect, it } from 'vitest';
import type { Word } from '../../../data/schema';
import { createRng } from '..';
import type { MakerContext } from '../types';
import {
  askableSyllables,
  makeToneQuestion,
  syllableCharIndexes,
} from './tone';

function word(
  id: string,
  hanzi: string,
  pinyin: string,
  tones: number[],
): Word {
  return {
    id,
    hanzi,
    pinyin,
    tones,
    hanViet: '',
    meaningVi: ['nghĩa'],
    pos: 'n',
    level: 1,
    example: { zh: hanzi, pinyin, vi: 'ví dụ' },
    reviewed: false,
  };
}

function ctx(words: Word[], seed = 1): MakerContext {
  return {
    words: new Map(words.map((w) => [w.id, w])),
    rng: createRng(seed),
    knownHanzi: [],
  };
}

describe('tone maker', () => {
  it('never asks the first syllable of a 3-3 pair', () => {
    const w = word('a', '你好', 'nǐ hǎo', [3, 3]);
    expect(askableSyllables(w)).toEqual([1]);
    for (let seed = 1; seed <= 50; seed++) {
      expect(makeToneQuestion('a', 'q', ctx([w], seed))?.syllableIndex).toBe(1);
    }
  });

  it('keeps the last of three consecutive third tones only', () => {
    const w = word('a', '展览馆', 'zhǎn lǎn guǎn', [3, 3, 3]);
    expect(askableSyllables(w)).toEqual([2]);
  });

  it('never asks 一 or 不', () => {
    const w = word('a', '不好', 'bù hǎo', [4, 3]);
    expect(askableSyllables(w)).toEqual([1]);
    const w2 = word('b', '一起', 'yì qǐ', [4, 3]);
    expect(askableSyllables(w2)).toEqual([1]);
  });

  it('returns null when no syllable qualifies', () => {
    expect(makeToneQuestion('a', 'q', ctx([word('a', '不', 'bù', [4])]))).toBe(
      null,
    );
    expect(makeToneQuestion('a', 'q', ctx([word('a', '一', 'yī', [1])]))).toBe(
      null,
    );
    expect(makeToneQuestion('zz', 'q', ctx([]))).toBe(null);
  });

  it('skips erhua syllables that do not map one-to-one', () => {
    const w = word('a', '玩儿', 'wánr', [2]);
    expect(syllableCharIndexes(w.hanzi, w.pinyin)).toEqual([null]);
    expect(makeToneQuestion('a', 'q', ctx([w]))).toBe(null);
  });

  it('asks any syllable of an ordinary word, neutral tone included', () => {
    const w = word('a', '朋友', 'péng you', [2, 0]);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 50; seed++) {
      const q = makeToneQuestion('a', 'q1', ctx([w], seed));
      expect(q).toMatchObject({ id: 'q1', game: 'tone', wordId: 'a' });
      if (q) seen.add(q.syllableIndex);
    }
    expect(seen).toEqual(new Set([0, 1]));
  });
});
