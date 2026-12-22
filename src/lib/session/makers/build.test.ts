import { describe, expect, it } from 'vitest';
import type { Dialogue, Word } from '../../../data/schema';
import { createRng } from '../index';
import type { MakerContext } from '../types';
import { buildPieces, makeBuildQuestion, shufflePieces } from './build';

function makeWord(n: number, hanzi: string, exampleZh: string): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    hanViet: 'hv',
    tones: [1],
    meaningVi: ['nghĩa'],
    pos: 'n',
    level: 1,
    example: { zh: exampleZh, pinyin: 'py', vi: `vi ${exampleZh}` },
    reviewed: false,
  };
}

const words = [
  makeWord(1, '喝', '我喝水。'),
  makeWord(2, '我', '我是学生。'),
  makeWord(3, '水', '水很好。'),
  makeWord(4, '你', '你好。'),
  makeWord(5, '吗', '你好吗？'),
  makeWord(6, '很', '我很好。'),
  makeWord(7, '好', '好。'),
];

function context(dialogue?: Dialogue): MakerContext {
  return {
    words: new Map(words.map((w) => [w.id, w])),
    rng: createRng(1),
    dialogue,
    knownHanzi: words.map((w) => w.hanzi),
  };
}

function dialogue(...zh: string[]): Dialogue {
  return dialogueWithNouns([], ...zh);
}

function dialogueWithNouns(properNouns: string[], ...zh: string[]): Dialogue {
  return {
    id: 'h1-d01',
    episode: 1,
    title: 'Test',
    characters: ['minh'],
    properNouns,
    lines: zh.map((line) => ({
      speaker: 'minh',
      zh: line,
      pinyin: 'py',
      vi: `vi ${line}`,
    })),
  } as Dialogue;
}

describe('buildPieces', () => {
  it('drops punctuation and keeps order', () => {
    expect(buildPieces('你好，我很好！', ['你', '好', '我', '很'])).toEqual([
      '你',
      '好',
      '我',
      '很',
      '好',
    ]);
  });
});

describe('makeBuildQuestion', () => {
  it('uses the example sentence when there is no dialogue line', () => {
    const q = makeBuildQuestion('h1-0001', 'q1', context());
    expect(q).toEqual({
      id: 'q1',
      game: 'build',
      wordId: 'h1-0001',
      sentence: { zh: '我喝水。', vi: 'vi 我喝水。' },
      pieces: ['我', '喝', '水'],
    });
  });

  it('prefers a dialogue line containing the word', () => {
    const q = makeBuildQuestion(
      'h1-0001',
      'q2',
      context(dialogue('你好吗？', '你喝水吗？')),
    );
    expect(q?.sentence.zh).toBe('你喝水吗？');
    expect(q?.pieces).toEqual(['你', '喝', '水', '吗']);
  });

  it('returns null for fewer than 2 pieces', () => {
    expect(makeBuildQuestion('h1-0007', 'q3', context())).toBeNull();
  });

  it('returns null for more than 8 pieces', () => {
    const long = [makeWord(1, '喝', '我喝你好吗很好水我。'), ...words.slice(1)];
    const ctx: MakerContext = {
      ...context(),
      words: new Map(long.map((w) => [w.id, w])),
    };
    expect(makeBuildQuestion('h1-0001', 'q4', ctx)).toBeNull();
  });

  it('accepts exactly 8 pieces', () => {
    const eight = [makeWord(1, '喝', '我喝你好吗很好水。'), ...words.slice(1)];
    const ctx: MakerContext = {
      ...context(),
      words: new Map(eight.map((w) => [w.id, w])),
    };
    expect(makeBuildQuestion('h1-0001', 'q5', ctx)?.pieces).toHaveLength(8);
  });

  it('skips a too-long dialogue line and falls back to the example', () => {
    const q = makeBuildQuestion(
      'h1-0001',
      'q6',
      context(dialogue('我喝你好吗很好水我。')),
    );
    expect(q?.sentence.zh).toBe('我喝水。');
  });

  it('keeps a dialogue proper noun as one piece', () => {
    const q = makeBuildQuestion(
      'h1-0001',
      'q8',
      context(dialogueWithNouns(['小王'], '小王喝水。')),
    );
    expect(q?.sentence.zh).toBe('小王喝水。');
    expect(q?.pieces).toEqual(['小王', '喝', '水']);
  });

  it('returns null for an unknown word', () => {
    expect(makeBuildQuestion('h1-9999', 'q7', context())).toBeNull();
  });
});

describe('shufflePieces', () => {
  it('is stable for the same seed text', () => {
    const pieces = ['a', 'b', 'c', 'd', 'e'];
    expect(shufflePieces(pieces, 'q1')).toEqual(shufflePieces(pieces, 'q1'));
  });

  it('never returns the correct order for two or more distinct pieces', () => {
    for (let seed = 0; seed < 200; seed++) {
      const out = shufflePieces(['我', '喝', '水'], `seed-${seed}`);
      expect(out.join('')).not.toBe('我喝水');
      expect([...out].sort()).toEqual(['我', '水', '喝'].sort());
    }
    for (let seed = 0; seed < 50; seed++) {
      expect(shufflePieces(['a', 'b'], `s${seed}`)).toEqual(['b', 'a']);
    }
  });

  it('handles identical pieces', () => {
    expect(shufflePieces(['好', '好'], 'x')).toEqual(['好', '好']);
    const out = shufflePieces(['好', '好', '吗'], 'x');
    expect(out.join('')).not.toBe('好好吗');
  });
});
