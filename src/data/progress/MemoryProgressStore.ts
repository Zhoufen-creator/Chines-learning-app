import type { SrsCard } from '../../lib/srs';
import type {
  CardRecord,
  LessonProgressInput,
  LessonProgressRecord,
  OutboxEntry,
  ProgressStore,
  ReviewAnswer,
  ReviewLogRecord,
  SyncedTable,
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

  async getOutbox(): Promise<OutboxEntry[]> {
    return this.outbox.map((entry) => ({ ...entry }));
  }
}
