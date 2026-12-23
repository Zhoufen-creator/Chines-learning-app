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

function readEnv(): SupabaseEnv {
  return {
    url: import.meta.env.VITE_SUPABASE_URL,
    publishableKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  };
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
