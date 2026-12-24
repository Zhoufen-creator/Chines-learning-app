import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { format, resolveConfig } from 'prettier';
import type {
  Character,
  Dialogue,
  Lesson,
  LessonOutline,
  LessonPart,
  Level,
  LevelOutline,
  LevelsManifest,
  OutlineGroup,
  SourceWord,
  Word,
} from '../../src/data/schema';
import { CONTENT_FILES, type ContentSet } from './rules';

/**
 * In-memory content tree used by the rule tests. HSK 1 is complete and valid:
 * ten words in five lessons, five dialogues, two outline groups.
 * HSK 2 only has a source list with one word (医院) that HSK 1 text must not use.
 */

interface WordSpec {
  hanzi: string;
  pinyin: string;
  tones: number[];
  exampleZh: string;
  examplePinyin: string;
}

const WORD_SPECS: readonly WordSpec[] = [
  {
    hanzi: '你',
    pinyin: 'nǐ',
    tones: [3],
    exampleZh: '你是老师。',
    examplePinyin: 'Nǐ shì lǎoshī.',
  },
  {
    hanzi: '好',
    pinyin: 'hǎo',
    tones: [3],
    exampleZh: '你好，我是你。',
    examplePinyin: 'Nǐ hǎo, wǒ shì nǐ.',
  },
  {
    hanzi: '我',
    pinyin: 'wǒ',
    tones: [3],
    exampleZh: '我是学生。',
    examplePinyin: 'Wǒ shì xuéshēng.',
  },
  {
    hanzi: '是',
    pinyin: 'shì',
    tones: [4],
    exampleZh: '我是老师。',
    examplePinyin: 'Wǒ shì lǎoshī.',
  },
  {
    hanzi: '学生',
    pinyin: 'xué shēng',
    tones: [2, 1],
    exampleZh: '你是学生。',
    examplePinyin: 'Nǐ shì xuéshēng.',
  },
  {
    hanzi: '老师',
    pinyin: 'lǎo shī',
    tones: [3, 1],
    exampleZh: '你好，老师。',
    examplePinyin: 'Nǐ hǎo, lǎoshī.',
  },
  {
    hanzi: '去',
    pinyin: 'qù',
    tones: [4],
    exampleZh: '你去学校。',
    examplePinyin: 'Nǐ qù xuéxiào.',
  },
  {
    hanzi: '学校',
    pinyin: 'xué xiào',
    tones: [2, 4],
    exampleZh: '我去学校。',
    examplePinyin: 'Wǒ qù xuéxiào.',
  },
  {
    hanzi: '吃',
    pinyin: 'chī',
    tones: [1],
    exampleZh: '你吃一点儿。',
    examplePinyin: 'Nǐ chī yìdiǎnr.',
  },
  {
    hanzi: '一点儿',
    pinyin: 'yì diǎnr',
    tones: [4, 3],
    exampleZh: '我吃一点儿。',
    examplePinyin: 'Wǒ chī yìdiǎnr.',
  },
];

/** Word ids of each lesson, as indexes into WORD_SPECS (ids are h1-0001 ...). */
const LESSON_WORDS: readonly (readonly number[])[] = [
  [1, 2],
  [3, 4],
  [5, 6],
  [7, 8, 9],
  [10],
];

const DIALOGUE_LINES: readonly (readonly {
  speaker: string;
  zh: string;
  pinyin: string;
}[])[] = [
  [
    { speaker: 'minh', zh: '你好！', pinyin: 'Nǐ hǎo!' },
    { speaker: 'lan', zh: '你好！', pinyin: 'Nǐ hǎo!' },
  ],
  [{ speaker: 'minh', zh: '你好，我是你。', pinyin: 'Nǐ hǎo, wǒ shì nǐ.' }],
  [
    {
      speaker: 'minh',
      zh: '我是学生，你是老师。',
      pinyin: 'Wǒ shì xuéshēng, nǐ shì lǎoshī.',
    },
  ],
  [{ speaker: 'minh', zh: '我去学校。', pinyin: 'Wǒ qù xuéxiào.' }],
  [
    {
      speaker: 'lan',
      zh: '你去学校，我吃一点儿。',
      pinyin: 'Nǐ qù xuéxiào, wǒ chī yìdiǎnr.',
    },
  ],
];

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

export const wordId = (n: number): string => `h1-${pad(n, 4)}`;
export const lessonId = (n: number): string => `h1-l${pad(n)}`;
export const dialogueId = (n: number): string => `h1-d${pad(n)}`;

