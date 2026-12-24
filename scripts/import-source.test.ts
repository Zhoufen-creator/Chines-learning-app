import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SourceWordSchema, type Level } from '../src/data/schema';
import { getTones, isPinyinConsistent } from '../src/lib/pinyin';
import {
  LEVELS,
  UPSTREAM_CSV,
  convertSourceWords,
  outputFile,
  parseCsv,
  serializeSourceWords,
  spacePinyin,
} from './import-source';

const HEADER =
  'ID,Simplified,Traditional,Pinyin,POS,Level,WebNo,WebPinyin,OCR,Variants,CEDICT';

const SAMPLE = [
  HEADER,
  'L1-0001,爱,愛,ài,V,1,18,ài,爱,,愛|爱[ai4]',
  'L1-0002,爱好,愛好,àihào,V/N,1,21,àihào,爱好,,愛好|爱好[ai4 hao4]',
  'L2-0001,啊,啊,a,Int,2,1,a,啊,,x',
  'L1-0004,爸爸|爸,爸爸|爸,bàba|bà,N,1,83,bàba|bà,爸爸｜爸,"[{""Simplified"": ""爸爸"", ""Pinyin"": ""bàba"", ""POS"": ""N""}, {""Simplified"": ""爸"", ""Pinyin"": ""bà"", ""POS"": ""N""}]",x',
  'L1-0005,不客气,不客氣,bù kèqì,,1,5,bù kèqì,不客气,,x',
  "L1-0006,女儿,女兒,nǚ'ér,N,1,6,nǚ'ér,女儿,,x",
  'L1-0007,哪儿,哪兒,nǎr,Pron,1,7,nǎr,哪儿,,x',
  'L3-0001,爱情,愛情,àiqíng,N,3,9,àiqíng,爱情,,x',
].join('\n');

describe('convertSourceWords', () => {
  it('keeps upstream order and assigns contiguous ids from h1-0001', () => {
    const words = convertSourceWords(SAMPLE, 1);
    expect(words.map((w) => w.hanzi)).toEqual([
      '爱',
      '爱好',
      '爸爸',
      '不客气',
      '女儿',
      '哪儿',
    ]);
    expect(words.map((w) => w.id)).toEqual([
      'h1-0001',
      'h1-0002',
      'h1-0003',
      'h1-0004',
      'h1-0005',
      'h1-0006',
    ]);
  });

  it('writes spaced tone-marked pinyin and drops secondary variants', () => {
    const words = convertSourceWords(SAMPLE, 1);
    expect(words.map((w) => w.pinyin)).toEqual([
      'ài',
      'ài hào',
      'bà ba',
      'bù kè qì',
      'nǚ ér',
      'nǎr',
    ]);
  });

  it('keeps the part of speech only when upstream has one', () => {
    const words = convertSourceWords(SAMPLE, 1);
    expect(words[1]?.pos).toBe('V/N');
    expect(words[3]).not.toHaveProperty('pos');
  });

  it('produces schema-valid, deterministic output', () => {
    const first = convertSourceWords(SAMPLE, 1);
    for (const word of first)
      expect(SourceWordSchema.safeParse(word).success).toBe(true);
    expect(serializeSourceWords(first)).toBe(
      serializeSourceWords(convertSourceWords(SAMPLE, 1)),
    );
  });
});

describe('spacePinyin', () => {
  it('splits compound pinyin by syllable', () => {
    expect(spacePinyin('有时候', 'yǒushíhou')).toBe('yǒu shí hou');
    expect(spacePinyin('好玩儿', 'hǎowánr')).toBe('hǎo wánr');
    expect(spacePinyin('谁', 'shéi')).toBe('shéi');
    expect(spacePinyin('奶奶', 'nǎinai')).toBe('nǎi nai');
    expect(spacePinyin('别人', 'biérén')).toBe('bié rén');
  });

  it('throws when the syllables cannot match the hanzi', () => {
    expect(() => spacePinyin('爱好', 'ài')).toThrow();
  });
});

describe('parseCsv', () => {
  it('handles quoted fields, doubled quotes and CRLF', () => {
    expect(parseCsv('a,"b,""c""",d\r\n1,2,3\n')).toEqual([
      ['a', 'b,"c"', 'd'],
      ['1', '2', '3'],
    ]);
  });
});

