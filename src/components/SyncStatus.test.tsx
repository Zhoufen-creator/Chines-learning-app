import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import { vi as viText } from '../i18n/vi';
import type { SyncStatus as Status } from '../sync/SyncEngine';
import type { SyncValue } from '../sync/SyncContext';
import AppShell from './AppShell';
import SyncStatus from './SyncStatus';

const text = viText.sync;

const sync = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('../sync/SyncContext', async (importOriginal) => {
  const original = await importOriginal<typeof import('../sync/SyncContext')>();
  return {
    ...original,
    useSync: () => (sync.value as SyncValue | null) ?? original.useSync(),
  };
});

const syncNow = vi.fn(() => Promise.resolve());

function setSync(status: Status, extra: Partial<SyncValue> = {}): void {
  sync.value = {
    status,
    user: status.state === 'signedOut' ? null : { id: 'u1', email: 'an@vi.du' },
    configured: true,
    pendingChanges: 0,
    syncNow,
    requestLink: () => Promise.resolve('sent'),
    signOut: () => Promise.resolve(),
    ...extra,
  } satisfies SyncValue;
}

function renderStatus() {
  const ui = () => (
    <MemoryRouter>
      <SyncStatus />
      <p>outside</p>
    </MemoryRouter>
  );
  const view = render(ui());
  return { rerender: () => view.rerender(ui()) };
}

const statusButton = () =>
  screen.getByRole('button', { name: new RegExp(`^${text.buttonLabel}`) });
const panel = () => screen.queryByRole('group', { name: text.buttonLabel });

beforeEach(() => {
  syncNow.mockClear();
});

afterEach(() => {
  cleanup();
  sync.value = null;
});

describe('SyncStatus', () => {
  it.each<[string, Status]>([
    ['Đã đồng bộ', { state: 'synced', at: '2026-03-01T08:00:00.000Z' }],
    ['Đang đồng bộ', { state: 'syncing' }],
    ['Ngoại tuyến', { state: 'offline' }],
    ['Lỗi đồng bộ', { state: 'error', kind: 'unreachable' }],
    ['Chưa đăng nhập', { state: 'signedOut' }],
  ])('FR-20: the button is named and labelled "%s"', async (label, status) => {
    setSync(status);
    renderStatus();
    const button = screen.getByRole('button', { name: new RegExp(label) });
    expect(button).toHaveTextContent(label);
    expect(panel()).toBeNull();
    await userEvent.click(button);
    expect(panel()).toHaveTextContent(
      status.state === 'error'
        ? text.errors[status.kind]
        : text.details[status.state],
    );
  });

  it.each(['unreachable', 'auth', 'rejected', 'unknown'] as const)(
    'FR-20: a sync error of kind %s shows its reason, and retry calls syncNow',
    async (kind) => {
      setSync({ state: 'error', kind });
      const view = renderStatus();
      await userEvent.click(statusButton());
      expect(panel()).toHaveTextContent(text.errors[kind]);
      await userEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
      expect(syncNow).toHaveBeenCalledTimes(1);

      // The retry button goes away with the error; the focus must not go with it.
      setSync({ state: 'syncing' });
      view.rerender();
      expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
      expect(statusButton()).toHaveFocus();
    },
  );

  it('says that the server may be paused when it is unreachable', () => {
    expect(text.errors.unreachable).toMatch(/máy chủ.*tạm dừng/i);
  });

  it('links to the login page when signed out or when the session is refused', async () => {
    setSync({ state: 'signedOut' });
    const view = renderStatus();
    await userEvent.click(statusButton());
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/dang-nhap',
    );
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();

    setSync({ state: 'error', kind: 'auth' });
    view.rerender();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toBeVisible();

    setSync({ state: 'error', kind: 'unreachable' });
    view.rerender();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('works with the keyboard; Escape closes the panel and returns the focus', async () => {
    setSync({ state: 'signedOut' });
    renderStatus();
    const user = userEvent.setup();
    await user.tab();
    expect(statusButton()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(statusButton()).toHaveAttribute('aria-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(panel()).toBeNull();
    expect(statusButton()).toHaveFocus();
    expect(statusButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes when the page outside is pressed', async () => {
    setSync({ state: 'offline' });
    renderStatus();
    await userEvent.click(statusButton());
    await userEvent.click(panel() as HTMLElement);
    expect(panel()).not.toBeNull();
    await userEvent.click(screen.getByText('outside'));
    expect(panel()).toBeNull();
  });

  it('shows the account and the changes that were not sent yet', async () => {
    setSync({ state: 'offline' }, { pendingChanges: 7 });
    renderStatus();
    await userEvent.click(statusButton());
    expect(panel()).toHaveTextContent('an@vi.du');
    expect(panel()).toHaveTextContent(`${text.pending}: 7`);
  });
});

describe('AppShell', () => {
  it('FR-20: has one status button, on top on a phone and at the foot of the sidebar on a laptop', async () => {
    // No SyncProvider: the real useSync answers with its default.
    render(
      <MemoryRouter>
        <ProgressProvider store={new MemoryProgressStore()}>
          <AppShell>page</AppShell>
        </ProgressProvider>
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    const button = screen.getByRole('button', { name: /Chưa đăng nhập/ });
    // One element serves both layouts, so no layout may hide it.
    for (
      let element: HTMLElement | null = button;
      element;
      element = element.parentElement
    ) {
      expect(element.className).not.toMatch(/(^|\s|:)hidden(\s|$)/);
    }
    const bar = button.closest('.sticky');
    expect(bar).toHaveClass('top-0', 'lg:fixed', 'lg:bottom-0', 'lg:left-0');
    expect(bar).not.toHaveClass('bottom-0');
  });
});
