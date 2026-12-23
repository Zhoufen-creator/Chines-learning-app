import { afterEach, describe, expect, it, vi } from 'vitest';
import { RemoteError } from './remote';
import { SupabaseGateway } from './SupabaseGateway';
import {
  REQUEST_TIMEOUT_MS,
  createSupabaseClient,
  fetchWithTimeout,
  getSupabaseClient,
  isSupabaseConfigured,
  resetSupabaseClientForTests,
  type SupabaseLoader,
} from './supabaseClient';

function loaderWith(createClient: ReturnType<typeof vi.fn>): SupabaseLoader {
  return vi.fn(() =>
    Promise.resolve({ createClient: createClient as never }),
  ) as SupabaseLoader;
}

describe('createSupabaseClient', () => {
  it.each([
    ['url is undefined', undefined, 'sb_publishable_x'],
    ['url is empty', '', 'sb_publishable_x'],
    ['url is blank', '   ', 'sb_publishable_x'],
    ['key is undefined', 'http://127.0.0.1:54321', undefined],
    ['key is empty', 'http://127.0.0.1:54321', ''],
    ['both are empty', '', ''],
  ])(
    'returns null without loading supabase-js when %s',
    async (_name, url, publishableKey) => {
      const createClient = vi.fn();
      const load = loaderWith(createClient);
      await expect(
        createSupabaseClient({ url, publishableKey }, load),
      ).resolves.toBeNull();
      expect(load).not.toHaveBeenCalled();
      expect(createClient).not.toHaveBeenCalled();
      expect(isSupabaseConfigured({ url, publishableKey })).toBe(false);
    },
  );

  it('creates one client with the session options', async () => {
    const client = { tag: 'client' };
    const createClient = vi.fn(() => client);
    const load = loaderWith(createClient);
    const result = await createSupabaseClient(
      { url: 'http://127.0.0.1:54321', publishableKey: 'sb_publishable_x' },
      load,
    );
    expect(result).toBe(client);
    expect(load).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(
      'http://127.0.0.1:54321',
      'sb_publishable_x',
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'implicit',
        },
        global: { fetch: expect.any(Function) },
      },
    );
  });
});

describe('request timeout', () => {
  /** A fetch that only ends when it is aborted, like a server that never answers. */
  function hangingFetch(_input: unknown, init?: RequestInit) {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () =>
        reject(init.signal?.reason as Error),
      );
    });
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('ends a hung request of the real client after 30 s as an unreachable error', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(hangingFetch);
    vi.stubGlobal('fetch', fetchMock);
    const client = await createSupabaseClient({
      url: 'http://127.0.0.1:54321',
      publishableKey: 'sb_publishable_x',
    });
    if (!client) throw new Error('No client');
    await client.auth.getSession();
    const results: unknown[] = [];
    const gateway = new SupabaseGateway(client);
    const settled = [
      gateway.pullPage('cards', null, 500, 'u1'),
      gateway.push(
        'records',
        [{ key: 'speed60', value: 1, updatedAt: '2026-03-01T08:00:00.000Z' }],
        'u1',
      ),
    ].map((call) => call.catch((error: unknown) => results.push(error)));

    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all(settled);
    expect(results).toHaveLength(2);
    for (const error of results) {
      expect(error).toBeInstanceOf(RemoteError);
      expect(error).toMatchObject({ kind: 'unreachable' });
    }
    await client.auth.dispose();
  });

  it('passes the request on and also follows the signal of the caller', async () => {
    const fetchMock = vi.fn(hangingFetch);
    vi.stubGlobal('fetch', fetchMock);
    const caller = new AbortController();
    const request = fetchWithTimeout(60_000)('http://x.test/', {
      method: 'POST',
      signal: caller.signal,
    });
    caller.abort(new Error('caller stopped'));
    await expect(request).rejects.toThrow('caller stopped');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://x.test/',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});

describe('getSupabaseClient', () => {
  const env = {
    url: 'http://127.0.0.1:54321',
    publishableKey: 'sb_publishable_x',
  };

  afterEach(() => {
    resetSupabaseClientForTests();
  });

  it('retries after a failed load and then keeps one shared client', async () => {
    const client = { tag: 'client' };
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('chunk failed'))
      .mockResolvedValue({
        createClient: () => client,
      }) as unknown as SupabaseLoader;

    await expect(getSupabaseClient(env, load)).rejects.toThrow('chunk failed');
    await expect(getSupabaseClient(env, load)).resolves.toBe(client);
    await expect(getSupabaseClient(env, load)).resolves.toBe(client);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
