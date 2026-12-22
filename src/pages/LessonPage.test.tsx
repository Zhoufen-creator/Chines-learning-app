import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type { ContentRepository } from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type {
  CardRecord,
  LessonProgressInput,
  LessonProgressRecord,
  ProgressStore,
  ReviewAnswer,
  ReviewLogRecord,
} from '../data/progress/ProgressStore';
import type { Lesson, Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { SRS_RATING, type SrsCard } from '../lib/srs';
import LessonPage from './LessonPage';

afterEach(cleanup);

const text = viText.pages.lesson;
const grades = viText.games.flashcard.grades;

function makeWord(n: number): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi: String.fromCodePoint(0x4e00 + n),
    pinyin: `pin${n}`,
    tones: [1],
    hanViet: `hv${n}`,
    meaningVi: [`nghĩa ${n}`],
    pos: 'n',
    level: 1,
    example: { zh: '例', pinyin: 'lì', vi: 'ví dụ' },
    reviewed: false,
  };
}

function makeWords(count: number): Word[] {
  return Array.from({ length: count }, (_, i) => makeWord(i + 1));
}

function makeLesson(words: readonly Word[]): Lesson {
  return {
    id: 'h1-l01',
    level: 1,
    order: 1,
    title: 'Bài 1: Chào hỏi',
    topic: 'Chào hỏi',
    mapStop: 'Điểm dừng 1',
    wordIds: words.map((w) => w.id),
    dialogueId: 'h1-d01',
    grammarNotes: [],
  };
}

function makeContent(words: Word[]): ContentRepository {
  const lesson = makeLesson(words);
  return {
    getLevel: async () => null,
    getLessons: async () => [lesson],
    getLesson: async (id) => (id === lesson.id ? lesson : null),
    getWords: async (ids) =>
      ids.flatMap((id) => words.filter((w) => w.id === id)),
    getDialogue: async () => null,
    getCharacters: async () => [],
    getSearchIndex: async () => [],
  };
}

/** In-memory store that records calls and can delay or fail saveReview. */
class FakeStore extends MemoryProgressStore {
  saved: { card: SrsCard; answer: ReviewAnswer }[] = [];
  puts: LessonProgressInput[] = [];
  /** Next saveReview calls reject while this is above zero. */
  failSaves = 0;
  /** When set, saveReview waits for this promise before resolving. */
  gate: Promise<void> | null = null;

  get cardCount(): number {
    return this.cards.size;
  }

  override async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    this.saved.push({ card, answer });
    if (this.gate) await this.gate;
    if (this.failSaves > 0) {
      this.failSaves -= 1;
      throw new Error('storage');
    }
    return super.saveReview(card, answer);
  }

  override async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    this.puts.push(input);
    return super.putLessonProgress(input);
  }
}

function makeStore(
  initial: { cards?: CardRecord[]; lessonProgress?: LessonProgressRecord } = {},
): FakeStore {
  return new FakeStore({
    clock: () => new Date('2026-01-01T00:00:00Z'),
    cards: initial.cards,
    lessonProgress: initial.lessonProgress ? [initial.lessonProgress] : [],
  });
}

