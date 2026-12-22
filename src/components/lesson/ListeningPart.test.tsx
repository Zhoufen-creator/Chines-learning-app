import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../../data/content/ContentContext';
import type { ContentRepository } from '../../data/content/ContentRepository';
import { MemoryProgressStore } from '../../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../../data/progress/ProgressContext';
import type {
  LessonProgressInput,
  LessonProgressRecord,
  ProgressStore,
} from '../../data/progress/ProgressStore';
import type { Lesson, Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import LessonPage from '../../pages/LessonPage';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';

afterEach(cleanup);

const text = viText.pages.lesson;
const listening = text.listening;
const pickText = viText.games['listen-pick'];
const toneText = viText.games.tone;
const flashText = viText.games.flashcard;
const hanvietText = viText.games.hanviet;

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
    example: { zh: '例', pinyin: 'lì', vi: 'ví dụ' },
    reviewed: false,
  };
}

function makeWords(count: number): Word[] {
  return Array.from({ length: count }, (_, i) => makeWord(i + 1));
}

function makeContent(words: Word[]): ContentRepository {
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

class FakeStore extends MemoryProgressStore {
  puts: LessonProgressInput[] = [];
  override async putLessonProgress(
    input: LessonProgressInput,
  ): Promise<LessonProgressRecord> {
    this.puts.push(input);
    return super.putLessonProgress(input);
  }
}

function makeStore(initial?: LessonProgressRecord): FakeStore {
  return new FakeStore({
    clock: () => new Date('2026-01-01T00:00:00Z'),
    lessonProgress: initial ? [initial] : [],
  });
}

function renderPart(words: Word[], store: ProgressStore, speaker: FakeSpeaker) {
  return render(
    <MemoryRouter initialEntries={['/bai/h1-l01/nghe']}>
      <ContentProvider repository={makeContent(words)}>
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={speaker}>
            <Routes>
              <Route path="/bai/:lessonId/:part?" element={<LessonPage />} />
            </Routes>
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

/** Presses a key on the window, where the games listen for shortcuts. */
function press(key: string): void {
  fireEvent.keyDown(window, { key });
}

/**
 * Answers the questions of one stage correctly with the keyboard shortcuts.
 * `left` is the number of questions the stage starts with; returns the games
 * seen, in order. Label queries keep each step cheap under a loaded suite.
 */
async function playStage(
  speaker: FakeSpeaker,
  left: number,
  label: string,
  onListenPick?: (group: HTMLElement) => void,
): Promise<string[]> {
  const seen: string[] = [];
  for (let remaining = left; remaining >= 1; remaining--) {
    await screen.findByText(`${label}: ${remaining}`);
    const pick = screen.queryByLabelText(pickText.title);
    if (pick) {
      seen.push('listen-pick');
      const hanzi = speaker.spoken.at(-1)?.text ?? '';
      const group = within(pick).getByLabelText(pickText.choicesLabel);
      onListenPick?.(group);
      const choices = within(group).getAllByRole('button');
      const index = choices.findIndex((b) => b.textContent?.startsWith(hanzi));
      expect(index).toBeGreaterThanOrEqual(0);
      press(String(index + 1));
    } else if (screen.queryByLabelText(toneText.title)) {
      seen.push('tone');
      // Every fixture word is tone 1, the first choice.
      press('1');
    } else if (screen.queryByLabelText(hanvietText.title)) {
      seen.push('hanviet');
      const region = screen.getByLabelText(hanvietText.title);
      const hanzi = region.querySelector('[lang="zh-Hans"]')?.textContent ?? '';
      const meaning = `nghĩa ${(hanzi.codePointAt(0) ?? 0) - 0x4e00}`;
      const choices = Array.from(region.querySelectorAll('button'));
      const index = choices.findIndex(
        (b) => b.lastElementChild?.textContent === meaning,
      );
      expect(index).toBeGreaterThanOrEqual(0);
      press(String(index + 1));
    } else {
      expect(screen.getByLabelText(flashText.title)).toBeInTheDocument();
      seen.push('flashcard');
      press(' ');
      press('3'); // Good
      if (remaining > 1) {
        await screen.findByText(`${label}: ${remaining - 1}`);
      }
      continue;
    }
    await screen.findByText(viText.gameCommon.feedback.continue);
    press('Enter');
  }
  return seen;
}

describe('FR-2 FR-5: ListeningPart', () => {
  it('FR-15: shows the loading text while the voice check is pending', async () => {
    const speaker = new FakeSpeaker();
    speaker.hasChineseVoice = () => new Promise<boolean>(() => undefined);
    renderPart(makeWords(4), makeStore(), speaker);

    expect(await screen.findByRole('status')).toHaveTextContent(text.loading);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('FR-2: with a voice the stages are listen-pick and tone questions, and every listen-pick shows four choices', async () => {
    const speaker = new FakeSpeaker({ hasVoice: true });
    // Four words make one stage and are just enough for four choices.
    renderPart(makeWords(4), makeStore(), speaker);

    const seen = await playStage(
      speaker,
      8,
      listening.questionsLeft,
      (group) => {
        expect(within(group).getAllByRole('button')).toHaveLength(4);
      },
    );

    expect(new Set(seen)).toEqual(new Set(['listen-pick', 'tone']));
    expect(seen.filter((g) => g === 'listen-pick')).toHaveLength(4);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('region', { name: text.summary.title }),
    ).toHaveTextContent(listening.partDone);
  });

  it('FR-15: without a voice the notice is shown, the stages use flashcards and Hán Việt questions and finishing completes the part', async () => {
    const speaker = new FakeSpeaker({ hasVoice: false });
    const store = makeStore();
    renderPart(makeWords(4), store, speaker);

    expect(
      await screen.findByRole('note', {
        name: listening.voiceNotice.title,
      }),
    ).toHaveTextContent(listening.voiceNotice.body);

    const seen = await playStage(speaker, 4, text.cardsLeft);
    expect(new Set(seen)).toEqual(new Set(['flashcard', 'hanviet']));

    expect(
      await screen.findByRole('region', { name: text.summary.title }),
    ).toHaveTextContent(listening.partDone);
    await waitFor(() => expect(store.puts).toHaveLength(1));
    expect(store.puts[0]?.completedParts).toEqual(['nghe:0', 'nghe']);
  });

  it('shows the stage XP and a newly earned badge in the summary', async () => {
    const store = makeStore({
      lessonId: 'h1-l01',
      completedParts: [],
      bestQuizScore: null,
      completedAt: '2026-01-02T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    });
    renderPart(makeWords(4), store, new FakeSpeaker({ hasVoice: false }));
    await playStage(new FakeSpeaker(), 4, text.cardsLeft);

    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(summary).toHaveTextContent('+50');
    expect(
      await within(summary).findByText(viText.badges['first-lesson']),
    ).toBeInTheDocument();
    expect((await store.getAchievements()).map((a) => a.id)).toEqual([
      'first-lesson',
      'leg-1',
      'leg-2',
      'leg-3',
    ]);
  });

  it('FR-2: finishing stage 1 saves nghe:0 and a reload opens stage 2', async () => {
    const speaker = new FakeSpeaker();
    const store = makeStore();
    // Twelve is the fewest words that splitIntoStages turns into two stages.
    const words = makeWords(12);
    renderPart(words, store, speaker);

    expect(await screen.findByText(`${text.stage} 1/2`)).toBeInTheDocument();
    await playStage(speaker, 12, listening.questionsLeft);
    await screen.findByRole('region', { name: text.summary.title });
    expect(store.puts).toHaveLength(1);
    expect(store.puts[0]?.completedParts).toEqual(['nghe:0']);
    expect(
      screen.getByRole('button', { name: text.summary.nextStage }),
    ).toBeInTheDocument();

    cleanup();
    renderPart(words, store, speaker);
    expect(await screen.findByText(`${text.stage} 2/2`)).toBeInTheDocument();
    expect(screen.queryByText(`${text.stage} 1/2`)).not.toBeInTheDocument();
  });

  it('FR-2: finishing the last stage adds nghe, keeps other data and links to Hội thoại', async () => {
    const speaker = new FakeSpeaker();
    const store = makeStore({
      lessonId: 'h1-l01',
      completedParts: ['tu-moi', 'nghe:0'],
      bestQuizScore: 7,
      completedAt: '2026-01-02T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    });
    // Twelve is the fewest words that splitIntoStages turns into two stages.
    const words = makeWords(12);
    renderPart(words, store, speaker);

    expect(await screen.findByText(`${text.stage} 2/2`)).toBeInTheDocument();
    await playStage(speaker, 12, listening.questionsLeft);

    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(summary).toHaveTextContent(listening.partDone);
    expect(
      within(summary).getByRole('link', { name: listening.nextPart }),
    ).toHaveAttribute('href', '/bai/h1-l01/hoi-thoai');
    expect(store.puts).toEqual([
      {
        lessonId: 'h1-l01',
        completedParts: ['tu-moi', 'nghe:0', 'nghe:1', 'nghe'],
        bestQuizScore: 7,
        completedAt: '2026-01-02T00:00:00Z',
      },
    ]);

    cleanup();
    renderPart(words, store, speaker);
    expect(await screen.findByText(listening.allDone)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: listening.nextPart }),
    ).toHaveAttribute('href', '/bai/h1-l01/hoi-thoai');
    expect(
      screen.queryByRole('region', { name: pickText.title }),
    ).not.toBeInTheDocument();
  });
});
