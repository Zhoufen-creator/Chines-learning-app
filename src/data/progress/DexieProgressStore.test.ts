import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyProgressDataSet, type ProgressDataSet } from '../../lib/merge';
import { createCard, SRS_RATING } from '../../lib/srs';
import { DATABASE_NAME, DexieProgressStore } from './DexieProgressStore';
import type { ReviewAnswer } from './ProgressStore';
import { runProgressStoreContract } from './progressStoreContract';

const NOW = new Date('2026-03-01T08:00:00.000Z');
const ANSWER: ReviewAnswer = {
  game: 'flashcard',
  correct: true,
  rating: SRS_RATING.Good,
  xp: 10,
};

let counter = 0;
let name = '';
let stores: DexieProgressStore[] = [];

function sequenceUuid(prefix = 'uuid'): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

function open(
  options: ConstructorParameters<typeof DexieProgressStore>[0] = {},
): DexieProgressStore {
  const store = new DexieProgressStore({
    name,
    clock: () => NOW,
    uuid: sequenceUuid(),
    ...options,
  });
  stores.push(store);
  return store;
}

/** Reads a table directly, without going through the store. */
async function rawRows(table: string): Promise<unknown[]> {
  const db = new Dexie(name);
  await db.open();
  try {
    return await db.table(table).toArray();
  } finally {
    db.close();
  }
}

beforeEach(() => {
  name = `test-progress-${++counter}`;
  stores = [];
});

afterEach(async () => {
  stores.forEach((store) => store.close());
  await Dexie.delete(name);
  await Dexie.delete(`${name}-separate`);
});

describe('schema', () => {
  it('creates database hoc-tieng-trung v1 with the nine tables', async () => {
    name = DATABASE_NAME;
    const store = open();
    await store.getDeviceId();

    const db = new Dexie(DATABASE_NAME);
    await db.open();
    try {
      expect(db.name).toBe('hoc-tieng-trung');
      expect(db.verno).toBe(1);
      const keys = Object.fromEntries(
        db.tables.map((t) => [
          t.name,
          { keyPath: t.schema.primKey.keyPath, auto: t.schema.primKey.auto },
        ]),
      );
      expect(keys).toEqual({
        cards: { keyPath: 'wordId', auto: false },
        reviewLogs: { keyPath: 'id', auto: false },
        lessonProgress: { keyPath: 'lessonId', auto: false },
        achievements: { keyPath: 'id', auto: false },
        records: { keyPath: 'key', auto: false },
        wordReports: { keyPath: 'id', auto: false },
        settings: { keyPath: 'key', auto: false },
        outbox: { keyPath: 'id', auto: true },
        meta: { keyPath: 'key', auto: false },
      });
      expect(db.table('cards').schema.idxByName).toHaveProperty('due');
      expect(db.table('reviewLogs').schema.idxByName).toHaveProperty('wordId');
      expect(db.table('reviewLogs').schema.idxByName).toHaveProperty('at');
    } finally {
      db.close();
      stores.forEach((s) => s.close());
    }
  });
});

describe('meta', () => {
  it('writes schemaVersion and a stable deviceId on first open', async () => {
    const first = open({ uuid: sequenceUuid('first') });
    const deviceId = await first.getDeviceId();
    expect(deviceId).toBe('first-1');

    const meta = await rawRows('meta');
    expect(meta).toEqual(
      expect.arrayContaining([
        { key: 'schemaVersion', value: 1 },
        { key: 'deviceId', value: 'first-1' },
      ]),
    );

    const second = open({ uuid: sequenceUuid('second') });
    expect(await second.getDeviceId()).toBe('first-1');
    expect(await rawRows('outbox')).toEqual([]);
  });
});

describe('persistence', () => {
  it('leaves database tables unchanged when the review log write fails', async () => {
    // First uuid is the deviceId, then every log gets the same id.
    let n = 0;
    const store = open({ uuid: () => (n++ === 0 ? 'device' : 'dup') });
    await store.saveReview(createCard('w1', NOW), ANSWER);
    const cardsBefore = await rawRows('cards');
    const logsBefore = await rawRows('reviewLogs');
    const outboxBefore = await rawRows('outbox');

    await expect(
      store.saveReview(createCard('w2', NOW), ANSWER),
    ).rejects.toThrow();

    expect(await rawRows('cards')).toEqual(cardsBefore);
    expect(await rawRows('reviewLogs')).toEqual(logsBefore);
    expect(await rawRows('outbox')).toEqual(outboxBefore);
  });

  it('writes the review log row to the reviewLogs table', async () => {
    const store = open({ uuid: sequenceUuid('id') });
    const { log } = await store.saveReview(createCard('w1', NOW), ANSWER);
    expect(await rawRows('reviewLogs')).toEqual([log]);
  });

  it('reads a saved card back equal from a new store instance', async () => {
    const first = open();
    const { card } = await first.saveReview(createCard('w1', NOW), ANSWER);
    first.close();

    const second = open();
    expect(await second.getCard('w1')).toEqual(card);
    expect(await second.getCards(['missing', 'w1'])).toEqual([card]);
    expect(await second.getCard('missing')).toBeUndefined();
  });
});

