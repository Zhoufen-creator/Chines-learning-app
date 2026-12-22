import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../../data/content/ContentContext';
import type { ContentRepository } from '../../data/content/ContentRepository';
import { MemoryProgressStore } from '../../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../../data/progress/ProgressContext';
import type {
  CardRecord,
  LessonProgressInput,
  LessonProgressRecord,
  ReviewAnswer,
  ReviewLogRecord,
} from '../../data/progress/ProgressStore';
import type { Lesson, Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { SrsCard } from '../../lib/srs';
import LessonPage from '../../pages/LessonPage';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';

// A cold first render can take over a second when the suite is busy.
configure({ asyncUtilTimeout: 4000 });

afterEach(cleanup);

const text = viText.pages.lesson;
const quiz = text.quiz;
const hanvietText = viText.games.hanviet;
const TOTAL = 10;

function makeWord(n: number): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi: String.fromCodePoint(0x4e00 + n),
    pinyin: 'mā',
    tones: [1],
    hanViet: `hv${n}`,
    meaningVi: [`nghĩa ${n}`],
    pos: 'n',
    level: 1,
    // One piece only, so the build game cannot ask it.
    example: { zh: '例', pinyin: 'lì', vi: 'ví dụ' },
    reviewed: false,
  };
}

// Four words give Hán Việt questions only: match needs five words, fill needs
// a dialogue and the voice-only games are off. Words repeat to reach ten.
const words: Word[] = [1, 2, 3, 4].map(makeWord);

const lesson: Lesson = {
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

const content: ContentRepository = {
  getLevel: async () => null,
  getLessons: async () => [lesson],
  getLesson: async (id) => (id === lesson.id ? lesson : null),
  getWords: async (ids) =>
    ids.flatMap((id) => words.filter((w) => w.id === id)),
  getDialogue: async () => null,
  getCharacters: async () => [],
  getSearchIndex: async () => [],
};

class FakeStore extends MemoryProgressStore {
  puts: LessonProgressInput[] = [];
  saved: ReviewAnswer[] = [];
  override async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    this.puts.push(input);
    return super.putLessonProgress(input);
  }
  override async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    this.saved.push(answer);
    return super.saveReview(card, answer);
  }
}

function makeStore(initial?: Partial<LessonProgressRecord>): FakeStore {
  return new FakeStore({
    clock: () => new Date('2026-01-01T00:00:00Z'),
    lessonProgress: initial
      ? [
          {
            lessonId: 'h1-l01',
            completedParts: [],
            bestQuizScore: null,
            completedAt: null,
            updatedAt: '2026-01-01T00:00:00Z',
            ...initial,
          },
        ]
      : [],
  });
}

function renderQuiz(store: FakeStore) {
  return render(
    <MemoryRouter initialEntries={['/bai/h1-l01/kiem-tra']}>
      <ContentProvider repository={content}>
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={new FakeSpeaker({ hasVoice: false })}>
            <Routes>
              <Route path="/bai/:lessonId/:part?" element={<LessonPage />} />
            </Routes>
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

function press(key: string): void {
  fireEvent.keyDown(window, { key });
}

/**
 * Plays the ten questions; `correctAt(i)` says whether question i is answered
 * right. Returns the hanzi of the questions answered wrong.
 */
async function playQuiz(
  correctAt: (index: number) => boolean,
): Promise<string[]> {
  const wrong: string[] = [];
  for (let i = 0; i < TOTAL; i++) {
    await screen.findByText(`${quiz.questionsLeft}: ${TOTAL - i}`);
    const region = screen.getByLabelText(hanvietText.title);
    const hanzi = region.querySelector('[lang="zh-Hans"]')?.textContent ?? '';
    const meaning = `nghĩa ${(hanzi.codePointAt(0) ?? 0) - 0x4e00}`;
    const choices = Array.from(region.querySelectorAll('button'));
    const right = choices.findIndex(
      (b) => b.lastElementChild?.textContent === meaning,
    );
    expect(right).toBeGreaterThanOrEqual(0);
    const wanted = correctAt(i) ? right : right === 0 ? 1 : 0;
    if (!correctAt(i)) wrong.push(hanzi);
    press(String(wanted + 1));
    await screen.findByText(viText.gameCommon.feedback.continue);
    press('Enter');
  }
  return wrong;
}

async function start(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: quiz.start }));
}

function result(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: quiz.resultTitle });
}

