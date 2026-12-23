import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSupabaseClient,
  getSupabaseClient,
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
      },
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