const ROOT = resolve(__dirname, '..');
const upstream = readFileSync(resolve(ROOT, UPSTREAM_CSV), 'utf8');
const real: Record<Level, ReturnType<typeof convertSourceWords>> = {
  1: convertSourceWords(upstream, 1),
  2: convertSourceWords(upstream, 2),
  3: convertSourceWords(upstream, 3),
};

function find(level: Level, id: string) {
  return real[level].find((w) => w.id === id);
}

describe('the real upstream file', () => {
  it('has 500, 772 and 973 entries for levels 1, 2 and 3', () => {
    expect(real[1]).toHaveLength(500);
    expect(real[2]).toHaveLength(772);
    expect(real[3]).toHaveLength(973);
  });

  it('numbers ids contiguously from h<level>-0001', () => {
    for (const level of LEVELS) {
      const ids = real[level].map((w) => w.id);
      expect(ids).toEqual(
        ids.map((_, i) => `h${level}-${String(i + 1).padStart(4, '0')}`),
      );
      expect(real[level].every((w) => w.level === level)).toBe(true);
    }
  });

  it('matches the stored source files byte for byte', () => {
    for (const level of LEVELS) {
      const stored = readFileSync(resolve(ROOT, outputFile(level)), 'utf8');
      expect(serializeSourceWords(real[level])).toBe(stored);
    }
  });

  it('gives every entry a valid schema and consistent pinyin', () => {
    for (const level of LEVELS) {
      for (const word of real[level]) {
        expect(SourceWordSchema.safeParse(word).success, word.id).toBe(true);
        expect(
          isPinyinConsistent(word.hanzi, word.pinyin, getTones(word.pinyin)),
          `${word.id} ${word.hanzi} ${word.pinyin}`,
        ).toBe(true);
        expect(word.hanzi, word.id).toMatch(/^\p{Script=Han}+$/u);
        expect(word.pinyin, word.id).toMatch(
          /^[^\s\d'|/（）()…-]+( [^\s]+)*$/u,
        );
      }
    }
  });
});

describe('irregular upstream rows', () => {
  it('drops the digit of numbered homographs and keeps one id per row', () => {
    expect(find(2, 'h2-0062')).toMatchObject({ hanzi: '称', pinyin: 'chēng' });
    expect(find(2, 'h2-0377')).toMatchObject({ hanzi: '面', pinyin: 'miàn' });
    expect(find(2, 'h2-0378')).toMatchObject({ hanzi: '面', pinyin: 'miàn' });
  });

  it('uses the bare affix for rows with an example in brackets', () => {
    expect(find(2, 'h2-0257')).toMatchObject({ hanzi: '家', pinyin: 'jiā' });
    expect(find(2, 'h2-0340')).toMatchObject({ hanzi: '老', pinyin: 'lǎo' });
    expect(find(2, 'h2-0550')).toMatchObject({ hanzi: '头', pinyin: 'tou' });
    expect(find(2, 'h2-0602')).toMatchObject({ hanzi: '小', pinyin: 'xiǎo' });
    expect(find(3, 'h3-0103')).toMatchObject({ hanzi: '初', pinyin: 'chū' });
  });

  it('drops the leading ellipsis of …极了', () => {
    expect(find(3, 'h3-0318')).toMatchObject({
      hanzi: '极了',
      pinyin: 'jí le',
    });
  });

  it('uses the first form of 那时候|那时 and 这时候|这时', () => {
    expect(find(2, 'h2-0390')).toMatchObject({
      hanzi: '那时候',
      pinyin: 'nà shí hou',
    });
    expect(find(2, 'h2-0722')).toMatchObject({
      hanzi: '这时候',
      pinyin: 'zhè shí hou',
    });
  });

  it('drops the optional （一） of 有（一）点儿', () => {
    expect(find(2, 'h2-0686')).toMatchObject({
      hanzi: '有点儿',
      pinyin: 'yǒu diǎnr',
    });
  });

  it('uses the first reading shú of 熟', () => {
    expect(find(2, 'h2-0500')).toMatchObject({ hanzi: '熟', pinyin: 'shú' });
  });

  it('splits hyphenated and apostrophe pinyin into syllables', () => {
    expect(find(2, 'h2-0438')).toMatchObject({
      hanzi: '青少年',
      pinyin: 'qīng shào nián',
    });
    expect(find(2, 'h2-0418')).toMatchObject({
      hanzi: '平安',
      pinyin: 'píng ān',
    });
    expect(find(2, 'h2-0318')).toMatchObject({
      hanzi: '可爱',
      pinyin: 'kě ài',
    });
  });
});
