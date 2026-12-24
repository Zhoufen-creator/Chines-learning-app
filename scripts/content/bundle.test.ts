import { describe, expect, it } from 'vitest';
import type { Dialogue, Lesson, Word } from '../../src/data/schema';
import { buildContent } from './bundle';
import { makeContent } from './fixtures';
import { CONTENT_FILES, type ContentSet } from './rules';

/** Marks a level complete or in progress in the fixture's levels manifest. */
function setStatus(
  content: ContentSet,
  level: 1 | 2 | 3,
  status: 'complete' | 'in-progress',
): void {
  const data = content.levels?.data ?? [];
  const entry = data.find((e) => e.level === level);
  if (entry) entry.status = status;
  else data.push({ level, status });
}

/** Fixture with HSK 1 (from makeContent) plus a small, complete HSK 2. */
function twoLevels(): ContentSet {
  const content = makeContent();
  setStatus(content, 2, 'complete');
  const word: Word = {
    id: 'h2-0001',
    hanzi: '医院',
    pinyin: 'yī yuàn',
    tones: [1, 4],
    hanViet: 'y viện',
    meaningVi: ['bệnh viện'],
    pos: 'n',
    level: 2,
    example: { zh: '我去医院。', pinyin: 'Wǒ qù yīyuàn.', vi: 'ví dụ' },
    reviewed: false,
  };
  const lesson: Lesson = {
    id: 'h2-l01',
    level: 2,
    order: 1,
    title: 'Bài 1',
    topic: 'chủ đề',
    mapStop: 'Trạm 1',
    wordIds: ['h2-0001'],
    dialogueId: 'h2-d01',
    grammarNotes: [],
  };
  const dialogue: Dialogue = {
    id: 'h2-d01',
    episode: 6,
    title: 'Tập 6',
    characters: ['minh'],
    lines: [
      {
        speaker: 'minh',
        zh: '我去医院。',
        pinyin: 'Wǒ qù yīyuàn.',
        vi: 'dịch',
      },
    ],
    properNouns: [],
  };
  content.byLevel[2] = {
    ...content.byLevel[2],
    words: { file: CONTENT_FILES.words(2), data: [word] },
    lessons: { file: CONTENT_FILES.lessons(2), data: [lesson] },
    dialogues: { file: CONTENT_FILES.dialogues(2), data: [dialogue] },
  };
  return content;
}

describe('buildContent bundles', () => {
  it('produces one bundle per level holding only that level', () => {
    const { bundles } = buildContent(twoLevels());
    expect(Object.keys(bundles).sort()).toEqual(['hsk1.json', 'hsk2.json']);

    const h1 = bundles['hsk1.json'];
    expect(h1?.words).toHaveLength(10);
    expect(h1?.words.every((w) => w.level === 1)).toBe(true);
    expect(h1?.lessons).toHaveLength(5);
    expect(h1?.lessons.every((l) => l.level === 1)).toBe(true);
    expect(h1?.dialogues).toHaveLength(5);
    expect(h1?.dialogues.every((d) => d.id.startsWith('h1-'))).toBe(true);

    const h2 = bundles['hsk2.json'];
    expect(h2?.words.map((w) => w.id)).toEqual(['h2-0001']);
    expect(h2?.lessons.map((l) => l.id)).toEqual(['h2-l01']);
    expect(h2?.dialogues.map((d) => d.id)).toEqual(['h2-d01']);
  });

  it('includes the characters list in every bundle', () => {
    const { bundles } = buildContent(twoLevels());
    for (const bundle of Object.values(bundles)) {
      expect(bundle.characters.map((c) => c.id)).toEqual(['minh', 'lan']);
    }
  });

  it('writes no bundle for a level without lessons', () => {
    const { bundles } = buildContent(makeContent());
    expect(Object.keys(bundles)).toEqual(['hsk1.json']);
  });

  it('writes no bundle for a level with words but empty lessons', () => {
    const content = twoLevels();
    const lc = content.byLevel[2];
    if (lc?.lessons) lc.lessons.data = [];
    const { bundles } = buildContent(content);
    expect(Object.keys(bundles)).toEqual(['hsk1.json']);
  });
});

describe('buildContent level status', () => {
  it('emits nothing for an in-progress level, and all of it once complete', () => {
    const content = twoLevels();
    setStatus(content, 2, 'in-progress');
    const held = buildContent(content);
    expect(Object.keys(held.bundles)).toEqual(['hsk1.json']);
    expect(held.searchIndex.some((e) => e.level === 2)).toBe(false);
    expect(held.lessons.some((l) => l.level === 2)).toBe(false);

    setStatus(content, 2, 'complete');
    const done = buildContent(content);
    expect(Object.keys(done.bundles)).toEqual(['hsk1.json', 'hsk2.json']);
    expect(done.searchIndex.map((e) => e.level)).toEqual([
      ...Array<number>(10).fill(1),
      2,
    ]);
    expect(done.lessons.map((l) => l.id)).toEqual([
      'h1-l01',
      'h1-l02',
      'h1-l03',
      'h1-l04',
      'h1-l05',
      'h2-l01',
    ]);
  });

  it('treats a level missing from levels.json as in progress', () => {
    const content = twoLevels();
    if (content.levels)
      content.levels.data = [{ level: 1, status: 'complete' }];
    expect(Object.keys(buildContent(content).bundles)).toEqual(['hsk1.json']);
  });
});

describe('buildContent search index', () => {
  it('has one fully populated entry per authored word', () => {
    const { searchIndex } = buildContent(twoLevels());
    expect(searchIndex).toHaveLength(11);
    const entry = searchIndex.find((e) => e.id === 'h2-0001');
    expect(entry).toEqual({
      id: 'h2-0001',
      hanzi: '医院',
      pinyin: 'yī yuàn',
      pinyinPlain: 'yi yuan',
      hanViet: 'y viện',
      meaningVi: ['bệnh viện'],
      level: 2,
    });
  });

  it('strips tones from every pinyin', () => {
    const { searchIndex } = buildContent(makeContent());
    const xuesheng = searchIndex.find((e) => e.hanzi === '学生');
    expect(xuesheng?.pinyinPlain).toBe('xue sheng');
    for (const e of searchIndex) {
      expect(e.pinyinPlain).toMatch(/^[a-z ]+$/);
    }
  });
});
