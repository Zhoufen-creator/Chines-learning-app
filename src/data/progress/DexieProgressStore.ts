import Dexie, { type EntityTable, type Table } from 'dexie';
import { mergeAll, type ProgressDataSet } from '../../lib/merge';
import type { SrsCard } from '../../lib/srs';
import {
  LOCAL_SETTING_PREFIX,
  SYNCED_TABLES,
  WriteListeners,
  countRows,
  keysByTable,
  outboxKeysOf,
  type SettingValue,
  type AchievementRecord,
  type ApplyRemoteOptions,
  type CardRecord,
  type ImportCounts,
  type LessonProgressInput,
  type LessonProgressRecord,
  type MetaRecord,
  type OutboxBatch,
  type OutboxEntry,
  type PersonalRecord,
  type ProgressStore,
  type ReviewAnswer,
  type ReviewLogRecord,
  type SettingRecord,
  type SyncCursor,
  type SyncMeta,
  type SyncMetaPatch,
  type SyncedTable,
  type WordReportRecord,
} from './ProgressStore';

export const DATABASE_NAME = 'hoc-tieng-trung';
export const SCHEMA_VERSION = 1;

const USER_ID_KEY = 'userId';
const cursorKey = (table: SyncedTable): string => `lastPulledAt:${table}`;
/** Meta keys of the sync meta, all device-only. */
const SYNC_META_KEYS = [USER_ID_KEY, ...SYNCED_TABLES.map(cursorKey)];

/** Reads a stored cursor; an unreadable one counts as missing, so the table is pulled in full. */
function parseCursor(value: SettingValue | undefined): SyncCursor | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<SyncCursor> | null;
    if (
      typeof parsed?.serverUpdatedAt === 'string' &&
      typeof parsed.key === 'string'
    ) {
      return { serverUpdatedAt: parsed.serverUpdatedAt, key: parsed.key };
    }
  } catch {
    // Not JSON: handled as missing.
  }
  return undefined;
}

function present<T>(rows: (T | undefined)[]): T[] {
  return rows.filter((row): row is T => row !== undefined);
}

