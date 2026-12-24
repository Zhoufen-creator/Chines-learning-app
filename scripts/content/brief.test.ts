import { describe, expect, it } from 'vitest';
import type { SourceWord } from '../../src/data/schema';
import { runLessonBrief } from '../lesson-brief';
import { BriefError, buildBrief, MAX_BRIEF_LINES } from './brief';
import { lessonId, makeContent, wordId } from './fixtures';
import { CONTENT_FILES, type ContentSet } from './rules';

/** Fixture HSK 1 with a distinct synopsis per lesson. */
function content(): ContentSet {
  const set = makeContent();
  for (const l of set.byLevel[1]?.outline?.data.lessons ?? []) {
    l.synopsis = `Tóm tắt bài ${l.order}.`;
  }
  for (const row of set.byLevel[1]?.source?.data ?? []) row.pos = 'Pron';
  return set;
}

/** Adds an HSK 2 outline of two lessons with `count` source words each. */
function withLevel2(set: ContentSet, count = 3): ContentSet {
  const source: SourceWord[] = [
    { id: 'h2-0000', hanzi: '医院', pinyin: 'yī yuàn', level: 2 },
  ];
  const lessons = [1, 2].map((n) => {
    const wordIds: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = `h2-${String(n * 100 + i).padStart(4, '0')}`;
      wordIds.push(id);
      source.push({
        id,
        hanzi: `字${n}${i}`,
        pinyin: 'zì',
        level: 2,
        pos: 'N',
      });
    }
    return {
      id: `h2-l0${n}`,
      order: n,
      title: `Bài hai ${n}`,
      topic: 'chủ đề',
      mapStop: `Trạm hai ${n}`,
      wordIds,
      synopsis: `Tóm tắt HSK 2 bài ${n}.`,
    };
  });
  set.byLevel[2] = {
    source: { file: CONTENT_FILES.source(2), data: source },
    outline: {
      file: CONTENT_FILES.outline(2),
      data: { level: 2, groups: [], lessons },
    },
  };
  return set;
}

describe('buildBrief', () => {
  it('shows the lesson, its neighbours, episode, paths and words', () => {
    const text = buildBrief(content(), lessonId(3)).join('\n');
    expect(text).toContain('Synopsis: Tóm tắt bài 3.');
    expect(text).toContain('Previous lesson: h1-l02 "Bài 2" - Tóm tắt bài 2.');
    expect(text).toContain('Next lesson: h1-l04 "Bài 4" - Tóm tắt bài 4.');
    expect(text).toContain('Title: Bài 3');
    expect(text).toContain('Map stop: Trạm 3');
    expect(text).toContain('Expected episode number: 3');
    expect(text).toContain('Dialogue id: h1-d03');
    expect(text).toContain('Part file: content/hsk1/parts/l03.json');
    expect(text).toContain(
      `${wordId(5)} | 学生 | xué shēng | tones 2 1 | Pron`,
    );
    expect(text).toContain(`${wordId(6)} | 老师 | lǎo shī | tones 3 1 | Pron`);
    expect(text).toContain('minh=明');
    expect(text).toContain('lan=兰');
  });

  it('lists earlier, later and lower-level hanzi in one line each', () => {
    const lines = buildBrief(withLevel2(content()), 'h2-l01');
    const find = (prefix: string): string[] =>
      lines.filter((l) => l.startsWith(prefix));
    expect(find('Hanzi taught in earlier')).toHaveLength(1);
    expect(find('Hanzi taught in earlier')[0]).toContain('(none)');
    expect(find('Hanzi taught later')[0]).toContain('字20');
    expect(find('Hanzi taught later')[0]).toContain('better avoided');
    expect(find('Hanzi of lower levels')[0]).toContain('学生');
    expect(find('Hanzi of lower levels')[0]).toContain('一点儿');
    const second = buildBrief(withLevel2(content()), 'h2-l02');
    const earlier = second.find((l) => l.startsWith('Hanzi taught in earlier'));
    expect(earlier).toContain('字10');
  });

  it('keeps a lesson of 25 words within 50 lines', () => {
    const lines = buildBrief(withLevel2(content(), 25), 'h2-l02');
    expect(lines.filter((l) => /^h2-02\d\d \|/.test(l))).toHaveLength(25);
    expect(lines.length).toBeLessThanOrEqual(MAX_BRIEF_LINES);
    expect(lines.join('\n')).toMatch(/Hanzi taught in earlier.*字10/);
  });

  it('ends with the authoring conventions', () => {
    const lines = buildBrief(content(), lessonId(1));
    const text = lines.slice(-6).join('\n');
    expect(lines.at(-6)).toBe('Authoring conventions:');
    expect(text).toContain('spaced by syllable');
    expect(text).toContain('不');
    expect(text).toContain('neutral tones');
    expect(text).toContain('Original text only');
    expect(text).toContain('reviewed is false');
  });

  it('shows the last synopsis of the level below for the first lesson', () => {
    const lines = buildBrief(withLevel2(content()), 'h2-l01');
    expect(lines).toContain('Previous lesson: h1-l05 "Bài 5" - Tóm tắt bài 5.');
    expect(lines).toContain('Expected episode number: 6');
  });

  it('shows the first synopsis of the next level for the last lesson', () => {
    const lines = buildBrief(withLevel2(content()), lessonId(5));
    expect(lines.find((l) => l.startsWith('Next lesson'))).toContain(
      'Tóm tắt HSK 2 bài 1.',
    );
  });

  it('marks a missing neighbour and rejects bad ids', () => {
    const lines = buildBrief(content(), lessonId(1));
    expect(lines).toContain('Previous lesson: (none)');
    expect(() => buildBrief(content(), 'nope')).toThrow(BriefError);
    expect(() => buildBrief(content(), 'h1-l09')).toThrow(/no entry/);
  });
});

describe('runLessonBrief', () => {
  it('prints the brief of an existing HSK 1 lesson', () => {
    const { exitCode, lines } = runLessonBrief(['h1-l02'], 'content');
    expect(exitCode).toBe(0);
    expect(lines[0]).toContain('h1-l02');
    expect(lines.length).toBeLessThanOrEqual(MAX_BRIEF_LINES);
  });

  it('fails on a wrong argument count or unknown lesson', () => {
    expect(runLessonBrief([], 'content').exitCode).toBe(1);
    expect(runLessonBrief(['h1-l99'], 'content').exitCode).toBe(1);
    expect(runLessonBrief(['h1-l01'], 'no-such-dir').exitCode).toBe(1);
  });
});
