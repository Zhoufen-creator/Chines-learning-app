import { describe, expect, it } from 'vitest';
import type { Word } from '../../../data/schema';
import { createRng } from '../index';
import { nextSpeedItem } from './speed';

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

const pool = [
  makeWord(1, '苹果', 'quả táo'),
  makeWord(2, '水', 'nước'),
  makeWord(3, '茶', 'trà'),
  makeWord(4, '书', 'sách'),
  makeWord(5, '猫', 'mèo'),
  makeWord(6, '狗', 'chó'),
];

describe('nextSpeedItem', () => {
  it('gives four distinct choices including the answer', () => {
    const rng = createRng(7);
    for (let i = 0; i < 50; i++) {
      const item = nextSpeedItem(pool, null, rng);
      expect(item).not.toBeNull();
      if (item === null) continue;
      expect(item.choices).toHaveLength(4);
      expect(new Set(item.choices.map((w) => w.id)).size).toBe(4);
      expect(new Set(item.choices.map((w) => w.meaningVi[0])).size).toBe(4);
      expect(item.choices.map((w) => w.id)).toContain(item.word.id);
    }
  });

  it('never repeats the previous word', () => {
    const rng = createRng(3);
    let previous: string | null = null;
    for (let i = 0; i < 100; i++) {
      const item = nextSpeedItem(pool, previous, rng);
      expect(item).not.toBeNull();
      if (item === null) return;
      expect(item.word.id).not.toBe(previous);
      previous = item.word.id;
    }
  });

  it('never repeats the previous word with a two-word pool', () => {
    const two = pool.slice(0, 2);
    const rng = createRng(1);
    const a = nextSpeedItem(two, two[0]?.id ?? null, rng);
    expect(a?.word.id).toBe(two[1]?.id);
    expect(a?.choices).toHaveLength(2);
    const b = nextSpeedItem(two, two[1]?.id ?? null, rng);
    expect(b?.word.id).toBe(two[0]?.id);
  });

  it('gives fewer choices when the pool has few distinct meanings', () => {
    const rng = createRng(2);
    const few = [
      makeWord(1, '水', 'nước'),
      makeWord(2, '茶', 'trà'),
      makeWord(3, '汤', 'Nước'),
      makeWord(4, '书', 'sách'),
    ];
    const item = nextSpeedItem(few, null, rng);
    expect(item).not.toBeNull();
    expect(item?.choices.length).toBeLessThanOrEqual(3);
    expect(item?.choices.length).toBeGreaterThanOrEqual(2);
    const meanings = item?.choices.map((w) => w.meaningVi[0]?.toLowerCase());
    expect(new Set(meanings).size).toBe(item?.choices.length);
  });

  it('returns null, and terminates, when no item with two choices exists', () => {
    const rng = createRng(5);
    expect(nextSpeedItem([], null, rng)).toBeNull();
    expect(nextSpeedItem(pool.slice(0, 1), null, rng)).toBeNull();
    const same = [makeWord(1, '水', 'nước'), makeWord(2, '茶', 'nước')];
    expect(nextSpeedItem(same, null, rng)).toBeNull();
    const blank = [makeWord(1, '水', ' '), makeWord(2, '茶', '')];
    expect(nextSpeedItem(blank, 'h1-0001', rng)).toBeNull();
  });
});
