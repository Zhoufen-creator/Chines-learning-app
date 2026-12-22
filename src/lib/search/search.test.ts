import { describe, expect, it } from 'vitest';
import type { SearchEntry } from '../../data/content/ContentRepository';
import { buildSearchIndex, search } from './index';

function entry(
  id: string,
  hanzi: string,
  pinyin: string,
  hanViet: string,
  meaningVi: string[],
  level: 1 | 2 | 3 = 1,
): SearchEntry {
  return { id, hanzi, pinyin, pinyinPlain: pinyin, hanViet, meaningVi, level };
}

const ENTRIES: SearchEntry[] = [
  entry('h1-0001', '学生', 'xuésheng', 'học sinh', ['học sinh', 'sinh viên']),
  entry('h1-0002', '去', 'qù', 'khứ', ['đi', 'đi đến']),
  entry('h1-0003', '女儿', "nǚ'ér", 'nữ nhi', ['con gái']),
  entry('h1-0004', '你好', 'nǐ hǎo', 'nhĩ hảo', ['xin chào']),
  entry(
    'h2-0001',
    '地铁',
    'dìtiě',
    'địa thiết',
    ['tàu điện ngầm', 'đi tàu'],
    2,
  ),
  entry('h2-0002', '学习', 'xuéxí', 'học tập', ['học', 'học tập'], 2),
  entry('h3-0001', '迪', 'dí', 'địch', ['di chuyển (hiếm)'], 3),
  entry('h1-0005', '低', 'dī', 'đê', ['thấp']),
  entry('h2-0003', '大学', 'dàxué', 'đại học', ['trường đại học'], 2),
];

const index = buildSearchIndex(ENTRIES);
const ids = (q: string, f = {}): string[] =>
  search(index, q, f).map((e) => e.id);

