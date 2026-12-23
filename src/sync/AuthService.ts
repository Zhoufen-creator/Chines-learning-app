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

/** Email magic-link login. No method ever rejects. */
export interface AuthService {
  /** The user of the persisted session, or null when signed out. */
  getUser(): Promise<AuthUser | null>;
  /** Report sign-in and sign-out. Returns the unsubscribe function. */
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
  getSession(): Promise<{ data: { session: SessionLike | null } }>;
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

export class SupabaseAuthService implements AuthService {
  constructor(
    private readonly auth: AuthApi,
    private readonly origin: () => string = () => globalThis.location.origin,
  ) {}

  async getUser(): Promise<AuthUser | null> {
    try {
      const { data } = await this.auth.getSession();
      return toUser(data.session);
    } catch {
      return null;
    }
  }

  onChange(listener: (user: AuthUser | null) => void): () => void {
    let subscription: { unsubscribe(): void } | undefined;
    let active = true;
    try {
      // The callback stays synchronous: supabase-js holds its lock while it runs.
      const result = this.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        try {
          listener(toUser(session));
        } catch {
          // A faulty listener must not break supabase-js.
        }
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
    try {
      // Scope local removes the session before the revoke request, so it holds when the network
      // is down; the default global scope keeps the session when that request fails.
      await this.auth.signOut({ scope: 'local' });
    } catch {
      // The local session is already cleared; revoking on the server is best effort.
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
