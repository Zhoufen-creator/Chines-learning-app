import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import {
  SYNCED_TABLES,
  type PersonalRecord,
  type ReviewLogRecord,
  type SyncCursor,
} from '../data/progress/ProgressStore';
import { createCard } from '../lib/srs';
import { FakeRemote, type RemoteCall } from './FakeRemote';
import { RemoteError } from './remote';
import { SyncEngine, type SyncStatus } from './SyncEngine';

const NOW = new Date('2026-03-01T08:00:00.000Z');
const AT = NOW.toISOString();
const ALICE = { id: 'alice' };
const BOB = { id: 'bob' };
const UNREACHABLE = new RemoteError('unreachable', 'down', 0);
const EMPTY_META = { userId: null, cursors: {} };

type PullCall = Extract<RemoteCall, { op: 'pull' }>;

function record(key: string, value = 1): PersonalRecord {
  return { key, value, updatedAt: AT };
}

function reviewLog(id: string): ReviewLogRecord {
  return {
    id,
    wordId: 'w1',
    game: 'flashcard',
    correct: true,
    rating: 3,
    xp: 10,
    at: AT,
    deviceId: 'other',
    updatedAt: AT,
  };
}

function reviewLogs(prefix: string, count: number): ReviewLogRecord[] {
  return Array.from({ length: count }, (_, i) =>
    reviewLog(`${prefix}-${String(i).padStart(4, '0')}`),
  );
}

/** A promise that the test resolves by hand. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

let engines: SyncEngine[] = [];

function setup(store = new MemoryProgressStore()) {
  const remote = new FakeRemote();
  const events = new EventTarget();
  const statuses: SyncStatus[] = [];
  const env = { online: true, visible: true };
  const onRemoteWrite = vi.fn();
  const engine = new SyncEngine({
    store,
    remote,
    events,
    isOnline: () => env.online,
    isVisible: () => env.visible,
    onStatus: (status) => statuses.push(status),
    onRemoteWrite,
  });
  engines.push(engine);
  const pulls = (table?: string): PullCall[] =>
    remote.calls.filter(
      (call): call is PullCall =>
        call.op === 'pull' && (table === undefined || call.table === table),
    );
  return {
    store,
    remote,
    events,
    statuses,
    env,
    onRemoteWrite,
    engine,
    pulls,
    pushes: () => remote.calls.filter((call) => call.op === 'push'),
    /** Number of runs that reached the server: each one reads the settings table once. */
    runs: () => pulls('settings').length,
    last: () => statuses.at(-1),
    async signIn(user = ALICE): Promise<void> {
      await engine.setUser(user);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
});

