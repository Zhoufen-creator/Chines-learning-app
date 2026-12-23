/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { ProgressDataSet } from '../../lib/merge';
import type { SrsCard } from '../../lib/srs';
import { DexieProgressStore } from './DexieProgressStore';
import { MemoryProgressStore } from './MemoryProgressStore';
import type {
  AchievementRecord,
  ApplyRemoteOptions,
  CardRecord,
  ImportCounts,
  LessonProgressInput,
  LessonProgressRecord,
  OutboxBatch,
  OutboxEntry,
  PersonalRecord,
  ProgressStore,
  ReviewAnswer,
  ReviewLogRecord,
  SettingRecord,
  SettingValue,
  SyncMeta,
  SyncMetaPatch,
  WordReportRecord,
} from './ProgressStore';

const ProgressContext = createContext<ProgressStore | null>(null);
/** Whether progress is saved on this device; true when there is no provider. */
const PersistenceContext = createContext<boolean>(true);

/** Opens the IndexedDB store; throws when IndexedDB does not exist. */
function openDexieStore(): ProgressStore {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB is not available');
  }
  return new DexieProgressStore();
}

/**
 * Uses the primary store once it opens. When it cannot be created or opened,
 * every call goes to an in-memory store instead, so pages keep working for the
 * session. Errors after a successful open still reach the caller.
 */
class FallbackProgressStore implements ProgressStore {
  private persistent = true;
  private readonly listeners = new Set<() => void>();
  private readonly active: Promise<ProgressStore>;

  constructor(open: () => ProgressStore) {
    let primary: ProgressStore | null;
    try {
      primary = open();
    } catch {
      primary = null;
    }
    if (primary === null) {
      this.persistent = false;
      this.active = Promise.resolve(new MemoryProgressStore());
      return;
    }
    const opened = primary;
    this.active = opened.getDeviceId().then(
      () => opened,
      () => {
        this.persistent = false;
        this.listeners.forEach((listener) => listener());
        return new MemoryProgressStore();
      },
    );
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly isPersistent = (): boolean => this.persistent;

  async getCard(wordId: string): Promise<CardRecord | undefined> {
    return (await this.active).getCard(wordId);
  }

  async getCards(wordIds: readonly string[]): Promise<CardRecord[]> {
    return (await this.active).getCards(wordIds);
  }

  async getDueCards(now: Date): Promise<CardRecord[]> {
    return (await this.active).getDueCards(now);
  }

  async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    return (await this.active).saveReview(card, answer);
  }

  async getAllCards(): Promise<CardRecord[]> {
    return (await this.active).getAllCards();
  }

  async getReviewLogs(): Promise<ReviewLogRecord[]> {
    return (await this.active).getReviewLogs();
  }

  async getReviewLogsSince(since: string): Promise<ReviewLogRecord[]> {
    return (await this.active).getReviewLogsSince(since);
  }

  async logAnswer(
    wordId: string,
    answer: ReviewAnswer,
  ): Promise<ReviewLogRecord> {
    return (await this.active).logAnswer(wordId, answer);
  }

  async getAchievements(): Promise<AchievementRecord[]> {
    return (await this.active).getAchievements();
  }

  async unlockAchievement(id: string): Promise<AchievementRecord> {
    return (await this.active).unlockAchievement(id);
  }

  async getRecord(key: string): Promise<PersonalRecord | undefined> {
    return (await this.active).getRecord(key);
  }

  async putRecordIfBetter(key: string, value: number): Promise<PersonalRecord> {
    return (await this.active).putRecordIfBetter(key, value);
  }

  async getLessonProgress(
    lessonId: string,
  ): Promise<LessonProgressRecord | undefined> {
    return (await this.active).getLessonProgress(lessonId);
  }

  async getAllLessonProgress(): Promise<LessonProgressRecord[]> {
    return (await this.active).getAllLessonProgress();
  }

