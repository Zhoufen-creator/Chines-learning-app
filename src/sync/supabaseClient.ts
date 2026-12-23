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
 * A fetch that aborts after a timeout, also while the body is still being read. supabase-js
 * reports an aborted request like a failed connection (status 0).
 */
export function fetchWithTimeout(
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): typeof fetch {
  return (input, init) => {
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
    return fetch(input, { ...init, signal: controller.signal });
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
