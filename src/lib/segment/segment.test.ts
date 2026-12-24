import { describe, expect, it } from 'vitest';
import { createSegmenter, segment } from './index';

const texts = (tokens: { text: string }[]) => tokens.map((t) => t.text);
const kinds = (tokens: { kind: string }[]) => tokens.map((t) => t.kind);

describe('segment', () => {
  it('segments a simple sentence', () => {
    const tokens = segment('我是学生。', ['我', '是', '学生']);
    expect(texts(tokens)).toEqual(['我', '是', '学生', '。']);
    expect(kinds(tokens)).toEqual(['word', 'word', 'word', 'punctuation']);
  });

  it('prefers the longest match', () => {
    const tokens = segment('学生', ['学', '生', '学生']);
    expect(tokens).toEqual([{ text: '学生', kind: 'word' }]);
  });

  it('returns proper nouns as one token', () => {
    const tokens = segment('阿明好', ['好'], ['阿明']);
    expect(tokens).toEqual([
      { text: '阿明', kind: 'properNoun' },
      { text: '好', kind: 'word' },
    ]);
  });

  it('prefers a proper noun over a word of equal length', () => {
    expect(segment('明天', ['明天'], ['明天'])).toEqual([
      { text: '明天', kind: 'properNoun' },
    ]);
  });

  it('prefers a longer word over a shorter proper noun', () => {
    expect(segment('阿明们', ['阿明们'], ['阿明'])).toEqual([
      { text: '阿明们', kind: 'word' },
    ]);
  });

  it('marks uncovered characters as unknown', () => {
    const tokens = segment('我猫', ['我']);
    expect(tokens).toEqual([
      { text: '我', kind: 'word' },
      { text: '猫', kind: 'unknown' },
    ]);
  });

  it('groups digit runs into a number token', () => {
    const tokens = segment('3个', ['个']);
    expect(tokens).toEqual([
      { text: '3', kind: 'number' },
      { text: '个', kind: 'word' },
    ]);
    expect(segment('123', [])).toEqual([{ text: '123', kind: 'number' }]);
  });

  it('treats ASCII and Chinese punctuation and whitespace as punctuation', () => {
    const tokens = segment('你, 好！?', ['你', '好']);
    expect(kinds(tokens)).toEqual([
      'word',
      'punctuation',
      'punctuation',
      'word',
      'punctuation',
      'punctuation',
    ]);
  });

  it('handles empty input', () => {
    expect(segment('', ['我'])).toEqual([]);
  });

  it('always reproduces the input when joined', () => {
    const input = '阿明说：“我有3个苹果, 你呢?” 猫😀。';
    const tokens = segment(
      input,
      ['我', '有', '个', '苹果', '你', '呢', '说'],
      ['阿明'],
    );
    expect(texts(tokens).join('')).toBe(input);
  });
});

describe('createSegmenter', () => {
  const cases: [string, string[], string[]][] = [
    ['我是学生。', ['我', '是', '学生'], []],
    ['学生', ['学', '生', '学生'], []],
    ['阿明好', ['好'], ['阿明']],
    ['明天', ['明天'], ['明天']],
    ['阿明们', ['阿明们'], ['阿明']],
    ['我猫', ['我'], []],
    ['3个', ['个'], []],
    ['你, 好！?', ['你', '好'], []],
    ['', ['我'], []],
    [
      '阿明说：“我有3个苹果, 你呢?” 猫😀。',
      ['我', '有', '个', '苹果', '你', '呢', '说'],
      ['阿明'],
    ],
  ];

  it('returns the same tokens as segment for the existing cases', () => {
    for (const [text, words, nouns] of cases) {
      expect(createSegmenter(words, nouns).segment(text)).toEqual(
        segment(text, words, nouns),
      );
    }
  });

  it('can be reused for several sentences', () => {
    const segmenter = createSegmenter(['我', '是', '学生']);
    expect(texts(segmenter.segment('我是学生'))).toEqual(['我', '是', '学生']);
    expect(texts(segmenter.segment('学生是我'))).toEqual(['学生', '是', '我']);
  });

  it('adds extra proper nouns for one call only', () => {
    const segmenter = createSegmenter(['好']);
    expect(segmenter.segment('阿明好', ['阿明'])).toEqual([
      { text: '阿明', kind: 'properNoun' },
      { text: '好', kind: 'word' },
    ]);
    expect(kinds(segmenter.segment('阿明好'))).toEqual([
      'unknown',
      'unknown',
      'word',
    ]);
  });
});
