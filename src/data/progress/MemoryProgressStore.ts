import { mergeAll, type ProgressDataSet } from '../../lib/merge';
import type { SrsCard } from '../../lib/srs';
import {
  countRows,
  outboxKeysOf,
  type SettingValue,
  type AchievementRecord,
  type CardRecord,
  type ImportCounts,
  type LessonProgressInput,
  type LessonProgressRecord,
  type OutboxEntry,
  type PersonalRecord,
  type ProgressStore,
  type ReviewAnswer,
  type ReviewLogRecord,
  type SettingRecord,
  type SyncedTable,
  type WordReportRecord,
} from './ProgressStore';

export interface MemoryProgressStoreOptions {
  /** Device clock; defaults to the real clock. */
  clock?: () => Date;
  /** UUID generator; defaults to `crypto.randomUUID`. */
  uuid?: () => string;
  /** Rows present from the start (no outbox entries are made for them). */
  cards?: readonly CardRecord[];
  lessonProgress?: readonly LessonProgressRecord[];
}

/**
 * ProgressStore kept in memory only. Same `updatedAt` and outbox behaviour as
 * DexieProgressStore; used when IndexedDB is unavailable and as a test double.
 */
export class MemoryProgressStore implements ProgressStore {
  protected readonly cards = new Map<string, CardRecord>();
  protected readonly reviewLogs = new Map<string, ReviewLogRecord>();
  protected readonly lessonProgress = new Map<string, LessonProgressRecord>();
  protected readonly achievements = new Map<string, AchievementRecord>();
  protected readonly records = new Map<string, PersonalRecord>();
  protected readonly wordReports = new Map<string, WordReportRecord>();
  protected readonly settings = new Map<string, SettingRecord>();
  /** Device-only settings; the counterpart of `local:` rows in Dexie `meta`. */
  private readonly localSettings = new Map<string, SettingValue>();
  private readonly outbox: OutboxEntry[] = [];
  private nextOutboxId = 1;
  private readonly clock: () => Date;
  private readonly uuid: () => string;
  private readonly deviceId: string;

  constructor(options: MemoryProgressStoreOptions = {}) {
    this.clock = options.clock ?? (() => new Date());
    this.uuid = options.uuid ?? (() => crypto.randomUUID());
    this.deviceId = this.uuid();
    for (const card of options.cards ?? []) {
      this.cards.set(card.wordId, { ...card });
    }
    for (const record of options.lessonProgress ?? []) {
      this.lessonProgress.set(record.lessonId, {
        ...record,
        completedParts: [...record.completedParts],
      });
    }
  }

  private now(): string {
    return this.clock().toISOString();
  }

  private addOutbox(table: SyncedTable, key: string): void {
    this.outbox.push({ id: this.nextOutboxId++, table, key });
  }

  async getDeviceId(): Promise<string> {
    return this.deviceId;
  }

  async getCard(wordId: string): Promise<CardRecord | undefined> {
    const card = this.cards.get(wordId);
    return card ? { ...card } : undefined;
  }

  async getCards(wordIds: readonly string[]): Promise<CardRecord[]> {
    return wordIds.flatMap((id) => {
      const card = this.cards.get(id);
      return card ? [{ ...card }] : [];
    });
  }

  async getDueCards(now: Date): Promise<CardRecord[]> {
    const limit = now.toISOString();
    return [...this.cards.values()]
      .filter((card) => card.due <= limit)
      .sort(
        (a, b) =>
          (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) ||
          (a.wordId < b.wordId ? -1 : a.wordId > b.wordId ? 1 : 0),
      )
      .map((card) => ({ ...card }));
  }

