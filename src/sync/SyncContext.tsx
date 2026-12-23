/* eslint-disable react-refresh/only-export-components */
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { resetSettings } from '../components/SettingsSync';
import { useProgress } from '../data/progress/ProgressContext';
import type { ProgressStore } from '../data/progress/ProgressStore';
import { DEFAULT_SETTINGS } from '../state/settingsStore';
import { useSyncStore } from '../state/syncStore';
import {
  SupabaseAuthService,
  UnconfiguredAuthService,
  clearSignOutForNewLogin,
  isSignOutPending,
  readLastUser,
  type AuthService,
  type AuthUser,
  type RequestLinkResult,
} from './AuthService';
import { RemoteError, type RemoteGateway } from './remote';
import { SupabaseGateway } from './SupabaseGateway';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import { SyncEngine, wholeMeta, type SyncStatus } from './SyncEngine';

export interface SignOutOptions {
  /** Also remove the progress and settings from this device. */
  clearLocal: boolean;
}

interface SyncActions {
  /** Sync now; resolves when it ended, whether it worked or not. Nothing while signed out. */
  syncNow: () => Promise<void>;
  /** Email a login link. Never rejects. */
  requestLink: (email: string) => Promise<RequestLinkResult>;
  /**
   * End the session on this device and forget the sync position. Rejects, with nothing changed,
   * when the login code cannot be loaded, and when the local store cannot be changed.
   */
  signOut: (options: SignOutOptions) => Promise<void>;
}

export interface SyncValue extends SyncActions {
  status: SyncStatus;
  /** The signed-in user, also while offline; null when signed out. */
  user: AuthUser | null;
  /** Whether this build has a server to sync with. */
  configured: boolean;
  /** Local changes that have not reached the account. */
  pendingChanges: number;
}

type LoadClient = () => Promise<SupabaseClient | null>;

interface Connection {
  auth: SupabaseAuthService;
  gateway: RemoteGateway;
}

/** One mounted provider: the login state and the engine, connected to the UI stores. */
interface SyncRuntime extends SyncActions {
  dispose: () => void;
}

/** Clear what a sign-out must clear; the engine must have stopped before. */
async function clearStore(
  store: ProgressStore,
  clearLocal: boolean,
): Promise<void> {
  if (!clearLocal) {
    await store.putSyncMeta(wholeMeta(null, {}));
    return;
  }
  await store.clearLocalData();
  // clearLocalData keeps the settings of the device itself.
  await store.putLocalSetting('speechRate', DEFAULT_SETTINGS.speechRate);
  resetSettings();
  // The pages must read the empty store.
  useSyncStore.getState().bumpRemoteVersion();
}

function startUnconfigured(store: ProgressStore): SyncRuntime {
  const auth: AuthService = new UnconfiguredAuthService();
  useSyncStore.getState().setUser(null);
  useSyncStore.getState().setStatus({ state: 'signedOut' });
  return {
    syncNow: () => Promise.resolve(),
    requestLink: (email) => auth.requestLink(email),
    signOut: ({ clearLocal }) => clearStore(store, clearLocal),
    dispose: () => undefined,
  };
}

function startConfigured(
  store: ProgressStore,
  loadClient: LoadClient,
): SyncRuntime {
  const ui = useSyncStore.getState;
  let disposed = false;
  let signingOut = false;
  let unsubscribeAuth: (() => void) | undefined;
  let connecting: Promise<Connection> | undefined;

  const open = async (): Promise<Connection> => {
    const client = await loadClient();
    if (!client) throw new Error('Supabase is not configured');
    if (disposed) throw new Error('Sync was stopped');
    const auth = new SupabaseAuthService(client.auth);
    unsubscribeAuth = auth.onChange(applyUser);
    return { auth, gateway: new SupabaseGateway(client) };
  };

  /** Load the client and follow its session, once; a failed load is tried again next time. */
  const connect = (): Promise<Connection> => {
    if (connecting) return connecting;
    const attempt = open();
    connecting = attempt;
    attempt.catch(() => {
      if (connecting === attempt) connecting = undefined;
    });
    return attempt;
  };

  /**
   * The gateway, once requests can be made as this user. Without a session supabase-js would
   * send the request as an anonymous one, which looks like an error of the account.
   */
  const gatewayFor = async (userId?: string): Promise<RemoteGateway> => {
    let connection: Connection;
    try {
      connection = await connect();
    } catch (error) {
      throw new RemoteError(
        'unreachable',
        error instanceof Error ? error.message : 'Client did not load',
        0,
      );
    }
    if (userId !== undefined) {
      const session = await connection.auth.checkSession(userId);
      if (session === 'unreachable') {
        throw new RemoteError('unreachable', 'Session was not renewed', 0);
      }
      if (session === 'missing') {
        throw new RemoteError('auth', 'No session for this user');
      }
    }
    return connection.gateway;
  };

  const engine = new SyncEngine({
    store,
    remote: {
      push: async (table, rows, userId) =>
        (await gatewayFor(userId)).push(table, rows, userId),
      pullPage: async (table, after, limit, userId) =>
        (await gatewayFor(userId)).pullPage(table, after, limit, userId),
    },
    onStatus: (status) => {
      if (!disposed) ui().setStatus(status);
    },
    onRemoteWrite: () => ui().bumpRemoteVersion(),
  });

  /** Runs inside the supabase-js auth callback: it must stay synchronous. */
  function applyUser(user: AuthUser | null): void {
    // An event that was under way must not undo a sign-out.
    if (disposed || (user && signingOut)) return;
    const previous = ui().user;
    if (previous?.id !== user?.id || previous?.email !== user?.email) {
      ui().setUser(user);
    }
    void engine.setUser(user);
    // The session is back after a failure: no need to wait for the planned retry.
    if (user && previous?.id === user.id && ui().status.state === 'error') {
      void engine.syncNow();
    }
  }

  const tryConnect = (): void => {
    connect().catch(() => {
      // Tried again on the next online event or sync.
    });
  };

  // The last user counts as signed in at once: reading the session can take long while the
  // server cannot be reached.
  // A login link starts a new session, so it ends a sign-out that was left unfinished; this has
  // to happen before supabase-js reads and removes the tokens from the URL.
  clearSignOutForNewLogin();
  applyUser(isSignOutPending() ? null : readLastUser());
  tryConnect();
  window.addEventListener('online', tryConnect);

  return {
    syncNow: () => engine.syncNow(),
    async requestLink(email) {
      try {
        return await (await connect()).auth.requestLink(email);
      } catch {
        return 'unreachable';
      }
    },
    async signOut({ clearLocal }) {
      // First, because without the client the session would stay and come back.
      const { auth } = await connect();
      signingOut = true;
      // Not awaited yet: telling the server can take long and must not hold up the rest.
      const ended = auth.signOut();
      try {
        applyUser(null);
        // From here on the engine cannot write to the store.
        await engine.setUser(null);
        await clearStore(store, clearLocal);
      } finally {
        await ended;
        signingOut = false;
      }
    },
    dispose() {
      disposed = true;
      window.removeEventListener('online', tryConnect);
      unsubscribeAuth?.();
      void engine.dispose();
    },
  };
}