afterEach(async () => {
  await Promise.all(engines.map((engine) => engine.dispose()));
  engines = [];
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('signed out', () => {
  it('makes no remote call, pushes no write and reports signedOut', async () => {
    const t = setup();
    await t.engine.setUser(null);
    await t.store.putSetting('theme', 'dark');
    t.events.dispatchEvent(new Event('online'));
    t.events.dispatchEvent(new Event('visibilitychange'));
    await t.engine.syncNow();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.remote.calls).toEqual([]);
    expect(t.statuses).toEqual([{ state: 'signedOut' }]);
    expect(await t.store.getOutbox()).toHaveLength(1);
  });

  it('signing out clears the user and the cursors, and stops syncing', async () => {
    const t = setup();
    await t.remote.push('records', [record('speed60')], ALICE.id);
    await t.signIn();
    const meta = await t.store.getSyncMeta();
    expect(meta.userId).toBe(ALICE.id);
    expect(meta.cursors.records).toBeDefined();

    await t.store.putSetting('theme', 'dark');
    const calls = t.remote.calls.length;
    await t.engine.setUser(null);
    expect(await t.store.getSyncMeta()).toEqual(EMPTY_META);
    expect(t.last()).toEqual({ state: 'signedOut' });

    await t.store.putSetting('theme', 'light');
    t.events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.remote.calls).toHaveLength(calls);
    expect(t.last()).toEqual({ state: 'signedOut' });
  });

  it('signing out cancels a planned retry', async () => {
    const t = setup();
    t.remote.failNext(UNREACHABLE);
    await t.signIn();
    expect(t.last()).toEqual({ state: 'error', kind: 'unreachable' });
    const calls = t.remote.calls.length;
    await t.engine.setUser(null);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(t.remote.calls).toHaveLength(calls);
  });

  it('null before there was a user keeps the sync meta', async () => {
    const t = setup();
    const cursors = { cards: { serverUpdatedAt: AT, key: 'w1' } };
    await t.store.putSyncMeta({ userId: ALICE.id, cursors });
    await t.engine.setUser(null);
    await t.engine.setUser(null);
    expect(await t.store.getSyncMeta()).toEqual({ userId: ALICE.id, cursors });
  });

  it('dispose stops syncing and keeps the sync meta', async () => {
    const t = setup();
    await t.signIn();
    const calls = t.remote.calls.length;
    await t.engine.dispose();
    await t.store.putSetting('theme', 'dark');
    t.events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.remote.calls).toHaveLength(calls);
    expect((await t.store.getSyncMeta()).userId).toBe(ALICE.id);
  });
});

describe('first sign-in', () => {
  it('leaves the account and the device with the union, then stores the user', async () => {
    // Rows the store was opened with have no outbox entry; they must be pushed all the same.
    const local = { ...createCard('local', NOW), updatedAt: AT };
    const t = setup(new MemoryProgressStore({ cards: [local] }));
    const account = { ...createCard('account', NOW), updatedAt: AT };
    await t.store.putRecordIfBetter('speed60', 5);
    await t.remote.push('cards', [account], ALICE.id);
    await t.remote.push('records', [record('speed60', 9)], ALICE.id);
    await t.remote.push('reviewLogs', reviewLogs('r', 501), ALICE.id);
    const userDuringPull: (string | null)[] = [];
    t.remote.onCall = async (call) => {
      if (call.op === 'pull') {
        userDuringPull.push((await t.store.getSyncMeta()).userId);
      }
    };

    await t.signIn();

    expect(t.last()).toEqual({ state: 'synced', at: AT });
    const device = await t.store.exportAll();
    const server = t.remote.dataOf(ALICE.id);
    for (const data of [device, server]) {
      expect(data.cards.map((c) => c.wordId).sort()).toEqual([
        'account',
        'local',
      ]);
      expect(data.records).toMatchObject([{ key: 'speed60', value: 9 }]);
      expect(data.reviewLogs).toHaveLength(501);
    }
    expect(new Set(userDuringPull)).toEqual(new Set([null]));
    expect((await t.store.getSyncMeta()).userId).toBe(ALICE.id);
    expect(await t.store.getOutbox()).toEqual([]);
    expect(t.onRemoteWrite).toHaveBeenCalledTimes(1);
    expect(t.onRemoteWrite).toHaveBeenCalledWith(
      expect.objectContaining({ cards: 1, records: 1, reviewLogs: 501 }),
    );
  });

  it('reads the whole account and drops the cursors of another user', async () => {
    const t = setup();
    const old = { serverUpdatedAt: '2030-01-01T00:00:00+00:00', key: 'x' };
    await t.store.putSyncMeta({
      userId: BOB.id,
      cursors: { records: old, cards: old },
    });
    await t.remote.push('records', [record('speed60')], ALICE.id);
    await t.signIn();
    expect(t.pulls().every((call) => call.after === null)).toBe(true);
    expect(t.pulls().every((call) => call.userId === ALICE.id)).toBe(true);
    expect(await t.store.getRecord('speed60')).toBeDefined();
    expect(await t.store.getSyncMeta()).toEqual({
      userId: ALICE.id,
      cursors: { records: t.remote.lastCursor('records', ALICE.id) },
    });
  });

  it('starts over when it was interrupted', async () => {
    const t = setup();
    await t.remote.push('records', [record('speed60')], ALICE.id);
    t.remote.onCall = (call) => {
      if (call.table === 'settings') throw UNREACHABLE;
    };
    await t.signIn();
    expect(await t.store.getSyncMeta()).toEqual(EMPTY_META);
    expect(await t.store.getRecord('speed60')).toBeUndefined();

    t.remote.onCall = undefined;
    await t.engine.syncNow();
    expect(await t.store.getRecord('speed60')).toBeDefined();
    expect((await t.store.getSyncMeta()).userId).toBe(ALICE.id);
  });
});

