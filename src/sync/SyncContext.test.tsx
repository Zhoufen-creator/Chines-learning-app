import type { SupabaseClient } from '@supabase/supabase-js';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsSync from '../components/SettingsSync';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import { useSyncStore } from '../state/syncStore';
import { isSignOutPending, readLastUser } from './AuthService';
import { SyncProvider, useSync, type SyncValue } from './SyncContext';
import { SyncEngine } from './SyncEngine';
import { resetSupabaseClientForTests } from './supabaseClient';

const createClient = vi.hoisted(() => vi.fn());
const supabaseLoaded = vi.hoisted(() => vi.fn());
vi.mock('@supabase/supabase-js', () => {
  supabaseLoaded();
  return { createClient };
});

const ALICE = { id: 'alice', email: 'alice@vi.du' };
const AT = '2026-03-01T08:00:00.000Z';
const CURSOR = { serverUpdatedAt: AT, key: 'k' };

interface FakeSession {
  user: { id: string; email: string };
}
type AuthCallback = (event: string, session: FakeSession | null) => void;

/** The parts of a client that sync uses: an auth session and empty tables. */
function fakeClient(initial: FakeSession | null = null) {
  const callbacks = new Set<AuthCallback>();
  const state = {
    session: initial,
    /** Set to make reading the session fail, as offline with an expired token. */
    sessionError: null as { name: string; status: number } | null,
    selects: 0,
    upserts: [] as { table: string; rows: unknown[] }[],
  };
  const emit = (event: string, session: FakeSession | null): void => {
    state.session = session;
    for (const callback of [...callbacks]) callback(event, session);
  };
  const query = () => {
    const builder = {
      eq: () => builder,
      or: () => builder,
      order: () => builder,
      limit: () => builder,
      retry: () => Promise.resolve({ data: [], error: null, status: 200 }),
    };
    return builder;
  };
  const auth = {
    getSession: vi.fn(() =>
      Promise.resolve(
        state.sessionError
          ? { data: { session: null }, error: state.sessionError }
          : { data: { session: state.session }, error: null },
      ),
    ),
    onAuthStateChange: (callback: AuthCallback) => {
      callbacks.add(callback);
      void Promise.resolve().then(() => {
        if (!callbacks.has(callback)) return;
        callback('INITIAL_SESSION', state.sessionError ? null : state.session);
      });
      return {
        data: {
          subscription: { unsubscribe: () => callbacks.delete(callback) },
        },
      };
    },
    signInWithOtp: vi.fn(() => Promise.resolve({ error: null })),
    signOut: vi.fn(() => {
      emit('SIGNED_OUT', null);
      return Promise.resolve({ error: null });
    }),
  };
  const client = {
    auth,
    from: (table: string) => ({
      select: () => {
        // The engine reads the settings table once per run.
        if (table === 'settings') state.selects += 1;
        return query();
      },
      upsert: (rows: unknown[]) => {
        state.upserts.push({ table, rows });
        return Promise.resolve({ error: null, status: 201 });
      },
    }),
  };
  return {
    client: client as unknown as SupabaseClient,
    auth,
    state,
    callbacks,
    emit,
  };
}

let current: SyncValue;
function Probe() {
  const value = useSync();
  // eslint-disable-next-line react-hooks/globals
  current = value;
  return <p>state {value.status.state}</p>;
}

function renderProvider(
  loadClient?: () => Promise<SupabaseClient | null>,
  store = new MemoryProgressStore(),
  strict = false,
) {
  const ui = (
    <ProgressProvider store={store}>
      <SyncProvider loadClient={loadClient}>
        <SettingsSync />
        <Probe />
      </SyncProvider>
    </ProgressProvider>
  );
  const view = render(strict ? <StrictMode>{ui}</StrictMode> : ui);
  return { store, ...view };
}

async function settle(ms = 0): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function setOnline(online: boolean): void {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}

async function fire(type: 'online' | 'offline'): Promise<void> {
  setOnline(type === 'online');
  act(() => {
    window.dispatchEvent(new Event(type));
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(AT) });
  localStorage.clear();
  vi.stubEnv('VITE_SUPABASE_URL', '');
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
  useSyncStore.setState({
    status: { state: 'signedOut' },
    user: null,
    remoteVersion: 0,
  });
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});

afterEach(() => {
  cleanup();
  resetSupabaseClientForTests();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  createClient.mockReset();
  supabaseLoaded.mockClear();
});

