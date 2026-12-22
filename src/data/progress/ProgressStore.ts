import type { ProgressDataSet } from '../../lib/merge';
import type { SrsCard, SrsRating } from '../../lib/srs';

/** Tables that are synced to Supabase (everything except `outbox` and `meta`). */
export type SyncedTable =
  | 'cards'
  | 'reviewLogs'
  | 'lessonProgress'
  | 'achievements'
  | 'records'
  | 'wordReports'
  | 'settings';

/** Every progress record carries `updatedAt`: ISO string from the device clock. */
export interface Timestamped {
  updatedAt: string;
}

/** FSRS card state, keyed by `wordId`. */
export interface CardRecord extends SrsCard, Timestamped {}

/** Append-only log of one answer; `id` is a UUID made on the device. */
export interface ReviewLogRecord extends Timestamped {
  id: string;
  wordId: string;
  game: string;
  correct: boolean;
  rating: SrsRating;
  xp: number;
  /** ISO time of the answer. */
  at: string;
  deviceId: string;
}

export interface LessonProgressRecord extends Timestamped {
  lessonId: string;
  completedParts: string[];
  bestQuizScore: number | null;
  completedAt: string | null;
}

export interface AchievementRecord extends Timestamped {
  id: string;
  unlockedAt: string;
}

/** Personal record such as `speed60`. */
export interface PersonalRecord extends Timestamped {
  key: string;
  value: number;
}

export interface WordReportRecord extends Timestamped {
  id: string;
  wordId: string;
  note: string;
  at: string;
  resolved: boolean;
}

/** JSON-safe value of one setting; matches the backup schema. */
export type SettingValue = string | number | boolean;

export interface SettingRecord extends Timestamped {
  key: string;
  value: SettingValue;
}

/** Prefix of device-only settings in `meta`, so they never collide with `deviceId` and friends. */
export const LOCAL_SETTING_PREFIX = 'local:';

/** A row waiting to be pushed to Supabase. Device-only, not synced itself. */
export interface OutboxEntry {
  /** Auto-increment key. */
  id: number;
  table: SyncedTable;
  /** Primary key of the written row. */
  key: string;
}

/**
 * Device-only key/value: `schemaVersion`, `deviceId`, later `lastPulledAt` and
 * `userId`, plus device-only settings under the `local:` key prefix.
 */
export interface MetaRecord {
  key: string;
  value: SettingValue;
}

/** What the player did on one question; the store adds id, deviceId, at and updatedAt. */
export interface ReviewAnswer {
  game: string;
  correct: boolean;
  rating: SrsRating;
  xp: number;
}

export interface LessonProgressInput {
  lessonId: string;
  completedParts: string[];
  bestQuizScore: number | null;
  completedAt: string | null;
}

