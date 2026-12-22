import { z } from 'zod';
import type {
  AchievementRecord,
  CardRecord,
  LessonProgressRecord,
  PersonalRecord,
  ReviewLogRecord,
  SettingRecord,
  SyncedTable,
  WordReportRecord,
} from '../progress/ProgressStore';

/** Backup file format of DATABASE section 5. */

export const BACKUP_APP = 'hoc-tieng-trung';

/** Current backup `schemaVersion`. Raising it needs an upgrade function (NFR-5). */
export const BACKUP_SCHEMA_VERSION = 1;

const id = z.string().min(1);
/** ISO-8601 time as written by the device clock. */
const isoTime = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Expected an ISO-8601 time');

const ratingSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
const stateSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

export const CardRowSchema = z.object({
  wordId: id,
  due: isoTime,
  stability: z.number(),
  difficulty: z.number(),
  scheduledDays: z.number(),
  learningSteps: z.number(),
  reps: z.number(),
  lapses: z.number(),
  state: stateSchema,
  lastReview: isoTime.nullable(),
  updatedAt: isoTime,
});

export const ReviewLogRowSchema = z.object({
  id,
  wordId: id,
  game: z.string(),
  correct: z.boolean(),
  rating: ratingSchema,
  xp: z.number(),
  at: isoTime,
  deviceId: id,
  updatedAt: isoTime,
});

export const LessonProgressRowSchema = z.object({
  lessonId: id,
  completedParts: z.array(z.string()),
  bestQuizScore: z.number().nullable(),
  completedAt: isoTime.nullable(),
  updatedAt: isoTime,
});

export const AchievementRowSchema = z.object({
  id,
  unlockedAt: isoTime,
  updatedAt: isoTime,
});

export const RecordRowSchema = z.object({
  key: id,
  value: z.number(),
  updatedAt: isoTime,
});

export const WordReportRowSchema = z.object({
  id,
  wordId: id,
  note: z.string(),
  at: isoTime,
  resolved: z.boolean(),
  updatedAt: isoTime,
});

export const SettingRowSchema = z.object({
  key: id,
  value: z.union([z.string(), z.number(), z.boolean()]),
  updatedAt: isoTime,
});

/** Row schema of every backed-up table (all synced tables; not `outbox` or `meta`). */
export const BACKUP_TABLE_SCHEMAS = {
  cards: CardRowSchema,
  reviewLogs: ReviewLogRowSchema,
  lessonProgress: LessonProgressRowSchema,
  achievements: AchievementRowSchema,
  records: RecordRowSchema,
  wordReports: WordReportRowSchema,
  settings: SettingRowSchema,
} as const satisfies Record<SyncedTable, z.ZodType>;

/** Table names in the order they are validated and reported. */
export const BACKUP_TABLES = Object.keys(BACKUP_TABLE_SCHEMAS) as SyncedTable[];

export const BackupDataSchema = z.object({
  cards: z.array(CardRowSchema),
  reviewLogs: z.array(ReviewLogRowSchema),
  lessonProgress: z.array(LessonProgressRowSchema),
  achievements: z.array(AchievementRowSchema),
  records: z.array(RecordRowSchema),
  wordReports: z.array(WordReportRowSchema),
  settings: z.array(SettingRowSchema),
});

export const BackupFileSchema = z.object({
  app: z.literal(BACKUP_APP),
  schemaVersion: z.number().int().positive(),
  exportedAt: isoTime,
  data: BackupDataSchema,
});

export type BackupData = z.infer<typeof BackupDataSchema>;
export type BackupFile = z.infer<typeof BackupFileSchema>;

/**
 * Compile-time guard: each row schema must describe exactly the matching
 * ProgressStore row type (assignable both ways), so the two cannot drift.
 */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type BackupRowTypeChecks = [
  Assert<Same<z.infer<typeof CardRowSchema>, CardRecord>>,
  Assert<Same<z.infer<typeof ReviewLogRowSchema>, ReviewLogRecord>>,
  Assert<Same<z.infer<typeof LessonProgressRowSchema>, LessonProgressRecord>>,
  Assert<Same<z.infer<typeof AchievementRowSchema>, AchievementRecord>>,
  Assert<Same<z.infer<typeof RecordRowSchema>, PersonalRecord>>,
  Assert<Same<z.infer<typeof WordReportRowSchema>, WordReportRecord>>,
  Assert<Same<z.infer<typeof SettingRowSchema>, SettingRecord>>,
];