describe('SyncProvider without Supabase env', () => {
  it('renders at once, is unconfigured and signed out, and never loads supabase-js', async () => {
    renderProvider();
    expect(screen.getByText('state signedOut')).toBeInTheDocument();
    expect(current.configured).toBe(false);
    await settle(60_000);
    await act(() => current.syncNow());
    await fire('online');
    await settle();
    expect(current).toMatchObject({
      configured: false,
      status: { state: 'signedOut' },
      user: null,
    });
    await expect(current.requestLink('a@b.vn')).resolves.toBe('unconfigured');
    expect(supabaseLoaded).not.toHaveBeenCalled();
    expect(createClient).not.toHaveBeenCalled();
  });

  it('counts the outbox as pending changes', async () => {
    const { store } = renderProvider();
    await settle();
    expect(current.pendingChanges).toBe(0);
    await store.putSetting('theme', 'dark');
    await store.putRecordIfBetter('speed60', 3);
    await settle(1000);
    expect(current.pendingChanges).toBe(2);
  });
});

describe('useSync outside a provider', () => {
  it('is unconfigured and signed out, whatever the store holds', async () => {
    useSyncStore.setState({ status: { state: 'syncing' }, user: ALICE });
    render(<Probe />);
    expect(current).toMatchObject({
      status: { state: 'signedOut' },
      user: null,
      configured: false,
      pendingChanges: 0,
    });
    await expect(current.syncNow()).resolves.toBeUndefined();
    await expect(current.requestLink('a@b.vn')).resolves.toBe('unconfigured');
    await expect(
      current.signOut({ clearLocal: true }),
    ).resolves.toBeUndefined();
  });
});

