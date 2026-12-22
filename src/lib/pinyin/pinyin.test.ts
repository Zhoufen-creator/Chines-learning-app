import { describe, expect, it } from 'vitest';
import {
  getTone,
  getTones,
  isPinyinConsistent,
  splitSyllables,
  stripTones,
  tokenizePinyin,
} from './index';

describe('splitSyllables', () => {
  it('splits on spaces and ignores extra whitespace', () => {
    expect(splitSyllables('xué shēng')).toEqual(['xué', 'shēng']);
    expect(splitSyllables('  nǐ   hǎo ')).toEqual(['nǐ', 'hǎo']);
    expect(splitSyllables('')).toEqual([]);
  });
});

describe('getTone', () => {
  it('reads tone marks', () => {
    expect(getTone('mā')).toBe(1);
    expect(getTone('xué')).toBe(2);
    expect(getTone('nǚ')).toBe(3);
    expect(getTone('mà')).toBe(4);
  });
  it('returns 0 when unmarked', () => {
    expect(getTone('ma')).toBe(0);
    expect(getTone('')).toBe(0);
  });
  it('handles capitals and precomposed or decomposed input', () => {
    expect(getTone('Ā')).toBe(1);
    expect(getTone('Ǔ')).toBe(3);
    expect(getTone('nu\u0308\u030c')).toBe(3);
    expect(getTone('lǜ')).toBe(4);
  });
});

describe('getTones', () => {
  it('returns tones for each syllable', () => {
    expect(getTones('xué shēng')).toEqual([2, 1]);
    expect(getTones('péngyou')).toEqual([2]);
    expect(getTones('de')).toEqual([0]);
  });
});

describe('stripTones', () => {
  it('removes marks and turns ü into v', () => {
    expect(stripTones('nǚ ér')).toBe('nv er');
    expect(stripTones('lǜ')).toBe('lv');
    expect(stripTones('Ā Ǚ')).toBe('A V');
    expect(stripTones('xué shēng')).toBe('xue sheng');
  });
});

describe('isPinyinConsistent', () => {
  it('accepts matching counts', () => {
    expect(isPinyinConsistent('学生', 'xué shēng', [2, 1])).toBe(true);
  });
  it('handles erhua', () => {
    expect(isPinyinConsistent('一点儿', 'yì diǎnr', [4, 3])).toBe(true);
    expect(isPinyinConsistent('哪儿', 'nǎr', [3])).toBe(true);
  });
  it('does not absorb 儿 into er itself', () => {
    expect(isPinyinConsistent('儿子', 'ér zi', [2, 0])).toBe(true);
    expect(isPinyinConsistent('女儿', 'nǚ ér', [3, 2])).toBe(true);
    expect(isPinyinConsistent('二儿', 'èr', [4])).toBe(false);
  });
  it('rejects mismatches', () => {
    expect(isPinyinConsistent('学生', 'xué', [2])).toBe(false);
    expect(isPinyinConsistent('学', 'xué shēng', [2, 1])).toBe(false);
    expect(isPinyinConsistent('学生', 'xué shēng', [2])).toBe(false);
    expect(isPinyinConsistent('学生', 'xué shēng', [2, 1, 0])).toBe(false);
    expect(isPinyinConsistent('一点儿', 'yì diǎn', [4, 3])).toBe(false);
  });
});

describe('tokenizePinyin', () => {
  it('splits a line into syllables and punctuation', () => {
    const tokens = tokenizePinyin('Zhāng āyí, qǐng jìn.');
    const syllables = tokens.filter((t) => t.type === 'syllable');
    expect(syllables.map((t) => t.text)).toEqual([
      'Zhāng',
      'ā',
      'yí',
      'qǐng',
      'jìn',
    ]);
    expect(syllables.map((t) => (t.type === 'syllable' ? t.tone : -1))).toEqual(
      [1, 1, 2, 3, 4],
    );
    expect(
      tokens.filter((t) => t.type === 'punctuation').map((t) => t.text),
    ).toEqual([',', '.']);
  });

  it('joins back to the input unchanged', () => {
    for (const s of [
      'Zhāng āyí, qǐng jìn.',
      'Nǐ hǎo ma?',
      'xiānggǎng',
      "Xī'ān — hǎo!",
      '',
    ]) {
      expect(
        tokenizePinyin(s)
          .map((t) => t.text)
          .join(''),
      ).toBe(s);
    }
  });

  it('gives neutral syllables tone 0 and splits glued syllables with codas', () => {
    const tones = (s: string) =>
      tokenizePinyin(s).flatMap((t) =>
        t.type === 'syllable' ? [t.text + ':' + t.tone] : [],
      );
    expect(tones('de')).toEqual(['de:0']);
    expect(tones('tiānjiāo')).toEqual(['tiān:1', 'jiāo:1']);
    expect(tones('xiānggǎng')).toEqual(['xiāng:1', 'gǎng:3']);
    expect(tones("Xī'ān")).toEqual(['Xī:1', 'ān:1']);
  });

  it('treats decomposed marks as part of the syllable', () => {
    const tokens = tokenizePinyin('nu\u0308\u030c hǎo');
    expect(tokens[0]).toEqual({
      type: 'syllable',
      text: 'nu\u0308\u030c',
      tone: 3,
    });
  });

  it('keeps spaces and non-pinyin characters apart from syllables', () => {
    expect(tokenizePinyin('hǎo  你')).toEqual([
      { type: 'syllable', text: 'hǎo', tone: 3 },
      { type: 'space', text: '  ' },
      { type: 'punctuation', text: '你' },
    ]);
  });
});
