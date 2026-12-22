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
