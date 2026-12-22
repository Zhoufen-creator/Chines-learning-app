import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import App from './App';
import { ContentProvider } from './data/content/ContentContext';
import type { ContentRepository } from './data/content/ContentRepository';
import { ProgressProvider } from './data/progress/ProgressContext';
import type { ProgressStore } from './data/progress/ProgressStore';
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

const progress: ProgressStore = {
  getCard: async () => undefined,
  getCards: async () => [],
  getDueCards: async () => [],
  saveReview: () => Promise.reject(new Error('not used')),
  getLessonProgress: async () => undefined,
  getAllLessonProgress: async () => [],
  putLessonProgress: () => Promise.reject(new Error('not used')),
  getDeviceId: async () => 'device',
  getOutbox: async () => [],
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ContentProvider repository={content}>
        <ProgressProvider store={progress}>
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
  it.each(PAGES)('M0: renders the $title page at $path', ({ path, title }) => {
    renderAt(path);
    expect(
      screen.getByRole('heading', { level: 1, name: title }),
    ).toBeInTheDocument();
  });

  it('M0: redirects /hanh-trinh to /hanh-trinh/1 and shows HSK 1', () => {
    renderAt('/hanh-trinh');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Hành trình' }),
    ).toBeInTheDocument();
    expect(screen.getByText('HSK 1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hành trình' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('M0: shows the level from the URL on the Journey page', () => {
    renderAt('/hanh-trinh/3');
    expect(screen.getByText('HSK 3')).toBeInTheDocument();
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
        screen.getByRole('heading', { level: 1, name: item.label }),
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
