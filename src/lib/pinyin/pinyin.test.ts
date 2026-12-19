import { describe, expect, it } from 'vitest';
import {
  getTone,
  getTones,
  isPinyinConsistent,
  splitSyllables,
  stripTones,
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
