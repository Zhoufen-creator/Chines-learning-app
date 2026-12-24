import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type { ContentRepository } from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type {
  CardRecord,
  LessonProgressRecord,
  ProgressStore,
} from '../data/progress/ProgressStore';
import type { Dialogue, Lesson, Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { SRS_RATING } from '../lib/srs';
import { FakeSpeaker } from '../speech/FakeSpeaker';
import { SpeakerProvider } from '../speech/SpeakerContext';
import { DEFAULT_SETTINGS, useSettingsStore } from '../state/settingsStore';
import TodayPage from './TodayPage';

const text = viText.pages.today;

beforeEach(() => {
  useSettingsStore.setState({ ...DEFAULT_SETTINGS });
});
afterEach(cleanup);

function makeWord(n: number): Word {
  const id = `h1-${String(n).padStart(4, '0')}`;
  return {
    id,
    hanzi: `字${n}`,
    pinyin: 'nǐ hǎo',
    tones: [3, 3],
    hanViet: 'nhĩ hảo',
    meaningVi: ['xin chào'],
    pos: 'v',
    level: 1,
    example: {
      zh: `例句${n}`,
      pinyin: `lì jù ${n}`,
      vi: `Câu ví dụ ${n}`,
    },
    reviewed: false,
  };
}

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

function makeDialogue(n: number): Dialogue {
  return {
    id: `h1-d${String(n).padStart(2, '0')}`,
    episode: n,
    title: `Hội thoại ${n}`,
    characters: ['Minh'],
    lines: [
      {
        speaker: 'Minh',
        zh: `对话${n}`,
        pinyin: `duì huà ${n}`,
        vi: `Lời thoại ${n}`,
      },
    ],
    properNouns: [],
  };
}

const lessons = [makeLesson(1), makeLesson(2), makeLesson(3)];

function makeContent(options: {
  dialogues?: Dialogue[];
  words?: Word[];
  fail?: boolean;
}): ContentRepository {
  const words = options.words ?? [];
  const dialogues = options.dialogues ?? [];
  const fail = options.fail ?? false;
  return {
    getLevel: vi.fn(async () => {
      throw new Error('TodayPage must not load a level bundle');
    }),
    getLessons: vi.fn(async (level) => {
      if (fail) throw new Error('network');
      return level === 1 ? lessons : [];
    }),
    getLesson: async () => null,
    getWords: async (ids) => {
      if (fail) throw new Error('network');
      return ids.flatMap((id) => words.filter((w) => w.id === id));
    },
    getDialogue: vi.fn(async (id: string) => {
      if (fail) throw new Error('network');
      return dialogues.find((d) => d.id === id) ?? null;
    }),
    getCharacters: async () => [],
    getSearchIndex: async () => [],
  };
}

function card(wordId: string, due: string): CardRecord {
  return {
    wordId,
    due,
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

function renderToday(
  content: ContentRepository,
  store: ProgressStore,
  speaker = new FakeSpeaker(),
) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <ContentProvider repository={content}>
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={speaker}>
            <Routes>
              <Route path="/" element={<TodayPage />} />
            </Routes>
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

async function answer(store: ProgressStore, wordId: string, xp: number) {
  await store.logAnswer(wordId, {
    game: 'flashcard',
    correct: true,
    rating: SRS_RATING.Good,
    xp,
  });
}

describe('FR-9: TodayPage', () => {
  it('FR-9: the goal ring label gives today XP out of the daily goal', async () => {
    useSettingsStore.setState({ dailyGoal: 100 });
    const store = new MemoryProgressStore();
    await answer(store, 'h1-0001', 20);
    await answer(store, 'h1-0001', 10);
    renderToday(makeContent({}), store);

    const ring = await screen.findByRole('img', {
      name: `${text.goalLabelPrefix} 30/100 ${text.goalUnit}`,
    });
    expect(ring).toHaveTextContent('30/100');
    expect(screen.getByTestId('today-total-xp')).toHaveTextContent('30');
    expect(
      screen.getByRole('heading', { level: 1, name: text.title }),
    ).toBeInTheDocument();
  });

  it('FR-9: the streak and due count come from stored logs and cards, and the due link goes to /on-tap', async () => {
    const store = new MemoryProgressStore({
      cards: [
        card('h1-0001', '2026-01-01T00:00:00Z'),
        card('h1-0002', '2026-01-02T00:00:00Z'),
        card('h1-0003', '2999-01-01T00:00:00Z'),
      ],
    });
    await answer(store, 'h1-0001', 5);
    renderToday(
      makeContent({ words: [makeWord(1), makeWord(2), makeWord(3)] }),
      store,
    );

    expect(await screen.findByTestId('today-due')).toHaveTextContent('2');
    expect(screen.getByTestId('today-streak')).toHaveTextContent('1');
    expect(screen.getByRole('link', { name: text.dueLink })).toHaveAttribute(
      'href',
      '/on-tap',
    );
  });

  it('FR-9: Tiếp tục bài links to lesson 1 with no progress', async () => {
    renderToday(makeContent({}), new MemoryProgressStore());
    expect(
      await screen.findByRole('link', { name: text.continueLink }),
    ).toHaveAttribute('href', '/bai/h1-l01');
  });

  it('FR-9: Tiếp tục bài links to the next unfinished lesson after lesson 1 is done', async () => {
    const store = new MemoryProgressStore({
      lessonProgress: [
        lessonRecord('h1-l01', { completedAt: '2026-01-02T00:00:00Z' }),
      ],
    });
    renderToday(makeContent({}), store);
    expect(
      await screen.findByRole('link', { name: text.continueLink }),
    ).toHaveAttribute('href', '/bai/h1-l02');
  });

  it('FR-9: the sentence of the day shows zh, pinyin, vi and a working Nghe button', async () => {
    const speaker = new FakeSpeaker();
    const store = new MemoryProgressStore({
      cards: [card('h1-0001', '2999-01-01T00:00:00Z')],
    });
    renderToday(makeContent({ words: [makeWord(1)] }), store, speaker);

    const heading = await screen.findByRole('heading', {
      name: text.sentenceTitle,
    });
    const region = heading.closest('section');
    expect(region).not.toBeNull();
    const scope = within(region as HTMLElement);
    expect(scope.getByText('例句1')).toBeInTheDocument();
    expect(region).toHaveTextContent('lì jù 1');
    expect(scope.getByText('Câu ví dụ 1')).toBeInTheDocument();

    const listen = scope.getByRole('button', { name: text.listenLabel });
    await waitFor(() => expect(listen).toBeEnabled());
    await userEvent.click(listen);
    expect(speaker.spoken).toEqual([{ text: '例句1', rate: 'normal' }]);
  });

  it('FR-9: dialogue lines of a started lesson can be the sentence of the day', async () => {
    const store = new MemoryProgressStore({
      lessonProgress: [lessonRecord('h1-l01', { completedParts: ['words'] })],
    });
    renderToday(makeContent({ dialogues: [makeDialogue(1)] }), store);
    expect(await screen.findByText('对话1')).toBeInTheDocument();
    expect(screen.getByText('Lời thoại 1')).toBeInTheDocument();
  });

  it('NFR-2: it never calls getLevel and asks getDialogue only for started lessons', async () => {
    const content = makeContent({
      dialogues: [makeDialogue(1), makeDialogue(2), makeDialogue(3)],
    });
    const store = new MemoryProgressStore({
      lessonProgress: [
        lessonRecord('h1-l01', { completedAt: '2026-01-02T00:00:00Z' }),
        lessonRecord('h1-l02', { completedParts: ['words'] }),
      ],
    });
    renderToday(content, store);
    expect(
      await screen.findByRole('link', { name: text.continueLink }),
    ).toHaveAttribute('href', '/bai/h1-l02');
    expect(content.getLevel).not.toHaveBeenCalled();
    const asked = vi.mocked(content.getDialogue).mock.calls.map(([id]) => id);
    expect(asked.sort()).toEqual(['h1-d01', 'h1-d02']);
  });

  it('NFR-2: a new learner asks for no dialogue and no level bundle', async () => {
    const content = makeContent({ dialogues: [makeDialogue(1)] });
    renderToday(content, new MemoryProgressStore());
    await screen.findByRole('link', { name: text.continueLink });
    expect(content.getLevel).not.toHaveBeenCalled();
    expect(content.getDialogue).not.toHaveBeenCalled();
  });

  it('FR-9: the sentence section is hidden when there is no candidate', async () => {
    renderToday(makeContent({}), new MemoryProgressStore());
    await screen.findByRole('link', { name: text.continueLink });
    expect(
      screen.queryByRole('heading', { name: text.sentenceTitle }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: text.listenLabel }),
    ).not.toBeInTheDocument();
  });

  it('FR-9: a rejecting store and content still render the page with zero values', async () => {
    const store = new MemoryProgressStore();
    const reject = () => Promise.reject(new Error('storage'));
    store.getReviewLogs = reject;
    store.getAllCards = reject;
    store.getAllLessonProgress = reject;
    renderToday(makeContent({ fail: true }), store);

    expect(await screen.findByTestId('today-due')).toHaveTextContent('0');
    expect(screen.getByTestId('today-streak')).toHaveTextContent('0');
    expect(screen.getByTestId('today-total-xp')).toHaveTextContent('0');
    expect(
      screen.getByRole('img', {
        name: `${text.goalLabelPrefix} 0/50 ${text.goalUnit}`,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: text.dueLink })).toHaveAttribute(
      'href',
      '/on-tap',
    );
  });
});
