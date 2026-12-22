import {
  cleanup,
  configure,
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
  CardRecord,
  LessonProgressInput,
  LessonProgressRecord,
  ReviewAnswer,
  ReviewLogRecord,
} from '../../data/progress/ProgressStore';
import type { Character, Dialogue, Lesson, Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { SrsCard } from '../../lib/srs';
import LessonPage from '../../pages/LessonPage';
import { FakeSpeaker } from '../../speech/FakeSpeaker';
import { SpeakerProvider } from '../../speech/SpeakerContext';

// A cold first render can take over a second when the suite is busy.
configure({ asyncUtilTimeout: 4000 });

afterEach(cleanup);

const text = viText.pages.lesson;
const part = text.dialogue;
const fillText = viText.games.fill;
const buildText = viText.games.build;

function makeWord(n: number, hanzi: string, example: string): Word {
  return {
    id: `h1-${String(n).padStart(4, '0')}`,
    hanzi,
    pinyin: 'pin',
    tones: [1],
    hanViet: `hv${n}`,
    meaningVi: [`nghĩa ${n}`],
    pos: 'n',
    level: 1,
    example: { zh: example, pinyin: 'pin', vi: `ví dụ ${n}` },
    reviewed: false,
  };
}

// The last word is not in the dialogue, so it comes after the others.
const words: Word[] = [
  makeWord(1, '你好', '你好吗？'),
  makeWord(2, '你', '你是学生吗？'),
  makeWord(3, '我', '我是学生。'),
  makeWord(4, '是', '我是学生。'),
  makeWord(5, '学生', '我是学生。'),
  makeWord(6, '吗', '你好吗？'),
  makeWord(7, '谢谢', '谢谢你。'),
];
const NOT_IN_DIALOGUE = 'h1-0007';

const dialogue: Dialogue = {
  id: 'h1-d01',
  episode: 1,
  title: 'Gặp nhau',
  characters: ['minh', 'wang'],
  lines: [
    { speaker: 'minh', zh: '你好！', pinyin: 'Nǐ hǎo!', vi: 'Xin chào!' },
    {
      speaker: 'wang',
      zh: '你是学生吗？',
      pinyin: 'Nǐ shì xuésheng ma?',
      vi: 'Bạn là học sinh à?',
    },
    {
      speaker: 'minh',
      zh: '我是学生。',
      pinyin: 'Wǒ shì xuésheng.',
      vi: 'Tôi là học sinh.',
    },
  ],
  properNouns: [],
};

const characters: Character[] = [
  { id: 'minh', hanzi: '阿明', pinyin: 'Ā Míng', nameVi: 'Minh', roleVi: 'x' },
  {
    id: 'wang',
    hanzi: '小王',
    pinyin: 'Xiǎo Wáng',
    nameVi: 'Vương',
    roleVi: 'x',
  },
];

/** Every sentence a question can show, by its Vietnamese text. */
const SENTENCES = new Map<string, string>([
  ...dialogue.lines.map((l) => [l.vi, l.zh] as const),
  ...words.map((w) => [w.example.vi, w.example.zh] as const),
]);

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

function makeContent(withDialogue: boolean): ContentRepository {
  return {
    getLevel: async () => null,
    getLessons: async () => [lesson],
    getLesson: async (id) => (id === lesson.id ? lesson : null),
    getWords: async (ids) =>
      ids.flatMap((id) => words.filter((w) => w.id === id)),
    getDialogue: async () => (withDialogue ? dialogue : null),
    getCharacters: async () => characters,
    getSearchIndex: async () => [],
  };
}

class FakeStore extends MemoryProgressStore {
  puts: LessonProgressInput[] = [];
  reviewedWordIds: string[] = [];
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
    this.reviewedWordIds.push(card.wordId);
    return super.saveReview(card, answer);
  }
}

function makeStore(initial?: LessonProgressRecord): FakeStore {
  return new FakeStore({
    clock: () => new Date('2026-01-01T00:00:00Z'),
    lessonProgress: initial ? [initial] : [],
  });
}