/** Queues rows for the next push, inside the running transaction. */
type AddOutbox = (
  entries: { table: SyncedTable; key: string }[],
) => Promise<void>;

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
  private readonly writeListeners = new WriteListeners();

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

  /**
   * Runs `work` in one transaction over the given tables and the outbox. Every
   * outbox entry goes through here, so write listeners hear about it once the
   * transaction has committed.
   */
  private async write<T>(
    tables: Table[],
    work: (addOutbox: AddOutbox) => Promise<T>,
  ): Promise<T> {
    const { db } = this;
    let queued = false;
    const result = await db.transaction('rw', [...tables, db.outbox], () =>
      work(async (entries) => {
        if (entries.length === 0) return;
        await db.outbox.bulkAdd(entries);
        queued = true;
      }),
    );
    if (queued) this.writeListeners.notify();
    return result;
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
    await this.write([this.db.cards, this.db.reviewLogs], async (addOutbox) => {
      await this.db.cards.put(cardRecord);
      // `add` (not `put`) so a duplicate id fails and rolls everything back.
      await this.db.reviewLogs.add(log);
      await addOutbox([
        { table: 'cards', key: cardRecord.wordId },
        { table: 'reviewLogs', key: log.id },
      ]);
    });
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
    await this.write([this.db.reviewLogs], async (addOutbox) => {
      await this.db.reviewLogs.add(log);
      await addOutbox([{ table: 'reviewLogs', key: log.id }]);
    });
    return log;
  }

  async getAchievements(): Promise<AchievementRecord[]> {
    await this.ready;
    return this.db.achievements.toArray();
  }

  async unlockAchievement(id: string): Promise<AchievementRecord> {
    await this.ready;
    const updatedAt = this.now();
    return this.write([this.db.achievements], async (addOutbox) => {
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
      await addOutbox([{ table: 'achievements', key: id }]);
      return record;
    });
  }

  async getRecord(key: string): Promise<PersonalRecord | undefined> {
    await this.ready;
    return this.db.records.get(key);
  }

  async putRecordIfBetter(key: string, value: number): Promise<PersonalRecord> {
    await this.ready;
    const updatedAt = this.now();
    return this.write([this.db.records], async (addOutbox) => {
      const existing = await this.db.records.get(key);
      if (existing && existing.value >= value) {
        return existing;
      }
      const record: PersonalRecord = { key, value, updatedAt };
      await this.db.records.put(record);
      await addOutbox([{ table: 'records', key }]);
      return record;
    });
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
    await this.write([this.db.lessonProgress], async (addOutbox) => {
      await this.db.lessonProgress.put(record);
      await addOutbox([{ table: 'lessonProgress', key: record.lessonId }]);
    });
    return record;
  }

  async getSettings(): Promise<SettingRecord[]> {
    await this.ready;
    return this.db.settings.toArray();
  }

  async putSetting(key: string, value: SettingValue): Promise<SettingRecord> {
    await this.ready;
    const record: SettingRecord = { key, value, updatedAt: this.now() };
    await this.write([this.db.settings], async (addOutbox) => {
      await this.db.settings.put(record);
      await addOutbox([{ table: 'settings', key }]);
    });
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
    await this.write([this.db.wordReports], async (addOutbox) => {
      await this.db.wordReports.add(record);
      await addOutbox([{ table: 'wordReports', key: record.id }]);
    });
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
    return this.write([this.db.wordReports], async (addOutbox) => {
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
      await addOutbox([{ table: 'wordReports', key: id }]);
      return record;
    });
  }

  async getOutbox(): Promise<OutboxEntry[]> {
    await this.ready;
    return this.db.outbox.orderBy('id').toArray();
  }

  private syncedTables(): Table[] {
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

  /** Rows of the given keys that exist; keys with no row are left out. */
  private async readRows(
    entries: readonly { table: SyncedTable; key: string }[],
  ): Promise<ProgressDataSet> {
    const { db } = this;
    const keys = keysByTable(entries);
    return {
      cards: present(await db.cards.bulkGet(keys.cards)),
      reviewLogs: present(await db.reviewLogs.bulkGet(keys.reviewLogs)),
      lessonProgress: present(
        await db.lessonProgress.bulkGet(keys.lessonProgress),
      ),
      achievements: present(await db.achievements.bulkGet(keys.achievements)),
      records: present(await db.records.bulkGet(keys.records)),
      wordReports: present(await db.wordReports.bulkGet(keys.wordReports)),
      settings: present(await db.settings.bulkGet(keys.settings)),
    };
  }

  private async writeRows(rows: ProgressDataSet): Promise<void> {
    const { db } = this;
    await db.cards.bulkPut(rows.cards);
    await db.reviewLogs.bulkPut(rows.reviewLogs);
    await db.lessonProgress.bulkPut(rows.lessonProgress);
    await db.achievements.bulkPut(rows.achievements);
    await db.records.bulkPut(rows.records);
    await db.wordReports.bulkPut(rows.wordReports);
    await db.settings.bulkPut(rows.settings);
  }

  async importMerge(incoming: ProgressDataSet): Promise<ImportCounts> {
    await this.ready;
    return this.write(this.syncedTables(), async (addOutbox) => {
      const { changed } = mergeAll(await this.readAll(), incoming);
      await this.writeRows(changed);
      await addOutbox(outboxKeysOf(changed));
      return countRows(changed);
    });
  }

  async applyRemote(
    incoming: ProgressDataSet,
    { pushLocalOnly }: ApplyRemoteOptions,
  ): Promise<ImportCounts> {
    await this.ready;
    return this.write(this.syncedTables(), async (addOutbox) => {
      // Without pushLocalOnly no local-only row is read, so `toPush` has none.
      const local = pushLocalOnly
        ? await this.readAll()
        : await this.readRows(outboxKeysOf(incoming));
      const { changed, toPush } = mergeAll(local, incoming);
      await this.writeRows(changed);
      await addOutbox(outboxKeysOf(toPush));
      return countRows(changed);
    });
  }

  async getOutboxBatch(limit: number): Promise<OutboxBatch> {
    await this.ready;
    const { db } = this;
    return db.transaction(
      'r',
      [...this.syncedTables(), db.outbox],
      async () => {
        const entries = await db.outbox.orderBy('id').limit(limit).toArray();
        return {
          ids: entries.map((entry) => entry.id),
          rows: await this.readRows(entries),
        };
      },
    );
  }

  async ackOutbox(ids: readonly number[]): Promise<void> {
    await this.ready;
    await this.db.outbox.bulkDelete([...ids]);
  }

  async getSyncMeta(): Promise<SyncMeta> {
    await this.ready;
    const rows = present(await this.db.meta.bulkGet(SYNC_META_KEYS));
    const values = new Map(rows.map((row) => [row.key, row.value]));
    const userId = values.get(USER_ID_KEY);
    const cursors: SyncMeta['cursors'] = {};
    for (const table of SYNCED_TABLES) {
      const cursor = parseCursor(values.get(cursorKey(table)));
      if (cursor) cursors[table] = cursor;
    }
    return { userId: typeof userId === 'string' ? userId : null, cursors };
  }

  async putSyncMeta({ userId, cursors = {} }: SyncMetaPatch): Promise<void> {
    await this.ready;
    const puts: MetaRecord[] = [];
    const deletes: string[] = [];
    if (userId === null) deletes.push(USER_ID_KEY);
    else if (userId !== undefined)
      puts.push({ key: USER_ID_KEY, value: userId });
    for (const table of SYNCED_TABLES) {
      const cursor = cursors[table];
      const key = cursorKey(table);
      if (cursor === null) deletes.push(key);
      else if (cursor) puts.push({ key, value: JSON.stringify(cursor) });
    }
    const { meta } = this.db;
    await this.db.transaction('rw', meta, async () => {
      await meta.bulkPut(puts);
      await meta.bulkDelete(deletes);
    });
  }

  async clearLocalData(): Promise<void> {
    await this.ready;
    const { db } = this;
    const emptied = [...this.syncedTables(), db.outbox];
    await db.transaction('rw', [...emptied, db.meta], async () => {
      for (const table of emptied) await table.clear();
      await db.meta.bulkDelete(SYNC_META_KEYS);
    });
  }

  subscribeWrites(listener: () => void): () => void {
    return this.writeListeners.add(listener);
  }
}