describe('merge write failure', () => {
  const TABLES = [
    'cards',
    'reviewLogs',
    'lessonProgress',
    'achievements',
    'records',
    'wordReports',
    'settings',
    'outbox',
  ];

  async function snapshot(): Promise<unknown[]> {
    return Promise.all(TABLES.map((table) => rawRows(table)));
  }

  it.each<[string, (s: DexieProgressStore, d: ProgressDataSet) => unknown]>([
    ['importMerge', (s, d) => s.importMerge(d)],
    ['applyRemote', (s, d) => s.applyRemote(d, { pushLocalOnly: true })],
  ])(
    '%s leaves every table and the outbox unchanged when a write fails midway',
    async (_name, merge) => {
      const store = open({ uuid: sequenceUuid('id') });
      await store.saveReview(createCard('w1', NOW), ANSWER);
      await store.unlockAchievement('a1');
      const before = await snapshot();

      // The outbox write is last, so every table has already been written.
      const db = (
        store as unknown as { db: { outbox: { bulkAdd: () => never } } }
      ).db;
      const spy = vi.spyOn(db.outbox, 'bulkAdd').mockImplementation(() => {
        throw new Error('injected failure');
      });

      const incoming = {
        ...emptyProgressDataSet(),
        cards: [
          {
            ...createCard('w9', NOW),
            updatedAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        reviewLogs: [
          {
            id: 'remote',
            wordId: 'w9',
            game: 'quiz',
            correct: true,
            rating: SRS_RATING.Good,
            xp: 1,
            at: '2026-04-01T00:00:00.000Z',
            deviceId: 'phone',
            updatedAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        settings: [
          {
            key: 'dailyGoal',
            value: 30,
            updatedAt: '2026-04-01T00:00:00.000Z',
          },
        ],
      };
      await expect(merge(store, incoming)).rejects.toThrow('injected failure');
      spy.mockRestore();

      expect(await snapshot()).toEqual(before);
      expect(await store.getCard('w9')).toBeUndefined();
    },
  );
});

describe('sync meta rows', () => {
  it('stores cursors as JSON text under lastPulledAt:<table> and keeps the other rows on clear', async () => {
    const store = open();
    const cursor = { serverUpdatedAt: '2026-04-01T00:00:00.000Z', key: 'w1' };
    await store.putLocalSetting('speechRate', 0.8);
    const kept = await rawRows('meta');
    expect(kept).toHaveLength(3);

    await store.putSyncMeta({ userId: 'user-1', cursors: { cards: cursor } });
    const meta = await rawRows('meta');
    expect(meta).toHaveLength(5);
    expect(meta).toContainEqual({ key: 'userId', value: 'user-1' });
    expect(meta).toContainEqual({
      key: 'lastPulledAt:cards',
      value: JSON.stringify(cursor),
    });

    await store.clearLocalData();
    expect(await rawRows('meta')).toEqual(kept);
  });

  it('treats an unreadable cursor as missing', async () => {
    const store = open();
    await store.getDeviceId();
    const db = new Dexie(name);
    await db.open();
    await db.table('meta').bulkPut([
      { key: 'lastPulledAt:cards', value: 'not json' },
      { key: 'lastPulledAt:records', value: '{"key":"a"}' },
      { key: 'lastPulledAt:settings', value: 5 },
    ]);
    db.close();
    expect(await store.getSyncMeta()).toEqual({ userId: null, cursors: {} });
  });
});

runProgressStoreContract(
  'DexieProgressStore',
  ({ separate, ...options }) =>
    open(separate ? { ...options, name: `${name}-separate` } : options),
  async (_store, wordId) => {
    const db = new Dexie(name);
    await db.open();
    await db.table('cards').delete(wordId);
    db.close();
  },
);