/** Builds a fresh, valid content tree; tests mutate the copy they get. */
export function makeContent(): ContentSet {
  const source: SourceWord[] = WORD_SPECS.map((w, i) => ({
    id: wordId(i + 1),
    hanzi: w.hanzi,
    pinyin: w.pinyin,
    level: 1,
  }));

  const words: Word[] = WORD_SPECS.map((w, i) => ({
    id: wordId(i + 1),
    hanzi: w.hanzi,
    pinyin: w.pinyin,
    tones: [...w.tones],
    hanViet: '',
    meaningVi: ['nghĩa'],
    pos: 'x',
    level: 1,
    example: { zh: w.exampleZh, pinyin: w.examplePinyin, vi: 'ví dụ' },
    reviewed: false,
  }));

  const lessons: Lesson[] = LESSON_WORDS.map((ids, i) => ({
    id: lessonId(i + 1),
    level: 1,
    order: i + 1,
    title: `Bài ${i + 1}`,
    topic: 'chủ đề',
    mapStop: `Trạm ${i + 1}`,
    wordIds: ids.map(wordId),
    dialogueId: dialogueId(i + 1),
    grammarNotes: [],
  }));

  const outlineLessons: LessonOutline[] = lessons.map((l) => ({
    id: l.id,
    order: l.order,
    title: l.title,
    topic: l.topic,
    mapStop: l.mapStop,
    wordIds: [...l.wordIds],
    synopsis: 'Tóm tắt.',
  }));

  const groups: OutlineGroup[] = [
    {
      id: 'h1-g1',
      order: 1,
      title: 'Nhóm 1',
      theme: 'Chủ đề.',
      lessonIds: [lessonId(1), lessonId(2), lessonId(3)],
    },
    {
      id: 'h1-g2',
      order: 2,
      title: 'Nhóm 2',
      theme: 'Chủ đề.',
      lessonIds: [lessonId(4), lessonId(5)],
    },
  ];

  const dialogues: Dialogue[] = DIALOGUE_LINES.map((lines, i) => ({
    id: dialogueId(i + 1),
    episode: i + 1,
    title: `Tập ${i + 1}`,
    characters: ['minh', 'lan'],
    lines: lines.map((l) => ({ ...l, vi: 'dịch' })),
    properNouns: [],
  }));

  return {
    levels: {
      file: CONTENT_FILES.levels,
      data: [
        { level: 1, status: 'complete' },
        { level: 2, status: 'in-progress' },
      ],
    },
    characters: {
      file: CONTENT_FILES.characters,
      data: [
        {
          id: 'minh',
          hanzi: '明',
          pinyin: 'Míng',
          nameVi: 'Minh',
          roleVi: 'nhân vật chính',
        },
        { id: 'lan', hanzi: '兰', pinyin: 'Lán', nameVi: 'Lan', roleVi: 'bạn' },
      ],
    },
    byLevel: {
      1: {
        source: { file: CONTENT_FILES.source(1), data: source },
        outline: {
          file: CONTENT_FILES.outline(1),
          data: { level: 1, groups, lessons: outlineLessons },
        },
        words: { file: CONTENT_FILES.words(1), data: words },
        lessons: { file: CONTENT_FILES.lessons(1), data: lessons },
        dialogues: { file: CONTENT_FILES.dialogues(1), data: dialogues },
      },
      2: {
        source: {
          file: CONTENT_FILES.source(2),
          data: [{ id: 'h2-0001', hanzi: '医院', pinyin: 'yī yuàn', level: 2 }],
        },
      },
    },
  };
}

/* ------------------------------------------------------------------ */
/* A level in progress that keeps one part file per lesson             */
/* ------------------------------------------------------------------ */

/** One-character words with their pinyin and tone; ten per lesson. */
const PART_WORDS: readonly (readonly [string, string, number])[] = [
  ['一', 'yī', 1],
  ['二', 'èr', 4],
  ['三', 'sān', 1],
  ['四', 'sì', 4],
  ['五', 'wǔ', 3],
  ['六', 'liù', 4],
  ['七', 'qī', 1],
  ['八', 'bā', 1],
  ['九', 'jiǔ', 3],
  ['十', 'shí', 2],
  ['人', 'rén', 2],
  ['大', 'dà', 4],
  ['小', 'xiǎo', 3],
  ['中', 'zhōng', 1],
  ['上', 'shàng', 4],
  ['下', 'xià', 4],
  ['口', 'kǒu', 3],
  ['日', 'rì', 4],
  ['月', 'yuè', 4],
  ['山', 'shān', 1],
];

