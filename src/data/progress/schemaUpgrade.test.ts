import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProgressDataSet } from '../../lib/merge';
import { importBackupText } from './backupService';
import { DexieProgressStore, SCHEMA_VERSION } from './DexieProgressStore';
import { LOCAL_SETTING_PREFIX } from './ProgressStore';

/** NFR-5: user data of an installed version 1 database survives opening it with the current code. */

const NAME = 'test-schema-upgrade-v1';
const DEVICE_ID = 'device-from-v1';

/** The version 1 layout, written out here on purpose so it cannot follow later changes of the store. */
const V1_STORES = {
  cards: 'wordId, due',
  reviewLogs: 'id, wordId, at',
  lessonProgress: 'lessonId',
  achievements: 'id',
  records: 'key',
  wordReports: 'id',
  settings: 'key',
  outbox: '++id',
  meta: 'key',
};

const T = '2026-02-20T08:00:00.000Z';

const V1_DATA: ProgressDataSet = {
  cards: [
    {
      wordId: 'h1-0001',
      due: '2026-02-25T08:00:00.000Z',
      stability: 4.5,
      difficulty: 5.25,
      scheduledDays: 5,
      learningSteps: 0,
      reps: 3,
      lapses: 1,
      state: 2,
      lastReview: T,
      updatedAt: T,
    },
    {
      wordId: 'h1-0002',
      due: '2026-02-21T08:00:00.000Z',
      stability: 1,
      difficulty: 6,
      scheduledDays: 0,
      learningSteps: 1,
      reps: 1,
      lapses: 0,
      state: 1,
      lastReview: null,
      updatedAt: T,
    },
  ],
  reviewLogs: [
    {
      id: 'log-1',
      wordId: 'h1-0001',
      game: 'flashcard',
      correct: true,
      rating: 3,
      xp: 10,
      at: T,
      deviceId: DEVICE_ID,
      updatedAt: T,
    },
    {
      id: 'log-2',
      wordId: 'h1-0002',
      game: 'quiz',
      correct: false,
      rating: 1,
      xp: 0,
      at: '2026-02-20T09:00:00.000Z',
      deviceId: DEVICE_ID,
      updatedAt: '2026-02-20T09:00:00.000Z',
    },
  ],
  lessonProgress: [
    {
      lessonId: 'h1-l01',
      completedParts: ['words', 'quiz'],
      bestQuizScore: 80,
      completedAt: T,
      updatedAt: T,
    },
  ],
  achievements: [{ id: 'first-lesson', unlockedAt: T, updatedAt: T }],
  records: [{ key: 'speed60', value: 21, updatedAt: T }],
  wordReports: [
    {
      id: 'report-1',
      wordId: 'h1-0001',
      note: 'Nghĩa chưa rõ',
      at: T,
      resolved: false,
      updatedAt: T,
    },
  ],
  settings: [
    { key: 'dailyGoal', value: 40, updatedAt: T },
    { key: 'theme', value: 'dark', updatedAt: T },
  ],
};

const OUTBOX = [
  { table: 'cards', key: 'h1-0001' },
  { table: 'reviewLogs', key: 'log-1' },
  { table: 'settings', key: 'theme' },
];

let store: DexieProgressStore | undefined;

afterEach(async () => {
  store?.close();
  store = undefined;
  await Dexie.delete(NAME);
});

/** Creates a database as the version 1 code left it: raw Dexie, rows in every table. */
async function createVersion1Database(): Promise<void> {
  const db = new Dexie(NAME);
  db.version(1).stores(V1_STORES);
  await db.open();
  try {
    await db.table('cards').bulkAdd(V1_DATA.cards);
    await db.table('reviewLogs').bulkAdd(V1_DATA.reviewLogs);
    await db.table('lessonProgress').bulkAdd(V1_DATA.lessonProgress);
    await db.table('achievements').bulkAdd(V1_DATA.achievements);
    await db.table('records').bulkAdd(V1_DATA.records);
    await db.table('wordReports').bulkAdd(V1_DATA.wordReports);
    await db.table('settings').bulkAdd(V1_DATA.settings);
    await db.table('outbox').bulkAdd(OUTBOX);
    await db.table('meta').bulkAdd([
      { key: 'schemaVersion', value: 1 },
      { key: 'deviceId', value: DEVICE_ID },
      { key: `${LOCAL_SETTING_PREFIX}muted`, value: true },
    ]);
  } finally {
    db.close();
  }
}

function byKey<T>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
  );
}

function open(): DexieProgressStore {
  store = new DexieProgressStore({ name: NAME });
  return store;
}

