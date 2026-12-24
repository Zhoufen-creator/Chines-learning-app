import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CharacterSchema,
  DialogueSchema,
  LessonSchema,
  LevelOutlineSchema,
  LevelsManifestSchema,
  SourceWordSchema,
  WordSchema,
} from '../../src/data/schema';
import { z } from 'zod';
import { dialogueId, lessonId, makeContent, wordId } from './fixtures';
import { loadContent } from './load';
import {
  CONTENT_FILES,
  checkEpisodeNumbers,
  validateContent,
  type ContentSet,
  type Issue,
  type LevelContent,
} from './rules';

const errorsOf = (issues: Issue[]): Issue[] =>
  issues.filter((i) => i.severity === 'error');
const warningsOf = (issues: Issue[]): Issue[] =>
  issues.filter((i) => i.severity === 'warning');
const mentions = (issues: Issue[], ...parts: string[]): boolean =>
  issues.some((i) =>
    parts.every((p) => `${i.file} ${i.id ?? ''} ${i.message}`.includes(p)),
  );

function level1(set: ContentSet): Required<LevelContent> {
  return set.byLevel[1] as Required<LevelContent>;
}

/** Makes level 1 in-progress and removes lesson 5 with its word, as a half-authored level. */
function dropLastLesson(set: ContentSet): void {
  const lc = level1(set);
  lc.words.data = lc.words.data.filter((w) => w.id !== wordId(10));
  lc.lessons.data = lc.lessons.data.filter((l) => l.id !== lessonId(5));
  lc.dialogues.data = lc.dialogues.data.filter((d) => d.id !== dialogueId(5));
}

describe('fixtures', () => {
  it('conform to the zod schemas', () => {
    const set = makeContent();
    const lc = level1(set);
    expect(() => {
      LevelsManifestSchema.parse(set.levels?.data);
      z.array(CharacterSchema).parse(set.characters?.data);
      z.array(SourceWordSchema).parse(lc.source.data);
      LevelOutlineSchema.parse(lc.outline.data);
      z.array(WordSchema).parse(lc.words.data);
      z.array(LessonSchema).parse(lc.lessons.data);
      z.array(DialogueSchema).parse(lc.dialogues.data);
    }).not.toThrow();
  });

  it('validate without errors or warnings', () => {
    const issues = validateContent(makeContent());
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues)).toEqual([]);
  });
});

describe('rule 1: duplicate ids', () => {
  it('reports a dialogue id used in two files', () => {
    const set = makeContent();
    const dup = structuredClone(level1(set).dialogues.data[0]);
    set.byLevel[2] = {
      ...set.byLevel[2],
      dialogues: { file: CONTENT_FILES.dialogues(2), data: [dup] },
    };
    const errors = errorsOf(validateContent(set));
    expect(
      mentions(errors, CONTENT_FILES.dialogues(2), dialogueId(1), 'duplicate'),
    ).toBe(true);
    expect(mentions(errors, CONTENT_FILES.dialogues(1))).toBe(true);
  });

  it('reports an id repeated inside one file', () => {
    const set = makeContent();
    const lc = level1(set);
    lc.words.data.push(structuredClone(lc.words.data[0]));
    const errors = errorsOf(validateContent(set));
    expect(
      mentions(errors, CONTENT_FILES.words(1), wordId(1), 'duplicate'),
    ).toBe(true);
  });
});

describe('rule 2: words against the source list', () => {
  it('passes the same data when the level is in progress', () => {
    const set = makeContent();
    dropLastLesson(set);
    set.levels = {
      file: CONTENT_FILES.levels,
      data: [
        { level: 1, status: 'in-progress' },
        { level: 2, status: 'in-progress' },
      ],
    };
    const issues = validateContent(set);
    expect(errorsOf(issues)).toEqual([]);
    expect(mentions(issues, '9 of 10 source words authored')).toBe(true);
  });

  it('fails a complete level missing one source word', () => {
    const set = makeContent();
    dropLastLesson(set);
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(10), 'missing from a complete level')).toBe(
      true,
    );
    expect(mentions(errors, 'complete level has 9 words')).toBe(true);
    expect(mentions(errors, lessonId(5), 'missing from a complete level')).toBe(
      true,
    );
  });

  it('reports a word that differs from its source row', () => {
    const set = makeContent();
    const lc = level1(set);
    lc.words.data[0].pinyin = 'nī';
    lc.words.data[1].hanzi = '妤';
    lc.words.data[2].id = 'h1-0099';
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(1), 'pinyin')).toBe(true);
    expect(mentions(errors, wordId(2), 'hanzi')).toBe(true);
    expect(mentions(errors, 'h1-0099', 'no source row')).toBe(true);
  });
});

