import { describe, expect, it } from 'vitest';
import { createCard, SRS_RATING } from '../../lib/srs';
import type { ProgressStore, ReviewAnswer } from './ProgressStore';

export interface ContractStoreOptions {
  clock: () => Date;
  uuid: () => string;
}

export type ContractStoreFactory = (
  options: ContractStoreOptions,
) => ProgressStore;

const NOW = new Date('2026-03-01T08:00:00.000Z');
const ANSWER: ReviewAnswer = {
  game: 'flashcard',
  correct: true,
  rating: SRS_RATING.Good,
  xp: 10,
};

function sequenceUuid(prefix = 'uuid'): () => string {
  let n = 0;
  return () => `${prefix}-${++n}`;
}

/**
 * Behaviour every ProgressStore must have. The first uuid the store asks for
 * is its device id; later uuids become review log ids.
 */
export function runProgressStoreContract(
  label: string,
  create: ContractStoreFactory,
): void {
  const open = (options: Partial<ContractStoreOptions> = {}): ProgressStore =>
    create({ clock: () => NOW, uuid: sequenceUuid('id'), ...options });

  describe(`${label}: ProgressStore contract`, () => {
    it('uses the first uuid as a stable device id', async () => {
      const store = open();
      expect(await store.getDeviceId()).toBe('id-1');
      expect(await store.getDeviceId()).toBe('id-1');
      expect(await store.getOutbox()).toEqual([]);
    });

    it('saveReview stores the card and a log with one outbox entry each', async () => {
      const store = open();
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
      expect(await store.getCard('w1')).toEqual(saved);
      expect(await store.getCards(['missing', 'w1'])).toEqual([saved]);
      expect(await store.getCard('missing')).toBeUndefined();

      const outbox = await store.getOutbox();
      expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
        { table: 'cards', key: 'w1' },
        { table: 'reviewLogs', key: 'id-2' },
      ]);
      expect(typeof outbox[0]?.id).toBe('number');
      expect(outbox[0]?.id).not.toBe(outbox[1]?.id);
    });

    it('getCards keeps the input order and skips missing ids', async () => {
      const store = open();
      await store.saveReview(createCard('a', NOW), ANSWER);
      await store.saveReview(createCard('b', NOW), ANSWER);
      const cards = await store.getCards(['b', 'nope', 'a']);
      expect(cards.map((c) => c.wordId)).toEqual(['b', 'a']);
    });

    it('saveReview leaves everything unchanged when the review log write fails', async () => {
      // First uuid is the deviceId, then every log gets the same id.
      let n = 0;
      const store = open({ uuid: () => (n++ === 0 ? 'device' : 'dup') });
      const first = await store.saveReview(createCard('w1', NOW), ANSWER);
      const outboxBefore = await store.getOutbox();

      const changed = {
        ...createCard('w1', NOW),
        reps: 5,
        due: '2030-01-01T00:00:00.000Z',
      };
      await expect(store.saveReview(changed, ANSWER)).rejects.toThrow();
      await expect(
        store.saveReview(createCard('w2', NOW), ANSWER),
      ).rejects.toThrow();

      expect(await store.getCard('w1')).toEqual(first.card);
      expect(await store.getCard('w2')).toBeUndefined();
      expect(await store.getOutbox()).toEqual(outboxBefore);
    });

    it('getDueCards returns only cards due at or before now, sorted by due', async () => {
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

    it('getAllCards returns every saved card', async () => {
      const store = open();
      expect(await store.getAllCards()).toEqual([]);
      const a = await store.saveReview(createCard('a', NOW), ANSWER);
      const b = await store.saveReview(createCard('b', NOW), ANSWER);
      const all = await store.getAllCards();
      expect(all).toHaveLength(2);
      expect(all).toEqual(expect.arrayContaining([a.card, b.card]));
    });

    it('getReviewLogs returns all logs by time and getReviewLogsSince filters', async () => {
      let now = new Date('2026-03-01T08:00:00.000Z');
      const store = open({ clock: () => now });
      const times = [
        '2026-03-03T08:00:00.000Z',
        '2026-03-01T08:00:00.000Z',
        '2026-03-02T08:00:00.000Z',
      ];
      for (const [i, iso] of times.entries()) {
        now = new Date(iso);
        await store.saveReview(createCard(`w${i}`, NOW), ANSWER);
      }

      const all = await store.getReviewLogs();
      expect(all.map((l) => l.at)).toEqual([
        '2026-03-01T08:00:00.000Z',
        '2026-03-02T08:00:00.000Z',
        '2026-03-03T08:00:00.000Z',
      ]);
      const since = await store.getReviewLogsSince('2026-03-02T08:00:00.000Z');
      expect(since.map((l) => l.at)).toEqual([
        '2026-03-02T08:00:00.000Z',
        '2026-03-03T08:00:00.000Z',
      ]);
      expect(
        await store.getReviewLogsSince('2026-03-04T00:00:00.000Z'),
      ).toEqual([]);
    });

    it('logAnswer adds one review log and one outbox entry and leaves cards alone', async () => {
      const store = open({ clock: () => new Date('2026-03-05T10:00:00.000Z') });
      const { card } = await store.saveReview(createCard('w1', NOW), ANSWER);
      const outboxBefore = await store.getOutbox();

      const log = await store.logAnswer('w2', { ...ANSWER, game: 'speed' });

      expect(log).toEqual({
        id: 'id-3',
        wordId: 'w2',
        game: 'speed',
        correct: true,
        rating: 3,
        xp: 10,
        at: '2026-03-05T10:00:00.000Z',
        deviceId: 'id-1',
        updatedAt: '2026-03-05T10:00:00.000Z',
      });
      expect(await store.getReviewLogs()).toHaveLength(2);
      expect(await store.getReviewLogs()).toContainEqual(log);
      expect(await store.getAllCards()).toEqual([card]);
      expect(await store.getCard('w2')).toBeUndefined();
      const outbox = await store.getOutbox();
      expect(outbox).toHaveLength(outboxBefore.length + 1);
      expect(
        outbox.slice(-1).map(({ table, key }) => ({ table, key })),
      ).toEqual([{ table: 'reviewLogs', key: 'id-3' }]);
    });

    it('unlockAchievement keeps the first unlockedAt and adds one outbox entry', async () => {
      let now = new Date('2026-03-01T08:00:00.000Z');
      const store = open({ clock: () => now });
      expect(await store.getAchievements()).toEqual([]);

      const first = await store.unlockAchievement('streak7');
      expect(first).toEqual({
        id: 'streak7',
        unlockedAt: '2026-03-01T08:00:00.000Z',
        updatedAt: '2026-03-01T08:00:00.000Z',
      });

      now = new Date('2026-03-09T08:00:00.000Z');
      const second = await store.unlockAchievement('streak7');
      expect(second).toEqual(first);
      expect(await store.getAchievements()).toEqual([first]);
      expect(await store.getOutbox()).toMatchObject([
        { table: 'achievements', key: 'streak7' },
      ]);

      await store.unlockAchievement('words100');
      expect(await store.getAchievements()).toHaveLength(2);
      expect(await store.getOutbox()).toHaveLength(2);
    });

    it('putRecordIfBetter keeps the higher value and adds an outbox entry only on improvement', async () => {
      let now = new Date('2026-03-01T08:00:00.000Z');
      const store = open({ clock: () => now });
      expect(await store.getRecord('speed60')).toBeUndefined();

      const first = await store.putRecordIfBetter('speed60', 12);
      expect(first).toEqual({
        key: 'speed60',
        value: 12,
        updatedAt: '2026-03-01T08:00:00.000Z',
      });
      expect(await store.getRecord('speed60')).toEqual(first);

      now = new Date('2026-03-02T08:00:00.000Z');
      expect(await store.putRecordIfBetter('speed60', 12)).toEqual(first);
      expect(await store.putRecordIfBetter('speed60', 5)).toEqual(first);
      expect(await store.getRecord('speed60')).toEqual(first);
      expect(await store.getOutbox()).toHaveLength(1);

      now = new Date('2026-03-03T08:00:00.000Z');
      const better = await store.putRecordIfBetter('speed60', 20);
      expect(better).toEqual({
        key: 'speed60',
        value: 20,
        updatedAt: '2026-03-03T08:00:00.000Z',
      });
      expect(await store.getRecord('speed60')).toEqual(better);
      const outbox = await store.getOutbox();
      expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
        { table: 'records', key: 'speed60' },
        { table: 'records', key: 'speed60' },
      ]);
    });

    it('concurrent unlockAchievement and putRecordIfBetter add one outbox entry', async () => {
      const store = open();
      await Promise.all([
        store.unlockAchievement('a'),
        store.unlockAchievement('a'),
        store.putRecordIfBetter('r', 3),
        store.putRecordIfBetter('r', 3),
      ]);
      expect(await store.getOutbox()).toHaveLength(2);
    });

    it('lesson progress round-trips and adds an outbox entry', async () => {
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

    it('putLessonProgress replaces the row and adds another outbox entry', async () => {
      const store = open();
      const input = {
        lessonId: 'l1',
        completedParts: ['a'],
        bestQuizScore: null,
        completedAt: null,
      };
      await store.putLessonProgress(input);
      const second = await store.putLessonProgress({
        ...input,
        completedParts: ['a', 'b'],
      });
      expect(await store.getAllLessonProgress()).toEqual([second]);
      expect(await store.getOutbox()).toHaveLength(2);
    });
  });
}
