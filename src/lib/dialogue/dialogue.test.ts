import { describe, expect, it } from 'vitest';
import type { Character, Dialogue, Word } from '../../data/schema';
import { buildDialogueView } from './index';

function makeWord(id: string, hanzi: string, pinyin = 'x'): Word {
  return {
    id,
    hanzi,
    pinyin,
    tones: [1],
    hanViet: '',
    meaningVi: ['nghĩa'],
    pos: 'n',
    level: 1,
    example: { zh: hanzi, pinyin, vi: 'x' },
    reviewed: false,
  };
}

const words = [
  makeWord('h1-0001', '你好'),
  makeWord('h1-0002', '你'),
  makeWord('h1-0003', '是'),
  makeWord('h1-0004', '吗'),
  makeWord('h1-0005', '请问'),
];

const characters: Character[] = [
  {
    id: 'minh',
    hanzi: '阿明',
    pinyin: 'Ā Míng',
    nameVi: 'Minh',
    roleVi: 'Du học sinh',
  },
];

const dialogue: Dialogue = {
  id: 'h1-d01',
  episode: 1,
  title: 'Xin chào',
  characters: ['minh', 'xiaowang'],
  lines: [
    {
      speaker: 'minh',
      zh: '你好！请问，你是小王吗？',
      pinyin: 'Nǐ hǎo! Qǐng wèn, nǐ shì Xiǎo Wáng ma?',
      vi: 'Xin chào!',
    },
    { speaker: 'xiaowang', zh: '是，我是阿明。', pinyin: 'x', vi: 'x' },
  ],
  properNouns: ['小王'],
};

describe('buildDialogueView', () => {
  const view = buildDialogueView(dialogue, characters, words);

  it('links every word token to its Word', () => {
    const tokens = view.lines[0].tokens;
    const linked = tokens.filter((t) => t.kind === 'word');
    expect(linked.map((t) => t.text)).toEqual([
      '你好',
      '请问',
      '你',
      '是',
      '吗',
    ]);
    for (const token of linked) {
      expect(token.word?.hanzi).toBe(token.text);
    }
  });

  it('leaves proper nouns and punctuation unlinked', () => {
    const tokens = view.lines[0].tokens;
    const noun = tokens.find((t) => t.text === '小王');
    expect(noun).toEqual({ text: '小王', kind: 'properNoun', word: null });
    const punctuation = tokens.filter((t) => t.kind === 'punctuation');
    expect(punctuation.map((t) => t.text)).toEqual(['！', '，', '？']);
    for (const token of [...punctuation]) expect(token.word).toBeNull();
  });

  it('keeps the whole line when tokens are joined', () => {
    for (const line of view.lines) {
      expect(line.tokens.map((t) => t.text).join('')).toBe(line.zh);
    }
  });

  it('resolves speaker names and falls back to the id', () => {
    expect(view.lines[0].speakerName).toBe('Minh');
    expect(view.lines[1].speakerName).toBe('xiaowang');
  });

  it('does not link characters outside the word list', () => {
    const unknown = view.lines[1].tokens.find((t) => t.text === '我');
    expect(unknown).toEqual({ text: '我', kind: 'unknown', word: null });
  });

  it('copies the episode details', () => {
    expect(view).toMatchObject({ id: 'h1-d01', episode: 1, title: 'Xin chào' });
    expect(view.lines.map((l) => l.index)).toEqual([0, 1]);
  });
});

describe('buildDialogueView homographs', () => {
  const cháng = makeWord('h2-0001', '长', 'cháng');
  const zhǎng = makeWord('h2-0002', '长', 'zhǎng');
  const huār = makeWord('h2-0003', '花儿', 'huār');
  const hěn = makeWord('h2-0004', '很', 'hěn');
  const vocabulary = [cháng, zhǎng, huār, hěn];

  function view(zh: string, pinyin: string, properNouns: string[] = []) {
    const d: Dialogue = {
      id: 'h2-d01',
      episode: 6,
      title: 'x',
      characters: ['minh'],
      lines: [{ speaker: 'minh', zh, pinyin, vi: 'x' }],
      properNouns,
    };
    return buildDialogueView(d, characters, vocabulary).lines[0];
  }

  const linked = (line: ReturnType<typeof view>, text: string) =>
    line.tokens.find((t) => t.text === text)?.word?.id;

  it('links the reading found in the line, for both readings', () => {
    expect(linked(view('他很长。', 'Tā hěn cháng.'), '长')).toBe('h2-0001');
    expect(linked(view('他长大了。', 'Tā zhǎng dà le.'), '长')).toBe('h2-0002');
  });

  it('keeps the alignment after an erhua word and ignores capitals', () => {
    const a = view('花儿很长。', 'Huār hěn cháng.');
    expect(linked(a, '花儿')).toBe('h2-0003');
    expect(linked(a, '长')).toBe('h2-0001');
    const b = view('花儿长大了。', 'HUĀR ZHǍNG dà le.');
    expect(linked(b, '长')).toBe('h2-0002');
  });

  it('aligns past punctuation and proper nouns', () => {
    const line = view('小王，长高了。', 'Xiǎo Wáng, zhǎng gāo le.', ['小王']);
    expect(linked(line, '长')).toBe('h2-0002');
  });

  it('falls back to the first word when the pinyin cannot be aligned', () => {
    expect(linked(view('他长大了。', 'Tā zhǎng.'), '长')).toBe('h2-0001');
    expect(linked(view('他长大了。', 'x'), '长')).toBe('h2-0001');
    expect(linked(view('他长3个。', 'Tā zhǎng sān gè.'), '长')).toBe('h2-0001');
  });

  it('falls back to the first word when no reading matches', () => {
    expect(linked(view('他长大了。', 'Tā chǎng dà le.'), '长')).toBe('h2-0001');
  });
});