describe('rule 3: lessons, dialogues and outlines', () => {
  it('reports a word in two lessons', () => {
    const set = makeContent();
    level1(set).lessons.data[1].wordIds.push(wordId(1));
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(1), 'is in 2 lessons')).toBe(true);
  });

  it('reports a word in no lesson', () => {
    const set = makeContent();
    level1(set).lessons.data[0].wordIds = [wordId(1)];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(2), 'not in any lesson')).toBe(true);
  });

  it('reports a lesson whose dialogue does not exist', () => {
    const set = makeContent();
    level1(set).lessons.data[0].dialogueId = 'h1-d77';
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, lessonId(1), 'h1-d77', 'does not exist')).toBe(
      true,
    );
  });

  it('reports a lesson word that is not authored', () => {
    const set = makeContent();
    level1(set).lessons.data[0].wordIds.push('h1-0098');
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, lessonId(1), 'h1-0098', 'not authored')).toBe(true);
  });

  it('reports lesson wordIds that differ from the outline', () => {
    const set = makeContent();
    level1(set).outline.data.lessons[0].wordIds = [wordId(1)];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, lessonId(1), 'differ from the outline')).toBe(true);
  });

  it('reports an outline that misses a source word', () => {
    const set = makeContent();
    level1(set).outline.data.lessons[4].wordIds = [];
    const errors = errorsOf(validateContent(set));
    expect(
      mentions(
        errors,
        CONTENT_FILES.outline(1),
        wordId(10),
        'no outline lesson',
      ),
    ).toBe(true);
  });

  it('reports a source word listed in two outline lessons', () => {
    const set = makeContent();
    level1(set).outline.data.lessons[4].wordIds.push(wordId(1));
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(1), '2 outline lessons')).toBe(true);
  });

  it('reports an outline lesson that is in no group', () => {
    const set = makeContent();
    level1(set).outline.data.groups[1].lessonIds = [lessonId(4)];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, lessonId(5), 'in no group')).toBe(true);
  });

  it('reports a group with non-consecutive lessons', () => {
    const set = makeContent();
    const groups = level1(set).outline.data.groups;
    groups[0].lessonIds = [lessonId(1), lessonId(3)];
    groups[1].lessonIds = [lessonId(2), lessonId(4), lessonId(5)];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, 'h1-g1', 'not consecutive')).toBe(true);
    expect(mentions(errors, 'h1-g2', 'not consecutive')).toBe(true);
  });

  it('reports a group whose lessons are in descending order', () => {
    const set = makeContent();
    level1(set).outline.data.groups[1].lessonIds = [lessonId(5), lessonId(4)];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, 'h1-g2', 'not consecutive')).toBe(true);
  });

  it('reports an outline lesson in two groups', () => {
    const set = makeContent();
    level1(set).outline.data.groups[1].lessonIds = [
      lessonId(3),
      lessonId(4),
      lessonId(5),
    ];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, lessonId(3), 'in 2 groups')).toBe(true);
  });
});

describe('rule 4: pinyin, tones and hanzi', () => {
  it('reports tones that disagree with the pinyin', () => {
    const set = makeContent();
    level1(set).words.data[0].tones = [1];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(1), 'differ from the tones')).toBe(true);
  });

  it('reports a syllable count that disagrees with the hanzi', () => {
    const set = makeContent();
    level1(set).words.data[4].pinyin = 'xué';
    level1(set).words.data[4].tones = [2];
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(5), 'do not line up')).toBe(true);
  });

  it('accepts the erhua word 一点儿', () => {
    const set = makeContent();
    const word = level1(set).words.data.find((w) => w.hanzi === '一点儿');
    expect(word?.pinyin).toBe('yì diǎnr');
    expect(errorsOf(validateContent(set))).toEqual([]);
  });
});

describe('rule 5: vocabulary of sentences', () => {
  it('reports a dialogue line using a word of a higher level, naming the word', () => {
    const set = makeContent();
    level1(set).dialogues.data[3].lines[0].zh = '我去医院。';
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, dialogueId(4), '医院')).toBe(true);
    expect(mentions(errors, dialogueId(4), '医', 'HSK 2')).toBe(true);
  });

  it('accepts a declared proper noun', () => {
    const set = makeContent();
    const dialogue = level1(set).dialogues.data[3];
    dialogue.lines[0].zh = '我去北京。';
    expect(mentions(errorsOf(validateContent(set)), '北京')).toBe(true);
    dialogue.properNouns = ['北京'];
    expect(errorsOf(validateContent(set))).toEqual([]);
  });

  it('accepts the hanzi name of a story character', () => {
    const set = makeContent();
    level1(set).dialogues.data[3].lines[0].zh = '明，你好！';
    expect(errorsOf(validateContent(set))).toEqual([]);
  });

  it('reports an unknown character in an example sentence', () => {
    const set = makeContent();
    level1(set).words.data[0].example.zh = '你是猫。';
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, wordId(1), '猫')).toBe(true);
  });
});

