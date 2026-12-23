import {
  SYNCED_TABLES,
  type ImportCounts,
  type ProgressStore,
  type SyncCursor,
  type SyncMetaPatch,
  type SyncedTable,
} from '../data/progress/ProgressStore';
import { emptyProgressDataSet, type ProgressDataSet } from '../lib/merge';
import {
  RemoteError,
  type RemoteErrorKind,
  type RemoteGateway,
} from './remote';

export const PULL_PAGE_SIZE = 500;
export const PUSH_BATCH_SIZE = 200;
/**
 * Every pull starts this much before the stored cursor. The server stamps a row with the start
 * of its transaction, so a slow one can commit behind a cursor that has already moved past it.
 */
export const PULL_OVERLAP_MS = 2 * 60 * 1000;
export const WRITE_DELAY_MS = 3000;
export const RETRY_MIN_MS = 5000;
export const RETRY_MAX_MS = 5 * 60 * 1000;

export type SyncStatus =
  | { state: 'signedOut' }
  | { state: 'offline' }
  | { state: 'syncing' }
  /** `at` is the device time (ISO) at which the sync finished. */
  | { state: 'synced'; at: string }
  | { state: 'error'; kind: RemoteErrorKind };

export type TimerId = ReturnType<typeof globalThis.setTimeout>;

export interface SyncTimers {
  setTimeout(callback: () => void, ms: number): TimerId;
  clearTimeout(id: TimerId): void;
}

export interface SyncEngineOptions {
  store: ProgressStore;
  remote: RemoteGateway;
  /** Called on every status change. */
  onStatus?: (status: SyncStatus) => void;
  /** Called after pulled rows changed the local store, with the rows written per table. */
  onRemoteWrite?: (counts: ImportCounts) => void;
  /** Device clock; defaults to the real clock. */
  clock?: () => Date;
  timers?: SyncTimers;
  /** Defaults to `navigator.onLine`. */
  isOnline?: () => boolean;
  /** Defaults to `document.visibilityState === 'visible'`. */
  isVisible?: () => boolean;
  /** Source of `online`, `offline` and `visibilitychange`; defaults to `window` (all reach it). */
  events?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
}

/** One series of runs for one user. Cancelling it takes away every further effect. */
interface Session {
  readonly userId: string;
  cancelled: boolean;
  /** A sync was requested while a run was active. */
  again: boolean;
  done: Promise<void>;
}

/** Unwinds a run whose session was cancelled; never leaves the engine. */
class CancelledError extends Error {}

const defaultTimers: SyncTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

/** Whole seconds as epoch ms, and the fraction as text: Date alone would cut microseconds. */
function splitTime(text: string): { seconds: number; fraction: string } {
  const fraction = /\.(\d+)/.exec(text)?.[1] ?? '';
  return {
    seconds: Date.parse(text.replace(/\.\d+/, '')),
    fraction: fraction.padEnd(9, '0'),
  };
}

/** Whether `next` is a later position than `current`. */
function isAhead(next: SyncCursor, current: SyncCursor | undefined): boolean {
  if (!current) return true;
  const a = splitTime(next.serverUpdatedAt);
  const b = splitTime(current.serverUpdatedAt);
  // An unreadable stored cursor would otherwise never be replaced.
  if (Number.isNaN(b.seconds)) return true;
  if (a.seconds !== b.seconds) return a.seconds > b.seconds;
  if (a.fraction !== b.fraction) return a.fraction > b.fraction;
  return next.key > current.key;
}

/** Where a pull starts for a stored cursor; an unreadable cursor reads from the start. */
function overlapStart(cursor: SyncCursor | undefined): SyncCursor | null {
  const time = cursor ? Date.parse(cursor.serverUpdatedAt) : Number.NaN;
  if (Number.isNaN(time)) return null;
  return {
    serverUpdatedAt: new Date(time - PULL_OVERLAP_MS).toISOString(),
    key: '',
  };
}