describe('later syncs', () => {
  const EARLY: SyncCursor = {
    serverUpdatedAt: '2026-03-01T07:00:00.123456+00:00',
    key: 'k',
  };

  it('pulls from the cursor minus 2 minutes in pages of 500 until a short page', async () => {
    const t = setup();
    await t.store.putSyncMeta({
      userId: ALICE.id,
      cursors: { reviewLogs: EARLY, cards: EARLY },
    });
    await t.remote.push('reviewLogs', reviewLogs('r', 700), ALICE.id);
    await t.remote.push('reviewLogs', reviewLogs('s', 400), ALICE.id);
    const apply = vi.spyOn(t.store, 'applyRemote');

    await t.signIn();

    const start = { serverUpdatedAt: '2026-03-01T06:58:00.123Z', key: '' };
    const calls = t.pulls('reviewLogs');
    expect(calls.map((call) => call.limit)).toEqual([500, 500, 500]);
    expect(calls.map((call) => call.after?.key)).toEqual([
      '',
      'r-0499',
      's-0299',
    ]);
    expect(calls[0]?.after).toEqual(start);
    expect(t.pulls('cards').map((call) => call.after)).toEqual([start]);
    // A table that was never pulled is read from the start.
    expect(t.pulls('settings').map((call) => call.after)).toEqual([null]);

    expect(apply.mock.calls.map(([rows]) => rows.reviewLogs.length)).toEqual([
      500, 500, 100,
    ]);
    expect(apply.mock.calls.every(([, o]) => !o.pushLocalOnly)).toBe(true);
    expect(await t.store.getReviewLogs()).toHaveLength(1100);
    const { cursors } = await t.store.getSyncMeta();
    // The exact server text, microseconds included.
    expect(cursors.reviewLogs).toEqual(
      t.remote.lastCursor('reviewLogs', ALICE.id),
    );
    expect(cursors.reviewLogs?.serverUpdatedAt).toBe(
      '2026-03-01T08:00:00.000001+00:00',
    );
    expect(cursors.cards).toEqual(EARLY);
  });

  it('advances the cursor per page, so a failure keeps the finished pages', async () => {
    const t = setup();
    await t.store.putSyncMeta({ userId: ALICE.id });
    await t.remote.push('reviewLogs', reviewLogs('r', 600), ALICE.id);
    t.remote.onCall = (call) => {
      if (call.op === 'pull' && call.after !== null) throw UNREACHABLE;
    };
    await t.signIn();
    expect(await t.store.getReviewLogs()).toHaveLength(500);
    expect((await t.store.getSyncMeta()).cursors.reviewLogs?.key).toBe(
      'r-0499',
    );
  });

  it('goes on after a full page that had invalid rows', async () => {
    const t = setup();
    await t.store.putSyncMeta({ userId: ALICE.id });
    t.remote.addInvalid('reviewLogs', reviewLogs('bad', 500), ALICE.id);
    await t.remote.push('reviewLogs', [reviewLog('good')], ALICE.id);
    await t.signIn();
    expect((await t.store.getReviewLogs()).map((log) => log.id)).toEqual([
      'good',
    ]);
  });

  it('never moves the stored cursor backwards', async () => {
    const t = setup();
    await t.remote.push('records', [record('a')], ALICE.id);
    // Same millisecond as the row above, but later in microseconds.
    const ahead = {
      serverUpdatedAt: '2026-03-01T08:00:00.0005+00:00',
      key: 'a',
    };
    await t.store.putSyncMeta({
      userId: ALICE.id,
      cursors: { records: ahead },
    });
    await t.signIn();
    expect(await t.store.getRecord('a')).toBeDefined();
    expect((await t.store.getSyncMeta()).cursors.records).toEqual(ahead);
  });

  it('replaces an unreadable cursor', async () => {
    const t = setup();
    await t.remote.push('records', [record('a')], ALICE.id);
    await t.store.putSyncMeta({
      userId: ALICE.id,
      cursors: { records: { serverUpdatedAt: 'garbage', key: 'z' } },
    });
    await t.signIn();
    expect(t.pulls('records')[0]?.after).toBeNull();
    expect((await t.store.getSyncMeta()).cursors.records).toEqual(
      t.remote.lastCursor('records', ALICE.id),
    );
  });
});

