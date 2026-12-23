import type { ZodType } from 'zod';
import { BACKUP_TABLE_SCHEMAS } from '../data/schema/backup';
import type { SyncedTable } from '../data/progress/ProgressStore';
import type { RecordOf } from './remote';

/** A row as PostgREST sends and receives it. */
export type RemoteRow = Record<string, unknown>;

interface TableSpec {
  /** Table name in Supabase (snake_case). */
  name: string;
  /** Remote column of the record key; the primary key is `(user_id, keyColumn)`. */
  keyColumn: string;
  /** Pairs of device field and remote column. */
  fields: readonly (readonly [field: string, column: string])[];
  schema: ZodType;
}

const SPECS: Record<SyncedTable, TableSpec> = {
  cards: {
    name: 'cards',
    keyColumn: 'word_id',
    fields: [
      ['wordId', 'word_id'],
      ['due', 'due'],
      ['stability', 'stability'],
      ['difficulty', 'difficulty'],
      ['scheduledDays', 'scheduled_days'],
      ['learningSteps', 'learning_steps'],
      ['reps', 'reps'],
      ['lapses', 'lapses'],
      ['state', 'state'],
      ['lastReview', 'last_review'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.cards,
  },
  reviewLogs: {
    name: 'review_logs',
    keyColumn: 'id',
    fields: [
      ['id', 'id'],
      ['wordId', 'word_id'],
      ['game', 'game'],
      ['correct', 'correct'],
      ['rating', 'rating'],
      ['xp', 'xp'],
      ['at', 'at'],
      ['deviceId', 'device_id'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.reviewLogs,
  },
  lessonProgress: {
    name: 'lesson_progress',
    keyColumn: 'lesson_id',
    fields: [
      ['lessonId', 'lesson_id'],
      ['completedParts', 'completed_parts'],
      ['bestQuizScore', 'best_quiz_score'],
      ['completedAt', 'completed_at'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.lessonProgress,
  },
  achievements: {
    name: 'achievements',
    keyColumn: 'id',
    fields: [
      ['id', 'id'],
      ['unlockedAt', 'unlocked_at'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.achievements,
  },
  records: {
    name: 'records',
    keyColumn: 'key',
    fields: [
      ['key', 'key'],
      ['value', 'value'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.records,
  },
  wordReports: {
    name: 'word_reports',
    keyColumn: 'id',
    fields: [
      ['id', 'id'],
      ['wordId', 'word_id'],
      ['note', 'note'],
      ['at', 'at'],
      ['resolved', 'resolved'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.wordReports,
  },
  settings: {
    name: 'settings',
    keyColumn: 'key',
    fields: [
      ['key', 'key'],
      ['value', 'value'],
      ['updatedAt', 'updated_at'],
    ],
    schema: BACKUP_TABLE_SCHEMAS.settings,
  },
};

/** Remote table name of a synced table. */
export function remoteTableName(table: SyncedTable): string {
  return SPECS[table].name;
}

/** Remote column that holds the record key of a synced table. */
export function remoteKeyColumn(table: SyncedTable): string {
  return SPECS[table].keyColumn;
}

/** Column that stamps every write on the server; the pull cursor. */
export const SERVER_TIME_COLUMN = 'server_updated_at';

/** Device record to remote row, owned by `userId`. Never sends `server_updated_at`. */
export function toRemoteRow<T extends SyncedTable>(
  table: T,
  record: RecordOf<T>,
  userId: string,
): RemoteRow {
  const source = record as unknown as Record<string, unknown>;
  const row: RemoteRow = { user_id: userId };
  for (const [field, column] of SPECS[table].fields)
    row[column] = source[field];
  return row;
}

export type FromRemoteResult<T extends SyncedTable> =
  { ok: true; record: RecordOf<T> } | { ok: false };

/**
 * Remote row to device record. The row must pass the backup row schema of the table;
 * anything else (missing column, wrong type, bad time) is reported as `ok: false`,
 * never thrown. `user_id` and `server_updated_at` are not part of the record.
 */
export function fromRemoteRow<T extends SyncedTable>(
  table: T,
  row: unknown,
): FromRemoteResult<T> {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return { ok: false };
  }
  const source = row as RemoteRow;
  const candidate: Record<string, unknown> = {};
  for (const [field, column] of SPECS[table].fields) {
    candidate[field] = source[column];
  }
  const parsed = SPECS[table].schema.safeParse(candidate);
  if (!parsed.success) return { ok: false };
  return { ok: true, record: parsed.data as RecordOf<T> };
}