export const PART_LEVEL: Level = 2;
export const PART_LESSON_COUNT = 2;
export const PART_WORDS_PER_LESSON = 10;

const partWordId = (n: number): string => `h2-${pad(n, 4)}`;
export const partLessonId = (n: number): string => `h2-l${pad(n)}`;
export const partDialogueId = (n: number): string => `h2-d${pad(n)}`;

/** A level 2 tree of an outline, a source list and one part per lesson. */
export interface PartsTree {
  levels: LevelsManifest;
  characters: Character[];
  source: SourceWord[];
  outline: LevelOutline;
  /** In lesson order; part n belongs in content/hsk2/parts/l<nn>.json. */
  parts: LessonPart[];
}

function makePart(n: number): LessonPart {
  const first = (n - 1) * PART_WORDS_PER_LESSON;
  const specs = PART_WORDS.slice(first, first + PART_WORDS_PER_LESSON);
  const words: Word[] = specs.map(([hanzi, pinyin, tone], i) => ({
    id: partWordId(first + i + 1),
    hanzi,
    pinyin,
    tones: [tone],
    hanViet: 'hán việt',
    meaningVi: ['nghĩa'],
    pos: 'Num',
    level: 2,
    example: { zh: `${hanzi}。`, pinyin: `${pinyin}.`, vi: 'ví dụ' },
    reviewed: false,
  }));
  const lines = Array.from({ length: 10 }, (_, k) => {
    const trio = [0, 1, 2].map((d) => specs[(k + d) % specs.length]);
    return {
      speaker: k % 2 === 0 ? 'minh' : 'lan',
      zh: `${trio.map((s) => s[0]).join('')}。`,
      pinyin: `${trio.map((s) => s[1]).join(' ')}.`,
      vi: 'dịch',
    };
  });
  return {
    lesson: {
      id: partLessonId(n),
      level: 2,
      order: n,
      title: `Bài ${n}`,
      topic: 'chủ đề',
      mapStop: `Trạm ${n}`,
      wordIds: words.map((w) => w.id),
      dialogueId: partDialogueId(n),
      grammarNotes: ['Ghi chú một.', 'Ghi chú hai.'],
    },
    words,
    dialogue: {
      id: partDialogueId(n),
      episode: n,
      title: `Tập ${n}`,
      characters: ['minh', 'lan'],
      lines,
      properNouns: [],
    },
  };
}

export function makePartsTree(): PartsTree {
  const parts = Array.from({ length: PART_LESSON_COUNT }, (_, i) =>
    makePart(i + 1),
  );
  return {
    levels: [{ level: 2, status: 'in-progress' }],
    characters: makeContent().characters?.data ?? [],
    source: parts.flatMap((p) =>
      p.words.map((w) => ({
        id: w.id,
        hanzi: w.hanzi,
        pinyin: w.pinyin,
        level: 2 as const,
        pos: 'Num',
      })),
    ),
    outline: {
      level: 2,
      groups: [
        {
          id: 'h2-g1',
          order: 1,
          title: 'Nhóm 1',
          theme: 'Chủ đề.',
          lessonIds: parts.map((p) => p.lesson.id),
        },
      ],
      lessons: parts.map((p) => ({
        id: p.lesson.id,
        order: p.lesson.order,
        title: p.lesson.title,
        topic: p.lesson.topic,
        mapStop: p.lesson.mapStop,
        wordIds: [...p.lesson.wordIds],
        synopsis: 'Tóm tắt.',
      })),
    },
    parts,
  };
}

/** Formats `data` the way `prettier --write` does for the file at `path`. */
export async function formatJson(path: string, data: unknown): Promise<string> {
  const config = await resolveConfig(path);
  return format(JSON.stringify(data), { ...config, filepath: path });
}

/** Writes `data` as Prettier-formatted JSON to `<dir>/<relative>`. */
export async function writeJson(
  dir: string,
  relative: string,
  data: unknown,
): Promise<void> {
  const path = join(dir, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, await formatJson(path, data));
}

/** Writes the whole tree under `dir` (the stand-in for content/). */
export async function writePartsTree(
  dir: string,
  tree: PartsTree,
): Promise<void> {
  await writeJson(dir, 'levels.json', tree.levels);
  await writeJson(dir, 'characters.json', tree.characters);
  await writeJson(dir, 'source/hsk2.json', tree.source);
  await writeJson(dir, 'hsk2/outline.json', tree.outline);
  for (const part of tree.parts) {
    await writeJson(dir, `hsk2/parts/l${part.lesson.id.slice(-2)}.json`, part);
  }
}