describe('push', () => {
  it('acks batches of up to 200, each only after it succeeded', async () => {
    const t = setup();
    for (let i = 0; i < 450; i += 1) await t.store.putSetting(`s${i}`, i);
    const outboxAtPush: number[] = [];
    t.remote.onCall = async (call) => {
      if (call.op !== 'push') return;
      outboxAtPush.push((await t.store.getOutbox()).length);
      if (outboxAtPush.length === 2) throw UNREACHABLE;
    };
    await t.store.putSyncMeta({ userId: ALICE.id });
    await t.signIn();
    expect(outboxAtPush).toEqual([450, 250]);
    expect(await t.store.getOutbox()).toHaveLength(250);
    expect(t.last()).toEqual({ state: 'error', kind: 'unreachable' });

    await t.engine.syncNow();
    expect(t.pushes().map((call) => 'rows' in call && call.rows)).toEqual([
      200, 200, 200, 50,
    ]);
    expect(await t.store.getOutbox()).toEqual([]);
    expect(t.remote.dataOf(ALICE.id).settings).toHaveLength(450);
  });

  it('keeps a batch over several tables when one table fails', async () => {
    const t = setup();
    await t.store.putSyncMeta({ userId: ALICE.id });
    await t.store.putRecordIfBetter('speed60', 5);
    await t.store.putSetting('theme', 'dark');
    t.remote.onCall = (call) => {
      if (call.op === 'push' && call.table === 'settings') {
        throw new RemoteError('rejected', 'no', 400);
      }
    };
    await t.signIn();
    expect(t.pushes().map((call) => call.table)).toEqual([
      'records',
      'settings',
    ]);
    expect(await t.store.getOutbox()).toHaveLength(2);
    expect(t.last()).toEqual({ state: 'error', kind: 'rejected' });
  });

  it('keeps the entry of a row that is written again during its push', async () => {
    const t = setup();
    await t.store.putSyncMeta({ userId: ALICE.id });
    await t.store.putSetting('theme', 'dark');
    let edited = false;
    t.remote.onCall = async (call) => {
      if (call.op !== 'push' || edited) return;
      edited = true;
      await t.store.putSetting('theme', 'light');
    };
    await t.signIn();
    expect(t.pushes()).toHaveLength(2);
    expect(t.remote.dataOf(ALICE.id).settings).toMatchObject([
      { key: 'theme', value: 'light' },
    ]);
    expect(await t.store.getOutbox()).toEqual([]);
    // That run already sent the write, so it does not plan another one.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.runs()).toBe(1);
  });
});