/** Sync meta patch that sets every table: tables without a cursor lose the stored one. */
export function wholeMeta(
  userId: string | null,
  cursors: Partial<Record<SyncedTable, SyncCursor>>,
): SyncMetaPatch {
  const patch: Partial<Record<SyncedTable, SyncCursor | null>> = {};
  for (const table of SYNCED_TABLES) patch[table] = cursors[table] ?? null;
  return { userId, cursors: patch };
}

/**
 * Keeps the ProgressStore and the account in step: pull and merge first, then push the outbox.
 * It works in the background and never rejects; what goes wrong is reported through `onStatus`.
 */
export class SyncEngine {
  private readonly store: ProgressStore;
  private readonly remote: RemoteGateway;
  private readonly onStatus: (status: SyncStatus) => void;
  private readonly onRemoteWrite: (counts: ImportCounts) => void;
  private readonly clock: () => Date;
  private readonly timers: SyncTimers;
  private readonly isOnline: () => boolean;
  private readonly isVisible: () => boolean;
  private readonly events: NonNullable<SyncEngineOptions['events']>;

  private userId: string | null = null;
  private session: Session | null = null;
  /** Settles when the store write that is in flight (if any) has finished; never rejects. */
  private pendingWrite: Promise<unknown> = Promise.resolve();
  /** Settles when the last user change is complete; runs wait for it. Never rejects. */
  private transition: Promise<void> = Promise.resolve();
  private writeTimer: TimerId | undefined;
  private retryTimer: TimerId | undefined;
  private failures = 0;
  /** Counts local writes, to tell whether one happened while the outbox was being read. */
  private writeCount = 0;
  private unsubscribeWrites: (() => void) | undefined;

  constructor(options: SyncEngineOptions) {
    this.store = options.store;
    this.remote = options.remote;
    this.onStatus = options.onStatus ?? (() => undefined);
    this.onRemoteWrite = options.onRemoteWrite ?? (() => undefined);
    this.clock = options.clock ?? (() => new Date());
    this.timers = options.timers ?? defaultTimers;
    this.isOnline = options.isOnline ?? (() => navigator.onLine);
    this.isVisible =
      options.isVisible ?? (() => document.visibilityState === 'visible');
    this.events = options.events ?? window;
  }

  /**
   * Start syncing for a user, or stop with null. Signing out also clears the user and the
   * cursors in the sync meta; null before there was a user changes nothing. Repeating the
   * current user does nothing.
   *
   * Resolves, without waiting for the first sync, once the previous user's run can no longer
   * write to the store and the sync meta is cleared. Never rejects.
   */
  setUser(user: { id: string } | null): Promise<void> {
    const nextId = user?.id ?? null;
    if (nextId !== this.userId) {
      this.stop();
      this.userId = nextId;
      if (nextId === null) {
        this.enqueue(() => this.store.putSyncMeta(wholeMeta(null, {})));
      } else {
        this.start();
      }
    }
    if (nextId === null) this.report({ state: 'signedOut' });
    return this.transition;
  }

  /**
   * Sync now. Resolves when the sync, and a follow-up run if one was active already, has ended,
   * whether it worked or not. Does nothing while signed out.
   */
  syncNow(): Promise<void> {
    const { userId } = this;
    if (userId === null) return Promise.resolve();
    if (this.session) {
      this.session.again = true;
      return this.session.done;
    }
    const session: Session = {
      userId,
      cancelled: false,
      again: false,
      done: Promise.resolve(),
    };
    // Set before the first run starts, so a request made from a status listener collapses too.
    this.session = session;
    session.done = this.runSession(session);
    return session.done;
  }

  /**
   * Stop without signing out: listeners and timers go, the sync meta stays. A later `setUser`
   * starts again. Resolves once no run can write any more.
   */
  dispose(): Promise<void> {
    this.stop();
    this.userId = null;
    return this.transition;
  }

  private start(): void {
    this.unsubscribeWrites = this.store.subscribeWrites(this.handleWrite);
    this.events.addEventListener('online', this.handleOnline);
    this.events.addEventListener('offline', this.handleOffline);
    this.events.addEventListener('visibilitychange', this.handleVisibility);
    void this.syncNow();
  }

