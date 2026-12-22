import Dexie, { type EntityTable } from 'dexie';
import { mergeAll, type ProgressDataSet } from '../../lib/merge';
import type { SrsCard } from '../../lib/srs';
import {
  LOCAL_SETTING_PREFIX,
  countRows,
  outboxKeysOf,
  type SettingValue,
  type AchievementRecord,
  type CardRecord,
  type ImportCounts,
  type LessonProgressInput,
  type LessonProgressRecord,
  type MetaRecord,
  type OutboxEntry,
  type PersonalRecord,
  type ProgressStore,
  type ReviewAnswer,
  type ReviewLogRecord,
  type SettingRecord,
  type SyncedTable,
  type WordReportRecord,
} from './ProgressStore';

export const DATABASE_NAME = 'hoc-tieng-trung';
export const SCHEMA_VERSION = 1;

export interface DexieProgressStoreOptions {
  /** Database name; tests pass a unique one. */
  name?: string;
  /** Device clock; defaults to the real clock. */
  clock?: () => Date;
  /** UUID generator; defaults to `crypto.randomUUID`. */
  uuid?: () => string;
}

class ProgressDatabase extends Dexie {
  cards!: EntityTable<CardRecord, 'wordId'>;
  reviewLogs!: EntityTable<ReviewLogRecord, 'id'>;
  lessonProgress!: EntityTable<LessonProgressRecord, 'lessonId'>;
  achievements!: EntityTable<AchievementRecord, 'id'>;
  records!: EntityTable<PersonalRecord, 'key'>;
  wordReports!: EntityTable<WordReportRecord, 'id'>;
  settings!: EntityTable<SettingRecord, 'key'>;
  outbox!: EntityTable<OutboxEntry, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(name: string) {
    super(name);
    this.version(SCHEMA_VERSION).stores({
      cards: 'wordId, due',
      reviewLogs: 'id, wordId, at',
      lessonProgress: 'lessonId',
      achievements: 'id',
      records: 'key',
      wordReports: 'id',
      settings: 'key',
      outbox: '++id',
      meta: 'key',
    });
  }
}

export class DexieProgressStore implements ProgressStore {
  private readonly db: ProgressDatabase;
  private readonly clock: () => Date;
  private readonly uuid: () => string;
  private readonly ready: Promise<string>;

  constructor(options: DexieProgressStoreOptions = {}) {
    this.db = new ProgressDatabase(options.name ?? DATABASE_NAME);
    this.clock = options.clock ?? (() => new Date());
    this.uuid = options.uuid ?? (() => crypto.randomUUID());
    this.ready = this.initialise();
    // Failures surface through the methods; never as an unhandled rejection.
    this.ready.catch(() => undefined);
  }

  /** Writes meta schemaVersion and deviceId on first open; returns the deviceId. */
  private initialise(): Promise<string> {
    return this.db.transaction('rw', this.db.meta, async () => {
      const existing = await this.db.meta.get('deviceId');
      if (existing && typeof existing.value === 'string') {
        return existing.value;
      }
      const deviceId = this.uuid();
      await this.db.meta.bulkPut([
        { key: 'schemaVersion', value: SCHEMA_VERSION },
        { key: 'deviceId', value: deviceId },
      ]);
      return deviceId;
    });
  }

  private now(): string {
    return this.clock().toISOString();
  }

  private outboxEntry(
    table: SyncedTable,
    key: string,
  ): Omit<OutboxEntry, 'id'> {
    return { table, key };
  }

  /** Releases the connection (used by tests before deleting the database). */
  close(): void {
    this.db.close();
  }

  async getDeviceId(): Promise<string> {
    return this.ready;
  }

  async getCard(wordId: string): Promise<CardRecord | undefined> {
    await this.ready;
    return this.db.cards.get(wordId);
  }

  async getCards(wordIds: readonly string[]): Promise<CardRecord[]> {
    await this.ready;
    const found = await this.db.cards.bulkGet([...wordIds]);
    return found.filter((card): card is CardRecord => card !== undefined);
  }

  async getDueCards(now: Date): Promise<CardRecord[]> {
    await this.ready;
    return this.db.cards.where('due').belowOrEqual(now.toISOString()).toArray();
  }