describe('NFR-5: a version 1 database in the current store', () => {
  it('is still the version the current layout is built on', () => {
    // A new layout needs a new version() step and an upgrade; this makes the bump a conscious change.
    expect(SCHEMA_VERSION).toBe(1);
  });

  it('finds every row of every table again', async () => {
    await createVersion1Database();
    const progress = open();

    const exported = await progress.exportAll();
    expect({
      cards: byKey(exported.cards),
      reviewLogs: byKey(exported.reviewLogs),
      lessonProgress: byKey(exported.lessonProgress),
      achievements: byKey(exported.achievements),
      records: byKey(exported.records),
      wordReports: byKey(exported.wordReports),
      settings: byKey(exported.settings),
    }).toEqual({
      cards: byKey(V1_DATA.cards),
      reviewLogs: byKey(V1_DATA.reviewLogs),
      lessonProgress: byKey(V1_DATA.lessonProgress),
      achievements: byKey(V1_DATA.achievements),
      records: byKey(V1_DATA.records),
      wordReports: byKey(V1_DATA.wordReports),
      settings: byKey(V1_DATA.settings),
    });

    expect(await progress.getCard('h1-0001')).toEqual(V1_DATA.cards[0]);
    expect(
      await progress.getDueCards(new Date('2026-02-22T00:00:00.000Z')),
    ).toEqual([V1_DATA.cards[1]]);
    expect((await progress.getReviewLogs()).map((log) => log.id)).toEqual([
      'log-1',
      'log-2',
    ]);
    expect(
      (await progress.getReviewLogsSince('2026-02-20T08:30:00.000Z')).map(
        (log) => log.id,
      ),
    ).toEqual(['log-2']);
    expect(await progress.getLessonProgress('h1-l01')).toEqual(
      V1_DATA.lessonProgress[0],
    );
    expect(await progress.getRecord('speed60')).toEqual(V1_DATA.records[0]);
    expect(await progress.getWordReports()).toEqual(V1_DATA.wordReports);
  });

  it('keeps the device id, the local settings and the unsent outbox', async () => {
    await createVersion1Database();
    const progress = open();

    expect(await progress.getDeviceId()).toBe(DEVICE_ID);
    expect(await progress.getLocalSetting('muted')).toBe(true);
    const outbox = await progress.getOutbox();
    expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual(OUTBOX);
    const batch = await progress.getOutboxBatch(10);
    expect(batch.rows.cards.map((card) => card.wordId)).toEqual(['h1-0001']);
    expect(batch.rows.reviewLogs.map((log) => log.id)).toEqual(['log-1']);
    expect(batch.rows.settings.map((s) => s.key)).toEqual(['theme']);
  });

  it('keeps the old rows when the new code writes more', async () => {
    await createVersion1Database();
    const progress = open();

    await progress.logAnswer('h1-0003', {
      game: 'quiz',
      correct: true,
      rating: 3,
      xp: 10,
    });
    await progress.putSetting('dailyGoal', 60);

    expect(await progress.getReviewLogs()).toHaveLength(3);
    expect(
      (await progress.getSettings()).find((s) => s.key === 'dailyGoal')?.value,
    ).toBe(60);
    expect(await progress.getAllCards()).toHaveLength(2);
    expect(await progress.getDeviceId()).toBe(DEVICE_ID);
  });

  it('imports the version 1 backup fixture on top of the old data', async () => {
    await createVersion1Database();
    const progress = open();
    const text = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/backup/v1-valid.json'),
      'utf8',
    );

    const result = await importBackupText(progress, text);

    expect(result.ok).toBe(true);
    const exported = await progress.exportAll();
    // The two databases hold different words, so nothing is lost on either side.
    expect(exported.cards.map((c) => c.wordId).sort()).toEqual([
      'h1-0001',
      'h1-0002',
      'h1-0003',
    ]);
    const logIds = exported.reviewLogs.map((log) => log.id);
    for (const id of [
      'log-1',
      'log-2',
      'a1c2e3f4-0001-4b6a-8c11-000000000001',
      'a1c2e3f4-0002-4b6a-8c11-000000000002',
      'a1c2e3f4-0003-4b6a-8c11-000000000003',
    ]) {
      expect(logIds).toContain(id);
    }
    expect(exported.reviewLogs).toHaveLength(5);
    expect(exported.lessonProgress.map((l) => l.lessonId).sort()).toEqual([
      'h1-l01',
      'h1-l02',
    ]);
  });

  it('imports the version 1 backup fixture into an empty current database', async () => {
    const progress = open();
    const text = readFileSync(
      resolve(process.cwd(), 'tests/fixtures/backup/v1-valid.json'),
      'utf8',
    );

    const result = await importBackupText(progress, text);

    expect(result).toEqual({
      ok: true,
      counts: {
        cards: 3,
        reviewLogs: 3,
        lessonProgress: 2,
        achievements: 2,
        records: 1,
        wordReports: 1,
        settings: 2,
      },
    });
  });
});