describe('FR-7: QuizPart', () => {
  it('FR-7: the start screen shows the best score so far', async () => {
    renderQuiz(makeStore({ bestQuizScore: 75 }));
    expect(await screen.findByText(`${quiz.bestScore}: 75%`)).toBeVisible();
    cleanup();

    renderQuiz(makeStore());
    expect(await screen.findByText(quiz.noScore)).toBeVisible();
  });

  it('FR-7: passing marks the lesson done, saves the score and shows the first-lesson badge', async () => {
    const store = makeStore({ completedParts: ['tu-moi', 'nghe'] });
    renderQuiz(store);
    await start();

    await playQuiz(() => true);
    const panel = await result();

    expect(panel).toHaveTextContent('100%');
    expect(panel).toHaveTextContent(quiz.pass);
    expect(panel).toHaveTextContent(viText.badges['first-lesson']);
    expect(within(panel).getByText(quiz.noMissed)).toBeVisible();
    const record = await store.getLessonProgress('h1-l01');
    expect(record?.completedParts).toEqual(['tu-moi', 'nghe', 'kiem-tra']);
    expect(record?.bestQuizScore).toBe(100);
    expect(record?.completedAt).not.toBeNull();
    // Every answer is saved with its XP.
    expect(store.saved).toHaveLength(TOTAL);
    expect(store.saved.every((a) => a.correct && a.xp > 0)).toBe(true);
  });

  it('FR-7: failing keeps the higher best score, leaves completedAt empty and offers Làm lại', async () => {
    const store = makeStore({ completedParts: ['tu-moi'], bestQuizScore: 75 });
    renderQuiz(store);
    await start();

    const wrong = await playQuiz((i) => i >= 3);
    const panel = await result();

    expect(panel).toHaveTextContent('70%');
    expect(panel).toHaveTextContent(quiz.fail);
    expect(panel).not.toHaveTextContent(quiz.pass);
    const record = await store.getLessonProgress('h1-l01');
    expect(record?.bestQuizScore).toBe(75);
    expect(record?.completedAt).toBeNull();
    expect(record?.completedParts).toEqual(['tu-moi']);
    // The missed words are listed with hanzi, pinyin and meaning.
    const items = within(panel).getAllByRole('listitem');
    expect(items).toHaveLength(new Set(wrong).size);
    for (const hanzi of new Set(wrong)) {
      const item = items.find((el) => el.textContent?.includes(hanzi));
      expect(item).toHaveTextContent('mā');
      expect(item).toHaveTextContent(
        `nghĩa ${(hanzi.codePointAt(0) ?? 0) - 0x4e00}`,
      );
    }

    fireEvent.click(within(panel).getByRole('button', { name: quiz.retry }));
    expect(
      await screen.findByText(`${quiz.questionsLeft}: ${TOTAL}`),
    ).toBeVisible();
  });

  it('FR-7: a first failed try saves its score without completing the lesson', async () => {
    const store = makeStore();
    renderQuiz(store);
    await start();

    await playQuiz((i) => i >= 5);
    await result();

    const record = await store.getLessonProgress('h1-l01');
    expect(record?.bestQuizScore).toBe(50);
    expect(record?.completedAt).toBeNull();
    expect(record?.completedParts).toEqual([]);
  });

  it('FR-7: a retake with a lower score never lowers the best score or clears completedAt', async () => {
    const store = makeStore({
      completedParts: ['tu-moi', 'kiem-tra'],
      bestQuizScore: 100,
      completedAt: '2026-01-02T00:00:00Z',
    });
    renderQuiz(store);
    await start();

    await playQuiz((i) => i < 5);
    const panel = await result();

    expect(panel).toHaveTextContent('50%');
    const record = await store.getLessonProgress('h1-l01');
    expect(record?.bestQuizScore).toBe(100);
    expect(record?.completedAt).toBe('2026-01-02T00:00:00Z');
    expect(record?.completedParts).toEqual(['tu-moi', 'kiem-tra']);
  });

  it('FR-7: a retake with a higher score raises the best score and keeps the first completion date', async () => {
    const store = makeStore({
      completedParts: ['kiem-tra'],
      bestQuizScore: 80,
      completedAt: '2026-01-02T00:00:00Z',
    });
    renderQuiz(store);
    await start();

    await playQuiz(() => true);
    await result();

    const record = await store.getLessonProgress('h1-l01');
    expect(record?.bestQuizScore).toBe(100);
    expect(record?.completedAt).toBe('2026-01-02T00:00:00Z');
  });

  it('FR-7: wrong answers are not asked again within the quiz', async () => {
    const store = makeStore();
    renderQuiz(store);
    await start();

    // Every answer wrong: the counter still goes 10 down to 1, once each.
    await playQuiz(() => false);
    const panel = await result();

    expect(panel).toHaveTextContent('0%');
    expect(store.saved).toHaveLength(TOTAL);
    expect(store.saved.every((a) => !a.correct)).toBe(true);
    expect(within(panel).getAllByRole('listitem').length).toBeGreaterThan(0);
  });
});
