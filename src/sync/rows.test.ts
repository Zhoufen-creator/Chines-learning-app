import { describe, expect, it } from 'vitest';
import type { ProgressDataSet } from '../lib/merge';
import {
  SYNCED_TABLES,
  type SyncedTable,
} from '../data/progress/ProgressStore';
import {
  fromRemoteRow,
  remoteKeyColumn,
  remoteTableName,
  toRemoteRow,
} from './rows';

const T = '2026-12-20T08:00:00.000Z';
const USER = '11111111-1111-4111-8111-111111111111';

const SAMPLES: { [K in SyncedTable]: ProgressDataSet[K][number] } = {
  cards: {
    wordId: 'hsk1-ni3',
    due: T,
    stability: 2.5,
    difficulty: 5.1,
    scheduledDays: 3,
    learningSteps: 0,
    reps: 4,
    lapses: 1,
    state: 2,
    lastReview: T,
    updatedAt: T,
  },
  reviewLogs: {
    id: 'log-1',
    wordId: 'hsk1-ni3',
    game: 'flashcard',
    correct: true,
    rating: 3,
    xp: 10,
    at: T,
    deviceId: 'device-1',
    updatedAt: T,
  },
  lessonProgress: {
    lessonId: 'l1-01',
    completedParts: ['a', 'b'],
    bestQuizScore: 0.8,
    completedAt: null,
    updatedAt: T,
  },
  achievements: { id: 'first-word', unlockedAt: T, updatedAt: T },
  records: { key: 'speed60', value: 42, updatedAt: T },
  wordReports: {
    id: 'rep-1',
    wordId: 'hsk1-ni3',
    note: 'sai pinyin',
    at: T,
    resolved: false,
    updatedAt: T,
  },
  settings: { key: 'theme', value: 'dark', updatedAt: T },
};

const COLUMNS: Record<SyncedTable, string[]> = {
  cards: [
    'user_id',
    'word_id',
    'due',
    'stability',
    'difficulty',
    'scheduled_days',
    'learning_steps',
    'reps',
    'lapses',
    'state',
    'last_review',
    'updated_at',
  ],
  reviewLogs: [
    'user_id',
    'id',
    'word_id',
    'game',
    'correct',
    'rating',
    'xp',
    'at',
    'device_id',
    'updated_at',
  ],
  lessonProgress: [
    'user_id',
    'lesson_id',
    'completed_parts',
    'best_quiz_score',
    'completed_at',
    'updated_at',
  ],
  achievements: ['user_id', 'id', 'unlocked_at', 'updated_at'],
  records: ['user_id', 'key', 'value', 'updated_at'],
  wordReports: [
    'user_id',
    'id',
    'word_id',
    'note',
    'at',
    'resolved',
    'updated_at',
  ],
  settings: ['user_id', 'key', 'value', 'updated_at'],
};

const NAMES: Record<SyncedTable, [string, string]> = {
  cards: ['cards', 'word_id'],
  reviewLogs: ['review_logs', 'id'],
  lessonProgress: ['lesson_progress', 'lesson_id'],
  achievements: ['achievements', 'id'],
  records: ['records', 'key'],
  wordReports: ['word_reports', 'id'],
  settings: ['settings', 'key'],
};

describe('row mapping', () => {
  it.each(SYNCED_TABLES)('%s maps to a snake_case row and back', (table) => {
    const sample = SAMPLES[table];
    const row = toRemoteRow(table, sample, USER);
    expect(Object.keys(row).sort()).toEqual([...COLUMNS[table]].sort());
    expect(row.user_id).toBe(USER);

    // A pulled row also carries the server time; it is not part of the record.
    const back = fromRemoteRow(table, {
      ...row,
      server_updated_at: '2026-12-20T08:00:01.123456+00:00',
    });
    expect(back).toEqual({ ok: true, record: sample });
  });

  it.each(SYNCED_TABLES)('%s has its remote name and key column', (table) => {
    expect([remoteTableName(table), remoteKeyColumn(table)]).toEqual(
      NAMES[table],
    );
  });

  it('keeps a nullable field as null', () => {
    const row = toRemoteRow('lessonProgress', SAMPLES.lessonProgress, USER);
    expect(row.completed_at).toBeNull();
  });

  it.each(SYNCED_TABLES)('%s rejects a row that fails its schema', (table) => {
    const row = toRemoteRow(table, SAMPLES[table], USER);
    expect(fromRemoteRow(table, { ...row, updated_at: 'not a time' })).toEqual({
      ok: false,
    });
    expect(fromRemoteRow(table, { user_id: USER })).toEqual({ ok: false });
    expect(fromRemoteRow(table, null)).toEqual({ ok: false });
    expect(fromRemoteRow(table, 'text')).toEqual({ ok: false });
  });
});