function cardFor(wordId: string): CardRecord {
  return {
    wordId,
    due: '2026-01-01T00:00:00Z',
    stability: 1,
    difficulty: 5,
    scheduledDays: 0,
    learningSteps: 0,
    reps: 1,
    lapses: 0,
    state: 1,
    lastReview: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function LocationProbe() {
  const { pathname } = useLocation();
  return <p data-testid="path">{pathname}</p>;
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
          <LocationProbe />
          <Routes>
            <Route path="/bai/:lessonId/:part?" element={<LessonPage />} />
          </Routes>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

/** Hanzi of the card on screen (only the headword is a Chinese-language paragraph before flipping). */
async function shownWord(words: readonly Word[]): Promise<Word> {
  const section = await screen.findByRole('region', {
    name: viText.games.flashcard.title,
  });
  const hanzi = section.querySelector('p[lang="zh-Hans"]')?.textContent;
  const word = words.find((w) => w.hanzi === hanzi);
  if (!word) throw new Error(`unknown card ${String(hanzi)}`);
  return word;
}

async function grade(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
): Promise<void> {
  await user.click(
    await screen.findByRole('button', {
      name: viText.games.flashcard.flip,
    }),
  );
  await user.click(screen.getByRole('button', { name: label }));
}

/** Flips and rates the card on screen with direct clicks, for long loops. */
async function quickGrade(label: string): Promise<void> {
  fireEvent.click(
    await screen.findByRole('button', {
      name: viText.games.flashcard.flip,
    }),
  );
  fireEvent.click(screen.getByRole('button', { name: label }));
}

describe('FR-2: LessonPage', () => {
  it('FR-2: shows the lesson title and the four parts in order', async () => {
    const words = makeWords(3);
    renderAt('/bai/h1-l01', makeContent(words), makeStore());

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Bài 1: Chào hỏi' }),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: text.partsLabel });
    const links = Array.from(list.querySelectorAll('a'));
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/bai/h1-l01/tu-moi',
      '/bai/h1-l01/nghe',
      '/bai/h1-l01/hoi-thoai',
      '/bai/h1-l01/kiem-tra',
    ]);
    expect(links.map((a) => a.textContent)).toEqual([
      `1. ${text.parts['tu-moi']}`,
      `2. ${text.parts.nghe}`,
      `3. ${text.parts['hoi-thoai']}`,
      `4. ${text.parts['kiem-tra']}`,
    ]);
    expect(links[0]).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('FR-7: the Kiểm tra part shows the quiz start screen', async () => {
    renderAt('/bai/h1-l01/kiem-tra', makeContent(makeWords(3)), makeStore());
    expect(
      await screen.findByRole('button', { name: text.quiz.start }),
    ).toBeInTheDocument();
    expect(screen.getByText(text.quiz.noScore)).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: viText.games.flashcard.title }),
    ).not.toBeInTheDocument();
  });

  it('FR-2: the Hội thoại part shows the load error when the lesson has no dialogue', async () => {
    renderAt('/bai/h1-l01/hoi-thoai', makeContent(makeWords(3)), makeStore());
    expect(await screen.findByRole('alert')).toHaveTextContent(text.loadError);
    expect(
      screen.queryByRole('button', { name: text.quiz.start }),
    ).not.toBeInTheDocument();
  });

  it('FR-2: an unknown part goes back to the lesson and an unknown lesson shows a message', async () => {
    renderAt('/bai/h1-l01/xyz', makeContent(makeWords(3)), makeStore());
    expect(
      await screen.findByRole('list', { name: text.partsLabel }),
    ).toBeVisible();
    expect(screen.getByTestId('path')).toHaveTextContent('/bai/h1-l01');
    cleanup();

    renderAt('/bai/h1-l99', makeContent(makeWords(3)), makeStore());
    expect(await screen.findByText(text.notFound)).toBeInTheDocument();
  });

  it('FR-2: saves the rated card before the next card appears', async () => {
    const words = makeWords(2);
    const store = makeStore();
    let release: () => void = () => undefined;
    store.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    const first = await shownWord(words);
    await grade(user, grades.good);

    await waitFor(() => expect(store.saved).toHaveLength(1));
    expect(store.saved[0]?.card.wordId).toBe(first.id);
    expect(store.saved[0]?.card.reps).toBe(1);
    expect(store.saved[0]?.answer).toEqual({
      game: 'flashcard',
      correct: true,
      rating: SRS_RATING.Good,
      xp: 10,
    });
    // Still the same card while the write is pending.
    expect(await shownWord(words)).toBe(first);

    release();
    await waitFor(async () => expect(await shownWord(words)).not.toBe(first));
  });

  it('FR-2: ignores a second answer while the first is still being saved', async () => {
    const words = makeWords(2);
    const store = makeStore();
    let release: () => void = () => undefined;
    store.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    await shownWord(words);
    await user.click(
      await screen.findByRole('button', { name: viText.games.flashcard.flip }),
    );
    await user.keyboard('3');
    await user.keyboard('4');
    release();
    await waitFor(() => expect(store.cardCount).toBe(1));
    expect(store.saved).toHaveLength(1);
  });

  it('FR-2: a card graded Quên comes back at the end of the stage', async () => {
    const words = makeWords(3);
    const store = makeStore();
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    const missed = await shownWord(words);
    await grade(user, grades.again);
    await waitFor(() => expect(store.saved).toHaveLength(1));
    expect(store.saved[0]?.answer.correct).toBe(false);
    expect(store.saved[0]?.answer.rating).toBe(SRS_RATING.Again);

    const second = await waitFor(async () => {
      const w = await shownWord(words);
      expect(w).not.toBe(missed);
      return w;
    });
    await grade(user, grades.good);
    await waitFor(async () => {
      const w = await shownWord(words);
      expect(w).not.toBe(second);
    });
    await grade(user, grades.good);

    // The missed card is now the last one left.
    await waitFor(async () => expect(await shownWord(words)).toBe(missed));
    expect(store.saved).toHaveLength(3);
    // The second review rates the card saved by the first one.
    await grade(user, grades.good);
    await waitFor(() => expect(store.saved).toHaveLength(4));
    expect(store.saved[3]?.card.wordId).toBe(missed.id);
    expect(store.saved[3]?.card.reps).toBe(2);
    expect(store.saved[3]?.card.lapses).toBe(store.saved[0]?.card.lapses);
  });

  it('FR-2: finishing the stage shows the summary and completes part tu-moi', async () => {
    const words = makeWords(2);
    const store = makeStore({
      lessonProgress: {
        lessonId: 'h1-l01',
        completedParts: ['nghe'],
        bestQuizScore: 7,
        completedAt: null,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    });
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    await shownWord(words);
    await grade(user, grades.again);
    await waitFor(async () => {
      await shownWord(words);
      expect(store.saved).toHaveLength(1);
    });
    await grade(user, grades.good);
    await waitFor(() => expect(store.saved).toHaveLength(2));
    await grade(user, grades.good);

    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(summary).toHaveTextContent(`${text.summary.studied}2`);
    expect(summary).toHaveTextContent(`${text.summary.correct}1/2`);
    expect(summary).toHaveTextContent(text.summary.partDone);
    expect(store.puts).toEqual([
      {
        lessonId: 'h1-l01',
        completedParts: ['nghe', 'tu-moi'],
        bestQuizScore: 7,
        completedAt: null,
      },
    ]);
    expect(
      screen.getByRole('link', { name: text.summary.nextPart }),
    ).toHaveAttribute('href', '/bai/h1-l01/nghe');
  });

  it('FR-2: with several stages the part is completed only after the last one', async () => {
    const words = makeWords(12);
    const store = makeStore();
    renderAt('/bai/h1-l01', makeContent(words), store);

    for (let i = 0; i < 6; i++) {
      await quickGrade(grades.good);
      await waitFor(() => expect(store.saved).toHaveLength(i + 1));
    }
    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(summary).toHaveTextContent(`${text.summary.correct}6/6`);
    expect(store.puts).toHaveLength(0);

    fireEvent.click(
      screen.getByRole('button', { name: text.summary.nextStage }),
    );
    for (let i = 6; i < 12; i++) {
      await quickGrade(grades.good);
      await waitFor(() => expect(store.saved).toHaveLength(i + 1));
    }
    await screen.findByText(text.summary.partDone);
    expect(store.puts).toHaveLength(1);
    expect(store.puts[0]?.completedParts).toEqual(['tu-moi']);
  });

  it('FR-2: reopening the lesson skips stages whose words already have cards', async () => {
    const words = makeWords(12);
    const store = makeStore({
      cards: words.slice(0, 6).map((w) => cardFor(w.id)),
    });
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    const shown = await shownWord(words);
    expect(words.slice(6)).toContain(shown);
    expect(screen.getByText(`${text.stage} 2/2`)).toBeInTheDocument();
    expect(store.puts).toHaveLength(0);

    // A word that already has a card is rated, not recreated.
    await grade(user, grades.good);
    await waitFor(() => expect(store.saved).toHaveLength(1));
    expect(store.saved[0]?.card.reps).toBe(1);
  });

  it('FR-2: rates the existing card of a word in a half-done stage', async () => {
    const words = makeWords(2);
    const store = makeStore({ cards: [cardFor(words[0]?.id ?? '')] });
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    // Only one of the two words has a card, so the stage is still open.
    for (let i = 0; i < 2; i++) {
      await shownWord(words);
      await grade(user, grades.good);
      await waitFor(() => expect(store.saved).toHaveLength(i + 1));
    }
    const rated = store.saved.find((s) => s.card.wordId === words[0]?.id);
    expect(rated?.card.reps).toBe(2);
  });

  it('FR-2: when every stage is done the part is marked completed and the stage is not replayed', async () => {
    const words = makeWords(3);
    const store = makeStore({ cards: words.map((w) => cardFor(w.id)) });
    renderAt('/bai/h1-l01', makeContent(words), store);

    expect(await screen.findByText(text.allDone)).toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: viText.games.flashcard.title }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(store.puts).toHaveLength(1));
    expect(store.puts[0]?.completedParts).toEqual(['tu-moi']);
  });

  it('FR-2: a failed save shows an error, keeps the card and lets the learner retry', async () => {
    const words = makeWords(2);
    const store = makeStore();
    store.failSaves = 1;
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    const first = await shownWord(words);
    await grade(user, grades.good);

    expect(await screen.findByRole('alert')).toHaveTextContent(text.saveError);
    expect(await shownWord(words)).toBe(first);
    expect(screen.getByText(`${text.cardsLeft}: 2`)).toBeInTheDocument();
    expect(store.cardCount).toBe(0);

    await grade(user, grades.good);
    await waitFor(() => expect(store.cardCount).toBe(1));
    expect(store.saved).toHaveLength(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('FR-2: keyboard play works end to end', async () => {
    const words = makeWords(2);
    const store = makeStore();
    const user = userEvent.setup();
    renderAt('/bai/h1-l01', makeContent(words), store);

    await shownWord(words);
    await user.keyboard(' ');
    await user.keyboard('3');
    await waitFor(() => expect(store.saved).toHaveLength(1));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: viText.games.flashcard.flip }),
      ).toBeInTheDocument(),
    );
    await user.keyboard('{Enter}');
    await user.keyboard('4');
    await screen.findByRole('region', { name: text.summary.title });
    expect(store.saved.map((s) => s.answer.rating)).toEqual([3, 4]);
  });

  it('FR-2: a content failure shows an error instead of a blank page', async () => {
    const content = makeContent(makeWords(2));
    content.getLesson = () => Promise.reject(new Error('network'));
    renderAt('/bai/h1-l01', content, makeStore());
    expect(await screen.findByText(text.loadError)).toBeInTheDocument();
  });
});