describe('triggers', () => {
  it('several writes within 3 s cause one sync, 3 s after the last write', async () => {
    const t = setup();
    await t.signIn();
    expect(t.runs()).toBe(1);
    await t.store.putSetting('theme', 'dark');
    await vi.advanceTimersByTimeAsync(2000);
    await t.store.putSetting('theme', 'light');
    await vi.advanceTimersByTimeAsync(2000);
    await t.store.putSetting('dailyGoal', 20);
    await vi.advanceTimersByTimeAsync(2999);
    expect(t.runs()).toBe(1);
    expect(t.pushes()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.runs()).toBe(2);
    expect(t.remote.dataOf(ALICE.id).settings).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.runs()).toBe(2);
  });

  it('offline makes no remote call; coming online starts a sync', async () => {
    const t = setup();
    t.env.online = false;
    await t.signIn();
    await t.store.putSetting('theme', 'dark');
    await vi.advanceTimersByTimeAsync(600_000);
    await t.engine.syncNow();
    expect(t.remote.calls).toEqual([]);
    expect(new Set(t.statuses.map((status) => status.state))).toEqual(
      new Set(['offline']),
    );

    t.env.online = true;
    t.events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.runs()).toBe(1);
    expect(t.last()?.state).toBe('synced');
    expect(await t.store.getOutbox()).toEqual([]);
  });

  it('FR-20: the offline event reports offline at once and cancels a planned retry', async () => {
    const t = setup();
    t.remote.failNext(UNREACHABLE);
    await t.signIn();
    expect(t.last()).toEqual({ state: 'error', kind: 'unreachable' });
    const calls = t.remote.calls.length;
    t.env.online = false;
    t.events.dispatchEvent(new Event('offline'));
    expect(t.last()).toEqual({ state: 'offline' });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(t.remote.calls).toHaveLength(calls);
    expect(t.last()).toEqual({ state: 'offline' });

    await t.engine.setUser(null);
    t.events.dispatchEvent(new Event('offline'));
    expect(t.last()).toEqual({ state: 'signedOut' });
  });

  it.each(['fails', 'ends well'])(
    'stays offline when a run that was active then %s, and online starts the next one',
    async (outcome) => {
      const t = setup();
      const held = gate();
      t.remote.onCall = async () => {
        await held.opened;
        if (outcome === 'fails' && !t.env.online) throw UNREACHABLE;
      };
      await t.signIn();
      expect(t.last()).toEqual({ state: 'syncing' });
      t.env.online = false;
      t.events.dispatchEvent(new Event('offline'));
      expect(t.last()).toEqual({ state: 'offline' });
      held.open();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(t.last()).toEqual({ state: 'offline' });
      expect(t.statuses.some((status) => status.state === 'error')).toBe(false);

      t.env.online = true;
      t.events.dispatchEvent(new Event('online'));
      expect(t.last()).toEqual({ state: 'syncing' });
      await vi.advanceTimersByTimeAsync(0);
      expect(t.last()?.state).toBe('synced');
    },
  );

  it('coming online while the old run still hangs shows syncing and runs again', async () => {
    const t = setup();
    const held = gate();
    t.remote.onCall = () => held.opened;
    await t.signIn();
    t.events.dispatchEvent(new Event('offline'));
    t.events.dispatchEvent(new Event('online'));
    expect(t.last()).toEqual({ state: 'syncing' });
    held.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.runs()).toBe(2);
    expect(t.last()?.state).toBe('synced');
  });

  it('a tab that becomes visible starts a sync, a hidden one does not', async () => {
    const t = setup();
    await t.signIn();
    t.env.visible = false;
    t.events.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.runs()).toBe(1);
    t.env.visible = true;
    t.events.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(t.runs()).toBe(2);
  });

  it('uses the browser by default: window events, navigator and document', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const remote = new FakeRemote();
    const engine = new SyncEngine({ store: new MemoryProgressStore(), remote });
    engines.push(engine);
    await engine.setUser(ALICE);
    await engine.syncNow();
    expect(remote.calls).toEqual([]);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await engine.syncNow();
    const calls = remote.calls.length;
    expect(calls).toBeGreaterThan(0);
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(remote.calls.length).toBeGreaterThan(calls);
  });
});

