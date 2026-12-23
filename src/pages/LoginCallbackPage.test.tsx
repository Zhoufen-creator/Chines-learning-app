import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vi as viText } from '../i18n/vi';
import type { SyncValue } from '../sync/SyncContext';
import { useSyncStore } from '../state/syncStore';
import LoginCallbackPage from './LoginCallbackPage';

const text = viText.account.callback;

vi.mock('../sync/SyncContext', async (importOriginal) => {
  const original = await importOriginal<typeof import('../sync/SyncContext')>();
  return {
    ...original,
    // The real hook reads the store; only the provider is left out.
    useSync: () =>
      ({
        status: useSyncStore.getState().status,
        user: useSyncStore((state) => state.user),
      }) as SyncValue,
  };
});

let currentUrl = '';
function UrlProbe() {
  const { pathname, search, hash } = useLocation();
  // eslint-disable-next-line react-hooks/globals
  currentUrl = `${pathname}${search}${hash}`;
  return null;
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <UrlProbe />
      <LoginCallbackPage />
    </MemoryRouter>,
  );
}

function signIn(): void {
  act(() => useSyncStore.getState().setUser({ id: 'u1', email: 'an@vi.du' }));
}

beforeEach(() => {
  vi.useFakeTimers();
  useSyncStore.setState({ user: null });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LoginCallbackPage (FR-18)', () => {
  it('waits, and shows the success message with a link to / once a user arrives', () => {
    renderAt('/dang-nhap/xong#access_token=a.b.c&type=magiclink');
    expect(screen.getByText(text.waiting)).toBeInTheDocument();
    expect(screen.queryByText(text.success)).toBeNull();
    signIn();
    expect(screen.getByText(text.success)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.home })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByText(text.waiting)).toBeNull();
  });

  it('does not redirect or change the URL while it waits, and still waits after the hash is removed', () => {
    renderAt('/dang-nhap/xong#access_token=a.b.c&type=magiclink');
    const before = currentUrl;
    act(() => {
      vi.advanceTimersByTime(9_000);
    });
    expect(currentUrl).toBe(before);
    expect(screen.getByText(text.waiting)).toBeInTheDocument();
    signIn();
    expect(currentUrl).toBe(before);
  });

  it.each([
    [
      'the hash',
      '/dang-nhap/xong#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired',
    ],
    ['the query', '/dang-nhap/xong?error=access_denied&error_code=otp_expired'],
  ])(
    'an auth error in %s shows the invalid-link message with a link back to /dang-nhap',
    (_where, url) => {
      renderAt(url);
      expect(screen.getByText(text.invalid)).toBeInTheDocument();
      expect(screen.queryByText(text.waiting)).toBeNull();
      expect(screen.getByRole('link', { name: text.back })).toHaveAttribute(
        'href',
        '/dang-nhap',
      );
    },
  );

  it('shows the invalid-link message after 10 s with no user', () => {
    renderAt('/dang-nhap/xong');
    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(screen.getByText(text.waiting)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText(text.invalid)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.back })).toHaveAttribute(
      'href',
      '/dang-nhap',
    );
  });

  it('shows the success message when the user arrives after the 10 s', () => {
    renderAt('/dang-nhap/xong');
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByText(text.invalid)).toBeInTheDocument();
    signIn();
    expect(screen.getByText(text.success)).toBeInTheDocument();
    expect(screen.queryByText(text.invalid)).toBeNull();
  });

  it('shows success at once for a user who is already known', () => {
    useSyncStore.setState({ user: { id: 'u1', email: 'an@vi.du' } });
    renderAt('/dang-nhap/xong');
    expect(screen.getByText(text.success)).toBeInTheDocument();
  });
});
