import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type {
  ContentRepository,
  LevelBundle,
} from '../data/content/ContentRepository';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type {
  CardRecord,
  LessonProgressRecord,
  ProgressStore,
} from '../data/progress/ProgressStore';
import type { Lesson, Level } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import JourneyPage from './JourneyPage';

afterEach(cleanup);

function makeLesson(n: number): Lesson {
  const nn = String(n).padStart(2, '0');
  return {
    id: `h1-l${nn}`,
    level: 1,
    order: n,
    title: `Bài ${n}`,
    topic: `Chủ đề ${n}`,
    mapStop: `Điểm dừng ${n}`,
    wordIds: [`h1-${String(n).padStart(4, '0')}`],
    dialogueId: `h1-d${nn}`,
    grammarNotes: [],
  };
}

const lessons = [makeLesson(1), makeLesson(2), makeLesson(3)];

function bundle(level: Level, list: Lesson[]): LevelBundle {
  return { level, words: [], lessons: list, dialogues: [], characters: [] };
}

function makeContent(
  levels: Partial<Record<Level, LevelBundle>>,
  fail = false,
): ContentRepository {
  return {
    getLevel: async (level) => {
      if (fail) throw new Error('network');
      return levels[level] ?? null;
    },
    getLessons: async (level) => levels[level]?.lessons ?? [],
    getLesson: async () => null,
    getWords: async () => [],
    getDialogue: async () => null,
    getCharacters: async () => [],
    getSearchIndex: async () => [],
  };
}

function makeStore(
  records: LessonProgressRecord[] = [],
  cards: CardRecord[] = [],
  fail = false,
): ProgressStore {
  const reject = () => Promise.reject(new Error('storage'));
  return {
    getCard: async () => undefined,
    getCards: fail ? reject : async () => cards,
    getDueCards: async () => [],
    saveReview: reject,
    getLessonProgress: async () => undefined,
    getAllLessonProgress: fail ? reject : async () => records,
    putLessonProgress: reject,
    getDeviceId: async () => 'device',
    getOutbox: async () => [],
  };
}

function lessonRecord(
  lessonId: string,
  patch: Partial<LessonProgressRecord> = {},
): LessonProgressRecord {
  return {
    lessonId,
    completedParts: [],
    bestQuizScore: null,
    completedAt: null,
    updatedAt: '2026-01-01T00:00:00Z',
    ...patch,
  };
}

function renderAt(
  path: string,
  content: ContentRepository,
  store: ProgressStore,
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ContentProvider repository={content}>
        <ProgressProvider store={store}>
          <Routes>
            <Route path="/hanh-trinh/:level" element={<JourneyPage />} />
          </Routes>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

describe('FR-1: JourneyPage', () => {
  it('FR-1: HSK 1 shows all lessons in order with a status label each', async () => {
    renderAt(
      '/hanh-trinh/1',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore([
        lessonRecord('h1-l01', { completedAt: '2026-01-02T00:00:00Z' }),
        lessonRecord('h1-l02', { completedParts: ['words'] }),
      ]),
    );

    expect(screen.getByText(viText.pages.journey.loading)).toBeInTheDocument();
    const list = await screen.findByRole('list', {
      name: viText.pages.journey.mapLabel,
    });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);

    const status = viText.pages.journey.status;
    expect(items[0]).toHaveTextContent('Điểm dừng 1');
    expect(items[0]).toHaveTextContent('Bài 1');
    expect(items[0]).toHaveTextContent(status.completed);
    expect(items[1]).toHaveTextContent('Điểm dừng 2');
    expect(items[1]).toHaveTextContent(status['in-progress']);
    expect(items[2]).toHaveTextContent('Điểm dừng 3');
    expect(items[2]).toHaveTextContent(status['not-started']);

    // The first not-completed lesson is highlighted.
    expect(items[0]).not.toHaveTextContent(viText.pages.journey.nextStop);
    expect(items[1]).toHaveTextContent(viText.pages.journey.nextStop);
    expect(items[2]).not.toHaveTextContent(viText.pages.journey.nextStop);
  });

  it('FR-1: a card of a lesson word marks the lesson as in progress', async () => {
    const card: CardRecord = {
      wordId: 'h1-0003',
      due: '2026-01-01T00:00:00Z',
      stability: 1,
      difficulty: 1,
      scheduledDays: 0,
      learningSteps: 0,
      reps: 1,
      lapses: 0,
      state: 1,
      lastReview: null,
      updatedAt: '2026-01-01T00:00:00Z',
    };
    renderAt(
      '/hanh-trinh/1',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore([], [card]),
    );
    const list = await screen.findByRole('list', {
      name: viText.pages.journey.mapLabel,
    });
    const items = within(list).getAllByRole('listitem');
    expect(items[2]).toHaveTextContent(
      viText.pages.journey.status['in-progress'],
    );
    expect(items[0]).toHaveTextContent(
      viText.pages.journey.status['not-started'],
    );
  });

  it('FR-1: a level with no content shows the coming-soon message', async () => {
    renderAt(
      '/hanh-trinh/2',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore(),
    );
    expect(
      await screen.findByText(viText.pages.journey.comingSoon),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: viText.pages.journey.mapLabel }),
    ).not.toBeInTheDocument();
  });

  it('FR-1: level tabs link to /hanh-trinh/1 to /hanh-trinh/3 and lessons link to /bai/<lessonId>', async () => {
    renderAt(
      '/hanh-trinh/1',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore(),
    );
    const list = await screen.findByRole('list', {
      name: viText.pages.journey.mapLabel,
    });

    const tabs = within(
      screen.getByRole('list', { name: viText.pages.journey.tabsLabel }),
    ).getAllByRole('link');
    expect(tabs.map((a) => a.getAttribute('href'))).toEqual([
      '/hanh-trinh/1',
      '/hanh-trinh/2',
      '/hanh-trinh/3',
    ]);
    expect(tabs[0]).toHaveTextContent('Bắc Kinh');
    expect(tabs[1]).toHaveTextContent('Thượng Hải');
    expect(tabs[2]).toHaveTextContent('Thành Đô');
    expect(tabs[0]).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/bai/h1-l01',
      '/bai/h1-l02',
      '/bai/h1-l03',
    ]);
  });

  it('FR-1: an invalid level redirects to HSK 1', async () => {
    renderAt(
      '/hanh-trinh/9',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore(),
    );
    expect(
      await screen.findByRole('list', { name: viText.pages.journey.mapLabel }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: viText.pages.journey.title,
      }),
    ).toBeInTheDocument();
  });

  it('FR-1: storage failure still shows the map with lessons not started', async () => {
    renderAt(
      '/hanh-trinh/1',
      makeContent({ 1: bundle(1, lessons) }),
      makeStore([], [], true),
    );
    const list = await screen.findByRole('list', {
      name: viText.pages.journey.mapLabel,
    });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item).toHaveTextContent(
        viText.pages.journey.status['not-started'],
      );
    }
  });

  it('FR-1: a content failure shows an error message instead of a blank page', async () => {
    renderAt('/hanh-trinh/1', makeContent({}, true), makeStore());
    expect(
      await screen.findByText(viText.pages.journey.loadError),
    ).toBeInTheDocument();
  });
});
