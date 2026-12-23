import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { DexieProgressStore } from '../data/progress/DexieProgressStore';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import type {
  CardRecord,
  ProgressStore,
  ReviewLogRecord,
} from '../data/progress/ProgressStore';
import type { ProgressDataSet } from '../lib/merge';
import {
  createCard,
  rateCard,
  ratingFromAnswer,
  type SrsRating,
} from '../lib/srs';
import { FakeRemote } from './FakeRemote';
import { SyncEngine, type SyncStatus } from './SyncEngine';

const USER = { id: 'user-1' };
const START = Date.parse('2026-03-01T08:00:00.000Z');

interface StoreOptions {
  clock: () => Date;
  uuid: () => string;
}

let databases: DexieProgressStore[] = [];
let names: string[] = [];

afterEach(async () => {
  databases.forEach((store) => store.close());
  for (const name of names) await Dexie.delete(name);
  databases = [];
  names = [];
});

const STORES: [string, (id: string, options: StoreOptions) => ProgressStore][] =
  [
    ['MemoryProgressStore', (_id, options) => new MemoryProgressStore(options)],
    [
      'DexieProgressStore',
      (id, options) => {
        const name = `test-convergence-${id}`;
        const store = new DexieProgressStore({ name, ...options });
        names.push(name);
        databases.push(store);
        return store;
      },
    ],
  ];

function sorted(data: ProgressDataSet): ProgressDataSet {
  const sort = <T>(rows: T[]): T[] =>
    [...rows].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  return {
    cards: sort(data.cards),
    reviewLogs: sort(data.reviewLogs),
    lessonProgress: sort(data.lessonProgress),
    achievements: sort(data.achievements),
    records: sort(data.records),
    wordReports: sort(data.wordReports),
    settings: sort(data.settings),
  };
}

describe.each(STORES)('two devices with %s (NFR-7)', (_name, createStore) => {
  function setup() {
    let time = START;
    const clock = (): Date => new Date(time);
    const remote = new FakeRemote(clock);
    let online = true;

    const createDevice = (id: string) => {
      let n = 0;
      const store = createStore(id, { clock, uuid: () => `${id}-${++n}` });
      const statuses: SyncStatus[] = [];
      let remoteWrites = 0;
      const engine = new SyncEngine({
        store,
        remote,
        clock,
        isOnline: () => online,
        events: new EventTarget(),
        onStatus: (status) => statuses.push(status),
        onRemoteWrite: () => {
          remoteWrites += 1;
        },
      });
      return {
        store,
        engine,
        remoteWrites: () => remoteWrites,
        lastStatus: () => statuses.at(-1),
        async answer(
          wordId: string,
          correct: boolean,
        ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
          time += 1000;
          const now = clock();
          const rating: SrsRating = ratingFromAnswer(correct);
          const card = (await store.getCard(wordId)) ?? createCard(wordId, now);
          return store.saveReview(rateCard(card, rating, now).card, {
            game: 'flashcard',
            correct,
            rating,
            xp: correct ? 10 : 0,
          });
        },
        async sync(): Promise<void> {
          time += 1000;
          await engine.syncNow();
          expect(statuses.at(-1)?.state).toBe('synced');
        },
      };
    };

    return {
      remote,
      a: createDevice('a'),
      b: createDevice('b'),
      setOnline: (value: boolean) => {
        online = value;
      },
      wait: (ms: number) => {
        time += ms;
      },
    };
  }

  it('keeps every answer of both devices and settles on the newer card', async () => {
    const { remote, a, b, setOnline, wait } = setup();
    // Both devices already know the account and share the word "shared".
    void a.engine.setUser(USER);
    const first = await a.answer('shared', true);
    await a.sync();
    void b.engine.setUser(USER);
    await b.sync();
    expect(await b.store.getCard('shared')).toEqual(first.card);

    // Offline for longer than the pull overlap, answering the same word on both.
    setOnline(false);
    wait(10 * 60 * 1000);
    const callsBefore = remote.calls.length;
    const answers = [
      first,
      await b.answer('shared', false),
      await a.answer('only-a', true),
      await b.answer('only-b', true),
      await b.answer('shared', true),
    ];
    // The last answer to the shared word is from A, which syncs first.
    const newest = await a.answer('shared', false);
    answers.push(newest);
    await a.store.putLessonProgress({
      lessonId: 'l1',
      completedParts: ['words'],
      bestQuizScore: 60,
      completedAt: null,
    });
    await b.store.putLessonProgress({
      lessonId: 'l1',
      completedParts: ['quiz'],
      bestQuizScore: 90,
      completedAt: null,
    });
    await a.engine.syncNow();
    expect(a.lastStatus()).toEqual({ state: 'offline' });
    expect(remote.calls).toHaveLength(callsBefore);

    setOnline(true);
    await a.sync();
    await b.sync();
    await a.sync();

    const logIds = answers.map(({ log }) => log.id).sort();
    const states = [
      await a.store.exportAll(),
      await b.store.exportAll(),
      remote.dataOf(USER.id),
    ].map(sorted);
    for (const state of states) {
      expect(state.reviewLogs.map((log) => log.id).sort()).toEqual(logIds);
      expect(state.cards.find((c) => c.wordId === 'shared')).toEqual(
        newest.card,
      );
      expect(state.cards.map((c) => c.wordId).sort()).toEqual([
        'only-a',
        'only-b',
        'shared',
      ]);
      expect(state.lessonProgress).toMatchObject([
        { completedParts: ['quiz', 'words'], bestQuizScore: 90 },
      ]);
      expect(state).toEqual(states[0]);
    }

    // One more round has nothing left to do.
    const writes = [a.remoteWrites(), b.remoteWrites()];
    const pushes = remote.calls.filter((call) => call.op === 'push').length;
    await a.sync();
    await b.sync();
    expect([a.remoteWrites(), b.remoteWrites()]).toEqual(writes);
    expect(remote.calls.filter((call) => call.op === 'push')).toHaveLength(
      pushes,
    );
    expect(await a.store.getOutbox()).toEqual([]);
    expect(await b.store.getOutbox()).toEqual([]);
    expect(sorted(await a.store.exportAll())).toEqual(states[0]);
    expect(sorted(await b.store.exportAll())).toEqual(states[0]);
    await a.engine.dispose();
    await b.engine.dispose();
  });

  it('repairs the server when an older card is pushed over a newer one', async () => {
    const { remote, a, b } = setup();
    void a.engine.setUser(USER);
    void b.engine.setUser(USER);
    await a.sync();
    await b.sync();
    await b.answer('shared', true);
    const newest = await a.answer('shared', true);

    // A pushes between the pull and the push of B, so B overwrites the newer card.
    let raced = false;
    remote.onCall = async (call) => {
      if (call.op !== 'push' || raced) return;
      raced = true;
      await a.sync();
    };
    await b.sync();
    expect(raced).toBe(true);
    expect(remote.dataOf(USER.id).cards).not.toEqual([newest.card]);

    await a.sync();
    await b.sync();
    expect(remote.dataOf(USER.id).cards).toEqual([newest.card]);
    expect(await a.store.getAllCards()).toEqual([newest.card]);
    expect(await b.store.getAllCards()).toEqual([newest.card]);
    expect(remote.dataOf(USER.id).reviewLogs).toHaveLength(2);
    expect(await a.store.getReviewLogs()).toHaveLength(2);
    expect(await b.store.getReviewLogs()).toHaveLength(2);
    await a.engine.dispose();
    await b.engine.dispose();
  });
});