const PENDING_DELAY_MS = 300;

/** Length of the outbox, read again shortly after writes and when a sync has ended. */
function usePendingChanges(store: ProgressStore): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest = 0;
    const read = (): void => {
      clearTimeout(timer);
      latest += 1;
      const mine = latest;
      store.getOutbox().then(
        (entries) => {
          if (active && mine === latest) setCount(entries.length);
        },
        () => undefined,
      );
    };
    const unsubscribeWrites = store.subscribeWrites(() => {
      clearTimeout(timer);
      timer = setTimeout(read, PENDING_DELAY_MS);
    });
    const unsubscribeSync = useSyncStore.subscribe((state, previous) => {
      const changed =
        state.status !== previous.status ||
        state.remoteVersion !== previous.remoteVersion;
      if (changed && state.status.state !== 'syncing') read();
    });
    read();
    return () => {
      active = false;
      clearTimeout(timer);
      unsubscribeWrites();
      unsubscribeSync();
    };
  }, [store]);
  return count;
}

const SyncContext = createContext<
  (SyncActions & Pick<SyncValue, 'configured' | 'pendingChanges'>) | null
>(null);

interface SyncProviderProps {
  /** Override for tests; when given, the app counts as configured. */
  loadClient?: LoadClient;
  children: ReactNode;
}

/**
 * Connects login and sync to the current ProgressStore. Everything starts after the first
 * render and runs in the background; without Supabase env values nothing is loaded.
 */
export function SyncProvider({ loadClient, children }: SyncProviderProps) {
  const store = useProgress();
  const [configured] = useState(
    () => loadClient !== undefined || isSupabaseConfigured(),
  );
  const [load] = useState<LoadClient>(
    () => loadClient ?? (() => getSupabaseClient()),
  );
  const runtimeRef = useRef<SyncRuntime | null>(null);
  const pendingChanges = usePendingChanges(store);

  useEffect(() => {
    const runtime = configured
      ? startConfigured(store, load)
      : startUnconfigured(store);
    runtimeRef.current = runtime;
    return () => {
      runtimeRef.current = null;
      runtime.dispose();
    };
  }, [store, configured, load]);

  const actions = useMemo<SyncActions>(
    () => ({
      syncNow: async () => runtimeRef.current?.syncNow(),
      requestLink: async (email) =>
        (await runtimeRef.current?.requestLink(email)) ?? 'failed',
      signOut: async (options) => runtimeRef.current?.signOut(options),
    }),
    [],
  );
  const value = useMemo(
    () => ({ ...actions, configured, pendingChanges }),
    [actions, configured, pendingChanges],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

const OUTSIDE_PROVIDER: SyncValue = {
  status: { state: 'signedOut' },
  user: null,
  configured: false,
  pendingChanges: 0,
  syncNow: () => Promise.resolve(),
  requestLink: () => Promise.resolve('unconfigured'),
  signOut: () => Promise.resolve(),
};

/** Login and sync state with its actions; unconfigured and signed out without a provider. */
export function useSync(): SyncValue {
  const context = useContext(SyncContext);
  const status = useSyncStore((state) => state.status);
  const user = useSyncStore((state) => state.user);
  return context ? { ...context, status, user } : OUTSIDE_PROVIDER;
}
