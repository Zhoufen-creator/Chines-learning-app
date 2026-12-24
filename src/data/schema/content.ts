import { z } from 'zod';

/** HSK level supported by the app. */
export const LevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type Level = z.infer<typeof LevelSchema>;

const nonEmpty = z.string().min(1);

export const WordIdSchema = z
  .string()
  .regex(/^h[123]-\d{4}$/, 'Expected id like h1-0001');
export const LessonIdSchema = z
  .string()
  .regex(/^h[123]-l\d{2}$/, 'Expected id like h1-l01');
export const DialogueIdSchema = z
  .string()
  .regex(/^h[123]-d\d{2}$/, 'Expected id like h1-d01');
export const GroupIdSchema = z
  .string()
  .regex(/^h[123]-g\d$/, 'Expected id like h1-g1');

export const ToneSchema = z.number().int().min(0).max(4);

export const ExampleSchema = z.object({
  zh: nonEmpty,
  pinyin: nonEmpty,
  vi: nonEmpty,
});
export type Example = z.infer<typeof ExampleSchema>;

export const WordSchema = z.object({
  id: WordIdSchema,
  hanzi: nonEmpty,
  pinyin: nonEmpty,
  tones: z.array(ToneSchema),
  hanViet: z.string(),
  meaningVi: z.array(nonEmpty).min(1).max(3),
  pos: z.string(),
  level: LevelSchema,
  example: ExampleSchema,
  emoji: z.string().optional(),
  mnemonic: z.string().optional(),
  reviewed: z.boolean(),
});
export type Word = z.infer<typeof WordSchema>;

export const LessonSchema = z.object({
  id: LessonIdSchema,
  level: LevelSchema,
  order: z.number().int().positive(),
  title: nonEmpty,
  topic: nonEmpty,
  mapStop: nonEmpty,
  wordIds: z.array(WordIdSchema),
  dialogueId: DialogueIdSchema,
  grammarNotes: z.array(z.string()),
});
export type Lesson = z.infer<typeof LessonSchema>;

export const DialogueLineSchema = z.object({
  speaker: nonEmpty,
  zh: nonEmpty,
  pinyin: nonEmpty,
  vi: nonEmpty,
});
export type DialogueLine = z.infer<typeof DialogueLineSchema>;

export const DialogueSchema = z.object({
  id: DialogueIdSchema,
  episode: z.number().int().positive(),
  title: nonEmpty,
  characters: z.array(nonEmpty),
  lines: z.array(DialogueLineSchema),
  properNouns: z.array(z.string()),
});
export type Dialogue = z.infer<typeof DialogueSchema>;

/**
 * One file of a level in progress: content/hsk<level>/parts/l<nn>.json.
 * Holds a lesson with its words and its dialogue so writers can work in parallel.
 */
export const LessonPartSchema = z.object({
  lesson: LessonSchema,
  words: z.array(WordSchema),
  dialogue: DialogueSchema,
});
export type LessonPart = z.infer<typeof LessonPartSchema>;

export const CharacterSchema = z.object({
  id: nonEmpty,
  hanzi: nonEmpty,
  pinyin: nonEmpty,
  nameVi: nonEmpty,
  roleVi: nonEmpty,
});
export type Character = z.infer<typeof CharacterSchema>;

/** One normalized row of an imported HSK word list. */
export const SourceWordSchema = z.object({
  id: nonEmpty,
  hanzi: nonEmpty,
  pinyin: nonEmpty,
  level: LevelSchema,
  pos: z.string().optional(),
});
export type SourceWord = z.infer<typeof SourceWordSchema>;

export const LessonOutlineSchema = z.object({
  id: LessonIdSchema,
  order: z.number().int().positive(),
  title: nonEmpty,
  topic: nonEmpty,
  mapStop: nonEmpty,
  wordIds: z.array(WordIdSchema),
  /** One Vietnamese sentence describing the episode. */
  synopsis: nonEmpty,
});
export type LessonOutline = z.infer<typeof LessonOutlineSchema>;

/** A topic group of consecutive lessons. */
export const OutlineGroupSchema = z.object({
  id: GroupIdSchema,
  order: z.number().int().positive(),
  title: nonEmpty,
  /** One Vietnamese sentence describing the theme. */
  theme: nonEmpty,
  lessonIds: z.array(LessonIdSchema).min(1),
});
export type OutlineGroup = z.infer<typeof OutlineGroupSchema>;

/** The whole outline.json file of one level. */
export const LevelOutlineSchema = z.object({
  level: LevelSchema,
  groups: z.array(OutlineGroupSchema),
  lessons: z.array(LessonOutlineSchema),
});
export type LevelOutline = z.infer<typeof LevelOutlineSchema>;

export const LevelStatusSchema = z.enum(['in-progress', 'complete']);
export type LevelStatus = z.infer<typeof LevelStatusSchema>;

export const LevelsManifestEntrySchema = z.object({
  level: LevelSchema,
  status: LevelStatusSchema,
});
export type LevelsManifestEntry = z.infer<typeof LevelsManifestEntrySchema>;

export const LevelsManifestSchema = z.array(LevelsManifestEntrySchema);
export type LevelsManifest = z.infer<typeof LevelsManifestSchema>;