  async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    return (await this.active).putLessonProgress(input);
  }

  async getSettings(): Promise<SettingRecord[]> {
    return (await this.active).getSettings();
  }

  async putSetting(key: string, value: SettingValue): Promise<SettingRecord> {
    return (await this.active).putSetting(key, value);
  }

  async getLocalSetting(key: string): Promise<SettingValue | undefined> {
    return (await this.active).getLocalSetting(key);
  }

  async putLocalSetting(key: string, value: SettingValue): Promise<void> {
    return (await this.active).putLocalSetting(key, value);
  }

  async addWordReport(wordId: string, note: string): Promise<WordReportRecord> {
    return (await this.active).addWordReport(wordId, note);
  }

  async getWordReports(): Promise<WordReportRecord[]> {
    return (await this.active).getWordReports();
  }

  async resolveWordReport(id: string): Promise<WordReportRecord | undefined> {
    return (await this.active).resolveWordReport(id);
  }

  async getDeviceId(): Promise<string> {
    return (await this.active).getDeviceId();
  }

  async getOutbox(): Promise<OutboxEntry[]> {
    return (await this.active).getOutbox();
  }

  async exportAll(): Promise<ProgressDataSet> {
    return (await this.active).exportAll();
  }

  async importMerge(incoming: ProgressDataSet): Promise<ImportCounts> {
    return (await this.active).importMerge(incoming);
  }

  async applyRemote(
    incoming: ProgressDataSet,
    options: ApplyRemoteOptions,
  ): Promise<ImportCounts> {
    return (await this.active).applyRemote(incoming, options);
  }

  async getOutboxBatch(limit: number): Promise<OutboxBatch> {
    return (await this.active).getOutboxBatch(limit);
  }

  async ackOutbox(ids: readonly number[]): Promise<void> {
    return (await this.active).ackOutbox(ids);
  }

  async getSyncMeta(): Promise<SyncMeta> {
    return (await this.active).getSyncMeta();
  }

  async putSyncMeta(patch: SyncMetaPatch): Promise<void> {
    return (await this.active).putSyncMeta(patch);
  }

  async clearLocalData(): Promise<void> {
    return (await this.active).clearLocalData();
  }

  /** Attaches once the store is known, still ahead of any write made after this call. */
  subscribeWrites(listener: () => void): () => void {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void this.active.then((store) => {
      if (!cancelled) unsubscribe = store.subscribeWrites(listener);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }
}

interface ProgressProviderProps {
  /** Override for tests; skips the IndexedDB store and the memory fallback. */
  store?: ProgressStore;
  /** Whether `store` saves to the device; only read together with `store`. */
  persistent?: boolean;
  /** Opens the primary store; defaults to Dexie. Tests use it to simulate failure. */
  open?: () => ProgressStore;
  children: ReactNode;
}

const NEVER_SUBSCRIBED = (): (() => void) => () => undefined;

/**
 * Creating the store never blocks rendering: when IndexedDB is missing or
 * fails to open, calls are served by a MemoryProgressStore and
 * `usePersistence()` turns false.
 */
export function ProgressProvider({
  store,
  persistent = true,
  open = openDexieStore,
  children,
}: ProgressProviderProps) {
  const [fallback] = useState(() =>
    store ? null : new FallbackProgressStore(open),
  );
  const livePersistent = useSyncExternalStore(
    fallback ? fallback.subscribe : NEVER_SUBSCRIBED,
    fallback ? fallback.isPersistent : () => persistent,
  );
  const value = store ?? fallback;
  return (
    <ProgressContext.Provider value={value}>
      <PersistenceContext.Provider value={livePersistent}>
        {children}
      </PersistenceContext.Provider>
    </ProgressContext.Provider>
  );
}

export function useProgress(): ProgressStore {
  const store = useContext(ProgressContext);
  if (!store) {
    throw new Error('useProgress must be used inside a ProgressProvider');
  }
  return store;
}

/** True when progress is saved on this device; false while using memory only. */
export function usePersistence(): boolean {
  return useContext(PersistenceContext);
}
