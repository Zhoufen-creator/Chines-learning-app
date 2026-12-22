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
import type { Word } from '../../data/schema';
import { vi as viText } from '../../i18n/vi';
import type { SrsCard } from '../../lib/srs';
import StageRunner from './StageRunner';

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
    expect(onFinish).toHaveBeenCalledWith({ studied: 2, correct: 2 });
    expect(store.saved).toHaveLength(2);
    expect(store.saved.every((a) => a.game === 'flashcard' && a.xp === 0)).toBe(
      true,
    );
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