describe('SyncProvider with a client', () => {
  it('uses the env values to create the client', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_x');
    const fake = fakeClient({ user: ALICE });
    createClient.mockReturnValue(fake.client);
    renderProvider();
    expect(current.configured).toBe(true);
    await vi.waitFor(() => expect(createClient).toHaveBeenCalledTimes(1));
    await settle();
    expect(current.user).toEqual(ALICE);
    expect(current.status.state).toBe('synced');
  });

  it('FR-19: a sign-in reaches the engine, and online and visibilitychange each start one sync', async () => {
    const setUser = vi.spyOn(SyncEngine.prototype, 'setUser');
    const fake = fakeClient();
    const { store } = renderProvider(() => Promise.resolve(fake.client));
    await settle();
    expect(current.status).toEqual({ state: 'signedOut' });
    expect(fake.state.selects).toBe(0);

    act(() => fake.emit('SIGNED_IN', { user: ALICE }));
    expect(setUser).toHaveBeenLastCalledWith(ALICE);
    expect(current.user).toEqual(ALICE);
    await settle();
    expect(current.status).toEqual({ state: 'synced', at: AT });
    expect((await store.getSyncMeta()).userId).toBe(ALICE.id);
    expect(fake.state.selects).toBe(1);

    await fire('online');
    await settle();
    expect(fake.state.selects).toBe(2);
    act(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });
    await settle();
    expect(fake.state.selects).toBe(3);

    await act(() => current.syncNow());
    expect(fake.state.selects).toBe(4);
  });

  it('makes no client call inside the auth callback', async () => {
    const fake = fakeClient();
    renderProvider(() => Promise.resolve(fake.client));
    await settle();
    fake.auth.getSession.mockClear();
    act(() => {
      fake.emit('SIGNED_IN', { user: ALICE });
      expect(fake.auth.getSession).not.toHaveBeenCalled();
    });
    await settle();
  });

  it('StrictMode leaves one subscription and one running engine', async () => {
    const fake = fakeClient({ user: ALICE });
    const { unmount } = renderProvider(
      () => Promise.resolve(fake.client),
      undefined,
      true,
    );
    await settle();
    expect(fake.callbacks.size).toBe(1);
    expect(current.status.state).toBe('synced');
    const before = fake.state.selects;
    await fire('online');
    await settle();
    expect(fake.state.selects).toBe(before + 1);
    unmount();
    expect(fake.callbacks.size).toBe(0);
    await fire('online');
    await settle();
    expect(fake.state.selects).toBe(before + 1);
  });

  it('unmounting keeps the sync meta', async () => {
    const fake = fakeClient({ user: ALICE });
    const { store, unmount } = renderProvider(() =>
      Promise.resolve(fake.client),
    );
    await settle();
    unmount();
    await settle();
    expect((await store.getSyncMeta()).userId).toBe(ALICE.id);
  });

  it('FR-20: the offline event changes the status at once', async () => {
    const fake = fakeClient({ user: ALICE });
    renderProvider(() => Promise.resolve(fake.client));
    await settle();
    expect(current.status.state).toBe('synced');
    await fire('offline');
    expect(screen.getByText('state offline')).toBeInTheDocument();
  });

  it('FR-18: an owner who opens the app offline with an expired token stays signed in and syncs once the session is back', async () => {
    const fake = fakeClient({ user: ALICE });
    const first = renderProvider(() => Promise.resolve(fake.client));
    await settle();
    first.unmount();

    setOnline(false);
    fake.state.sessionError = { name: 'AuthRetryableFetchError', status: 0 };
    renderProvider(() => Promise.resolve(fake.client), first.store);
    // Known before the client has answered.
    expect(current.user).toEqual(ALICE);
    expect(current.status).toEqual({ state: 'offline' });
    await settle(60_000);
    expect(current.user).toEqual(ALICE);
    expect(current.status).toEqual({ state: 'offline' });
    const before = fake.state.selects;

    // The network is back but the token is not renewed: no request without a session.
    await fire('online');
    await settle();
    expect(current.status).toEqual({ state: 'error', kind: 'unreachable' });
    expect(fake.state.selects).toBe(before);

    fake.state.sessionError = null;
    act(() => fake.emit('TOKEN_REFRESHED', { user: ALICE }));
    await settle();
    expect(current.status.state).toBe('synced');
    expect(fake.state.selects).toBe(before + 1);
  });

  it('a refused session signs out and clears the sync meta, but keeps the progress', async () => {
    const fake = fakeClient({ user: ALICE });
    const { store } = renderProvider(() => Promise.resolve(fake.client));
    await settle();
    await store.putSetting('theme', 'dark');
    act(() => fake.emit('SIGNED_OUT', null));
    await settle();
    expect(current.status).toEqual({ state: 'signedOut' });
    expect(current.user).toBeNull();
    expect(readLastUser()).toBeNull();
    expect(await store.getSyncMeta()).toEqual({ userId: null, cursors: {} });
    expect(await store.getSettings()).toHaveLength(1);
  });

  it('loads the client again on the online event after a failed load', async () => {
    const fake = fakeClient({ user: ALICE });
    const loadClient = vi
      .fn()
      .mockRejectedValueOnce(new Error('chunk missing'))
      .mockResolvedValue(fake.client);
    renderProvider(loadClient);
    await settle();
    expect(current.status).toEqual({ state: 'signedOut' });
    expect(loadClient).toHaveBeenCalledTimes(1);
    await fire('online');
    await settle();
    expect(current.user).toEqual(ALICE);
    expect(current.status.state).toBe('synced');
    await fire('online');
    await settle();
    expect(loadClient).toHaveBeenCalledTimes(2);
    expect(fake.callbacks.size).toBe(1);
  });

  it('requestLink goes to the auth service, and is unreachable when the client does not load', async () => {
    const fake = fakeClient();
    const loadClient = vi
      .fn()
      .mockRejectedValueOnce(new Error('chunk missing'))
      .mockRejectedValueOnce(new Error('chunk missing'))
      .mockResolvedValue(fake.client);
    renderProvider(loadClient);
    await settle();
    await expect(current.requestLink('a@b.vn')).resolves.toBe('unreachable');
    await expect(current.requestLink('a@b.vn')).resolves.toBe('sent');
    expect(fake.auth.signInWithOtp).toHaveBeenCalledTimes(1);
    await settle();
  });
});