  /** Cancel the runs, timers and listeners of the current user. */
  private stop(): void {
    if (this.session) this.session.cancelled = true;
    this.session = null;
    this.cancelWriteTimer();
    this.cancelRetryTimer();
    this.failures = 0;
    this.unsubscribeWrites?.();
    this.unsubscribeWrites = undefined;
    this.events.removeEventListener('online', this.handleOnline);
    this.events.removeEventListener('offline', this.handleOffline);
    this.events.removeEventListener('visibilitychange', this.handleVisibility);
    // A cancelled run starts no new store write, so only the one in flight matters. A remote
    // call in flight is not waited for: its result is dropped.
    const { pendingWrite } = this;
    this.enqueue(() => pendingWrite);
  }

  /** Add a step to the user change that later runs, and `setUser` callers, wait for. */
  private enqueue(step: () => Promise<unknown>): void {
    this.transition = this.transition.then(step).then(
      () => undefined,
      (error: unknown) => {
        console.error('Sync user change failed', error);
      },
    );
  }

  private readonly handleWrite = (): void => {
    this.writeCount += 1;
    this.cancelWriteTimer();
    this.writeTimer = this.timers.setTimeout(() => {
      this.writeTimer = undefined;
      void this.syncNow();
    }, WRITE_DELAY_MS);
  };

  private readonly handleOnline = (): void => {
    // A run that was active when the network went is still ending; the next one follows it.
    if (this.session) this.report({ state: 'syncing' });
    void this.syncNow();
  };

  private readonly handleOffline = (): void => {
    this.cancelRetryTimer();
    this.report({ state: 'offline' });
  };

  private readonly handleVisibility = (): void => {
    if (this.isVisible()) void this.syncNow();
  };

  private cancelWriteTimer(): void {
    if (this.writeTimer !== undefined)
      this.timers.clearTimeout(this.writeTimer);
    this.writeTimer = undefined;
  }