describe('search (FR-10)', () => {
  it('FR-10: finds by hanzi substring', () => {
    expect(ids('学')).toEqual(['h1-0001', 'h2-0002', 'h2-0003']);
    expect(ids('铁')).toEqual(['h2-0001']);
  });

  it('FR-10: finds by toned pinyin', () => {
    expect(ids('xuésheng')).toEqual(['h1-0001']);
    expect(ids('xué')).toEqual(['h1-0001', 'h2-0002', 'h2-0003']);
    expect(ids('nǐ hǎo')).toEqual(['h1-0004']);
  });

  it('FR-10: toned pinyin does not match a different tone', () => {
    expect(ids('xúesheng')).toEqual([]);
    expect(ids('xuěsheng')).toEqual([]);
  });

  it('FR-10: finds by toneless pinyin with or without spaces and apostrophes', () => {
    expect(ids('xuesheng')).toEqual(['h1-0001']);
    expect(ids('xue sheng')).toEqual(['h1-0001']);
    expect(ids('nihao')).toEqual(['h1-0004']);
    expect(ids("ni'hao")).toEqual(['h1-0004']);
    expect(ids('nv er')).toEqual(['h1-0003']);
  });

  it('FR-10: v, u: and ü all find an ü syllable', () => {
    expect(ids('nver')).toEqual(['h1-0003']);
    expect(ids('nu:er')).toEqual(['h1-0003']);
    expect(ids('nüer')).toEqual(['h1-0003']);
    expect(ids('nǚ')).toEqual(['h1-0003']);
  });

  it('FR-10: partly toned pinyin (Telex style) still finds the entry', () => {
    const idx = buildSearchIndex([
      entry('p-1', '学生', 'xuéshēng', 'học sinh', ['học sinh']),
      entry('p-2', '学', 'xué', 'học', ['học']),
      entry('p-3', '雪', 'xuě', 'tuyết', ['tuyết']),
    ]);
    const find = (q: string): string[] => search(idx, q).map((e) => e.id);
    expect(find('xuésheng')).toEqual(['p-1']);
    expect(find('xueshēng')).toEqual(['p-1']);
    expect(find('xuéshēng')).toEqual(['p-1']);
    expect(find('xúesheng')).toEqual([]);
    // A fully toned match ranks above a partly toned one in the same tier.
    expect(find('xué')).toEqual(['p-2', 'p-1']);
    // A circumflex (Telex 'ee') is not a tone mark, so it folds away.
    expect(find('xuê')).toEqual(['p-2', 'p-3', 'p-1']);
  });

  it('FR-10: full toned match ranks above partly toned within a tier', () => {
    const idx = buildSearchIndex([
      entry('t-1', '甲', 'māmā', '', ['x']),
      entry('t-2', '乙', 'māma', '', ['y']),
    ]);
    expect(search(idx, 'māma').map((e) => e.id)).toEqual(['t-2', 't-1']);
  });

  it('FR-10: plain u in a toneless query also matches ü, ranked after ü-exact', () => {
    const idx = buildSearchIndex([
      entry('u-1', '女', 'nǚ', 'nữ', ['nữ']),
      entry('u-2', '怒', 'nù', 'nộ', ['giận']),
    ]);
    const find = (q: string): string[] => search(idx, q).map((e) => e.id);
    expect(find('nu')).toEqual(['u-2', 'u-1']);
    expect(find('nv')).toEqual(['u-1']);
    expect(find('nu:')).toEqual(['u-1']);
    expect(find('nü')).toEqual(['u-1']);
    expect(find('nǚ')).toEqual(['u-1']);
    expect(ids('nuer')).toEqual(['h1-0003']);
  });

  it('FR-10: Hán Việt and meanings match without diacritics', () => {
    expect(ids('hoc sinh')).toEqual(['h1-0001']);
    expect(ids('con gai')).toEqual(['h1-0003']);
    expect(ids('dia thiet')).toEqual(['h2-0001']);
    expect(ids('di')).toContain('h1-0002');
  });

  it('FR-10: a diacritic-exact match ranks before a folded one', () => {
    const result = ids('đi');
    expect(result[0]).toBe('h1-0002');
    expect(result.indexOf('h1-0002')).toBeLessThan(result.indexOf('h2-0001'));
  });

  it('FR-10: diacritic-exact ranks above folded within the same tier', () => {
    const idx = buildSearchIndex([
      entry('a-1', '甲', 'jiǎ', 'di', ['di']),
      entry('a-2', '乙', 'yǐ', 'đi', ['đi']),
    ]);
    expect(search(idx, 'đi').map((e) => e.id)).toEqual(['a-2', 'a-1']);
    expect(search(idx, 'di').map((e) => e.id)).toEqual(['a-1', 'a-2']);
  });

  it('FR-10: exact ranks above prefix above substring', () => {
    const idx = buildSearchIndex([
      entry('s-1', '甲', 'jiǎ', '', ['bao nhiêu thế']),
      entry('s-2', '乙', 'yǐ', '', ['nhiêu']),
      entry('s-3', '丙', 'bǐng', '', ['nhiêu lắm']),
    ]);
    expect(search(idx, 'nhieu').map((e) => e.id)).toEqual([
      's-2',
      's-3',
      's-1',
    ]);
  });

  it('FR-10: ties go by level then id', () => {
    const idx = buildSearchIndex([
      entry('h3-0001', '甲', 'jiǎ', '', ['tốt'], 3),
      entry('h1-0009', '乙', 'yǐ', '', ['tốt'], 1),
      entry('h1-0002', '丙', 'bǐng', '', ['tốt'], 1),
      entry('h2-0001', '丁', 'dīng', '', ['tốt'], 2),
    ]);
    expect(search(idx, 'tot').map((e) => e.id)).toEqual([
      'h1-0002',
      'h1-0009',
      'h2-0001',
      'h3-0001',
    ]);
  });

  it('FR-10: level and learned filters combine with the query', () => {
    const cards = new Set(['h1-0001', 'h2-0003']);
    expect(ids('学', { levels: new Set([2]) })).toEqual(['h2-0002', 'h2-0003']);
    expect(ids('学', { learned: 'learned', cardWordIds: cards })).toEqual([
      'h1-0001',
      'h2-0003',
    ]);
    expect(ids('学', { learned: 'unlearned', cardWordIds: cards })).toEqual([
      'h2-0002',
    ]);
    expect(
      ids('学', {
        levels: new Set([2]),
        learned: 'learned',
        cardWordIds: cards,
      }),
    ).toEqual(['h2-0003']);
    expect(ids('学', { learned: 'all', cardWordIds: cards })).toHaveLength(3);
  });

  it('FR-10: an empty or blank query returns every passing entry in id order', () => {
    expect(ids('')).toEqual(ENTRIES.map((e) => e.id).sort());
    expect(ids('   ')).toEqual(ENTRIES.map((e) => e.id).sort());
    expect(ids('', { levels: new Set([3]) })).toEqual(['h3-0001']);
    expect(
      ids('', { learned: 'learned', cardWordIds: new Set(['h1-0002']) }),
    ).toEqual(['h1-0002']);
  });

  it('FR-10: a query with no match returns nothing', () => {
    expect(ids('zzzz')).toEqual([]);
  });
});