describe('signOut', () => {
  async function signedIn() {
    const fake = fakeClient({ user: ALICE });
    const view = renderProvider(() => Promise.resolve(fake.client));
    await settle();
    act(() => {
      useSettingsStore.getState().setDailyGoal(150);
      useSettingsStore.getState().setTheme('dark');
      useSettingsStore.getState().setSpeechRate('slow');
    });
    await view.store.putRecordIfBetter('speed60', 5);
    await view.store.putSyncMeta({ cursors: { records: CURSOR } });
    await settle();
    return { fake, ...view };
  }

  it('with clearLocal removes the data and resets the settings, without saving the defaults', async () => {
    const { fake, store } = await signedIn();
    const version = useSyncStore.getState().remoteVersion;
    await act(() => current.signOut({ clearLocal: true }));
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    await settle(60_000);

    const data = await store.exportAll();
    expect(Object.values(data).flat()).toEqual([]);
    // A saved default would later win over the settings of the account.
    expect(await store.getOutbox()).toEqual([]);
    expect(await store.getSyncMeta()).toEqual({ userId: null, cursors: {} });
    expect(useSettingsStore.getState()).toMatchObject(DEFAULT_SETTINGS);
    expect(await store.getLocalSetting('speechRate')).toBe('normal');
    expect(useSyncStore.getState().remoteVersion).toBeGreaterThan(version);
    expect(current).toMatchObject({
      status: { state: 'signedOut' },
      user: null,
      pendingChanges: 0,
    });
  });

  it('without clearLocal keeps the data and the settings, and clears the sync meta', async () => {
    const { store } = await signedIn();
    await act(() => current.signOut({ clearLocal: false }));
    await settle(60_000);
    expect(await store.getRecord('speed60')).toMatchObject({ value: 5 });
    expect(await store.getSettings()).toHaveLength(2);
    expect(useSettingsStore.getState()).toMatchObject({
      dailyGoal: 150,
      theme: 'dark',
      speechRate: 'slow',
    });
    expect(await store.getSyncMeta()).toEqual({ userId: null, cursors: {} });
    expect(current.status).toEqual({ state: 'signedOut' });
    expect(readLastUser()).toBeNull();
  });

  it('ignores a late event of the old session, and a later sign-in works', async () => {
    const { fake } = await signedIn();
    fake.auth.signOut.mockImplementationOnce(() => {
      fake.emit('TOKEN_REFRESHED', { user: ALICE });
      fake.emit('SIGNED_OUT', null);
      return Promise.resolve({ error: null });
    });
    await act(() => current.signOut({ clearLocal: false }));
    expect(current.user).toBeNull();
    act(() => fake.emit('SIGNED_IN', { user: ALICE }));
    await settle();
    expect(current.user).toEqual(ALICE);
    expect(current.status.state).toBe('synced');
  });

  it('rejects and changes nothing when the client cannot be loaded', async () => {
    const { store, unmount } = await signedIn();
    unmount();
    renderProvider(() => Promise.reject(new Error('chunk missing')), store);
    await settle();
    await expect(current.signOut({ clearLocal: true })).rejects.toThrow(
      'chunk missing',
    );
    expect(await store.getRecord('speed60')).toBeDefined();
    expect(current.user).toEqual(ALICE);
  });

  it('a reload while a slow sign-out runs does not sign the owner back in, and finishes it', async () => {
    const fake = fakeClient({ user: ALICE });
    const first = renderProvider(() => Promise.resolve(fake.client));
    await settle();
    // Offline: auth-js retries the refresh for a long time before it removes the session.
    let finish: () => void = () => undefined;
    fake.auth.signOut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => {
            fake.emit('SIGNED_OUT', null);
            resolve({ error: null });
          };
        }),
    );
    let ended: Promise<void> = Promise.resolve();
    act(() => {
      ended = current.signOut({ clearLocal: true });
    });
    await settle(1000);
    expect(current.user).toBeNull();
    expect(isSignOutPending()).toBe(true);
    first.unmount();

    // The session is still stored, as the slow sign-out has not removed it.
    const again = renderProvider(
      () => Promise.resolve(fake.client),
      first.store,
    );
    await settle();
    expect(current.user).toBeNull();
    expect(current.status).toEqual({ state: 'signedOut' });
    expect(fake.auth.signOut).toHaveBeenCalledTimes(2);
    expect(isSignOutPending()).toBe(false);
    again.unmount();
    finish();
    await act(() => ended);
    expect(isSignOutPending()).toBe(false);
  });

  it('a login link at start-up ends an unfinished sign-out, so the new session stays', async () => {
    localStorage.setItem('hoc-tieng-trung:signing-out', '1');
    window.history.replaceState(null, '', '/dang-nhap/xong#access_token=a.b.c');
    try {
      const fake = fakeClient({ user: ALICE });
      renderProvider(() => Promise.resolve(fake.client));
      await settle();
      expect(isSignOutPending()).toBe(false);
      expect(fake.auth.signOut).not.toHaveBeenCalled();
      expect(current.user).toEqual(ALICE);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('works without a server too', async () => {
    const { store } = renderProvider();
    await store.putRecordIfBetter('speed60', 5);
    await store.putSyncMeta({ userId: 'old' });
    await act(() => current.signOut({ clearLocal: false }));
    expect((await store.getSyncMeta()).userId).toBeNull();
    expect(await store.getRecord('speed60')).toBeDefined();
    await act(() => current.signOut({ clearLocal: true }));
    expect(await store.getRecord('speed60')).toBeUndefined();
  });
});
