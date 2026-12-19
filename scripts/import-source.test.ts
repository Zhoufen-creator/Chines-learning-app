import { describe, expect, it } from 'vitest';
import { SourceWordSchema } from '../src/data/schema';
import {
  convertSourceWords,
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