  async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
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
      deviceId: this.deviceId,
      updatedAt,
    };
    // Checked before any write so a failure leaves everything unchanged.
    if (this.reviewLogs.has(log.id)) {
      throw new Error(`Review log ${log.id} already exists`);
    }
    this.cards.set(cardRecord.wordId, cardRecord);
    this.reviewLogs.set(log.id, log);
    this.addOutbox('cards', cardRecord.wordId);
    this.addOutbox('reviewLogs', log.id);
    return { card: { ...cardRecord }, log: { ...log } };
  }

  async getAllCards(): Promise<CardRecord[]> {
    return [...this.cards.values()].map((card) => ({ ...card }));
  }

  private sortedLogs(): ReviewLogRecord[] {
    return [...this.reviewLogs.values()]
      .sort(
        (a, b) =>
          (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )
      .map((log) => ({ ...log }));
  }

  async getReviewLogs(): Promise<ReviewLogRecord[]> {
    return this.sortedLogs();
  }

  async getReviewLogsSince(since: string): Promise<ReviewLogRecord[]> {
    return this.sortedLogs().filter((log) => log.at >= since);
  }

  async logAnswer(
    wordId: string,
    answer: ReviewAnswer,
  ): Promise<ReviewLogRecord> {
    const updatedAt = this.now();
    const log: ReviewLogRecord = {
      id: this.uuid(),
      wordId,
      game: answer.game,
      correct: answer.correct,
      rating: answer.rating,
      xp: answer.xp,
      at: updatedAt,
      deviceId: this.deviceId,
      updatedAt,
    };
    if (this.reviewLogs.has(log.id)) {
      throw new Error(`Review log ${log.id} already exists`);
    }
    this.reviewLogs.set(log.id, log);
    this.addOutbox('reviewLogs', log.id);
    return { ...log };
  }

  async getAchievements(): Promise<AchievementRecord[]> {
    return [...this.achievements.values()].map((record) => ({ ...record }));
  }

  async unlockAchievement(id: string): Promise<AchievementRecord> {
    const existing = this.achievements.get(id);
    if (existing) {
      return { ...existing };
    }
    const updatedAt = this.now();
    const record: AchievementRecord = { id, unlockedAt: updatedAt, updatedAt };
    this.achievements.set(id, record);
    this.addOutbox('achievements', id);
    return { ...record };
  }

  async getRecord(key: string): Promise<PersonalRecord | undefined> {
    const record = this.records.get(key);
    return record ? { ...record } : undefined;
  }

  async putRecordIfBetter(key: string, value: number): Promise<PersonalRecord> {
    const existing = this.records.get(key);
    if (existing && existing.value >= value) {
      return { ...existing };
    }
    const record: PersonalRecord = { key, value, updatedAt: this.now() };
    this.records.set(key, record);
    this.addOutbox('records', key);
    return { ...record };
  }

  async getLessonProgress(
    lessonId: string,
  ): Promise<LessonProgressRecord | undefined> {
    const record = this.lessonProgress.get(lessonId);
    return record
      ? { ...record, completedParts: [...record.completedParts] }
      : undefined;
  }

  async getAllLessonProgress(): Promise<LessonProgressRecord[]> {
    return [...this.lessonProgress.values()].map((record) => ({
      ...record,
      completedParts: [...record.completedParts],
    }));
  }

  async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    const record: LessonProgressRecord = {
      lessonId: input.lessonId,
      completedParts: [...input.completedParts],
      bestQuizScore: input.bestQuizScore,
      completedAt: input.completedAt,
      updatedAt: this.now(),
    };
    this.lessonProgress.set(record.lessonId, record);
    this.addOutbox('lessonProgress', record.lessonId);
    return { ...record, completedParts: [...record.completedParts] };
  }

  async getSettings(): Promise<SettingRecord[]> {
    return [...this.settings.values()].map((record) => ({ ...record }));
  }

  async putSetting(key: string, value: SettingValue): Promise<SettingRecord> {
    const record: SettingRecord = { key, value, updatedAt: this.now() };
    this.settings.set(key, record);
    this.addOutbox('settings', key);
    return { ...record };
  }

  async getLocalSetting(key: string): Promise<SettingValue | undefined> {
    return this.localSettings.get(key);
  }

  async putLocalSetting(key: string, value: SettingValue): Promise<void> {
    this.localSettings.set(key, value);
  }

  async addWordReport(wordId: string, note: string): Promise<WordReportRecord> {
    const at = this.now();
    const record: WordReportRecord = {
      id: this.uuid(),
      wordId,
      note,
      at,
      resolved: false,
      updatedAt: at,
    };
    if (this.wordReports.has(record.id)) {
      throw new Error(`Word report ${record.id} already exists`);
    }
    this.wordReports.set(record.id, record);
    this.addOutbox('wordReports', record.id);
    return { ...record };
  }

  async getWordReports(): Promise<WordReportRecord[]> {
    return [...this.wordReports.values()]
      .sort(
        (a, b) =>
          (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) ||
          (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      )
      .map((record) => ({ ...record }));
  }

  async resolveWordReport(id: string): Promise<WordReportRecord | undefined> {
    const existing = this.wordReports.get(id);
    if (!existing || existing.resolved) {
      return existing ? { ...existing } : undefined;
    }
    const record: WordReportRecord = {
      ...existing,
      resolved: true,
      updatedAt: this.now(),
    };
    this.wordReports.set(id, record);
    this.addOutbox('wordReports', id);
    return { ...record };
  }

  async getOutbox(): Promise<OutboxEntry[]> {
    return this.outbox.map((entry) => ({ ...entry }));
  }

  async exportAll(): Promise<ProgressDataSet> {
    return structuredClone(this.snapshot());
  }

  private snapshot(): ProgressDataSet {
    return {
      cards: [...this.cards.values()],
      reviewLogs: [...this.reviewLogs.values()],
      lessonProgress: [...this.lessonProgress.values()],
      achievements: [...this.achievements.values()],
      records: [...this.records.values()],
      wordReports: [...this.wordReports.values()],
      settings: [...this.settings.values()],
    };
  }

  async importMerge(incoming: ProgressDataSet): Promise<ImportCounts> {
    // Everything that can fail runs first, on copies; the writes below cannot throw.
    const { changed } = mergeAll(this.snapshot(), structuredClone(incoming));
    const keys = outboxKeysOf(changed);
    for (const row of changed.cards) this.cards.set(row.wordId, row);
    for (const row of changed.reviewLogs) this.reviewLogs.set(row.id, row);
    for (const row of changed.lessonProgress) {
      this.lessonProgress.set(row.lessonId, row);
    }
    for (const row of changed.achievements) this.achievements.set(row.id, row);
    for (const row of changed.records) this.records.set(row.key, row);
    for (const row of changed.wordReports) this.wordReports.set(row.id, row);
    for (const row of changed.settings) this.settings.set(row.key, row);
    for (const { table, key } of keys) this.addOutbox(table, key);
    return countRows(changed);
  }
}
