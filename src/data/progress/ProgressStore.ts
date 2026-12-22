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

export interface SettingRecord extends Timestamped {
  key: string;
  value: string | number | boolean;
}

/** A row waiting to be pushed to Supabase. Device-only, not synced itself. */
export interface OutboxEntry {
  /** Auto-increment key. */
  id: number;
  table: SyncedTable;
  /** Primary key of the written row. */
  key: string;
}

/** Device-only key/value: `schemaVersion`, `deviceId`, later `lastPulledAt` and `userId`. */
export interface MetaRecord {
  key: string;
  value: string | number;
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
  getDeviceId(): Promise<string>;
  /** Read-only view of rows waiting to be pushed, oldest first. */
  getOutbox(): Promise<OutboxEntry[]>;
}