describe('rule 6: repeated sentences', () => {
  it('warns when a 12-character sentence appears in two files', () => {
    const set = makeContent();
    const sentence = '我是学生，你是老师，我去学校。';
    const lc = level1(set);
    lc.words.data[0].example.zh = sentence;
    lc.dialogues.data[1].lines[0].zh = sentence;
    const issues = validateContent(set);
    expect(errorsOf(issues)).toEqual([]);
    expect(
      mentions(
        warningsOf(issues),
        CONTENT_FILES.dialogues(1),
        dialogueId(2),
        'also appears in',
      ),
    ).toBe(true);
  });

  it('ignores repeated sentences shorter than 12 characters', () => {
    const set = makeContent();
    const lc = level1(set);
    lc.words.data[0].example.zh = '我是学生，你是老师。';
    lc.dialogues.data[1].lines[0].zh = '我是学生，你是老师。';
    expect(
      warningsOf(validateContent(set)).filter((w) =>
        w.message.includes('also appears'),
      ),
    ).toEqual([]);
  });
});

describe('rule 7: dialogue uses a word of a later lesson', () => {
  it('warns, naming the dialogue and the word, but does not fail', () => {
    const set = makeContent();
    level1(set).dialogues.data[1].lines[0].zh = '我是一点儿。';
    const issues = validateContent(set);
    expect(errorsOf(issues)).toEqual([]);
    expect(
      mentions(warningsOf(issues), dialogueId(2), '一点儿', 'lesson 5'),
    ).toBe(true);
  });
});

describe('rule 8: episode numbers', () => {
  /** Adds level 2 lesson order 1 whose dialogue has the given episode. */
  function withLevel2Episode(set: ContentSet, episode: number): void {
    const lesson = structuredClone(level1(set).lessons.data[0]);
    lesson.id = 'h2-l01';
    lesson.level = 2;
    lesson.order = 1;
    lesson.dialogueId = 'h2-d01';
    const dialogue = structuredClone(level1(set).dialogues.data[0]);
    dialogue.id = 'h2-d01';
    dialogue.episode = episode;
    set.byLevel[2] = {
      ...set.byLevel[2],
      lessons: { file: CONTENT_FILES.lessons(2), data: [lesson] },
      dialogues: { file: CONTENT_FILES.dialogues(2), data: [dialogue] },
    };
  }

  it('passes episodes that follow the outline lessons of the lower levels', () => {
    const set = makeContent();
    withLevel2Episode(set, 6);
    expect(checkEpisodeNumbers(set)).toEqual([]);
  });

  it('reports a wrong episode number with the expected one', () => {
    const set = makeContent();
    withLevel2Episode(set, 1);
    const errors = errorsOf(validateContent(set));
    expect(mentions(errors, 'h2-d01', 'episode 1 should be 6')).toBe(true);

    level1(set).dialogues.data[2].episode = 9;
    expect(
      mentions(
        errorsOf(validateContent(set)),
        dialogueId(3),
        'episode 9 should be 3',
      ),
    ).toBe(true);
  });

  it('accepts HSK 1 episodes 1 to 25 in the real content', () => {
    const { content, issues } = loadContent(resolve(process.cwd(), 'content'));
    expect(errorsOf(issues)).toEqual([]);
    const episodes = content.byLevel[1]?.dialogues?.data.map((d) => d.episode);
    expect(episodes).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    expect(checkEpisodeNumbers(content)).toEqual([]);
  });
});

describe('pinyin-pro cross-check', () => {
  it('warns, never errors, when pinyin-pro disagrees', () => {
    const set = makeContent();
    level1(set).words.data[0].example.pinyin = 'Nǐ shì lǎo shǐ.';
    const issues = validateContent(set);
    expect(errorsOf(issues)).toEqual([]);
    expect(mentions(warningsOf(issues), wordId(1), 'pinyin-pro')).toBe(true);
  });

  it('uses the injected reader', () => {
    const issues = validateContent(makeContent(), { readPinyin: () => 'x' });
    expect(errorsOf(issues)).toEqual([]);
    expect(warningsOf(issues).length).toBeGreaterThan(0);
  });
});

describe('loadContent', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('skips missing files and reports malformed ones with their path', () => {
    dir = mkdtempSync(join(tmpdir(), 'content-'));
    mkdirSync(join(dir, 'hsk1'));
    writeFileSync(join(dir, 'hsk1', 'words.json'), '{not json');
    writeFileSync(join(dir, 'characters.json'), JSON.stringify([{ id: 'x' }]));
    const { content, issues } = loadContent(dir);
    expect(content.byLevel[1]?.words).toBeUndefined();
    expect(content.byLevel[2]?.words).toBeUndefined();
    expect(
      mentions(issues, 'content/hsk1/words.json', 'cannot parse JSON'),
    ).toBe(true);
    expect(mentions(issues, 'content/characters.json', '0.hanzi')).toBe(true);
  });

  it('loads a valid file', () => {
    dir = mkdtempSync(join(tmpdir(), 'content-'));
    writeFileSync(
      join(dir, 'levels.json'),
      JSON.stringify([{ level: 1, status: 'complete' }]),
    );
    const { content, issues } = loadContent(dir);
    expect(issues).toEqual([]);
    expect(content.levels?.data).toEqual([{ level: 1, status: 'complete' }]);
  });
});
