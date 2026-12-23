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

/** Every synced table. */
export const SYNCED_TABLES: readonly SyncedTable[] = [
  'cards',
  'reviewLogs',
  'lessonProgress',
  'achievements',
  'records',
  'wordReports',
  'settings',
];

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
 * Device-only key/value: `schemaVersion`, `deviceId`, the sync meta (`userId` and
 * one `lastPulledAt:<table>` cursor per table, as JSON text), plus device-only
 * settings under the `local:` key prefix.
 */
export interface MetaRecord {
  key: string;
  value: SettingValue;
}

/** Position of the last pulled row of one table: server time, then row key as tie-break. */
export interface SyncCursor {
  serverUpdatedAt: string;
  key: string;
}

/** Device-only sync state; never exported or backed up. */
export interface SyncMeta {
  /** Account this device last synced with, or null. */
  userId: string | null;
  /** A table without a cursor has never been pulled. */
  cursors: Partial<Record<SyncedTable, SyncCursor>>;
}

/** Fields and tables that are left out keep their stored value; null removes it. */
export interface SyncMetaPatch {
  userId?: string | null;
  cursors?: Partial<Record<SyncedTable, SyncCursor | null>>;
}

export interface ApplyRemoteOptions {
  /** Also queue every local row that is missing from the incoming set (first sign-in). */
  pushLocalOnly: boolean;
}

export interface OutboxBatch {
  /** Outbox entries covered by this batch, oldest first; pass them to `ackOutbox`. */
  ids: number[];
  /** Current rows of the distinct keys; a key whose row no longer exists is left out. */
  rows: ProgressDataSet;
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
  /**
   * Merges rows pulled from the server into the stored ones, in one transaction.
   * Writes only rows that changed (`updatedAt` untouched) and returns how many per
   * table. Adds an outbox entry only for a row the server needs: its merged form
   * differs from the incoming copy or, with `pushLocalOnly`, it is missing from
   * incoming. When anything fails nothing is changed.
   */
  applyRemote(
    incoming: ProgressDataSet,
    options: ApplyRemoteOptions,
  ): Promise<ImportCounts>;
  /** The oldest `limit` outbox entries and the rows to push for them. */
  getOutboxBatch(limit: number): Promise<OutboxBatch>;
  /** Deletes exactly these outbox entries; ids that do not exist are ignored. */
  ackOutbox(ids: readonly number[]): Promise<void>;
  getSyncMeta(): Promise<SyncMeta>;
  putSyncMeta(patch: SyncMetaPatch): Promise<void>;
  /**
   * Empties every synced table, the outbox and the sync meta. The device id, the
   * schema version and the device-only settings stay.
   */
  clearLocalData(): Promise<void>;
  /**
   * Calls the listener after each committed write that added outbox entries (made
   * through this store). Returns the unsubscribe function.
   */
  subscribeWrites(listener: () => void): () => void;
}

/** Listeners of `subscribeWrites`, shared by the store implementations. */
export class WriteListeners {
  private readonly entries = new Set<{ listener: () => void }>();

  add(listener: () => void): () => void {
    // Wrapped, so subscribing the same function twice gives two subscriptions.
    const entry = { listener };
    this.entries.add(entry);
    return () => {
      this.entries.delete(entry);
    };
  }

  /** The write is already committed, so a failing listener must not reject it. */
  notify(): void {
    for (const { listener } of [...this.entries]) {
      try {
        listener();
      } catch (error) {
        console.error('Progress write listener failed', error);
      }
    }
  }
}

/** Rows written per synced table by `importMerge` and `applyRemote`. */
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

/** Distinct keys per table, in first-seen order. */
export function keysByTable(
  entries: readonly { table: SyncedTable; key: string }[],
): Record<SyncedTable, string[]> {
  const keysOf = (table: SyncedTable): string[] => [
    ...new Set(entries.filter((e) => e.table === table).map((e) => e.key)),
  ];
  return {
    cards: keysOf('cards'),
    reviewLogs: keysOf('reviewLogs'),
    lessonProgress: keysOf('lessonProgress'),
    achievements: keysOf('achievements'),
    records: keysOf('records'),
    wordReports: keysOf('wordReports'),
    settings: keysOf('settings'),
  };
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
