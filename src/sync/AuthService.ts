import type { SupabaseClient } from '@supabase/supabase-js';

export interface AuthUser {
  id: string;
  email: string;
}

export type RequestLinkResult =
  | 'sent'
  | 'not-allowed'
  | 'rate-limited'
  | 'unreachable'
  | 'failed'
  | 'unconfigured';

/**
 * Whether requests can be made for a user now. `unreachable`: signed in, but the expired token
 * could not be renewed yet. `missing`: no session, or the session of another user.
 */
export type SessionState = 'ready' | 'unreachable' | 'missing';

/** Email magic-link login. No method ever rejects. */
export interface AuthService {
  /** The user of the persisted session, or null when signed out. */
  getUser(): Promise<AuthUser | null>;
  /**
   * Report sign-in and sign-out. A session that only cannot be renewed yet (offline, server
   * down) still counts as signed in. Returns the unsubscribe function.
   */
  onChange(listener: (user: AuthUser | null) => void): () => void;
  /** Email a login link to an account that already exists; never creates one. */
  requestLink(email: string): Promise<RequestLinkResult>;
  /** Clear the session on this device, even when the server cannot be reached. */
  signOut(): Promise<void>;
}

/** The shape of an auth-js error that this module reads. */
interface AuthErrorLike {
  name?: string;
  message?: string;
  status?: number;
  code?: string;
}

interface SessionLike {
  user: { id: string; email?: string };
}

/** The part of supabase-js `client.auth` that AuthService uses, so tests can fake it. */
export interface AuthApi {
  signInWithOtp(credentials: {
    email: string;
    options: { shouldCreateUser: boolean; emailRedirectTo: string };
  }): Promise<{ error: AuthErrorLike | null }>;
  getSession(): Promise<{
    data: { session: SessionLike | null };
    error?: AuthErrorLike | null;
  }>;
  onAuthStateChange(
    callback: (event: string, session: SessionLike | null) => void,
  ): { data: { subscription: { unsubscribe(): void } } };
  signOut(options: {
    scope: 'local';
  }): Promise<{ error: AuthErrorLike | null }>;
}

/** Where the login link lands; the router handles this path. */
export const LOGIN_DONE_PATH = '/dang-nhap/xong';

const NOT_ALLOWED_CODES = new Set([
  'signup_disabled',
  'user_not_found',
  'email_provider_disabled',
]);
const RATE_LIMIT_CODES = new Set([
  'over_email_send_rate_limit',
  'over_request_rate_limit',
]);
// Gateway statuses and Cloudflare 52x that auth-js wraps as a retryable fetch error.
const UNREACHABLE_STATUSES = new Set([0, 502, 503, 504]);

function toUser(session: SessionLike | null | undefined): AuthUser | null {
  if (!session) return null;
  return { id: session.user.id, email: session.user.email ?? '' };
}

const LAST_USER_KEY = 'hoc-tieng-trung:last-user';

/**
 * The user this device was last signed in as, until a real sign-out. auth-js hides a stored
 * session while its token is expired and cannot be renewed, so this is what tells an owner who
 * is offline from someone who is signed out.
 */
export function readLastUser(): AuthUser | null {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(LAST_USER_KEY) ?? 'null',
    );
    if (typeof value !== 'object' || value === null) return null;
    const { id, email } = value as Partial<Record<keyof AuthUser, unknown>>;
    return typeof id === 'string' && typeof email === 'string'
      ? { id, email }
      : null;
  } catch {
    return null;
  }
}

function writeLastUser(user: AuthUser | null): void {
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // Storage is blocked: the user is only known while the session can be read.
  }
}

function asErrorLike(error: unknown): AuthErrorLike {
  return typeof error === 'object' && error !== null
    ? (error as AuthErrorLike)
    : {};
}

/**
 * Map an auth-js error to a result. A fetch that never got a response is an
 * AuthRetryableFetchError with status 0 (see auth-js lib/fetch.ts handleError).
 */
