import { describe, expect, it } from 'vitest';
import {
  CharacterSchema,
  DialogueSchema,
  LessonOutlineSchema,
  LessonPartSchema,
  LessonSchema,
  LevelOutlineSchema,
  LevelsManifestSchema,
  OutlineGroupSchema,
  SourceWordSchema,
  WordSchema,
} from './index';

const word = {
  id: 'h1-0001',
  hanzi: '学生',
  pinyin: 'xué shēng',
  tones: [2, 1],
  hanViet: 'học sinh',
  meaningVi: ['học sinh'],
  pos: 'n',
  level: 1,
  example: {
    zh: '他是学生。',
    pinyin: 'Tā shì xuéshēng.',
    vi: 'Cậu ấy là học sinh.',
  },
  reviewed: false,
};
const lessonOutline = {
  id: 'h1-l01',
  order: 1,
  title: 'Xin chào',
  topic: 'greetings',
  mapStop: 'Sân bay',
  wordIds: ['h1-0001'],
  synopsis: 'Minh đến Bắc Kinh.',
};
const group = {
  id: 'h1-g1',
  order: 1,
  title: 'Làm quen',
  theme: 'Chào hỏi.',
  lessonIds: ['h1-l01'],
};

describe('content schemas', () => {
  it('parses a valid sample of each schema', () => {
    expect(WordSchema.safeParse(word).success).toBe(true);
    expect(
      LessonSchema.safeParse({
        id: 'h1-l01',
        level: 1,
        order: 1,
        title: 'Xin chào',
        topic: 'greetings',
        mapStop: 'Sân bay',
        wordIds: ['h1-0001'],
        dialogueId: 'h1-d01',
        grammarNotes: ['Ghi chú'],
      }).success,
    ).toBe(true);
    expect(
      DialogueSchema.safeParse({
        id: 'h1-d01',
        episode: 1,
        title: 'Đến nơi',
        characters: ['minh'],
        lines: [
          { speaker: 'minh', zh: '你好', pinyin: 'Nǐ hǎo', vi: 'Xin chào' },
        ],
        properNouns: ['明'],
      }).success,
    ).toBe(true);
    expect(
      CharacterSchema.safeParse({
        id: 'minh',
        hanzi: '明',
        pinyin: 'Míng',
        nameVi: 'Minh',
        roleVi: 'Nhân vật chính',
      }).success,
    ).toBe(true);
    expect(
      SourceWordSchema.safeParse({
        id: 's1',
        hanzi: '爱',
        pinyin: 'ài',
        level: 1,
      }).success,
    ).toBe(true);
    expect(
      SourceWordSchema.safeParse({
        id: 's1',
        hanzi: '爱',
        pinyin: 'ài',
        level: 1,
        pos: 'v',
      }).success,
    ).toBe(true);
    expect(LessonOutlineSchema.safeParse(lessonOutline).success).toBe(true);
    expect(OutlineGroupSchema.safeParse(group).success).toBe(true);
    expect(
      LevelOutlineSchema.safeParse({
        level: 1,
        groups: [group],
        lessons: [lessonOutline],
      }).success,
    ).toBe(true);
    expect(
      LevelsManifestSchema.safeParse([
        { level: 1, status: 'complete' },
        { level: 2, status: 'in-progress' },
      ]).success,
    ).toBe(true);
  });

  it('rejects invalid tone, level and meaning counts', () => {
    expect(WordSchema.safeParse({ ...word, tones: [5, 1] }).success).toBe(
      false,
    );
    expect(WordSchema.safeParse({ ...word, level: 4 }).success).toBe(false);
    expect(WordSchema.safeParse({ ...word, meaningVi: [] }).success).toBe(
      false,
    );
    expect(
      WordSchema.safeParse({ ...word, meaningVi: ['a', 'b', 'c', 'd'] })
        .success,
    ).toBe(false);
    expect(WordSchema.safeParse({ ...word, meaningVi: [''] }).success).toBe(
      false,
    );
  });

  it('validates id formats', () => {
    expect(WordSchema.safeParse({ ...word, id: 'h1-1' }).success).toBe(false);
    expect(WordSchema.safeParse({ ...word, id: 'h1-0001' }).success).toBe(true);
    expect(
      LessonOutlineSchema.safeParse({ ...lessonOutline, id: 'h1-1' }).success,
    ).toBe(false);
    expect(
      LessonOutlineSchema.safeParse({ ...lessonOutline, id: 'h1-l01' }).success,
    ).toBe(true);
  });

  it('validates groups', () => {
    expect(
      OutlineGroupSchema.safeParse({ ...group, id: 'h1-g1' }).success,
    ).toBe(true);
    expect(
      OutlineGroupSchema.safeParse({ ...group, lessonIds: [] }).success,
    ).toBe(false);
  });

  it('treats emoji and mnemonic as optional but example as required', () => {
    expect(WordSchema.safeParse(word).success).toBe(true);
    expect(
      WordSchema.safeParse({ ...word, emoji: '🎓', mnemonic: 'mẹo' }).success,
    ).toBe(true);
    const withoutExample: Record<string, unknown> = { ...word };
    delete withoutExample.example;
    expect(WordSchema.safeParse(withoutExample).success).toBe(false);
  });

  it('allows an empty hanViet', () => {
    expect(WordSchema.safeParse({ ...word, hanViet: '' }).success).toBe(true);
  });
});

describe('LessonPartSchema', () => {
  const lesson = {
    id: 'h1-l01',
    level: 1,
    order: 1,
    title: 'Xin chào',
    topic: 'greetings',
    mapStop: 'Sân bay',
    wordIds: ['h1-0001'],
    dialogueId: 'h1-d01',
    grammarNotes: [],
  };
  const dialogue = {
    id: 'h1-d01',
    episode: 1,
    title: 'Tập 1',
    characters: ['minh'],
    lines: [{ speaker: 'minh', zh: '你好', pinyin: 'Nǐ hǎo', vi: 'Chào' }],
    properNouns: [],
  };

  it('accepts an object with lesson, words and dialogue', () => {
    expect(
      LessonPartSchema.safeParse({ lesson, words: [word], dialogue }).success,
    ).toBe(true);
  });

  it('rejects a part with a missing section or an invalid word', () => {
    expect(LessonPartSchema.safeParse({ lesson, words: [word] }).success).toBe(
      false,
    );
    expect(
      LessonPartSchema.safeParse({
        lesson,
        words: [{ ...word, id: 'x' }],
        dialogue,
      }).success,
    ).toBe(false);
  });
});
