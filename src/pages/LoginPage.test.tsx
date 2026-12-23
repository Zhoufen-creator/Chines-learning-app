import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vi as viText } from '../i18n/vi';
import type { RequestLinkResult } from '../sync/AuthService';
import type { SyncValue } from '../sync/SyncContext';
import LoginPage from './LoginPage';

const text = viText.account.login;

const sync = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('../sync/SyncContext', async (importOriginal) => {
  const original = await importOriginal<typeof import('../sync/SyncContext')>();
  return {
    ...original,
    useSync: () => (sync.value as SyncValue | null) ?? original.useSync(),
  };
});

const requestLink = vi.fn<SyncValue['requestLink']>();

function setSync(extra: Partial<SyncValue> = {}): void {
  sync.value = {
    status: { state: 'signedOut' },
    user: null,
    configured: true,
    pendingChanges: 0,
    syncNow: () => Promise.resolve(),
    requestLink,
    signOut: () => Promise.resolve(),
    ...extra,
  } satisfies SyncValue;
}

function renderPage() {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const emailField = () => screen.getByLabelText(text.emailLabel);
const submitButton = () => screen.getByRole('button', { name: text.submit });

beforeEach(() => {
  requestLink.mockReset();
  requestLink.mockResolvedValue('sent');
  setSync();
});

afterEach(() => {
  cleanup();
  sync.value = null;
});

describe('LoginPage (FR-18)', () => {
  it('a valid email calls requestLink once and shows the sent message', async () => {
    const user = renderPage();
    await user.type(emailField(), ' an@vi.du ');
    await user.click(submitButton());
    expect(requestLink).toHaveBeenCalledTimes(1);
    expect(requestLink).toHaveBeenCalledWith('an@vi.du');
    expect(await screen.findByText(text.results.sent)).toBeInTheDocument();
    expect(text.results.sent).toMatch(/spam/);
  });

  it.each<[RequestLinkResult]>([
    ['not-allowed'],
    ['rate-limited'],
    ['unreachable'],
    ['failed'],
  ])('shows its own message for %s', async (result) => {
    requestLink.mockResolvedValue(result);
    const user = renderPage();
    await user.type(emailField(), 'an@vi.du');
    await user.click(submitButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(text.results[result]);
    for (const other of [
      'sent',
      'not-allowed',
      'rate-limited',
      'unreachable',
      'failed',
    ] as const) {
      if (other !== result) {
        expect(screen.queryByText(text.results[other])).toBeNull();
      }
    }
  });

  it('shows the failed message when requestLink rejects', async () => {
    requestLink.mockRejectedValue(new Error('boom'));
    const user = renderPage();
    await user.type(emailField(), 'an@vi.du');
    await user.click(submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      text.results.failed,
    );
  });

  it.each(['', '   ', 'an', 'an@', 'an@vi', '@vi.du', 'a n@vi.du'])(
    'an invalid email (%j) makes no call',
    async (value) => {
      const user = renderPage();
      if (value.trim() !== '') await user.type(emailField(), value);
      await user.click(submitButton());
      expect(requestLink).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(text.invalidEmail);
      expect(emailField()).toHaveAttribute('aria-invalid', 'true');
    },
  );

  it('Enter in the field submits, and a second submit while sending is ignored', async () => {
    let finish: (value: RequestLinkResult) => void = () => undefined;
    requestLink.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = renderPage();
    await user.type(emailField(), 'an@vi.du{Enter}');
    await user.keyboard('{Enter}');
    expect(requestLink).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: text.sending })).toBeDisabled();
    finish('sent');
    expect(await screen.findByText(text.results.sent)).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
  });

  it('when sync is not configured the form is disabled with an explanation', async () => {
    setSync({ configured: false });
    renderPage();
    expect(emailField()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
    expect(screen.getByText(text.unconfigured)).toBeInTheDocument();
    expect(requestLink).not.toHaveBeenCalled();
  });

  it('when signed in it shows the email and a link to /cai-dat, and no form', () => {
    setSync({ user: { id: 'u1', email: 'an@vi.du' } });
    renderPage();
    expect(screen.getByText(/an@vi\.du/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: text.settingsLink }),
    ).toHaveAttribute('href', '/cai-dat');
    expect(screen.queryByLabelText(text.emailLabel)).toBeNull();
  });

  it('has no sign-up anywhere', () => {
    renderPage();
    expect(document.body.textContent).not.toMatch(/đăng ký|tạo tài khoản/i);
    expect(screen.queryByRole('link', { name: /đăng ký/i })).toBeNull();
  });
});
