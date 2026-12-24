import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';
import { ContentProvider } from './data/content/ContentContext';
import type { ContentRepository } from './data/content/ContentRepository';
import { ProgressProvider } from './data/progress/ProgressContext';
import { MemoryProgressStore } from './data/progress/MemoryProgressStore';
import { usePersistence, useProgress } from './data/progress/ProgressContext';
import type { ProgressStore } from './data/progress/ProgressStore';
import { createCard, SRS_RATING } from './lib/srs';
import { vi as viText } from './i18n/vi';

// Fakes so pages that read content/progress render without fetch or IndexedDB.
const content: ContentRepository = {
  getLevel: async () => null,
  getLessons: async () => [],
  getLesson: async () => null,
  getWords: async () => [],
  getDialogue: async () => null,
  getCharacters: async () => [],
  getSearchIndex: async () => [],
};

const progress = new MemoryProgressStore();

// Pages other than Today load as lazy chunks; the first import can take a moment.
const WAIT = { timeout: 5_000 };

function renderAt(path: string, persistent = true) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ContentProvider repository={content}>
        <ProgressProvider store={progress} persistent={persistent}>
          <App />
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

const NAV = [
  { label: 'Hôm nay', href: '/' },
  { label: 'Hành trình', href: '/hanh-trinh/1' },
  { label: 'Ôn tập', href: '/on-tap' },
  { label: 'Từ điển', href: '/tu-dien' },
  { label: 'Tiến độ', href: '/tien-do' },
  { label: 'Cài đặt', href: '/cai-dat' },
] as const;

const PAGES = [
  { path: '/', title: 'Hôm nay' },
  { path: '/hanh-trinh/1', title: 'Hành trình' },
  { path: '/on-tap', title: 'Ôn tập' },
  { path: '/tu-dien', title: 'Từ điển' },
  { path: '/tien-do', title: 'Tiến độ' },
  { path: '/cai-dat', title: 'Cài đặt' },
] as const;

describe('App shell', () => {
  it.each(PAGES)(
    'M0: renders the $title page at $path',
    async ({ path, title }) => {
      renderAt(path);
      expect(
        await screen.findByRole('heading', { level: 1, name: title }, WAIT),
      ).toBeInTheDocument();
    },
  );

  it('M0: redirects /hanh-trinh to /hanh-trinh/1 and shows HSK 1', async () => {
    renderAt('/hanh-trinh');
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Hành trình' },
        WAIT,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('HSK 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hành trình' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('M0: shows the level from the URL on the Journey page', async () => {
    renderAt('/hanh-trinh/3');
    expect(await screen.findByText('HSK 3', {}, WAIT)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hành trình' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('M0: renders the Today page for an unknown path', () => {
    renderAt('/khong-ton-tai');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Hôm nay' }),
    ).toBeInTheDocument();
  });

  it('M0: has one nav landmark with six links in order', () => {
    renderAt('/');
    const navs = screen.getAllByRole('navigation');
    expect(navs).toHaveLength(1);
    expect(navs[0]).toHaveAccessibleName(viText.nav.ariaLabel);
    const links = within(navs[0]).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(NAV.map((n) => n.label));
    expect(links.map((l) => l.getAttribute('href'))).toEqual(
      NAV.map((n) => n.href),
    );
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('M0: clicking each nav link shows its page with aria-current only on it', async () => {
    const user = userEvent.setup();
    renderAt('/');
    for (const item of NAV) {
      await user.click(screen.getByRole('link', { name: item.label }));
      expect(
        await screen.findByRole(
          'heading',
          { level: 1, name: item.label },
          WAIT,
        ),
      ).toBeInTheDocument();
      const current = screen
        .getAllByRole('link')
        .filter((l) => l.getAttribute('aria-current') === 'page');
      expect(current).toHaveLength(1);
      expect(current[0]).toHaveTextContent(item.label);
    }
  });

  it('M0: reaches all six nav links in order with the Tab key', async () => {
    const user = userEvent.setup();
    renderAt('/');
    for (const item of NAV) {
      await user.tab();
      expect(document.activeElement).toBe(
        screen.getByRole('link', { name: item.label }),
      );
    }
  });
});

describe('Journey nav item on lesson pages', () => {
  it('M2: /bai/h1-l01 marks only the Hành trình link as current', async () => {
    renderAt('/bai/h1-l01');
    await screen.findByRole('heading', { level: 1 }, WAIT);
    const nav = screen.getByRole('navigation');
    const current = within(nav)
      .getAllByRole('link')
      .filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('Hành trình');
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });
});

describe('Not-saved notice', () => {
  it('M3: is hidden while progress is saved on the device', () => {
    renderAt('/');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('M3: shows inside main without adding a nav landmark when not persistent', () => {
    renderAt('/', false);
    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent(viText.shell.notSaved);
    expect(screen.getByRole('main')).toContainElement(notice);
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
  });
});

describe('ProgressProvider fallback', () => {
  function Probe() {
    const store = useProgress();
    const persistent = usePersistence();
    const [wordId, setWordId] = useState('none');
    useEffect(() => {
      const now = new Date('2026-03-01T08:00:00.000Z');
      void store
        .saveReview(createCard('w1', now), {
          game: 'flashcard',
          correct: true,
          rating: SRS_RATING.Good,
          xp: 1,
        })
        .then(() => store.getCard('w1'))
        .then((card) => setWordId(card?.wordId ?? 'missing'));
    }, [store]);
    return (
      <p data-testid="probe">{`${persistent ? 'saved' : 'memory'}:${wordId}`}</p>
    );
  }

  function renderProbe(open?: () => ProgressStore) {
    return render(
      <ProgressProvider open={open}>
        <Probe />
      </ProgressProvider>,
    );
  }

  it('M3: keeps working in memory when the IndexedDB store cannot open', async () => {
    const broken = new MemoryProgressStore();
    broken.getDeviceId = () => Promise.reject(new Error('blocked'));
    renderProbe(() => broken);
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('memory:w1'),
    );
  });

  it('M3: keeps working in memory when the store cannot be created', async () => {
    renderProbe(() => {
      throw new Error('no IndexedDB');
    });
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('memory:w1'),
    );
  });

  it('M3: reports persistent when the IndexedDB store opens', async () => {
    renderProbe();
    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent('saved:w1'),
    );
  });
});
