import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vi as viText } from '../../i18n/vi';
import type { SyncValue } from '../../sync/SyncContext';
import AccountSection from './AccountSection';

const text = viText.account;

const sync = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('../../sync/SyncContext', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../sync/SyncContext')>();
  return {
    ...original,
    useSync: () => (sync.value as SyncValue | null) ?? original.useSync(),
  };
});

const signOut = vi.fn<SyncValue['signOut']>();
const AN = { id: 'u1', email: 'an@vi.du' };

function setSync(extra: Partial<SyncValue> = {}): void {
  sync.value = {
    status: { state: 'synced', at: '2026-03-01T08:00:00.000Z' },
    user: AN,
    configured: true,
    pendingChanges: 0,
    syncNow: () => Promise.resolve(),
    requestLink: () => Promise.resolve('sent'),
    signOut,
    ...extra,
  } satisfies SyncValue;
}

function renderSection() {
  render(
    <MemoryRouter>
      <button type="button">before</button>
      <AccountSection />
      <button type="button">after</button>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const signOutButton = () =>
  screen.getByRole('button', { name: text.section.signOut });
const dialog = () => screen.queryByRole('dialog');
const keep = () =>
  screen.getByRole('button', { name: text.signOutDialog.keep });
const remove = () =>
  screen.getByRole('button', { name: text.signOutDialog.delete });
const cancel = () =>
  screen.getByRole('button', { name: text.signOutDialog.cancel });

beforeEach(() => {
  signOut.mockReset();
  signOut.mockResolvedValue(undefined);
  setSync();
});

afterEach(() => {
  cleanup();
  sync.value = null;
});

describe('AccountSection (FR-18)', () => {
  it('signed out: a link to /dang-nhap, and no sign-out button', () => {
    setSync({ user: null, status: { state: 'signedOut' } });
    renderSection();
    expect(
      screen.getByRole('link', { name: text.section.signInLink }),
    ).toHaveAttribute('href', '/dang-nhap');
    expect(
      screen.queryByRole('button', { name: text.section.signOut }),
    ).toBeNull();
  });

  it('signed in: the email and a Đăng xuất button', () => {
    renderSection();
    expect(screen.getByText(AN.email)).toBeInTheDocument();
    expect(signOutButton()).toHaveTextContent('Đăng xuất');
    expect(dialog()).toBeNull();
  });

  it('opens a modal that focuses Keep first, with no warning when everything is synced', async () => {
    const user = renderSection();
    await user.click(signOutButton());
    expect(dialog()).toHaveAccessibleName(text.signOutDialog.title);
    expect(keep()).toHaveFocus();
    expect(screen.queryByText(/chưa được đồng bộ/)).toBeNull();
  });

  it('warns how many changes are not synced yet', async () => {
    setSync({ pendingChanges: 7 });
    const user = renderSection();
    await user.click(signOutButton());
    expect(dialog()).toHaveTextContent('Còn 7 thay đổi chưa được đồng bộ');
  });

  it('Keep signs out with clearLocal false', async () => {
    const user = renderSection();
    await user.click(signOutButton());
    await user.click(keep());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ clearLocal: false });
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('delete signs out with clearLocal true', async () => {
    const user = renderSection();
    await user.click(signOutButton());
    await user.click(remove());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith({ clearLocal: true });
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('Escape and Huỷ cancel without signing out, and the focus goes back to the button', async () => {
    const user = renderSection();
    await user.click(signOutButton());
    await user.keyboard('{Escape}');
    expect(dialog()).toBeNull();
    expect(signOutButton()).toHaveFocus();
    await user.click(signOutButton());
    await user.click(cancel());
    expect(dialog()).toBeNull();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('is fully keyboard-operable, and Tab cycles inside the modal', async () => {
    const user = renderSection();
    signOutButton().focus();
    await user.keyboard('{Enter}');
    expect(keep()).toHaveFocus();
    await user.tab();
    expect(remove()).toHaveFocus();
    await user.tab();
    expect(cancel()).toHaveFocus();
    await user.tab();
    expect(keep()).toHaveFocus();
    await user.tab({ shift: true });
    expect(cancel()).toHaveFocus();
    await user.tab({ shift: true });
    expect(remove()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'before' })).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'after' })).not.toHaveFocus();

    await user.tab();
    await user.tab();
    expect(keep()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(signOut).toHaveBeenCalledWith({ clearLocal: false });
  });

  it('shows a message and stays usable when the sign-out cannot start, then works on a retry', async () => {
    signOut.mockRejectedValueOnce(new Error('chunk missing'));
    const user = renderSection();
    await user.click(signOutButton());
    await user.click(remove());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      text.section.signOutFailed,
    );
    expect(dialog()).not.toBeNull();
    expect(keep()).toBeEnabled();
    await user.click(keep());
    expect(signOut).toHaveBeenCalledTimes(2);
    expect(signOut).toHaveBeenLastCalledWith({ clearLocal: false });
    await waitFor(() => expect(dialog()).toBeNull());
  });

  it('prevents a double click while signing out, and the modal goes away once the user is signed out', async () => {
    let finish: () => void = () => undefined;
    signOut.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const user = renderSection();
    await user.click(signOutButton());
    await user.dblClick(keep());
    await user.click(remove());
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      text.signOutDialog.working,
    );

    // The user is signed out at once; the call itself may take up to 30 s.
    setSync({ user: null, status: { state: 'signedOut' } });
    cleanup();
    renderSection();
    expect(dialog()).toBeNull();
    expect(
      screen.getByRole('link', { name: text.section.signInLink }),
    ).toBeInTheDocument();
    finish();
  });

  it('does not keep the page blocked: Escape closes the modal while the sign-out is still running', async () => {
    signOut.mockReturnValue(new Promise<void>(() => undefined));
    const user = renderSection();
    await user.click(signOutButton());
    await user.click(keep());
    await user.keyboard('{Escape}');
    expect(dialog()).toBeNull();
    expect(
      screen.getByRole('button', { name: text.section.signingOut }),
    ).toBeDisabled();
  });
});
