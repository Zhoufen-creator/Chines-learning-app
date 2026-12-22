import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryProgressStore } from '../../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../../data/progress/ProgressContext';
import type {
  CardRecord,
  ReviewAnswer,
  ReviewLogRecord,
} from '../../data/progress/ProgressStore';
import { MemoryRouter } from 'react-router';
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import { hanvietMaker } from '../../lib/session/makers/hanviet';
import { matchMaker } from '../../lib/session/makers/match';
import type { BadgeId } from '../../lib/rewards/badges';
import type { SrsCard } from '../../lib/srs';
import StageRunner from './StageRunner';
import StageSummary from './StageSummary';

afterEach(cleanup);

const t = viText.games.flashcard;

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

class CountingStore extends MemoryProgressStore {
  saved: ReviewAnswer[] = [];
  override async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    this.saved.push(answer);
    return super.saveReview(card, answer);
  }
}

describe('StageRunner', () => {
  it('renders flashcards through GameView and saves one review per answer', async () => {
    const words = [makeWord(1), makeWord(2)];
    const store = new CountingStore();
    const onFinish = vi.fn();
    render(
      <ProgressProvider store={store}>
        <StageRunner
          stageId="s1"
          words={words}
          cards={new Map()}
          onFinish={onFinish}
        />
      </ProgressProvider>,
    );

    expect(
      await screen.findByRole('region', { name: t.title }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${viText.pages.lesson.cardsLeft}: 2`),
    ).toBeInTheDocument();

    for (let answered = 1; answered <= 2; answered++) {
      // Direct clicks keep this test fast under a loaded suite.
      fireEvent.click(screen.getByRole('button', { name: t.flip }));
      fireEvent.click(screen.getByRole('button', { name: t.grades.good }));
      await waitFor(() => expect(store.saved).toHaveLength(answered));
    }

    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish).toHaveBeenCalledWith({ studied: 2, correct: 2, xp: 20 });
    expect(store.saved).toHaveLength(2);
    expect(store.saved.every((a) => a.game === 'flashcard')).toBe(true);
  });

  it('FR-9: a correct answer saves xp 10 and the third in a row saves 15', async () => {
    const store = new CountingStore();
    const onFinish = vi.fn();
    render(
      <ProgressProvider store={store}>
        <StageRunner
          stageId="s1"
          words={[makeWord(1), makeWord(2), makeWord(3), makeWord(4)]}
          cards={new Map()}
          onFinish={onFinish}
        />
      </ProgressProvider>,
    );
    await screen.findByRole('region', { name: t.title });
    for (let answered = 1; answered <= 4; answered++) {
      fireEvent.click(screen.getByRole('button', { name: t.flip }));
      fireEvent.click(screen.getByRole('button', { name: t.grades.easy }));
      await waitFor(() => expect(store.saved).toHaveLength(answered));
    }
    expect(store.saved.map((a) => a.xp)).toEqual([10, 10, 15, 15]);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish).toHaveBeenCalledWith({ studied: 4, correct: 4, xp: 50 });
  });

  it('a flashcard graded Quên saves xp 0 and resets the combo', async () => {
    const store = new CountingStore();
    render(
      <ProgressProvider store={store}>
        <StageRunner
          stageId="s1"
          words={[makeWord(1), makeWord(2), makeWord(3)]}
          cards={new Map()}
          onFinish={vi.fn()}
        />
      </ProgressProvider>,
    );
    await screen.findByRole('region', { name: t.title });
    const grades = [
      t.grades.good,
      t.grades.good,
      t.grades.again,
      t.grades.good,
    ];
    for (const [index, grade] of grades.entries()) {
      fireEvent.click(screen.getByRole('button', { name: t.flip }));
      fireEvent.click(screen.getByRole('button', { name: grade }));
      await waitFor(() => expect(store.saved).toHaveLength(index + 1));
    }
    expect(store.saved.map((a) => a.xp)).toEqual([10, 10, 0, 10]);
  });

  it('renders hanviet questions through GameView', async () => {
    const words = [makeWord(1), makeWord(2), makeWord(3), makeWord(4)];
    render(
      <ProgressProvider store={new CountingStore()}>
        <StageRunner
          stageId="s1"
          words={[words[0] as Word]}
          cards={new Map()}
          extraWords={words}
          makers={{ hanviet: hanvietMaker }}
          onFinish={vi.fn()}
        />
      </ProgressProvider>,
    );
    expect(
      await screen.findByRole('region', { name: viText.games.hanviet.title }),
    ).toBeInTheDocument();
  });

  it('renders match questions and adds the match bonus to a fast clean round', async () => {
    const words = [1, 2, 3, 4, 5].map(makeWord);
    const store = new CountingStore();
    render(
      <ProgressProvider store={store}>
        <StageRunner
          stageId="s1"
          words={[words[0] as Word]}
          cards={new Map()}
          extraWords={words}
          makers={{ match: matchMaker }}
          onFinish={vi.fn()}
        />
      </ProgressProvider>,
    );
    await screen.findByRole('region', { name: viText.games.match.title });
    for (const word of words) {
      fireEvent.click(screen.getByRole('button', { name: word.hanzi }));
      fireEvent.click(
        screen.getByRole('button', { name: word.meaningVi[0] as string }),
      );
    }
    await waitFor(() => expect(store.saved).toHaveLength(1));
    expect(store.saved[0]).toMatchObject({
      game: 'match',
      correct: true,
      xp: 15,
    });
  });

  it('uses a custom remaining label', async () => {
    render(
      <ProgressProvider store={new CountingStore()}>
        <StageRunner
          stageId="s1"
          words={[makeWord(1)]}
          cards={new Map()}
          remainingLabel="Câu còn lại"
          onFinish={vi.fn()}
        />
      </ProgressProvider>,
    );
    expect(await screen.findByText('Câu còn lại: 1')).toBeInTheDocument();
  });
});

describe('StageSummary rewards', () => {
  function renderSummary(xp: number, newBadges: readonly BadgeId[]) {
    render(
      <MemoryRouter>
        <StageSummary
          studied={6}
          correct={5}
          xp={xp}
          newBadges={newBadges}
          onNextStage={null}
          nextPartHref="/next"
          completeFailed={false}
        />
      </MemoryRouter>,
    );
  }

  it('shows the stage XP', () => {
    renderSummary(95, []);
    const region = screen.getByRole('region', {
      name: viText.pages.lesson.summary.title,
    });
    expect(region).toHaveTextContent(viText.pages.lesson.summary.xp);
    expect(region).toHaveTextContent('+95');
    expect(
      screen.queryByText(viText.pages.lesson.summary.newBadges),
    ).not.toBeInTheDocument();
  });

  it('lists new badges by their Vietnamese names', () => {
    renderSummary(10, ['first-lesson', 'words-100']);
    expect(
      screen.getByText(viText.pages.lesson.summary.newBadges),
    ).toBeInTheDocument();
    expect(screen.getByText(viText.badges['first-lesson'])).toBeInTheDocument();
    expect(screen.getByText(viText.badges['words-100'])).toBeInTheDocument();
  });
});
