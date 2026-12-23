import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SupabaseAuthService,
  UnconfiguredAuthService,
  clearSignOutForNewLogin,
  createAuthService,
  isSignOutPending,
  readLastUser,
  type AuthApi,
} from './AuthService';

interface Session {
  user: { id: string; email?: string };
}

type Callback = (event: string, session: Session | null) => void;

/** A fake of client.auth; signOut clears the stored session first, as auth-js does for scope local. */
function fakeAuth(initial: Session | null = null) {
  let session = initial;
  const callbacks = new Set<Callback>();
  const unsubscribe = vi.fn();
  const api = {
    signInWithOtp: vi.fn<AuthApi['signInWithOtp']>(() =>
      Promise.resolve({ error: null }),
    ),
    getSession: vi.fn(() => Promise.resolve({ data: { session } })),
    onAuthStateChange: vi.fn((cb: Callback) => {
      callbacks.add(cb);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              unsubscribe();
              callbacks.delete(cb);
            },
          },
        },
      };
    }),
    signOut: vi.fn<AuthApi['signOut']>(() => {
      session = null;
      return Promise.resolve({ error: null });
    }),
  };
  return {
    api: api as AuthApi,
    mocks: api,
    unsubscribe,
    emit(event: string, next: Session | null) {
      session = next;
      for (const cb of [...callbacks]) cb(event, next);
    },
  };
}

const ORIGIN = 'https://hoc.example.app';
const service = (auth: AuthApi) => new SupabaseAuthService(auth, () => ORIGIN);

function apiError(
  status: number,
  code: string | undefined,
  name = 'AuthApiError',
) {
  return { name, message: 'x', status, code };
}

beforeEach(() => {
  localStorage.clear();
});