export function classifyLinkError(error: unknown): RequestLinkResult {
  const e = asErrorLike(error);
  if (e.status === 429 || (e.code && RATE_LIMIT_CODES.has(e.code))) {
    return 'rate-limited';
  }
  if (e.code && NOT_ALLOWED_CODES.has(e.code)) return 'not-allowed';
  if (
    e.name === 'AuthRetryableFetchError' &&
    e.status !== undefined &&
    (UNREACHABLE_STATUSES.has(e.status) || (e.status >= 520 && e.status <= 530))
  ) {
    return 'unreachable';
  }
  // A fetch that throws before auth-js wraps it (offline in some browsers).
  if (e.name === 'TypeError') return 'unreachable';
  return 'failed';
}

/** Whether a session read failed only because the server could not be reached. */
function isTransient(error: unknown): boolean {
  const { name } = asErrorLike(error);
  return name === 'AuthRetryableFetchError' || name === 'TypeError';
}

export class SupabaseAuthService implements AuthService {
  constructor(
    private readonly auth: AuthApi,
    private readonly origin: () => string = () => globalThis.location.origin,
  ) {}

  async getUser(): Promise<AuthUser | null> {
    const { user, transient } = await this.readSession();
    return user ?? (transient ? readLastUser() : null);
  }

  /** Renews an expired token when it can, so it is also the check before a sync request. */
  async checkSession(userId: string): Promise<SessionState> {
    const { user, transient } = await this.readSession();
    if (user?.id === userId) return 'ready';
    return transient ? 'unreachable' : 'missing';
  }

  onChange(listener: (user: AuthUser | null) => void): () => void {
    let subscription: { unsubscribe(): void } | undefined;
    let active = true;
    /** Counts events, so a late session check does not undo a newer one. */
    let events = 0;
    const report = (user: AuthUser | null): void => {
      writeLastUser(user);
      try {
        listener(user);
      } catch {
        // A faulty listener must not break supabase-js.
      }
    };
    try {
      // The callback stays synchronous: supabase-js holds its lock while it runs.
      const result = this.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        events += 1;
        const seen = events;
        const lastUser = readLastUser();
        // INITIAL_SESSION also has no session when an expired token could not be renewed.
        if (event !== 'INITIAL_SESSION' || session || !lastUser) {
          report(toUser(session));
          return;
        }
        report(lastUser);
        // Outside the callback, because the read may need the lock.
        setTimeout(() => {
          void this.readSession().then(({ user, transient }) => {
            if (active && events === seen && !user && !transient) report(null);
          });
        }, 0);
      });
      subscription = result.data.subscription;
    } catch {
      // No subscription: the listener is never called.
    }
    return () => {
      active = false;
      try {
        subscription?.unsubscribe();
      } catch {
        // Already gone.
      }
      subscription = undefined;
    };
  }

  async requestLink(email: string): Promise<RequestLinkResult> {
    try {
      const { error } = await this.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${this.origin()}${LOGIN_DONE_PATH}`,
        },
      });
      return error ? classifyLinkError(error) : 'sent';
    } catch (error) {
      return classifyLinkError(error);
    }
  }

  async signOut(): Promise<void> {
    writeLastUser(null);
    try {
      // Scope local removes the session before the revoke request, so it holds when the network
      // is down; the default global scope keeps the session when that request fails.
      await this.auth.signOut({ scope: 'local' });
    } catch {
      // The local session is already cleared; revoking on the server is best effort.
    }
    // A token renewed while signing out may have reported the user once more.
    writeLastUser(null);
  }

  private async readSession(): Promise<{
    user: AuthUser | null;
    /** No user could be read, but only because the server could not be reached. */
    transient: boolean;
  }> {
    try {
      const { data, error } = await this.auth.getSession();
      const user = toUser(data.session);
      return { user, transient: !user && isTransient(error) };
    } catch (error) {
      return { user: null, transient: isTransient(error) };
    }
  }
}

/** Used when the Supabase env is not set: the app runs on this device only. */
export class UnconfiguredAuthService implements AuthService {
  getUser(): Promise<AuthUser | null> {
    return Promise.resolve(null);
  }

  onChange(): () => void {
    return () => undefined;
  }

  requestLink(): Promise<RequestLinkResult> {
    return Promise.resolve('unconfigured');
  }

  signOut(): Promise<void> {
    return Promise.resolve();
  }
}

/** The service for a client from `getSupabaseClient()`, or the unconfigured one for null. */
export function createAuthService(client: SupabaseClient | null): AuthService {
  return client
    ? new SupabaseAuthService(client.auth)
    : new UnconfiguredAuthService();
}
