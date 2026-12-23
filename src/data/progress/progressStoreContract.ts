import { describe, expect, it, vi } from 'vitest';
import { createBackup, parseBackup } from '../../lib/backup';
import { emptyProgressDataSet, type ProgressDataSet } from '../../lib/merge';
import { createCard, SRS_RATING } from '../../lib/srs';
import {
  countRows,
  type OutboxEntry,
  type ProgressStore,
  type ReviewAnswer,
  type SettingRecord,
} from './ProgressStore';

export interface ContractStoreOptions {
  clock: () => Date;
  uuid: () => string;
  /** Asks for a store that shares no data with other stores of the same test. */
  separate?: boolean;
}

/** Deletes a card row behind the store's back; no store method removes single rows. */
export type DropCard = (store: ProgressStore, wordId: string) => Promise<void>;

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
  dropCard: DropCard,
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

    describe('settings', () => {
      it('putSetting then getSettings returns the value with updatedAt and one outbox entry', async () => {
        const store = open({
          clock: () => new Date('2026-03-04T09:00:00.000Z'),
        });
        expect(await store.getSettings()).toEqual([]);

        const saved = await store.putSetting('dailyGoal', 30);
        expect(saved).toEqual({
          key: 'dailyGoal',
          value: 30,
          updatedAt: '2026-03-04T09:00:00.000Z',
        });
        expect(await store.getSettings()).toEqual([saved]);
        const outbox = await store.getOutbox();
        expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
          { table: 'settings', key: 'dailyGoal' },
        ]);
      });

      it('putSetting replaces the value and adds another outbox entry', async () => {
        const store = open();
        await store.putSetting('theme', 'light');
        const second = await store.putSetting('theme', 'dark');
        await store.putSetting('sound', true);
        const all = await store.getSettings();
        expect(all).toHaveLength(2);
        expect(all).toContainEqual(second);
        expect(await store.getOutbox()).toHaveLength(3);
      });

      it('putLocalSetting stores a device-only value: no outbox entry, not exported', async () => {
        const store = open();
        expect(await store.getLocalSetting('speechRate')).toBeUndefined();

        await store.putLocalSetting('speechRate', 0.8);
        expect(await store.getLocalSetting('speechRate')).toBe(0.8);
        await store.putLocalSetting('speechRate', 1);
        expect(await store.getLocalSetting('speechRate')).toBe(1);

        expect(await store.getOutbox()).toEqual([]);
        expect(await store.getSettings()).toEqual([]);
        expect(await store.exportAll()).toEqual(emptyProgressDataSet());
        expect(await store.getDeviceId()).toBe('id-1');
      });

      it('local settings and synced settings with the same key do not mix', async () => {
        const store = open();
        await store.putSetting('speechRate', 5);
        await store.putLocalSetting('speechRate', 0.5);
        expect(await store.getLocalSetting('speechRate')).toBe(0.5);
        expect((await store.getSettings()).map((s) => s.value)).toEqual([5]);
      });

      it('an exported setting and word report pass backup validation', async () => {
        const store = open();
        await store.putSetting('dailyGoal', 30);
        await store.putSetting('sound', false);
        await store.addWordReport('w1', 'sai nghĩa');
        await store.putLocalSetting('speechRate', 0.8);

        const data = await store.exportAll();
        const parsed = parseBackup(JSON.stringify(createBackup(data, NOW)));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
          expect(parsed.file.data.settings).toHaveLength(2);
          expect(parsed.file.data.wordReports).toHaveLength(1);
          expect(JSON.stringify(parsed.file)).not.toContain('speechRate');
        }
      });
    });

    describe('word reports', () => {
      it('addWordReport creates an unresolved report with one outbox entry', async () => {
        const store = open();
        expect(await store.getWordReports()).toEqual([]);

        const report = await store.addWordReport('w1', 'sai pinyin');
        expect(report).toEqual({
          id: 'id-2',
          wordId: 'w1',
          note: 'sai pinyin',
          at: NOW.toISOString(),
          resolved: false,
          updatedAt: NOW.toISOString(),
        });
        expect(await store.getWordReports()).toEqual([report]);
        const outbox = await store.getOutbox();
        expect(outbox.map(({ table, key }) => ({ table, key }))).toEqual([
          { table: 'wordReports', key: 'id-2' },
        ]);
      });

      it('resolveWordReport sets resolved with a new updatedAt and one outbox entry', async () => {
        let now = new Date('2026-03-01T08:00:00.000Z');
        const store = open({ clock: () => now });
        const created = await store.addWordReport('w1', 'note');

        now = new Date('2026-03-02T08:00:00.000Z');
        const resolved = await store.resolveWordReport(created.id);
        expect(resolved).toEqual({
          ...created,
          resolved: true,
          updatedAt: '2026-03-02T08:00:00.000Z',
        });
        expect(await store.getWordReports()).toEqual([resolved]);
        expect(await store.getOutbox()).toHaveLength(2);

        // Already resolved: nothing changes.
        now = new Date('2026-03-03T08:00:00.000Z');
        expect(await store.resolveWordReport(created.id)).toEqual(resolved);
        expect(await store.getWordReports()).toEqual([resolved]);
        expect(await store.getOutbox()).toHaveLength(2);
      });

      it('resolveWordReport on an unknown id is a no-op without an outbox entry', async () => {
        const store = open();
        expect(await store.resolveWordReport('nope')).toBeUndefined();
        expect(await store.getWordReports()).toEqual([]);
        expect(await store.getOutbox()).toEqual([]);
      });

      it('getWordReports returns the newest first', async () => {
        let now = new Date('2026-03-02T08:00:00.000Z');
        const store = open({ clock: () => now });
        const middle = await store.addWordReport('w1', 'middle');
        now = new Date('2026-03-03T08:00:00.000Z');
        const newest = await store.addWordReport('w2', 'newest');
        now = new Date('2026-03-01T08:00:00.000Z');
        const oldest = await store.addWordReport('w3', 'oldest');

        expect(await store.getWordReports()).toEqual([newest, middle, oldest]);
      });
    });

    describe('backup export and merge-import', () => {
      const incomingSet = (
        part: Partial<ProgressDataSet> = {},
      ): ProgressDataSet => ({ ...emptyProgressDataSet(), ...part });

      const sorted = (set: ProgressDataSet): ProgressDataSet => {
        const sort = <T>(rows: T[]): T[] =>
          [...rows].sort((a, b) =>
            JSON.stringify(a) < JSON.stringify(b) ? -1 : 1,
          );
        return {
          cards: sort(set.cards),
          reviewLogs: sort(set.reviewLogs),
          lessonProgress: sort(set.lessonProgress),
          achievements: sort(set.achievements),
          records: sort(set.records),
          wordReports: sort(set.wordReports),
          settings: sort(set.settings),
        };
      };

      const report = {
        id: 'r1',
        wordId: 'w1',
        note: 'sai nghĩa',
        at: '2026-02-01T00:00:00.000Z',
        resolved: false,
        updatedAt: '2026-02-01T00:00:00.000Z',
      };
      const setting = {
        key: 'dailyGoal',
        value: 50,
        updatedAt: '2026-02-01T00:00:00.000Z',
      };

      it('exportAll of an empty store is empty and has no outbox or meta', async () => {
        const data = await open().exportAll();
        expect(data).toEqual(emptyProgressDataSet());
        expect(Object.keys(data).sort()).toEqual(
          [
            'achievements',
            'cards',
            'lessonProgress',
            'records',
            'reviewLogs',
            'settings',
            'wordReports',
          ].sort(),
        );
      });

      it('export then import into an empty store restores identical table data', async () => {
        const source = open();
        await source.saveReview(createCard('w1', NOW), ANSWER);
        await source.logAnswer('w2', ANSWER);
        await source.unlockAchievement('streak7');
        await source.putRecordIfBetter('speed60', 12);
        await source.putLessonProgress({
          lessonId: 'l1',
          completedParts: ['a', 'b'],
          bestQuizScore: 70,
          completedAt: null,
        });
        await source.importMerge(
          incomingSet({ wordReports: [report], settings: [setting] }),
        );
        const exported = await source.exportAll();
        expect(exported.cards).toHaveLength(1);
        expect(exported.reviewLogs).toHaveLength(2);
        expect(exported.wordReports).toEqual([report]);
        expect(exported.settings).toEqual([setting]);

        const target = open({ uuid: sequenceUuid('other'), separate: true });
        const counts = await target.importMerge(exported);
        expect(counts).toEqual({
          cards: 1,
          reviewLogs: 2,
          lessonProgress: 1,
          achievements: 1,
          records: 1,
          wordReports: 1,
          settings: 1,
        });
        expect(sorted(await target.exportAll())).toEqual(sorted(exported));
      });

      it('merges into existing data: logs from both kept, newer card kept', async () => {
        const store = open();
        const mine = await store.saveReview(
          { ...createCard('w1', NOW), reps: 2 },
          ANSWER,
        );
        const oldCard = {
          ...createCard('w1', NOW),
          reps: 9,
          updatedAt: '2026-01-01T00:00:00.000Z',
        };
        const otherLog = {
          id: 'remote-log',
          wordId: 'w1',
          game: 'quiz',
          correct: false,
          rating: SRS_RATING.Again,
          xp: 0,
          at: '2026-01-01T00:00:00.000Z',
          deviceId: 'phone',
          updatedAt: '2026-01-01T00:00:00.000Z',
        };

        const counts = await store.importMerge(
          incomingSet({ cards: [oldCard], reviewLogs: [otherLog] }),
        );

        expect(counts.cards).toBe(0);
        expect(counts.reviewLogs).toBe(1);
        expect(await store.getCard('w1')).toEqual(mine.card);
        const logs = await store.getReviewLogs();
        expect(logs.map((l) => l.id).sort()).toEqual(
          ['id-2', 'remote-log'].sort(),
        );
        expect(logs).toContainEqual(otherLog);
      });

      it('takes a newer incoming card as it is, without changing updatedAt', async () => {
        const store = open();
        await store.saveReview(createCard('w1', NOW), ANSWER);
        const newer = {
          ...createCard('w1', NOW),
          reps: 7,
          updatedAt: '2026-04-01T00:00:00.000Z',
        };
        await store.importMerge(incomingSet({ cards: [newer] }));
        expect(await store.getCard('w1')).toEqual(newer);
      });

      it('adds outbox entries only for rows that changed', async () => {
        const store = open();
        await store.saveReview(createCard('w1', NOW), ANSWER);
        const before = await store.getOutbox();

        const same = await store.exportAll();
        const noChange = await store.importMerge(same);
        expect(noChange).toEqual(countRows(emptyProgressDataSet()));
        expect(await store.getOutbox()).toEqual(before);

        const counts = await store.importMerge(
          incomingSet({
            cards: same.cards,
            reviewLogs: same.reviewLogs,
            settings: [setting],
            wordReports: [report],
          }),
        );
        expect(counts.settings).toBe(1);
        expect(counts.wordReports).toBe(1);
        expect(counts.cards + counts.reviewLogs).toBe(0);
        const outbox = await store.getOutbox();
        expect(
          outbox.slice(before.length).map(({ table, key }) => ({ table, key })),
        ).toEqual([
          { table: 'wordReports', key: 'r1' },
          { table: 'settings', key: 'dailyGoal' },
        ]);
        expect(outbox).toHaveLength(before.length + 2);
      });
    });

    describe('sync', () => {
      const EARLIER = '2026-01-01T00:00:00.000Z';
      const LATER = '2026-04-01T00:00:00.000Z';
      const NO_COUNTS = countRows(emptyProgressDataSet());
      const remoteSet = (
        part: Partial<ProgressDataSet> = {},
      ): ProgressDataSet => ({ ...emptyProgressDataSet(), ...part });
      const remoteCard = (wordId: string, updatedAt: string, reps = 7) => ({
        ...createCard(wordId, NOW),
        reps,
        updatedAt,
      });
      const setting = (
        key: string,
        value: number,
        updatedAt: string,
      ): SettingRecord => ({ key, value, updatedAt });
      const keysOf = (entries: OutboxEntry[]) =>
        entries.map(({ table, key }) => ({ table, key }));
      const ackAll = async (store: ProgressStore): Promise<void> =>
        store.ackOutbox((await store.getOutbox()).map((entry) => entry.id));

      /** One row in every synced table, with a non-empty outbox. */
      const fill = async (store: ProgressStore): Promise<void> => {
        await store.saveReview(createCard('w1', NOW), ANSWER);
        await store.putLessonProgress({
          lessonId: 'l1',
          completedParts: ['a'],
          bestQuizScore: 50,
          completedAt: null,
        });
        await store.unlockAchievement('a1');
        await store.putRecordIfBetter('speed60', 5);
        await store.addWordReport('w1', 'note');
        await store.putSetting('theme', 'dark');
      };

      describe('applyRemote', () => {
        it('writes merged rows that differ from local and leaves the others untouched', async () => {
          const store = open();
          const { card: w1 } = await store.saveReview(
            createCard('w1', NOW),
            ANSWER,
          );
          await store.saveReview(createCard('w2', NOW), ANSWER);
          await store.putLessonProgress({
            lessonId: 'l1',
            completedParts: ['b'],
            bestQuizScore: 50,
            completedAt: null,
          });
          const newer = remoteCard('w2', LATER);
          const added = remoteCard('w3', EARLIER);

          const counts = await store.applyRemote(
            remoteSet({
              cards: [newer, added],
              lessonProgress: [
                {
                  lessonId: 'l1',
                  completedParts: ['a'],
                  bestQuizScore: 40,
                  completedAt: EARLIER,
                  updatedAt: EARLIER,
                },
              ],
            }),
            { pushLocalOnly: false },
          );

          expect(counts).toEqual({ ...NO_COUNTS, cards: 2, lessonProgress: 1 });
          expect(await store.getCard('w1')).toEqual(w1);
          expect(await store.getCard('w2')).toEqual(newer);
          expect(await store.getCard('w3')).toEqual(added);
          expect(await store.getLessonProgress('l1')).toEqual({
            lessonId: 'l1',
            completedParts: ['a', 'b'],
            bestQuizScore: 50,
            completedAt: EARLIER,
            updatedAt: NOW.toISOString(),
          });
          expect(await store.getReviewLogs()).toHaveLength(2);
        });

        it('writes new rows of every table', async () => {
          const source = open();
          await fill(source);
          const remote = await source.exportAll();

          const target = open({ uuid: sequenceUuid('other'), separate: true });
          const counts = await target.applyRemote(remote, {
            pushLocalOnly: false,
          });

          expect(counts).toEqual(countRows(remote));
          expect(Object.values(counts)).toEqual([1, 1, 1, 1, 1, 1, 1]);
          expect(await target.exportAll()).toEqual(remote);
          expect(await target.getOutbox()).toEqual([]);
        });

        it.each([true, false])(
          'changes nothing when a write fails (pushLocalOnly %s)',
          async (pushLocalOnly) => {
            const store = open();
            await fill(store);
            const before = await store.exportAll();
            const outbox = await store.getOutbox();
            const listener = vi.fn();
            store.subscribeWrites(listener);

            // A function cannot be stored; settings are the last table written.
            const unstorable = {
              ...setting('bad', 1, LATER),
              value: () => 1,
            } as unknown as SettingRecord;
            await expect(
              store.applyRemote(
                remoteSet({
                  cards: [remoteCard('w1', LATER), remoteCard('w9', LATER)],
                  settings: [unstorable],
                }),
                { pushLocalOnly },
              ),
            ).rejects.toThrow();

            expect(await store.exportAll()).toEqual(before);
            expect(await store.getOutbox()).toEqual(outbox);
            expect(listener).not.toHaveBeenCalled();
          },
        );

        it('adds outbox entries only for keys whose merged row differs from the incoming copy', async () => {
          const store = open();
          await store.saveReview(createCard('mine-newer', NOW), ANSWER);
          await store.saveReview(createCard('remote-newer', NOW), ANSWER);
          await store.saveReview(createCard('absent', NOW), ANSWER);
          await store.putRecordIfBetter('speed60', 20);
          await ackAll(store);

          const counts = await store.applyRemote(
            remoteSet({
              cards: [
                remoteCard('mine-newer', EARLIER),
                remoteCard('remote-newer', LATER),
                remoteCard('new', LATER),
              ],
              // Both sides contribute: value from local, updatedAt from incoming.
              records: [{ key: 'speed60', value: 10, updatedAt: LATER }],
            }),
            { pushLocalOnly: false },
          );

          expect(counts).toEqual({ ...NO_COUNTS, cards: 2, records: 1 });
          expect(await store.getRecord('speed60')).toEqual({
            key: 'speed60',
            value: 20,
            updatedAt: LATER,
          });
          expect(keysOf(await store.getOutbox())).toEqual([
            { table: 'cards', key: 'mine-newer' },
            { table: 'records', key: 'speed60' },
          ]);
        });

        it.each([true, false])(
          'an incoming set equal to local writes and queues nothing (pushLocalOnly %s)',
          async (pushLocalOnly) => {
            const store = open();
            await fill(store);
            await ackAll(store);
            const same = await store.exportAll();
            expect(await store.applyRemote(same, { pushLocalOnly })).toEqual(
              NO_COUNTS,
            );
            expect(await store.exportAll()).toEqual(same);
            expect(await store.getOutbox()).toEqual([]);
          },
        );

        it('queues local rows missing from incoming only with pushLocalOnly', async () => {
          const store = open();
          await fill(store);
          await ackAll(store);
          const { cards } = await store.exportAll();
          const remote = remoteSet({
            cards,
            settings: [setting('dailyGoal', 30, LATER)],
          });

          await store.applyRemote(remote, { pushLocalOnly: false });
          expect(await store.getOutbox()).toEqual([]);

          const counts = await store.applyRemote(remote, {
            pushLocalOnly: true,
          });
          expect(counts).toEqual(NO_COUNTS);
          expect(keysOf(await store.getOutbox())).toEqual([
            { table: 'reviewLogs', key: 'id-2' },
            { table: 'lessonProgress', key: 'l1' },
            { table: 'achievements', key: 'a1' },
            { table: 'records', key: 'speed60' },
            { table: 'wordReports', key: 'id-3' },
            { table: 'settings', key: 'theme' },
          ]);
        });
      });

      describe('outbox batches', () => {
        it('getOutboxBatch returns the oldest ids and the current rows of their distinct keys', async () => {
          const store = open();
          expect(await store.getOutboxBatch(10)).toEqual({
            ids: [],
            rows: emptyProgressDataSet(),
          });

          await store.putSetting('theme', 'light');
          await store.putSetting('theme', 'dark');
          const { card, log } = await store.saveReview(
            createCard('w1', NOW),
            ANSWER,
          );
          const theme = await store.putSetting('theme', 'system');
          const ids = (await store.getOutbox()).map((entry) => entry.id);
          expect(ids).toHaveLength(5);

          expect(await store.getOutboxBatch(3)).toEqual({
            ids: ids.slice(0, 3),
            rows: remoteSet({ settings: [theme], cards: [card] }),
          });
          expect(await store.getOutboxBatch(100)).toEqual({
            ids,
            rows: remoteSet({
              settings: [theme],
              cards: [card],
              reviewLogs: [log],
            }),
          });
          // Reading a batch removes nothing.
          expect(await store.getOutbox()).toHaveLength(5);
        });

        it('getOutboxBatch skips keys that have no row but still returns their ids', async () => {
          const store = open();
          const { log } = await store.saveReview(createCard('w1', NOW), ANSWER);
          await dropCard(store, 'w1');
          const ids = (await store.getOutbox()).map((entry) => entry.id);
          expect(await store.getOutboxBatch(10)).toEqual({
            ids,
            rows: remoteSet({ reviewLogs: [log] }),
          });
        });

        it('getOutboxBatch returns the current rows of every table', async () => {
          const store = open();
          await fill(store);
          const { rows } = await store.getOutboxBatch(100);
          expect(rows).toEqual(await store.exportAll());
        });

        it('ackOutbox removes exactly the given ids and keeps entries added later', async () => {
          const store = open();
          await store.putSetting('a', 1);
          await store.putSetting('b', 1);
          await store.putSetting('c', 1);
          const batch = await store.getOutboxBatch(2);
          // Written while the batch is being pushed, one of them for the same key.
          await store.putSetting('a', 2);

          await store.ackOutbox([...batch.ids, 9999]);
          expect(keysOf(await store.getOutbox())).toEqual([
            { table: 'settings', key: 'c' },
            { table: 'settings', key: 'a' },
          ]);

          await store.ackOutbox([]);
          expect(await store.getOutbox()).toHaveLength(2);

          // Ids are never reused, so a late second ack cannot drop new entries.
          await ackAll(store);
          await store.putSetting('d', 1);
          await store.ackOutbox(batch.ids);
          expect(keysOf(await store.getOutbox())).toEqual([
            { table: 'settings', key: 'd' },
          ]);
        });
      });

      describe('sync meta', () => {
        const cursor = (key: string) => ({ serverUpdatedAt: LATER, key });

        it('round-trips userId and per-table cursors and stays out of exportAll', async () => {
          const store = open();
          await fill(store);
          const before = await store.exportAll();
          expect(await store.getSyncMeta()).toEqual({
            userId: null,
            cursors: {},
          });

          await store.putSyncMeta({
            userId: 'user-1',
            cursors: { cards: cursor('w1') },
          });
          // Only the given fields and tables change.
          await store.putSyncMeta({ cursors: { reviewLogs: cursor('id-2') } });
          await store.putSyncMeta({ cursors: { cards: cursor('w5') } });
          expect(await store.getSyncMeta()).toEqual({
            userId: 'user-1',
            cursors: { cards: cursor('w5'), reviewLogs: cursor('id-2') },
          });
          expect(await store.exportAll()).toEqual(before);

          await store.putSyncMeta({ userId: null, cursors: { cards: null } });
          expect(await store.getSyncMeta()).toEqual({
            userId: null,
            cursors: { reviewLogs: cursor('id-2') },
          });
        });

        it('clearLocalData empties tables, outbox and sync meta, keeps deviceId and local settings', async () => {
          const store = open();
          await fill(store);
          await store.putLocalSetting('speechRate', 0.8);
          await store.putSyncMeta({
            userId: 'user-1',
            cursors: { cards: cursor('w1'), settings: cursor('theme') },
          });
          const { ids } = await store.getOutboxBatch(100);

          await store.clearLocalData();

          expect(await store.exportAll()).toEqual(emptyProgressDataSet());
          expect(await store.getOutbox()).toEqual([]);
          expect(await store.getSyncMeta()).toEqual({
            userId: null,
            cursors: {},
          });
          expect(await store.getDeviceId()).toBe('id-1');
          expect(await store.getLocalSetting('speechRate')).toBe(0.8);

          // The store still works, and old ids do not match new entries.
          await store.putSetting('theme', 'light');
          await store.ackOutbox(ids);
          expect(await store.getOutbox()).toHaveLength(1);
        });
      });

      describe('subscribeWrites', () => {
        it('fires once per committed write that added outbox entries, until unsubscribed', async () => {
          const store = open();
          const listener = vi.fn();
          const other = vi.fn();
          const unsubscribe = store.subscribeWrites(listener);
          store.subscribeWrites(other);

          const writes: (() => Promise<unknown>)[] = [
            () => store.saveReview(createCard('w1', NOW), ANSWER),
            () => store.logAnswer('w1', ANSWER),
            () => store.unlockAchievement('a1'),
            () => store.putRecordIfBetter('speed60', 5),
            () =>
              store.putLessonProgress({
                lessonId: 'l1',
                completedParts: ['a'],
                bestQuizScore: null,
                completedAt: null,
              }),
            () => store.putSetting('theme', 'dark'),
            async () =>
              store.resolveWordReport(
                (await store.addWordReport('w1', 'note')).id,
              ),
            () =>
              store.importMerge(
                remoteSet({
                  cards: [remoteCard('w2', LATER), remoteCard('w3', LATER)],
                }),
              ),
            () =>
              store.applyRemote(
                remoteSet({
                  cards: [remoteCard('w2', EARLIER), remoteCard('w3', EARLIER)],
                }),
                { pushLocalOnly: false },
              ),
          ];
          const calls: number[] = [];
          for (const write of writes) {
            listener.mockClear();
            await write();
            calls.push(listener.mock.calls.length);
          }
          // The seventh step makes two writes: add, then resolve.
          expect(calls).toEqual([1, 1, 1, 1, 1, 1, 2, 1, 1]);

          unsubscribe();
          listener.mockClear();
          other.mockClear();
          await store.putSetting('theme', 'light');
          expect(listener).not.toHaveBeenCalled();
          expect(other).toHaveBeenCalledTimes(1);
        });

        it('is told after the write is committed', async () => {
          const store = open();
          const seen: Promise<OutboxEntry[]>[] = [];
          store.subscribeWrites(() => seen.push(store.getOutbox()));
          await store.putSetting('theme', 'dark');
          expect(keysOf(await seen[0]!)).toEqual([
            { table: 'settings', key: 'theme' },
          ]);
        });

        it('does not fire for reads, no-op writes or failed writes', async () => {
          let n = 0;
          const store = open({ uuid: () => (n++ === 0 ? 'device' : 'dup') });
          await fill(store);
          const report = (await store.getWordReports())[0]!;
          await store.resolveWordReport(report.id);
          const same = await store.exportAll();
          const listener = vi.fn();
          store.subscribeWrites(listener);

          await store.exportAll();
          await store.getAllCards();
          await store.getOutbox();
          await store.getSyncMeta();
          const { ids } = await store.getOutboxBatch(1);

          await store.unlockAchievement('a1');
          await store.putRecordIfBetter('speed60', 1);
          await store.resolveWordReport(report.id);
          await store.importMerge(same);
          await store.applyRemote(same, { pushLocalOnly: true });
          // Written locally, but the server already has it.
          await store.applyRemote(
            remoteSet({ settings: [setting('dailyGoal', 30, LATER)] }),
            { pushLocalOnly: false },
          );
          await store.putLocalSetting('speechRate', 1);
          await store.putSyncMeta({ userId: 'user-1' });
          await store.ackOutbox(ids);
          await expect(
            store.saveReview(createCard('w1', NOW), ANSWER),
          ).rejects.toThrow();
          await store.clearLocalData();

          expect(listener).not.toHaveBeenCalled();
        });

        it('a failing listener neither rejects the write nor stops other listeners', async () => {
          const store = open();
          const logged = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined);
          const other = vi.fn();
          store.subscribeWrites(() => {
            throw new Error('listener failed');
          });
          store.subscribeWrites(other);
          try {
            await store.putSetting('theme', 'dark');
            expect(other).toHaveBeenCalledTimes(1);
            expect(logged).toHaveBeenCalledTimes(1);
          } finally {
            logged.mockRestore();
          }
        });
      });
    });
  });
}