export interface ProgressStore {
  getCard(wordId: string): Promise<CardRecord | undefined>;
  /** Cards that exist for the given ids (missing ids are skipped), in input order. */
  getCards(wordIds: readonly string[]): Promise<CardRecord[]>;
  /** Cards with `due` at or before `now`, earliest due first. */
  getDueCards(now: Date): Promise<CardRecord[]>;
  /** Writes the card and a new review log in one transaction, with one outbox entry each. */
  saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }>;
  /** Every card, in no particular order. */
  getAllCards(): Promise<CardRecord[]>;
  /** Every review log, oldest `at` first. */
  getReviewLogs(): Promise<ReviewLogRecord[]>;
  /** Review logs with `at` at or after the given ISO time, oldest first. */
  getReviewLogsSince(since: string): Promise<ReviewLogRecord[]>;
  /**
   * Adds a review log and one outbox entry without touching any card
   * (used by speed items, which do not feed the SRS).
   */
  logAnswer(wordId: string, answer: ReviewAnswer): Promise<ReviewLogRecord>;
  getAchievements(): Promise<AchievementRecord[]>;
  /**
   * Unlocks the achievement. When it already exists the earlier `unlockedAt`
   * is kept, nothing is written and no outbox entry is added.
   */
  unlockAchievement(id: string): Promise<AchievementRecord>;
  getRecord(key: string): Promise<PersonalRecord | undefined>;
  /**
   * Stores the value only when it is higher than the saved one (or none is
   * saved); otherwise nothing is written. Returns the record now stored.
   */
  putRecordIfBetter(key: string, value: number): Promise<PersonalRecord>;
  getLessonProgress(
    lessonId: string,
  ): Promise<LessonProgressRecord | undefined>;
  getAllLessonProgress(): Promise<LessonProgressRecord[]>;
  putLessonProgress(input: LessonProgressInput): Promise<LessonProgressRecord>;
  /** Every synced setting, in no particular order. */
  getSettings(): Promise<SettingRecord[]>;
  /** Writes (or replaces) a synced setting with a new `updatedAt` and one outbox entry. */
  putSetting(key: string, value: SettingValue): Promise<SettingRecord>;
  /** Device-only setting (such as speech rate) from `meta`; never synced or exported. */
  getLocalSetting(key: string): Promise<SettingValue | undefined>;
  /** Stores a device-only setting in `meta` under `local:<key>`; adds no outbox entry. */
  putLocalSetting(key: string, value: SettingValue): Promise<void>;
  /** Creates an unresolved report (UUID id, `at` = now) with one outbox entry. */
  addWordReport(wordId: string, note: string): Promise<WordReportRecord>;
  /** Every report, newest `at` first. */
  getWordReports(): Promise<WordReportRecord[]>;
  /**
   * Marks the report resolved with a new `updatedAt` and one outbox entry.
   * An unknown id, or a report that is already resolved, changes nothing
   * (no outbox entry) and resolves to the stored report, or `undefined`.
   */
  resolveWordReport(id: string): Promise<WordReportRecord | undefined>;
  getDeviceId(): Promise<string>;
  /** Read-only view of rows waiting to be pushed, oldest first. */
  getOutbox(): Promise<OutboxEntry[]>;
  /** Every synced table as it is stored; no outbox and no meta. Row order is not defined. */
  exportAll(): Promise<ProgressDataSet>;
  /**
   * Merges the incoming rows into the stored ones with `mergeAll`, in one
   * transaction over all tables. Writes only rows that changed (each with one
   * outbox entry, `updatedAt` untouched) and returns how many rows were written
   * per table. When anything fails nothing is changed.
   */
  importMerge(incoming: ProgressDataSet): Promise<ImportCounts>;
}

/** Rows written per synced table by `importMerge`. */
export type ImportCounts = Record<SyncedTable, number>;

/** Outbox keys (table and primary key) of every row in the data set, table by table. */
export function outboxKeysOf(
  rows: ProgressDataSet,
): { table: SyncedTable; key: string }[] {
  return [
    ...rows.cards.map((r) => ({ table: 'cards' as const, key: r.wordId })),
    ...rows.reviewLogs.map((r) => ({
      table: 'reviewLogs' as const,
      key: r.id,
    })),
    ...rows.lessonProgress.map((r) => ({
      table: 'lessonProgress' as const,
      key: r.lessonId,
    })),
    ...rows.achievements.map((r) => ({
      table: 'achievements' as const,
      key: r.id,
    })),
    ...rows.records.map((r) => ({ table: 'records' as const, key: r.key })),
    ...rows.wordReports.map((r) => ({
      table: 'wordReports' as const,
      key: r.id,
    })),
    ...rows.settings.map((r) => ({ table: 'settings' as const, key: r.key })),
  ];
}

/** Number of rows per table. */
export function countRows(rows: ProgressDataSet): ImportCounts {
  return {
    cards: rows.cards.length,
    reviewLogs: rows.reviewLogs.length,
    lessonProgress: rows.lessonProgress.length,
    achievements: rows.achievements.length,
    records: rows.records.length,
    wordReports: rows.wordReports.length,
    settings: rows.settings.length,
  };
}
