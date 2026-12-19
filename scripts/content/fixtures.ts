import type {
  Dialogue,
  Lesson,
  LessonOutline,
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
