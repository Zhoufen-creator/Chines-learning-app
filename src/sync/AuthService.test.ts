import { describe, expect, it, vi } from 'vitest';
import {
  SupabaseAuthService,
  UnconfiguredAuthService,
  createAuthService,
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
