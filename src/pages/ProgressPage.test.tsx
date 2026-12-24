import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type { ContentRepository } from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type { CardRecord } from '../data/progress/ProgressStore';
import type { Lesson, Level, Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { BADGE_IDS } from '../lib/rewards/badges';
import { SRS_RATING, SRS_STATE, type SrsState } from '../lib/srs';
import ProgressPage from './ProgressPage';

const text = viText.pages.progress;

// Wednesday 23 Dec 2026; the current week runs Monday 21 to Sunday 27 Dec.
const NOW = new Date('2026-12-23T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function makeWord(level: Level, n: number): Word {
  return {
    id: `h${level}-${String(n).padStart(4, '0')}`,
    hanzi: `字${n}`,
    pinyin: 'nǐ hǎo',
    tones: [3, 3],
    hanViet: 'nhĩ hảo',
    meaningVi: ['xin chào'],
    pos: 'v',
    level,
    example: { zh: `例${n}`, pinyin: `lì ${n}`, vi: `Ví dụ ${n}` },
    reviewed: false,
  };
}

function makeLesson(level: Level, order: number, wordIds: string[]): Lesson {
  return {
    id: `h${level}-l0${order}`,
    level,
    order,
    title: `Bài ${order}`,
    topic: 'Chủ đề',
    mapStop: 'Điểm dừng',
    wordIds,
    dialogueId: `h${level}-d0${order}`,
    grammarNotes: [],
  };
}

function makeContent(fail = false): ContentRepository {
  const words: Record<Level, Word[]> = {
    1: [1, 2, 3, 4, 5].map((n) => makeWord(1, n)),
    2: [1, 2, 3].map((n) => makeWord(2, n)),
    3: [],
  };
  // Level 1 words are split over two lessons; level 3 has no lessons.
  const lessons: Record<Level, Lesson[]> = {
    1: [
      makeLesson(1, 1, ['h1-0001', 'h1-0002', 'h1-0003']),
      makeLesson(1, 2, ['h1-0004', 'h1-0005']),
    ],
    2: [makeLesson(2, 1, ['h2-0001', 'h2-0002', 'h2-0003'])],
    3: [],
  };
  const all = [...words[1], ...words[2]];
  return {
    getLevel: vi.fn(async () => {
      throw new Error('ProgressPage must not load a level bundle');
    }),
    getLessons: async (level) => {
      if (fail) throw new Error('network');
      return lessons[level];
    },
    getLesson: async () => null,
    getWords: async (ids) => {
      if (fail) throw new Error('network');
      return ids.flatMap((id) => all.filter((w) => w.id === id));
    },
    getDialogue: async () => null,
    getCharacters: async () => [],
    getSearchIndex: async () => [],
  };
}

function card(wordId: string, state: SrsState): CardRecord {
  return {
    wordId,
    due: '2999-01-01T00:00:00Z',
    stability: 1,
    difficulty: 1,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 1,
    lapses: 0,
    state,
    lastReview: null,
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

/** A store whose clock can be moved to log answers on past days. */
function makeStore(cards: CardRecord[] = []) {
  let clock = NOW;
  const store = new MemoryProgressStore({ clock: () => clock, cards });
  return {
    store,
    async log(wordId: string, at: string, xp: number) {
      clock = new Date(at);
      await store.logAnswer(wordId, {
        game: 'flashcard',
        correct: true,
        rating: SRS_RATING.Good,
        xp,
      });
    },
    async unlock(id: string, at: string) {
      clock = new Date(at);
      await store.unlockAchievement(id);
    },
  };
}

function renderPage(content: ContentRepository, store: MemoryProgressStore) {
  return render(
    <MemoryRouter initialEntries={['/tien-do']}>
      <ContentProvider repository={content}>
        <ProgressProvider store={store}>
          <Routes>
            <Route path="/tien-do" element={<ProgressPage />} />
          </Routes>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

describe('FR-11: ProgressPage', () => {
  it('FR-11: mastered words per level count Review cards over the level word total', async () => {
    const { store } = makeStore([
      card('h1-0001', SRS_STATE.Review),
      card('h1-0002', SRS_STATE.Review),
      card('h1-0003', SRS_STATE.Learning),
      card('h2-0001', SRS_STATE.Review),
    ]);
    const content = makeContent();
    renderPage(content, store);

    const one = await screen.findByTestId('mastered-level-1');
    expect(one).toHaveTextContent(`${text.masteredLevel} 1`);
    expect(one).toHaveTextContent(
      `2 ${text.masteredOf} 5 ${text.masteredWords}`,
    );
    expect(screen.getByTestId('mastered-level-2')).toHaveTextContent(
      `1 ${text.masteredOf} 3 ${text.masteredWords}`,
    );
    expect(screen.getByTestId('mastered-level-3')).toHaveTextContent(
      text.notAvailable,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: text.title }),
    ).toBeInTheDocument();
    expect(content.getLevel).not.toHaveBeenCalled();
  });

  it('FR-11: total XP and player level come from the review logs', async () => {
    const { store, log } = makeStore();
    await log('h1-0001', '2026-12-21T12:00:00Z', 30);
    await log('h1-0001', '2026-12-22T12:00:00Z', 30);
    renderPage(makeContent(), store);
    expect(await screen.findByTestId('progress-total-xp')).toHaveTextContent(
      '60',
    );
    expect(screen.getByTestId('progress-level')).toHaveTextContent('1');
  });

  it('FR-11: the heatmap has 91 labelled cells and studied days differ without colour', async () => {
    const { store, log } = makeStore();
    await log('h1-0001', '2026-12-21T12:00:00Z', 30);
    await log('h1-0001', '2026-12-21T13:00:00Z', 10);
    renderPage(makeContent(), store);

    await screen.findByTestId('heatmap');
    const cells = screen.getAllByTestId('heatmap-cell');
    expect(cells).toHaveLength(91);
    for (const cell of cells) {
      expect(cell.getAttribute('aria-label')).toMatch(/\d{2}\/\d{2}\/\d{4}: /);
    }
    // Monday-first: the first cell is a Monday, 13 weeks before the current one.
    expect(cells[0]).toHaveAttribute('data-date', '2026-09-28');
    expect(cells[0]?.getAttribute('aria-label')).toBe(
      'Thứ Hai, 28/09/2026: 0 XP',
    );

    const studied = screen.getByRole('img', {
      name: 'Thứ Hai, 21/12/2026: 40 XP',
    });
    expect(studied).toHaveAttribute('data-studied', 'true');
    // A mark inside the cell, not only a colour.
    expect(studied).toHaveTextContent(text.heatmapStudiedMark);
    const idle = screen.getByRole('img', { name: 'Thứ Ba, 22/12/2026: 0 XP' });
    expect(idle).not.toHaveTextContent(text.heatmapStudiedMark);
    expect(
      cells.filter((c) => c.getAttribute('data-studied') === 'true'),
    ).toHaveLength(1);

    // Days after today are rendered as future cells within the 91.
    const future = cells.filter(
      (c) => c.getAttribute('data-future') === 'true',
    );
    expect(future).toHaveLength(4);
    expect(cells[90]?.getAttribute('aria-label')).toBe(
      'Chủ nhật, 27/12/2026: chưa đến',
    );
    expect(screen.getByText(text.heatmapLegendStudied)).toBeInTheDocument();
  });

  it('FR-11: the badge grid lists every badge, unlocked ones with their date', async () => {
    const { store, unlock } = makeStore();
    await unlock('first-lesson', '2026-12-20T12:00:00Z');
    renderPage(makeContent(), store);

    const first = await screen.findByTestId('badge-first-lesson');
    expect(first).toHaveAttribute('data-unlocked', 'true');
    expect(first).toHaveTextContent(viText.badges['first-lesson']);
    expect(first).toHaveTextContent('20/12/2026');
    for (const id of BADGE_IDS) {
      expect(screen.getByTestId(`badge-${id}`)).toHaveTextContent(
        viText.badges[id],
      );
    }
    const locked = screen.getByTestId('badge-streak-30');
    expect(locked).toHaveAttribute('data-unlocked', 'false');
    expect(locked).toHaveTextContent(text.badgeLocked);
  });

  it('FR-11: the weekly summary shows new words, XP and study days of the current week', async () => {
    const { store, log } = makeStore();
    // Last week: h1-0002 was first seen, so it is not new this week.
    await log('h1-0002', '2026-12-14T12:00:00Z', 100);
    await log('h1-0001', '2026-12-21T12:00:00Z', 30);
    await log('h1-0002', '2026-12-22T12:00:00Z', 5);
    await log('h1-0001', '2026-12-22T14:00:00Z', 5);
    renderPage(makeContent(), store);

    expect(await screen.findByTestId('weekly-new-words')).toHaveTextContent(
      '1',
    );
    expect(screen.getByTestId('weekly-xp')).toHaveTextContent('40');
    expect(screen.getByTestId('weekly-study-days')).toHaveTextContent('2');
    expect(
      screen.getByText(
        text.weeklyRange
          .replace('{start}', '21/12/2026')
          .replace('{end}', '27/12/2026'),
      ),
    ).toBeInTheDocument();
  });

  it('FR-11: when content fails the page still shows empty values', async () => {
    const { store } = makeStore([card('h1-0001', SRS_STATE.Review)]);
    renderPage(makeContent(true), store);
    const level = await screen.findByTestId('mastered-level-1');
    expect(level).toHaveTextContent(text.notAvailable);
    expect(
      within(screen.getByTestId('heatmap')).getAllByTestId('heatmap-cell'),
    ).toHaveLength(91);
    expect(screen.getByTestId('weekly-xp')).toHaveTextContent('0');
  });
});
