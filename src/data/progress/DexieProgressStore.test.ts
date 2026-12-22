import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, SRS_RATING } from '../../lib/srs';
import { DATABASE_NAME, DexieProgressStore } from './DexieProgressStore';
import type { ReviewAnswer } from './ProgressStore';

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

describe('saveReview', () => {
  it('stores the card and a review log with one outbox entry each', async () => {
    const store = open({ uuid: sequenceUuid('id') });
    const card = createCard('w1', NOW);
    const { card: saved, log } = await store.saveReview(card, ANSWER);

    expect(saved).toEqual({ ...card, updatedAt: NOW.toISOString() });
    expect(log).toEqual({
      id: 'id-2',
      wordId: 'w1',
      game: 'flashcard',
      correct: true,
      rating: 3,
      xp: 10,
      at: NOW.toISOString(),
      deviceId: 'id-1',
      updatedAt: NOW.toISOString(),
    });
    expect(await rawRows('reviewLogs')).toEqual([log]);
    expect(await store.getCard('w1')).toEqual(saved);

    const outbox = await store.getOutbox();
    expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
      { table: 'cards', key: 'w1' },
      { table: 'reviewLogs', key: 'id-2' },
    ]);
    expect(typeof outbox[0].id).toBe('number');
  });

  it('leaves everything unchanged when the review log write fails', async () => {
    // First uuid is the deviceId, then every log gets the same id.
    let n = 0;
    const store = open({ uuid: () => (n++ === 0 ? 'device' : 'dup') });
    await store.saveReview(createCard('w1', NOW), ANSWER);
    const cardsBefore = await rawRows('cards');
    const logsBefore = await rawRows('reviewLogs');
    const outboxBefore = await rawRows('outbox');

    const changed = {
      ...createCard('w1', NOW),
      reps: 5,
      due: '2030-01-01T00:00:00.000Z',
    };
    await expect(store.saveReview(changed, ANSWER)).rejects.toThrow();
    await expect(
      store.saveReview(createCard('w2', NOW), ANSWER),
    ).rejects.toThrow();

    expect(await rawRows('cards')).toEqual(cardsBefore);
    expect(await rawRows('reviewLogs')).toEqual(logsBefore);
    expect(await rawRows('outbox')).toEqual(outboxBefore);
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

describe('getDueCards', () => {
  it('returns only cards due at or before now, sorted by due', async () => {
    const store = open();
    const at = (iso: string, wordId: string) => ({
      ...createCard(wordId, NOW),
      due: iso,
    });
    await store.saveReview(at('2026-03-01T07:00:00.000Z', 'late'), ANSWER);
    await store.saveReview(at('2026-02-01T00:00:00.000Z', 'early'), ANSWER);
    await store.saveReview(at('2026-03-01T08:00:00.000Z', 'exact'), ANSWER);
    await store.saveReview(at('2026-03-01T08:00:00.001Z', 'future'), ANSWER);

    const due = await store.getDueCards(NOW);
    expect(due.map((c) => c.wordId)).toEqual(['early', 'late', 'exact']);
  });
});

describe('lesson progress', () => {
  it('round-trips and adds an outbox entry', async () => {
    const store = open({ clock: () => new Date('2026-03-02T09:00:00.000Z') });
    expect(await store.getLessonProgress('hsk1-l01')).toBeUndefined();

    const saved = await store.putLessonProgress({
      lessonId: 'hsk1-l01',
      completedParts: ['learn', 'practice'],
      bestQuizScore: 80,
      completedAt: '2026-03-02T08:59:00.000Z',
    });

    expect(saved.updatedAt).toBe('2026-03-02T09:00:00.000Z');
    expect(await store.getLessonProgress('hsk1-l01')).toEqual(saved);
    expect(await store.getAllLessonProgress()).toEqual([saved]);
    expect(saved).toMatchObject({
      completedParts: ['learn', 'practice'],
      bestQuizScore: 80,
      completedAt: '2026-03-02T08:59:00.000Z',
    });

    const outbox = await store.getOutbox();
    expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
      { table: 'lessonProgress', key: 'hsk1-l01' },
    ]);
  });
});