describe('errors', () => {
  it('retries after 5, 10, 20 s up to 5 min, and a success resets that', async () => {
    const t = setup();
    // Every run fails at its first call, so calls count the attempts.
    t.remote.failNext(UNREACHABLE, 9);
    await t.signIn();
    let attempts = 1;
    for (const seconds of [5, 10, 20, 40, 80, 160, 300, 300]) {
      expect(t.last()).toEqual({ state: 'error', kind: 'unreachable' });
      await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
      expect(t.remote.calls).toHaveLength(attempts);
      await vi.advanceTimersByTimeAsync(1);
      attempts += 1;
      expect(t.remote.calls).toHaveLength(attempts);
    }
    await vi.advanceTimersByTimeAsync(300_000);
    expect(t.last()?.state).toBe('synced');

    const calls = t.remote.calls.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(t.remote.calls).toHaveLength(calls);
    t.remote.failNext(UNREACHABLE);
    await t.engine.syncNow();
    expect(t.last()?.state).toBe('error');
    await vi.advanceTimersByTimeAsync(4999);
    expect(t.remote.calls).toHaveLength(calls + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.last()?.state).toBe('synced');
  });

  it('syncNow resolves when the remote or the store throws', async () => {
    const t = setup();
    await t.signIn();
    t.remote.failNext(new RemoteError('auth', 'expired', 401));
    await expect(t.engine.syncNow()).resolves.toBeUndefined();
    expect(t.last()).toEqual({ state: 'error', kind: 'auth' });

    vi.spyOn(t.store, 'getSyncMeta').mockRejectedValueOnce(new Error('disk'));
    await expect(t.engine.syncNow()).resolves.toBeUndefined();
    expect(t.last()).toEqual({ state: 'error', kind: 'unknown' });

    vi.spyOn(t.store, 'getOutboxBatch').mockImplementationOnce(() => {
      throw new Error('disk');
    });
    await expect(t.engine.syncNow()).resolves.toBeUndefined();
    expect(t.last()).toEqual({ state: 'error', kind: 'unknown' });
  });

  it('survives failing listeners and a failing sign-out write', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = new MemoryProgressStore();
    const remote = new FakeRemote();
    await remote.push('records', [record('speed60')], ALICE.id);
    const fail = (): never => {
      throw new Error('listener');
    };
    const engine = new SyncEngine({
      store,
      remote,
      isOnline: () => true,
      onStatus: fail,
      onRemoteWrite: fail,
    });
    engines.push(engine);
    await engine.setUser(ALICE);
    await engine.syncNow();
    expect((await store.getSyncMeta()).userId).toBe(ALICE.id);
    vi.spyOn(store, 'putSyncMeta').mockRejectedValueOnce(new Error('disk'));
    await expect(engine.setUser(null)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});

describe('one run at a time', () => {
  it('requests during a run collapse into one follow-up run', async () => {
    const t = setup();
    const hold = gate();
    let active = 0;
    let most = 0;
    t.remote.onCall = async () => {
      active += 1;
      most = Math.max(most, active);
      await hold.opened;
      active -= 1;
    };
    await t.signIn();
    let settled = 0;
    const requests = [1, 2, 3].map(() =>
      t.engine.syncNow().then(() => {
        settled += 1;
      }),
    );
    t.events.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.remote.calls).toHaveLength(1);
    expect(settled).toBe(0);
    hold.open();
    await Promise.all(requests);
    expect(t.runs()).toBe(2);
    expect(most).toBe(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.runs()).toBe(2);
  });

  it('the same user again does not start a second sync', async () => {
    const t = setup();
    await t.signIn();
    await t.signIn();
    expect(t.runs()).toBe(1);
  });
});

describe('user change during a run', () => {
  /** Watches every store write of the engine from now on. */
  function watchWrites(store: MemoryProgressStore) {
    return [
      vi.spyOn(store, 'applyRemote'),
      vi.spyOn(store, 'putSyncMeta'),
      vi.spyOn(store, 'ackOutbox'),
    ];
  }

  it.each(['pull', 'push'] as const)(
    'a run held in a %s has no effect after sign-out',
    async (op) => {
      const t = setup();
      await t.remote.push('records', [record('speed60')], ALICE.id);
      await t.store.putSetting('theme', 'dark');
      const hold = gate();
      const reached = gate();
      t.remote.onCall = async (call) => {
        if (call.op !== op) return;
        reached.open();
        await hold.opened;
      };
      void t.engine.setUser(ALICE);
      await reached.opened;

      // Resolves although the remote call still hangs.
      await t.engine.setUser(null);
      await t.store.clearLocalData();
      const statuses = t.statuses.length;
      const calls = t.remote.calls.length;
      const writes = watchWrites(t.store);
      hold.open();
      await vi.advanceTimersByTimeAsync(600_000);

      for (const write of writes) expect(write).not.toHaveBeenCalled();
      expect(t.statuses).toHaveLength(statuses);
      expect(t.last()).toEqual({ state: 'signedOut' });
      expect(t.remote.calls).toHaveLength(calls);
      expect(await t.store.getSyncMeta()).toEqual(EMPTY_META);
      const left = await t.store.exportAll();
      for (const table of SYNCED_TABLES) expect(left[table]).toEqual([]);
    },
  );

  it('setUser waits for a store write that already started', async () => {
    const t = setup();
    await t.remote.push('records', [record('speed60')], ALICE.id);
    const hold = gate();
    const reached = gate();
    const apply = t.store.applyRemote.bind(t.store);
    vi.spyOn(t.store, 'applyRemote').mockImplementation(async (...args) => {
      reached.open();
      await hold.opened;
      return apply(...args);
    });
    void t.engine.setUser(ALICE);
    await reached.opened;

    let resolved = false;
    const signedOut = t.engine.setUser(null).then(() => {
      resolved = true;
    });
    expect(t.last()).toEqual({ state: 'signedOut' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(resolved).toBe(false);

    hold.open();
    await signedOut;
    expect(await t.store.getRecord('speed60')).toBeDefined();
    // Cleared after the late write, and the old run never stored its user.
    await t.store.clearLocalData();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await t.store.getRecord('speed60')).toBeUndefined();
    expect(await t.store.getSyncMeta()).toEqual(EMPTY_META);
    expect(t.last()).toEqual({ state: 'signedOut' });
  });

  it('switching accounts drops the old run and syncs the new user', async () => {
    const t = setup();
    await t.remote.push('records', [record('of-alice')], ALICE.id);
    await t.remote.push('records', [record('of-bob')], BOB.id);
    const hold = gate();
    t.remote.onCall = (call) =>
      call.userId === ALICE.id ? hold.opened : undefined;
    await t.signIn(ALICE);
    await t.signIn(BOB);
    expect(t.last()?.state).toBe('synced');
    hold.open();
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await t.store.getSyncMeta()).userId).toBe(BOB.id);
    expect(await t.store.getRecord('of-bob')).toBeDefined();
    expect(await t.store.getRecord('of-alice')).toBeUndefined();
    expect(t.last()?.state).toBe('synced');
  });

  it('signing out and in again at once clears first, then syncs from the start', async () => {
    const t = setup();
    await t.remote.push('records', [record('speed60')], ALICE.id);
    await t.signIn();
    void t.engine.setUser(null);
    await t.signIn();
    expect(t.pulls('records').map((call) => call.after)).toEqual([null, null]);
    expect((await t.store.getSyncMeta()).userId).toBe(ALICE.id);
    expect(t.last()?.state).toBe('synced');
  });
});
