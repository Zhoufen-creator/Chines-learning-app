import type { SupabaseClient } from '@supabase/supabase-js';

type SupabaseModule = typeof import('@supabase/supabase-js');

export interface SupabaseEnv {
  url: string | undefined;
  publishableKey: string | undefined;
}

/** Loads supabase-js; a dynamic import keeps it out of the entry chunk. */
export type SupabaseLoader = () => Promise<
  Pick<SupabaseModule, 'createClient'>
>;

const loadSupabase: SupabaseLoader = () => import('@supabase/supabase-js');

/** A request without a complete answer after this long fails, so a sync cannot hang. */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * Answers to a token refresh that only say the server is paused or busy. auth-js treats these as
 * final and deletes the stored session, but the owner is still signed in.
 */
const BUSY_REFRESH_STATUSES = new Set([408, 429, 540]);
/** A status that auth-js counts as retryable and keeps the session for. */
const RETRYABLE_STATUS = 503;

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function isRefreshRequest(input: Parameters<typeof fetch>[0]): boolean {
  const url = urlOf(input);
  return (
    url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token')
  );
}

/**
 * Turn a busy answer to the refresh request into a retryable one. Only the refresh: the 429 of
 * the login-link request stays visible, and 400, 401 and 403 still mean a refused session.
 */
function keepSessionOnBusy(
  input: Parameters<typeof fetch>[0],
  response: Response,
): Response {
  if (!BUSY_REFRESH_STATUSES.has(response.status) || !isRefreshRequest(input)) {
    return response;
  }
  return new Response(null, {
    status: RETRYABLE_STATUS,
    statusText: `HTTP ${response.status}`,
    headers: response.headers,
  });
}

/**
 * A fetch that aborts after a timeout, also while the body is still being read. supabase-js
 * reports an aborted request like a failed connection (status 0).
 */
export function fetchWithTimeout(
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): typeof fetch {
  return async (input, init) => {
    const controller = new AbortController();
    const outer = init?.signal;
    const abortWithOuter = (): void => controller.abort(outer?.reason);
    if (outer?.aborted) abortWithOuter();
    outer?.addEventListener('abort', abortWithOuter, { once: true });
    // Not cleared when the headers arrive, because the body can hang too. Aborting a request
    // that has finished does nothing.
    setTimeout(
      () =>
        controller.abort(new DOMException('Request timed out', 'TimeoutError')),
      timeoutMs,
    );
    const response = await fetch(input, { ...init, signal: controller.signal });
    return keepSessionOnBusy(input, response);
  };
}

function readEnv(): SupabaseEnv {
  return {
    url: import.meta.env.VITE_SUPABASE_URL,
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  };
}

/** Whether both public values are set; when not, no client is ever created. */
export function isSupabaseConfigured(env: SupabaseEnv = readEnv()): boolean {
  return Boolean(env.url?.trim() && env.publishableKey?.trim());
}

/**
 * Create a client from the public URL and publishable key. Returns null, without loading
 * supabase-js, when either value is empty: the app then runs offline-only.
 */
export async function createSupabaseClient(
  env: SupabaseEnv = readEnv(),
  load: SupabaseLoader = loadSupabase,
): Promise<SupabaseClient | null> {
  const url = env.url?.trim();
  const key = env.publishableKey?.trim();
  if (!url || !key) return null;
  const { createClient } = await load();
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
    },
    global: { fetch: fetchWithTimeout() },
  });
}

let shared: Promise<SupabaseClient | null> | undefined;

/**
 * The one client of the app, created on first use from the build-time env. A failed load (offline,
 * chunk not fetched) is forgotten so the next call retries; a created client stays shared.
 */
export function getSupabaseClient(
  env?: SupabaseEnv,
  load?: SupabaseLoader,
): Promise<SupabaseClient | null> {
  if (shared) return shared;
  const attempt = createSupabaseClient(env, load);
  shared = attempt;
  attempt.catch(() => {
    if (shared === attempt) shared = undefined;
  });
  return attempt;
}

/** Test hook: drop the shared client. */
export function resetSupabaseClientForTests(): void {
  shared = undefined;
}
