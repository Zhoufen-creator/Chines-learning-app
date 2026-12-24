import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi as vitest } from 'vitest';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import { vi } from '../i18n/vi';
import AppShell from './AppShell';
import { lazyPage, RouteBoundary } from './RouteFallback';

type PageModule = { default: ComponentType };

function FakePage() {
  return <h1>Trang thử</h1>;
}

/** A loader whose promises the test settles by hand, one per call. */
function controlledLoader() {
  const calls: {
    resolve: (module: PageModule) => void;
    reject: (error: Error) => void;
  }[] = [];
  const load = vitest.fn(
    () =>
      new Promise<PageModule>((resolve, reject) => {
        calls.push({ resolve, reject });
      }),
  );
  return { load, calls };
}

function renderShell(Page: ComponentType, resetKey = '/a') {
  const store = new MemoryProgressStore();
  const tree = (key: string) => (
    <MemoryRouter initialEntries={['/tu-dien']}>
      <ProgressProvider store={store} persistent>
        <AppShell>
          <RouteBoundary resetKey={key}>
            <Page />
          </RouteBoundary>
        </AppShell>
      </ProgressProvider>
    </MemoryRouter>
  );
  const result = render(tree(resetKey));
  return {
    ...result,
    rerenderWith: (key: string) => result.rerender(tree(key)),
  };
}

afterEach(() => {
  cleanup();
  vitest.restoreAllMocks();
});

describe('RouteBoundary', () => {
  it('NFR-2: keeps the navigation visible with a loading status while a page chunk loads', async () => {
    const { load, calls } = controlledLoader();
    const Page = lazyPage(load);
    renderShell(Page);

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(vi.route.loading);
    expect(screen.getByRole('main')).toContainElement(status);
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(6);
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();

    await act(async () => {
      calls[0].resolve({ default: FakePage });
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trang thử' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('NFR-2: shows a message and a retry button when a chunk fails, and retry loads it again', async () => {
    vitest.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const { load, calls } = controlledLoader();
    const Page = lazyPage(load);
    renderShell(Page);

    await screen.findByRole('status');
    await act(async () => {
      calls[0].reject(new Error('Failed to fetch dynamically imported module'));
    });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(vi.route.loadError);
    const retry = screen.getByRole('button', { name: vi.route.retry });
    expect(alert).toContainElement(retry);
    expect(screen.getByRole('navigation')).toBeInTheDocument();

    await user.click(retry);
    expect(load).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('status')).toHaveTextContent(
      vi.route.loading,
    );
    await act(async () => {
      calls[1].resolve({ default: FakePage });
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trang thử' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('NFR-2: clears the error and loads again after navigating to another path', async () => {
    vitest.spyOn(console, 'error').mockImplementation(() => {});
    const { load, calls } = controlledLoader();
    const Page = lazyPage(load);
    const { rerenderWith } = renderShell(Page, '/a');

    await screen.findByRole('status');
    await act(async () => {
      calls[0].reject(new Error('offline'));
    });
    await screen.findByRole('alert');

    rerenderWith('/b');
    await screen.findByRole('status');
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => {
      calls[1].resolve({ default: FakePage });
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trang thử' }),
    ).toBeInTheDocument();
  });
});