  async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    const deviceId = await this.ready;
    const updatedAt = this.now();
    const cardRecord: CardRecord = { ...card, updatedAt };
    const log: ReviewLogRecord = {
      id: this.uuid(),
      wordId: card.wordId,
      game: answer.game,
      correct: answer.correct,
      rating: answer.rating,
      xp: answer.xp,
      at: updatedAt,
      deviceId,
      updatedAt,
    };
    await this.db.transaction(
      'rw',
      [this.db.cards, this.db.reviewLogs, this.db.outbox],
      async () => {
        await this.db.cards.put(cardRecord);
        // `add` (not `put`) so a duplicate id fails and rolls everything back.
        await this.db.reviewLogs.add(log);
        await this.db.outbox.bulkAdd([
          this.outboxEntry('cards', cardRecord.wordId),
          this.outboxEntry('reviewLogs', log.id),
        ]);
      },
    );
    return { card: cardRecord, log };
  }

  async getAllCards(): Promise<CardRecord[]> {
    await this.ready;
    return this.db.cards.toArray();
  }

  async getReviewLogs(): Promise<ReviewLogRecord[]> {
    await this.ready;
    return this.db.reviewLogs.orderBy('at').toArray();
  }

  async getReviewLogsSince(since: string): Promise<ReviewLogRecord[]> {
    await this.ready;
    return this.db.reviewLogs.where('at').aboveOrEqual(since).toArray();
  }

  async logAnswer(
    wordId: string,
    answer: ReviewAnswer,
  ): Promise<ReviewLogRecord> {
    const deviceId = await this.ready;
    const updatedAt = this.now();
    const log: ReviewLogRecord = {
      id: this.uuid(),
      wordId,
      game: answer.game,
      correct: answer.correct,
      rating: answer.rating,
      xp: answer.xp,
      at: updatedAt,
      deviceId,
      updatedAt,
    };
    await this.db.transaction(
      'rw',
      [this.db.reviewLogs, this.db.outbox],
      async () => {
        await this.db.reviewLogs.add(log);
        await this.db.outbox.add(this.outboxEntry('reviewLogs', log.id));
      },
    );
    return log;
  }

  async getAchievements(): Promise<AchievementRecord[]> {
    await this.ready;
    return this.db.achievements.toArray();
  }

  async unlockAchievement(id: string): Promise<AchievementRecord> {
    await this.ready;
    const updatedAt = this.now();
    return this.db.transaction(
      'rw',
      [this.db.achievements, this.db.outbox],
      async () => {
        const existing = await this.db.achievements.get(id);
        if (existing) {
          return existing;
        }
        const record: AchievementRecord = {
          id,
          unlockedAt: updatedAt,
          updatedAt,
        };
        await this.db.achievements.add(record);
        await this.db.outbox.add(this.outboxEntry('achievements', id));
        return record;
      },
    );
  }

  async getRecord(key: string): Promise<PersonalRecord | undefined> {
    await this.ready;
    return this.db.records.get(key);
  }

  async putRecordIfBetter(key: string, value: number): Promise<PersonalRecord> {
    await this.ready;
    const updatedAt = this.now();
    return this.db.transaction(
      'rw',
      [this.db.records, this.db.outbox],
      async () => {
        const existing = await this.db.records.get(key);
        if (existing && existing.value >= value) {
          return existing;
        }
        const record: PersonalRecord = { key, value, updatedAt };
        await this.db.records.put(record);
        await this.db.outbox.add(this.outboxEntry('records', key));
        return record;
      },
    );
  }

  async getLessonProgress(
    lessonId: string,
  ): Promise<LessonProgressRecord | undefined> {
    await this.ready;
    return this.db.lessonProgress.get(lessonId);
  }

  async getAllLessonProgress(): Promise<LessonProgressRecord[]> {
    await this.ready;
    return this.db.lessonProgress.toArray();
  }

  async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    await this.ready;
    const record: LessonProgressRecord = {
      lessonId: input.lessonId,
      completedParts: [...input.completedParts],
      bestQuizScore: input.bestQuizScore,
      completedAt: input.completedAt,
      updatedAt: this.now(),
    };
    await this.db.transaction(
      'rw',
      [this.db.lessonProgress, this.db.outbox],
      async () => {
        await this.db.lessonProgress.put(record);
        await this.db.outbox.add(
          this.outboxEntry('lessonProgress', record.lessonId),
        );
      },
    );
    return record;
  }

  async getSettings(): Promise<SettingRecord[]> {
    await this.ready;
    return this.db.settings.toArray();
  }

  async putSetting(key: string, value: SettingValue): Promise<SettingRecord> {
    await this.ready;
    const record: SettingRecord = { key, value, updatedAt: this.now() };
    await this.db.transaction(
      'rw',
      [this.db.settings, this.db.outbox],
      async () => {
        await this.db.settings.put(record);
        await this.db.outbox.add(this.outboxEntry('settings', key));
      },
    );
    return record;
  }

  async getLocalSetting(key: string): Promise<SettingValue | undefined> {
    await this.ready;
    return (await this.db.meta.get(LOCAL_SETTING_PREFIX + key))?.value;
  }

  async putLocalSetting(key: string, value: SettingValue): Promise<void> {
    await this.ready;
    await this.db.meta.put({ key: LOCAL_SETTING_PREFIX + key, value });
  }

  async addWordReport(wordId: string, note: string): Promise<WordReportRecord> {
    await this.ready;
    const at = this.now();
    const record: WordReportRecord = {
      id: this.uuid(),
      wordId,
      note,
      at,
      resolved: false,
      updatedAt: at,
    };
    await this.db.transaction(
      'rw',
      [this.db.wordReports, this.db.outbox],
      async () => {
        await this.db.wordReports.add(record);
        await this.db.outbox.add(this.outboxEntry('wordReports', record.id));
      },
    );
    return record;
  }

  async getWordReports(): Promise<WordReportRecord[]> {
    await this.ready;
    const all = await this.db.wordReports.toArray();
    return all.sort(
      (a, b) =>
        (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) ||
        (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
    );
  }

  async resolveWordReport(id: string): Promise<WordReportRecord | undefined> {
    await this.ready;
    const updatedAt = this.now();
    return this.db.transaction(
      'rw',
      [this.db.wordReports, this.db.outbox],
      async () => {
        const existing = await this.db.wordReports.get(id);
        if (!existing || existing.resolved) {
          return existing;
        }
        const record: WordReportRecord = {
          ...existing,
          resolved: true,
          updatedAt,
        };
        await this.db.wordReports.put(record);
        await this.db.outbox.add(this.outboxEntry('wordReports', id));
        return record;
      },
    );
  }

  async getOutbox(): Promise<OutboxEntry[]> {
    await this.ready;
    return this.db.outbox.orderBy('id').toArray();
  }

  private syncedTables() {
    const { db } = this;
    return [
      db.cards,
      db.reviewLogs,
      db.lessonProgress,
      db.achievements,
      db.records,
      db.wordReports,
      db.settings,
    ];
  }

  private readAll(): Promise<ProgressDataSet> {
    const { db } = this;
    return Promise.all([
      db.cards.toArray(),
      db.reviewLogs.toArray(),
      db.lessonProgress.toArray(),
      db.achievements.toArray(),
      db.records.toArray(),
      db.wordReports.toArray(),
      db.settings.toArray(),
    ]).then(
      ([
        cards,
        reviewLogs,
        lessonProgress,
        achievements,
        records,
        wordReports,
        settings,
      ]) => ({
        cards,
        reviewLogs,
        lessonProgress,
        achievements,
        records,
        wordReports,
        settings,
      }),
    );
  }

  async exportAll(): Promise<ProgressDataSet> {
    await this.ready;
    return this.db.transaction('r', this.syncedTables(), () => this.readAll());
  }

  async importMerge(incoming: ProgressDataSet): Promise<ImportCounts> {
    await this.ready;
    const { db } = this;
    return db.transaction(
      'rw',
      [...this.syncedTables(), db.outbox],
      async () => {
        const local = await this.readAll();
        const { changed } = mergeAll(local, incoming);
        await db.cards.bulkPut(changed.cards);
        await db.reviewLogs.bulkPut(changed.reviewLogs);
        await db.lessonProgress.bulkPut(changed.lessonProgress);
        await db.achievements.bulkPut(changed.achievements);
        await db.records.bulkPut(changed.records);
        await db.wordReports.bulkPut(changed.wordReports);
        await db.settings.bulkPut(changed.settings);
        await db.outbox.bulkAdd(
          outboxKeysOf(changed).map(({ table, key }) =>
            this.outboxEntry(table, key),
          ),
        );
        return countRows(changed);
      },
    );
  }
}
