import { describe, expect, it } from 'vitest';
import type { Dialogue, Word } from '../../../data/schema';
import { createRng } from '../index';
import type { MakerContext } from '../types';
import { fillMaker } from './fill';

function makeWord(n: number, hanzi: string, exampleZh = '我'): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: ['nghĩa'],
    pos: 'n',
    level: 1,
    example: { zh: exampleZh, pinyin: 'py', vi: 'ví dụ' },
    reviewed: false,
  };
}

function makeDialogue(zhLines: string[]): Dialogue {
  return {
    id: 'h1-d01',
    episode: 1,
    title: 'Tiêu đề',
    characters: ['minh'],
    lines: zhLines.map((zh) => ({
      speaker: 'minh',
      zh,
      pinyin: 'py',
      vi: 'nghĩa câu',
    })),
    properNouns: [],
  };
}

function context(
  words: readonly Word[],
  seed: number,
  dialogue?: Dialogue,
): MakerContext {
  return {
    words: new Map(words.map((w) => [w.id, w])),
    rng: createRng(seed),
    dialogue,
    knownHanzi: words.map((w) => w.hanzi),
  };
}

const student = makeWord(1, '学生', '他是学生。');
const pool: Word[] = [
  student,
  makeWord(2, '大学生'),
  makeWord(3, '老师'),
  makeWord(4, '水'),
  makeWord(5, '朋友'),
  makeWord(6, '我'),
];

describe('fillMaker', () => {
  it('blanks the word where it is a whole token in a dialogue line', () => {
    const dialogue = makeDialogue(['你好！', '我是学生，你呢？']);
    const q = fillMaker('h1-0001', 'q1', context(pool, 5, dialogue));
    expect(q).not.toBeNull();
    expect(q?.game).toBe('fill');
    expect(q?.wordId).toBe('h1-0001');
    expect(q?.line.zh).toBe('我是学生，你呢？');
    expect(q?.blank).toBe('学生');
    expect(q?.blankOffset).toBe(2);
    expect(q?.line.zh.slice(2, 4)).toBe('学生');
  });

  it('does not blank the word inside a longer known word', () => {
    const dialogue = makeDialogue(['他是大学生。']);
    const q = fillMaker('h1-0001', 'q1', context(pool, 5, dialogue));
    // The dialogue only has 大学生, so it falls back to the example sentence.
    expect(q?.line.zh).toBe('他是学生。');
    expect(q?.blankOffset).toBe(2);
  });

  it('falls back to the example sentence when no line has the word', () => {
    const dialogue = makeDialogue(['你好！']);
    const q = fillMaker('h1-0001', 'q1', context(pool, 5, dialogue));
    expect(q?.line).toEqual(student.example);
    expect(q?.blank).toBe('学生');
    expect(q?.blankOffset).toBe(2);
  });

  it('uses the example sentence when there is no dialogue', () => {
    const q = fillMaker('h1-0001', 'q1', context(pool, 5));
    expect(q?.line.zh).toBe('他是学生。');
  });

  it('returns null when neither dialogue nor example has the word', () => {
    const noExample = [makeWord(1, '学生', '我很好。'), ...pool.slice(1)];
    const dialogue = makeDialogue(['你好！']);
    expect(
      fillMaker('h1-0001', 'q', context(noExample, 1, dialogue)),
    ).toBeNull();
    // The example contains the word only inside a longer word.
    const inside = [makeWord(1, '学生', '他是大学生。'), ...pool.slice(1)];
    expect(fillMaker('h1-0001', 'q', context(inside, 1))).toBeNull();
  });

  it('returns null for an unknown word or a pool with too few words', () => {
    expect(fillMaker('h1-9999', 'q', context(pool, 1))).toBeNull();
    expect(fillMaker('h1-0001', 'q', context(pool.slice(0, 3), 1))).toBeNull();
  });

  it('makes four distinct choices including the answer, same length first', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const q = fillMaker('h1-0001', 'q', context(pool, seed));
      expect(q?.choiceIds).toHaveLength(4);
      expect(new Set(q?.choiceIds).size).toBe(4);
      expect(q?.choiceIds).toContain('h1-0001');
      // Two-character words are 老师 and 朋友; 大学生 is a third character.
      expect(q?.choiceIds).toContain('h1-0003');
      expect(q?.choiceIds).toContain('h1-0005');
    }
  });

  it('never offers a distractor with the same hanzi as the answer', () => {
    const dup = [...pool, makeWord(7, '学生')];
    for (let seed = 1; seed <= 20; seed++) {
      const q = fillMaker('h1-0001', 'q', context(dup, seed));
      expect(q?.choiceIds).not.toContain('h1-0007');
    }
  });

  it('is deterministic for the same seed', () => {
    const dialogue = makeDialogue(['我是学生，你呢？', '学生很多。']);
    const a = fillMaker('h1-0001', 'q', context(pool, 42, dialogue));
    const b = fillMaker('h1-0001', 'q', context(pool, 42, dialogue));
    expect(a).toEqual(b);
  });
});