describe('SupabaseAuthService.requestLink', () => {
  it('asks only for existing accounts, redirects to /dang-nhap/xong and resolves to sent', async () => {
    const fake = fakeAuth();
    await expect(service(fake.api).requestLink('a@b.vn')).resolves.toBe('sent');
    expect(fake.mocks.signInWithOtp).toHaveBeenCalledWith({
      email: 'a@b.vn',
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${ORIGIN}/dang-nhap/xong`,
      },
    });
    const call = fake.mocks.signInWithOtp.mock.calls[0]?.[0];
    expect(call?.options.emailRedirectTo.endsWith('/dang-nhap/xong')).toBe(
      true,
    );
  });

  it.each([
    ['signup_disabled (422)', apiError(422, 'signup_disabled'), 'not-allowed'],
    ['user_not_found', apiError(400, 'user_not_found'), 'not-allowed'],
    ['HTTP 429', apiError(429, undefined), 'rate-limited'],
    [
      'email send rate limit',
      apiError(429, 'over_email_send_rate_limit'),
      'rate-limited',
    ],
    [
      'fetch failure (status 0)',
      apiError(0, undefined, 'AuthRetryableFetchError'),
      'unreachable',
    ],
    [
      'gateway 503',
      apiError(503, undefined, 'AuthRetryableFetchError'),
      'unreachable',
    ],
    [
      'fetch TypeError',
      { name: 'TypeError', message: 'Failed to fetch' },
      'unreachable',
    ],
    [
      'server error 500',
      apiError(500, undefined, 'AuthRetryableFetchError'),
      'failed',
    ],
    ['invalid email', apiError(400, 'validation_failed'), 'failed'],
    ['no details', {}, 'failed'],
  ])('maps %s to %s', async (_name, error, expected) => {
    const returned = fakeAuth();
    returned.mocks.signInWithOtp.mockResolvedValueOnce({ error } as never);
    await expect(service(returned.api).requestLink('a@b.vn')).resolves.toBe(
      expected,
    );

    const thrown = fakeAuth();
    thrown.mocks.signInWithOtp.mockRejectedValueOnce(error);
    await expect(service(thrown.api).requestLink('a@b.vn')).resolves.toBe(
      expected,
    );
  });

  it('resolves to failed when something that is not an object is thrown', async () => {
    const fake = fakeAuth();
    fake.mocks.signInWithOtp.mockRejectedValueOnce('boom');
    await expect(service(fake.api).requestLink('a@b.vn')).resolves.toBe(
      'failed',
    );
  });
});

describe('SupabaseAuthService.onChange', () => {
  it('reports the user on sign-in and null on sign-out, and stops after unsubscribe', () => {
    const fake = fakeAuth();
    const listener = vi.fn();
    const stop = service(fake.api).onChange(listener);

    fake.emit('SIGNED_IN', { user: { id: 'u1', email: 'a@b.vn' } });
    expect(listener).toHaveBeenLastCalledWith({ id: 'u1', email: 'a@b.vn' });
    fake.emit('SIGNED_OUT', null);
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    fake.emit('SIGNED_IN', { user: { id: 'u1', email: 'a@b.vn' } });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(() => stop()).not.toThrow();
  });

  it('calls the listener synchronously and survives a throwing listener', () => {
    const fake = fakeAuth();
    const listener = vi.fn(() => {
      throw new Error('listener bug');
    });
    service(fake.api).onChange(listener);
    expect(() => fake.emit('SIGNED_IN', { user: { id: 'u1' } })).not.toThrow();
    expect(listener).toHaveBeenCalledWith({ id: 'u1', email: '' });
  });

  it('returns a working unsubscribe when subscribing throws', () => {
    const fake = fakeAuth();
    fake.mocks.onAuthStateChange.mockImplementationOnce(() => {
      throw new Error('no client');
    });
    const stop = service(fake.api).onChange(vi.fn());
    expect(() => stop()).not.toThrow();
  });
});

describe('SupabaseAuthService.getUser', () => {
  it('resolves to the persisted session user', async () => {
    const fake = fakeAuth({ user: { id: 'u1', email: 'a@b.vn' } });
    await expect(service(fake.api).getUser()).resolves.toEqual({
      id: 'u1',
      email: 'a@b.vn',
    });
  });

  it('resolves to null with no session or when reading fails', async () => {
    await expect(service(fakeAuth().api).getUser()).resolves.toBeNull();
    const broken = fakeAuth();
    broken.mocks.getSession.mockRejectedValueOnce(new Error('storage'));
    await expect(service(broken.api).getUser()).resolves.toBeNull();
  });
});

describe('a stored session whose token cannot be renewed (FR-18)', () => {
  const USER = { id: 'u1', email: 'a@b.vn' };
  const RETRYABLE = apiError(0, undefined, 'AuthRetryableFetchError');
  type SessionResult = Awaited<ReturnType<AuthApi['getSession']>>;

  /** Signs in once, then makes getSession answer like auth-js after a failed refresh. */
  function expired(error: SessionResult['error']) {
    const fake = fakeAuth();
    const svc = service(fake.api);
    const stop = svc.onChange(vi.fn());
    fake.emit('SIGNED_IN', { user: USER });
    stop();
    fake.mocks.getSession.mockImplementation(() =>
      Promise.resolve({ data: { session: null }, error } as never),
    );
    const listener = vi.fn();
    service(fake.api).onChange(listener);
    return { fake, svc: service(fake.api), listener };
  }

  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('keeps the last user while the server cannot be reached', async () => {
    const { fake, svc, listener } = expired(RETRYABLE);
    fake.emit('INITIAL_SESSION', null);
    await nextTask();
    expect(listener.mock.calls).toEqual([[USER]]);
    await expect(svc.getUser()).resolves.toEqual(USER);
    await expect(svc.checkSession('u1')).resolves.toBe('unreachable');
    expect(readLastUser()).toEqual(USER);
  });

  it('makes no client call inside the callback', () => {
    const { fake } = expired(RETRYABLE);
    fake.emit('INITIAL_SESSION', null);
    expect(fake.mocks.getSession).not.toHaveBeenCalled();
  });

  it('forgets the user when the server refuses the refresh', async () => {
    const { fake, svc, listener } = expired(
      apiError(400, 'refresh_token_not_found'),
    );
    fake.emit('SIGNED_OUT', null);
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(readLastUser()).toBeNull();
    await expect(svc.getUser()).resolves.toBeNull();
    await expect(svc.checkSession('u1')).resolves.toBe('missing');
  });

  it('forgets the user when there is no stored session any more', async () => {
    const { fake, listener } = expired(null);
    fake.emit('INITIAL_SESSION', null);
    await nextTask();
    expect(listener.mock.calls).toEqual([[USER], [null]]);
    expect(readLastUser()).toBeNull();
  });

  it('a sign-in during that check wins', async () => {
    const { fake, listener } = expired(null);
    fake.emit('INITIAL_SESSION', null);
    fake.emit('SIGNED_IN', { user: { id: 'u2', email: 'c@d.vn' } });
    await nextTask();
    expect(listener).toHaveBeenLastCalledWith({ id: 'u2', email: 'c@d.vn' });
    expect(readLastUser()?.id).toBe('u2');
  });

  it('signOut forgets the user although the server cannot be reached', async () => {
    const { fake, svc } = expired(RETRYABLE);
    fake.mocks.signOut.mockResolvedValueOnce({ error: RETRYABLE });
    await svc.signOut();
    expect(readLastUser()).toBeNull();
    await expect(svc.getUser()).resolves.toBeNull();
  });

  it('real auth-js: offline with an expired token keeps the user, a refused refresh does not', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      let online = false;
      const client = createClient('http://auth.test', 'sb_publishable_x', {
        auth: { storageKey: 'session', detectSessionInUrl: false },
        global: {
          fetch: () =>
            online
              ? Promise.resolve(
                  Response.json(
                    { code: 'refresh_token_not_found', message: 'gone' },
                    { status: 400 },
                  ),
                )
              : Promise.reject(new TypeError('Failed to fetch')),
        },
      });
      localStorage.setItem(
        'session',
        JSON.stringify({
          access_token: 'a.b.c',
          refresh_token: 'r',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) - 60,
          user: USER,
        }),
      );
      const known = fakeAuth();
      service(known.api).onChange(vi.fn());
      known.emit('SIGNED_IN', { user: USER });

      const svc = service(client.auth as AuthApi);
      const listener = vi.fn();
      svc.onChange(listener);
      await vi.advanceTimersByTimeAsync(40_000);
      expect(listener.mock.calls).toEqual([[USER]]);
      await expect(svc.checkSession('u1')).resolves.toBe('unreachable');

      online = true;
      // Longer than the time for which auth-js repeats a failed refresh.
      await vi.advanceTimersByTimeAsync(90_000);
      await expect(svc.checkSession('u1')).resolves.toBe('missing');
      expect(listener).toHaveBeenLastCalledWith(null);
      expect(readLastUser()).toBeNull();
      await client.auth.dispose();
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it('ignores a remembered value that is not a user', () => {
    expired(null);
    const key = localStorage.key(0) as string;
    for (const value of ['{', '1', '{"id":1,"email":"x"}']) {
      localStorage.setItem(key, value);
      expect(readLastUser()).toBeNull();
    }
  });
});

describe('SupabaseAuthService.checkSession', () => {
  it('is ready only for the user of the session', async () => {
    const svc = service(fakeAuth({ user: { id: 'u1' } }).api);
    await expect(svc.checkSession('u1')).resolves.toBe('ready');
    await expect(svc.checkSession('u2')).resolves.toBe('missing');
  });
});

describe('SupabaseAuthService.signOut', () => {
  it('signs out of this device only, which clears the session before any request', async () => {
    const fake = fakeAuth({ user: { id: 'u1', email: 'a@b.vn' } });
    const svc = service(fake.api);
    await expect(svc.signOut()).resolves.toBeUndefined();
    expect(fake.mocks.signOut).toHaveBeenCalledWith({ scope: 'local' });
    await expect(svc.getUser()).resolves.toBeNull();
  });

  it('resolves and leaves no session when the remote sign-out fails', async () => {
    for (const failure of ['error', 'throw'] as const) {
      const fake = fakeAuth({ user: { id: 'u1', email: 'a@b.vn' } });
      // Like auth-js scope local: the session goes first, then the revoke request fails.
      fake.mocks.signOut.mockImplementationOnce(() => {
        fake.emit('SIGNED_OUT', null);
        return failure === 'error'
          ? Promise.resolve({
              error: apiError(0, undefined, 'AuthRetryableFetchError'),
            })
          : Promise.reject(new TypeError('Failed to fetch'));
      });
      const svc = service(fake.api);
      await expect(svc.signOut()).resolves.toBeUndefined();
      await expect(svc.getUser()).resolves.toBeNull();
    }
  });
});

describe('a sign-out that a reload interrupts', () => {
  const USER = { id: 'u1', email: 'a@b.vn' };
  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 5));

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('is marked before the sign-out starts, and unmarked when it ended', async () => {
    const fake = fakeAuth({ user: USER });
    let finish: () => void = () => undefined;
    fake.mocks.signOut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ error: null });
        }),
    );
    const ended = service(fake.api).signOut();
    expect(isSignOutPending()).toBe(true);
    expect(readLastUser()).toBeNull();
    finish();
    await ended;
    expect(isSignOutPending()).toBe(false);
  });

  it('after a reload reports no user, finishes the sign-out, and only then clears the marker', async () => {
    // The first page: the sign-out started, the session is still stored, the page was closed.
    localStorage.setItem('hoc-tieng-trung:signing-out', '1');
    const fake = fakeAuth({ user: USER });
    let finish: () => void = () => undefined;
    fake.mocks.signOut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ error: null });
        }),
    );
    const listener = vi.fn();
    const svc = service(fake.api);
    svc.onChange(listener);
    fake.emit('INITIAL_SESSION', { user: USER });
    fake.emit('TOKEN_REFRESHED', { user: USER });
    await nextTask();
    await expect(svc.getUser()).resolves.toBeNull();
    expect(fake.mocks.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(isSignOutPending()).toBe(true);
    expect(listener.mock.calls.every(([user]) => user === null)).toBe(true);
    expect(readLastUser()).toBeNull();

    finish();
    await nextTask();
    expect(isSignOutPending()).toBe(false);
    expect(readLastUser()).toBeNull();
    // Later events are normal again.
    fake.emit('SIGNED_IN', { user: USER });
    expect(listener).toHaveBeenLastCalledWith(USER);
  });

  it('a login link in the URL ends the pending sign-out, so nobody is locked out', () => {
    localStorage.setItem('hoc-tieng-trung:signing-out', '1');
    clearSignOutForNewLogin();
    expect(isSignOutPending()).toBe(true);
    window.history.replaceState(
      null,
      '',
      '/dang-nhap/xong#access_token=a.b.c&refresh_token=r&type=magiclink',
    );
    clearSignOutForNewLogin();
    expect(isSignOutPending()).toBe(false);
  });
});

describe('UnconfiguredAuthService', () => {
  it('has no user, cannot send a link, and nothing rejects', async () => {
    const svc = new UnconfiguredAuthService();
    await expect(svc.getUser()).resolves.toBeNull();
    await expect(svc.requestLink()).resolves.toBe('unconfigured');
    await expect(svc.signOut()).resolves.toBeUndefined();
    const stop = svc.onChange();
    expect(() => stop()).not.toThrow();
  });

  it('is what createAuthService returns for a null client', () => {
    expect(createAuthService(null)).toBeInstanceOf(UnconfiguredAuthService);
  });
});
