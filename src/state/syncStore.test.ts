import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { FakeRemote } from '../sync/FakeRemote';
import { SyncEngine } from '../sync/SyncEngine';
import { useSyncStore } from './syncStore';

const USER = { id: 'user-1', email: 'minh@example.com' };

beforeEach(() => {
  useSyncStore.setState(useSyncStore.getInitialState(), true);
});

describe('syncStore', () => {
  it('starts signed out', () => {
    expect(useSyncStore.getState()).toMatchObject({
      status: { state: 'signedOut' },
      user: null,
      remoteVersion: 0,
    });
  });

  it('holds the status and the user', () => {
    useSyncStore.getState().setUser(USER);
    useSyncStore.getState().setStatus({ state: 'error', kind: 'auth' });
    expect(useSyncStore.getState()).toMatchObject({
      status: { state: 'error', kind: 'auth' },
      user: USER,
      remoteVersion: 0,
    });
    useSyncStore.getState().setUser(null);
    expect(useSyncStore.getState().user).toBeNull();
  });

  it('remoteVersion goes up only when a sync wrote rows', async () => {
    const remote = new FakeRemote();
    await remote.push(
      'records',
      [{ key: 'speed60', value: 9, updatedAt: '2026-03-01T08:00:00.000Z' }],
      USER.id,
    );
    const engine = new SyncEngine({
      store: new MemoryProgressStore(),
      remote,
      isOnline: () => true,
      onStatus: useSyncStore.getState().setStatus,
      onRemoteWrite: useSyncStore.getState().bumpRemoteVersion,
    });
    void engine.setUser(USER);
    await engine.syncNow();
    expect(useSyncStore.getState().status.state).toBe('synced');
    expect(useSyncStore.getState().remoteVersion).toBe(1);

    await engine.syncNow();
    expect(useSyncStore.getState().remoteVersion).toBe(1);
    await engine.dispose();
  });
});