function renderPart(store: FakeStore, withDialogue = true) {
  return render(
    <MemoryRouter initialEntries={['/bai/h1-l01/hoi-thoai']}>
      <ContentProvider repository={makeContent(withDialogue)}>
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={new FakeSpeaker()}>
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

/** Number shown after the "questions left" label. */
function questionsLeft(): number {
  const status = screen.getByRole('status');
  return Number(status.textContent?.split(': ')[1]);
}

/** The sentence a question shows, found by its Vietnamese text. */
function shownSentence(section: HTMLElement): string {
  const text = section.textContent ?? '';
  const viLine = Array.from(SENTENCES.keys()).find((v) => text.includes(v));
  return SENTENCES.get(viLine ?? '') ?? '';
}

/** Answers the fill question on screen correctly. */
function answerFill(section: HTMLElement): void {
  const zh = shownSentence(section);
  const shown =
    section.querySelector('[role="img"]')?.parentElement?.textContent;
  const blankAt = (shown ?? '').indexOf('\u00a0');
  const blankLength = zh.length - ((shown ?? '').length - 1);
  const blank = zh.slice(blankAt, blankAt + blankLength);
  const group = section.querySelector(
    `[aria-label="${fillText.choicesLabel}"]`,
  );
  const choices = Array.from(group?.querySelectorAll('button') ?? []);
  const index = choices.findIndex((b) => b.textContent?.startsWith(blank));
  expect(index).toBeGreaterThanOrEqual(0);
  press(String(index + 1));
}

/** Answers the build question on screen correctly. */
function answerBuild(section: HTMLElement): void {
  let rest = shownSentence(section).replace(/[！？。，]/g, '');
  while (rest.length > 0) {
    const bank = section.querySelector(`[aria-label="${buildText.bankLabel}"]`);
    const pieces = Array.from(bank?.querySelectorAll('button') ?? []);
    // Longest first so 你好 is not taken as 你.
    const piece = pieces
      .sort(
        (a, b) => (b.textContent ?? '').length - (a.textContent ?? '').length,
      )
      .find((b) => rest.startsWith(b.textContent ?? '?'));
    expect(piece).toBeDefined();
    fireEvent.click(piece as HTMLElement);
    rest = rest.slice((piece?.textContent ?? '').length);
  }
  const check = Array.from(section.querySelectorAll('button')).find(
    (b) => b.textContent === buildText.check,
  );
  fireEvent.click(check as HTMLElement);
}

/** Plays the whole stage with correct answers; returns the games seen. */
async function playStage(): Promise<string[]> {
  const seen: string[] = [];
  let left = questionsLeft();
  while (left >= 1) {
    const fill = document.querySelector(
      `section[aria-label="${fillText.title}"]`,
    );
    if (fill instanceof HTMLElement) {
      seen.push('fill');
      answerFill(fill);
    } else {
      const build = document.querySelector(
        `section[aria-label="${buildText.title}"]`,
      );
      seen.push('build');
      answerBuild(build as HTMLElement);
    }
    await screen.findByText(viText.gameCommon.feedback.continue);
    press('Enter');
    if (left > 1) await screen.findByText(`${part.questionsLeft}: ${left - 1}`);
    left--;
  }
  return seen;
}

describe('FR-6: DialoguePart', () => {
  it('FR-6: shows the reader with every line of the episode', async () => {
    renderPart(makeStore());

    const list = await screen.findByRole('list', {
      name: viText.dialogue.linesLabel,
    });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(dialogue.lines.length);
    dialogue.lines.forEach((line, i) => {
      expect(items[i]).toHaveTextContent(line.zh);
      expect(items[i]).toHaveTextContent(line.vi);
    });
    expect(
      screen.getByRole('button', { name: part.practice }),
    ).toBeInTheDocument();
    expect(screen.queryByText(part.allDone)).not.toBeInTheDocument();
  });

  it('FR-6: practice is one stage of at most 10 fill and build questions', async () => {
    renderPart(makeStore());
    fireEvent.click(await screen.findByText(part.practice));

    await screen.findByText(new RegExp(`^${part.questionsLeft}: \\d+$`));
    const total = questionsLeft();
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(10);
    expect(
      screen.queryByRole('region', { name: viText.games.flashcard.title }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: fillText.title }) ??
        screen.queryByRole('region', { name: buildText.title }),
    ).toBeInTheDocument();
  });

  it('FR-6: finishing the stage adds hoi-thoai, keeps the saved data and links to Kiểm tra', async () => {
    const store = makeStore({
      lessonId: 'h1-l01',
      completedParts: ['tu-moi', 'nghe'],
      bestQuizScore: 7,
      completedAt: '2026-01-02T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    });
    renderPart(store);
    fireEvent.click(await screen.findByText(part.practice));
    await screen.findByText(new RegExp(`^${part.questionsLeft}: \\d+$`));

    const seen = await playStage();
    expect(seen.length).toBeLessThanOrEqual(10);
    expect(new Set(seen).size).toBeGreaterThan(0);

    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(summary).toHaveTextContent(part.partDone);
    expect(
      within(summary).getByRole('link', { name: part.nextPart }),
    ).toHaveAttribute('href', '/bai/h1-l01/kiem-tra');
    await waitFor(() => expect(store.puts).toHaveLength(1));
    expect(store.puts[0]).toEqual({
      lessonId: 'h1-l01',
      completedParts: ['tu-moi', 'nghe', 'hoi-thoai'],
      bestQuizScore: 7,
      completedAt: '2026-01-02T00:00:00Z',
    });
    // Words that appear in the dialogue are practised before the others.
    expect(new Set(store.reviewedWordIds).has(NOT_IN_DIALOGUE)).toBe(false);
    expect(new Set(store.reviewedWordIds).size).toBe(5);
  });

  it('FR-6: a later visit shows the all-done note and Luyện tập lại', async () => {
    renderPart(
      makeStore({
        lessonId: 'h1-l01',
        completedParts: ['hoi-thoai'],
        bestQuizScore: null,
        completedAt: null,
        updatedAt: '2026-01-02T00:00:00Z',
      }),
    );

    expect(await screen.findByText(part.allDone)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: part.nextPart })).toHaveAttribute(
      'href',
      '/bai/h1-l01/kiem-tra',
    );
    expect(
      screen.getByRole('list', { name: viText.dialogue.linesLabel }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: part.practiceAgain }));
    await screen.findByText(new RegExp(`^${part.questionsLeft}: \\d+$`));
    expect(questionsLeft()).toBeLessThanOrEqual(10);
  });

  it('FR-6: a lesson whose dialogue is missing shows the load error', async () => {
    renderPart(makeStore(), false);

    expect(await screen.findByRole('alert')).toHaveTextContent(text.loadError);
    expect(
      screen.queryByRole('button', { name: part.practice }),
    ).not.toBeInTheDocument();
  });
});