  private cancelRetryTimer(): void {
    if (this.retryTimer !== undefined)
      this.timers.clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private report(status: SyncStatus): void {
    try {
      this.onStatus(status);
    } catch (error) {
      console.error('Sync status listener failed', error);
    }
  }

  private async runSession(session: Session): Promise<void> {
    do {
      session.again = false;
      await this.runOnce(session);
    } while (session.again && !session.cancelled);
    if (this.session === session) this.session = null;
  }

  /** One pull and push. Never throws. */
  private async runOnce(session: Session): Promise<void> {
    this.cancelRetryTimer();
    try {
      // Coming back online starts the next sync, so offline needs no retry timer.
      if (!this.isOnline()) {
        this.report({ state: 'offline' });
        return;
      }
      this.report({ state: 'syncing' });
      await this.transition;
      this.assertLive(session);
      await this.pull(session);
      await this.push(session);
      this.failures = 0;
      this.report(
        this.isOnline()
          ? { state: 'synced', at: this.clock().toISOString() }
          : { state: 'offline' },
      );
    } catch (error) {
      if (session.cancelled) return;
      if (this.isOnline()) this.fail(error);
      // The network went during the run: that is no server error, and `online` starts the next.
      else this.report({ state: 'offline' });
    }
  }

  private fail(error: unknown): void {
    this.failures += 1;
    const delay = Math.min(
      RETRY_MIN_MS * 2 ** (this.failures - 1),
      RETRY_MAX_MS,
    );
    this.retryTimer = this.timers.setTimeout(() => {
      this.retryTimer = undefined;
      void this.syncNow();
    }, delay);
    this.report({
      state: 'error',
      kind: error instanceof RemoteError ? error.kind : 'unknown',
    });
  }

  private assertLive(session: Session): void {
    if (session.cancelled) throw new CancelledError('Sync run was cancelled');
  }

  /** Await a read or a remote call; its result is dropped when the session was cancelled. */
  private async read<T>(session: Session, result: Promise<T>): Promise<T> {
    const value = await result;
    this.assertLive(session);
    return value;
  }

  /** The only way a run writes to the store, so that a user change can wait for it. */
  private async write<T>(
    session: Session,
    operation: () => Promise<T>,
  ): Promise<T> {
    this.assertLive(session);
    const result = operation();
    this.pendingWrite = result.catch(() => undefined);
    return this.read(session, result);
  }

  private applyRemote(
    session: Session,
    incoming: ProgressDataSet,
    pushLocalOnly: boolean,
  ): Promise<void> {
    return this.write(session, async () => {
      const counts = await this.store.applyRemote(incoming, { pushLocalOnly });
      // Told even when the session was cancelled meanwhile: the rows are in the store.
      if (Object.values(counts).some((count) => count > 0)) {
        try {
          this.onRemoteWrite(counts);
        } catch (error) {
          console.error('Remote write listener failed', error);
        }
      }
    });
  }

  private async pull(session: Session): Promise<void> {
    const meta = await this.read(session, this.store.getSyncMeta());
    if (meta.userId !== session.userId) {
      await this.pullEverything(session);
      return;
    }
    for (const table of SYNCED_TABLES) {
      let stored = meta.cursors[table];
      await this.pullTable(
        session,
        table,
        overlapStart(stored),
        async (rows, cursor) => {
          await this.applyRemote(session, rows, false);
          // The overlap reads rows again, so a page can end behind the stored cursor.
          if (!isAhead(cursor, stored)) return;
          stored = cursor;
          await this.write(session, () =>
            this.store.putSyncMeta({ cursors: { [table]: cursor } }),
          );
        },
      );
    }
  }

  /**
   * First sync of this account on this device: merge the whole account with the whole store in
   * one step. The user id is stored last, so an interrupted first sync starts over.
   */
  private async pullEverything(session: Session): Promise<void> {
    const incoming = emptyProgressDataSet();
    const cursors: Partial<Record<SyncedTable, SyncCursor>> = {};
    for (const table of SYNCED_TABLES) {
      await this.pullTable(session, table, null, async (rows, cursor) => {
        appendRows(incoming, rows, table);
        cursors[table] = cursor;
      });
    }
    await this.applyRemote(session, incoming, true);
    await this.write(session, () =>
      this.store.putSyncMeta(wholeMeta(session.userId, cursors)),
    );
  }

  /** Read pages of one table until a short one, handing each non-empty page to `onPage`. */
  private async pullTable<T extends SyncedTable>(
    session: Session,
    table: T,
    start: SyncCursor | null,
    onPage: (rows: ProgressDataSet, cursor: SyncCursor) => Promise<void>,
  ): Promise<void> {
    let after = start;
    for (;;) {
      const page = await this.read(
        session,
        this.remote.pullPage(table, after, PULL_PAGE_SIZE, session.userId),
      );
      if (page.cursor === null) return;
      const rows = emptyProgressDataSet();
      rows[table] = page.rows as ProgressDataSet[T];
      await onPage(rows, page.cursor);
      // `rows` leaves out invalid rows, so only `fetched` shows whether the page was full.
      if (page.fetched < PULL_PAGE_SIZE) return;
      after = page.cursor;
    }
  }

  /** Send the outbox, oldest entries first, until it is empty. */
  private async push(session: Session): Promise<void> {
    for (;;) {
      const writesBefore = this.writeCount;
      const batch = await this.read(
        session,
        this.store.getOutboxBatch(PUSH_BATCH_SIZE),
      );
      if (batch.ids.length === 0) {
        // Everything written so far, by the player or by applyRemote, went out with this run.
        if (this.writeCount === writesBefore) this.cancelWriteTimer();
        return;
      }
      for (const table of SYNCED_TABLES) {
        const rows = batch.rows[table];
        if (rows.length === 0) continue;
        await this.read(
          session,
          this.remote.push<SyncedTable>(table, rows, session.userId),
        );
      }
      await this.write(session, () => this.store.ackOutbox(batch.ids));
    }
  }
}

function appendRows<T extends SyncedTable>(
  target: ProgressDataSet,
  source: ProgressDataSet,
  table: T,
): void {
  target[table] = [...target[table], ...source[table]] as ProgressDataSet[T];
}
