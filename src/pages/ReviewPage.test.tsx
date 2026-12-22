import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ContentProvider } from '../data/content/ContentContext';
import type { ContentRepository } from '../data/content/ContentRepository';
import { MemoryProgressStore } from '../data/progress/MemoryProgressStore';
import { ProgressProvider } from '../data/progress/ProgressContext';
import type {
  CardRecord,
  ReviewAnswer,
  ReviewLogRecord,
} from '../data/progress/ProgressStore';
import type { Word } from '../data/schema';
import { vi as viText } from '../i18n/vi';
import { createCard, type SrsCard } from '../lib/srs';
import { FakeSpeaker } from '../speech/FakeSpeaker';
import { SpeakerProvider } from '../speech/SpeakerContext';
import ReviewPage from './ReviewPage';

// A cold first render can take over a second when the suite is busy.
configure({ asyncUtilTimeout: 4000 });

afterEach(cleanup);

const text = viText.pages.review;
const speedText = viText.games.speed;
const NOW = new Date('2026-03-10T12:00:00.000Z');
const PAST = '2026-03-09T00:00:00.000Z';
const FUTURE = '2030-01-01T00:00:00.000Z';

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

const words = [1, 2, 3, 4, 5, 6].map(makeWord);

const content: ContentRepository = {
  getLevel: async () => null,
  getLessons: async () => [],
  getLesson: async () => null,
  getWords: async (ids) =>
    ids.flatMap((id) => words.filter((w) => w.id === id)),
  getDialogue: async () => null,
  getCharacters: async () => [],
  getSearchIndex: async () => [],
};

class FakeStore extends MemoryProgressStore {
  saved: ReviewAnswer[] = [];
  logged: { wordId: string; answer: ReviewAnswer }[] = [];
  override async saveReview(
    card: SrsCard,
    answer: ReviewAnswer,
  ): Promise<{ card: CardRecord; log: ReviewLogRecord }> {
    this.saved.push(answer);
    return super.saveReview(card, answer);
  }
  override async logAnswer(
    wordId: string,
    answer: ReviewAnswer,
  ): Promise<ReviewLogRecord> {
    this.logged.push({ wordId, answer });
    return super.logAnswer(wordId, answer);
  }
}

/** One card per word number in `dues`: due in the past, or in the future. */
function makeStore(dues: readonly ('past' | 'future')[]): FakeStore {
  const cards: CardRecord[] = dues.map((when, i) => ({
    ...createCard(words[i]?.id ?? '', NOW),
    due: when === 'past' ? PAST : FUTURE,
    updatedAt: PAST,
  }));
  return new FakeStore({ clock: () => NOW, cards });
}

function renderPage(store: FakeStore, speedClock?: () => number) {
  return render(
    <MemoryRouter>
      <ContentProvider repository={content}>
        <ProgressProvider store={store}>
          <SpeakerProvider speaker={new FakeSpeaker({ hasVoice: false })}>
            <ReviewPage {...(speedClock ? { speedClock } : {})} />
          </SpeakerProvider>
        </ProgressProvider>
      </ContentProvider>
    </MemoryRouter>,
  );
}

function press(key: string): void {
  fireEvent.keyDown(window, { key });
}

function meaningOf(hanzi: string): string {
  return `nghĩa ${(hanzi.codePointAt(0) ?? 0) - 0x4e00}`;
}

/** Answers the current question of a review session correctly, whichever game it is. */
async function answerCurrent(left: number): Promise<void> {
  await screen.findByText(`${text.due.questionsLeft}: ${left}`);
  const region = screen.queryByLabelText(viText.games.hanviet.title);
  if (region === null) {
    // Flashcard: flip, then grade Nhớ.
    press(' ');
    press('3');
    return;
  }
  const hanzi = region.querySelector('[lang="zh-Hans"]')?.textContent ?? '';
  const choices = Array.from(region.querySelectorAll('button'));
  const right = choices.findIndex(
    (b) => b.lastElementChild?.textContent === meaningOf(hanzi),
  );
  expect(right).toBeGreaterThanOrEqual(0);
  press(String(right + 1));
  await screen.findByText(viText.gameCommon.feedback.continue);
  press('Enter');
}

/** Clicks the right meaning of the shown speed item. */
function answerSpeedItem(): void {
  const group = screen.getByRole('group', { name: speedText.choicesLabel });
  const section = group.parentElement as HTMLElement;
  const hanzi = section.querySelector('[lang="zh-Hans"]')?.textContent ?? '';
  const button = Array.from(group.querySelectorAll('button')).find(
    (b) => b.lastElementChild?.textContent === meaningOf(hanzi),
  );
  expect(button).toBeDefined();
  fireEvent.click(button as HTMLElement);
}

describe('FR-4: ReviewPage', () => {
  it('FR-4: shows the due count and saves one review per answer of a session', async () => {
    // Three words due, one not due: four words with cards, so no match game.
    const store = makeStore(['past', 'past', 'past', 'future']);
    renderPage(store);

    expect(
      screen.getByRole('heading', { level: 1, name: text.title }),
    ).toBeVisible();
    const due = await screen.findByRole('region', { name: text.due.title });
    expect(due).toHaveTextContent(`${text.due.count}: 3`);

    fireEvent.click(within(due).getByRole('button', { name: text.due.start }));
    for (let left = 3; left >= 1; left--) {
      await answerCurrent(left);
    }

    const summary = await screen.findByRole('region', {
      name: text.summary.title,
    });
    expect(store.saved).toHaveLength(3);
    expect(store.saved.every((a) => a.correct && a.xp > 0)).toBe(true);
    const xp = store.saved.reduce((sum, a) => sum + a.xp, 0);
    expect(summary).toHaveTextContent(`+${xp}`);
    expect(summary).toHaveTextContent('3/3');
  });

  it('FR-4: shows the empty state with a link to the journey when nothing is due', async () => {
    renderPage(makeStore(['future', 'future']));
    expect(await screen.findByText(text.due.empty)).toBeVisible();
    expect(
      screen.getByRole('link', { name: text.due.toJourney }),
    ).toHaveAttribute('href', '/hanh-trinh/1');
    expect(
      screen.queryByRole('button', { name: text.due.start }),
    ).not.toBeInTheDocument();
  });

  it('FR-4: shows the empty state when there are no cards at all', async () => {
    renderPage(makeStore([]));
    expect(await screen.findByText(text.due.empty)).toBeVisible();
  });

  it('FR-4: disables the 60-second challenge with fewer than 4 carded words', async () => {
    renderPage(makeStore(['past', 'past', 'past']));
    expect(await screen.findByText(text.speed.needWords)).toBeVisible();
    expect(
      screen.getByRole('button', { name: speedText.start }),
    ).toBeDisabled();
  });

  it('FR-4: enables the 60-second challenge with 4 carded words', async () => {
    renderPage(makeStore(['past', 'future', 'future', 'future']));
    const start = await screen.findByRole('button', { name: speedText.start });
    expect(start).toBeEnabled();
    expect(screen.queryByText(text.speed.needWords)).not.toBeInTheDocument();
  });

  it('FR-4: a finished run saves item logs and the record, and a higher score shows Kỷ lục mới', async () => {
    const store = makeStore(['future', 'future', 'future', 'future', 'future']);
    await store.putRecordIfBetter('speed60', 1);
    let clockMs = 1_000;
    renderPage(store, () => clockMs);

    fireEvent.click(
      await screen.findByRole('button', { name: speedText.start }),
    );
    answerSpeedItem();
    answerSpeedItem();
    // The time runs out; the page's interval notices within a tick.
    clockMs += 61_000;

    const result = await screen.findByRole('region', {
      name: text.speed.resultTitle,
    });
    expect(within(result).getByText(text.speed.newRecord)).toBeVisible();
    expect(store.logged).toHaveLength(2);
    expect(
      store.logged.every(
        ({ answer }) =>
          answer.game === 'speed' && answer.correct && answer.xp === 2,
      ),
    ).toBe(true);
    expect(result).toHaveTextContent('+4');
    expect((await store.getRecord('speed60'))?.value).toBe(2);
    expect(await screen.findByText(`${text.speed.best}: 2`)).toBeVisible();
  });

  it('FR-4: a lower score keeps the record and shows no Kỷ lục mới', async () => {
    const store = makeStore(['future', 'future', 'future', 'future']);
    await store.putRecordIfBetter('speed60', 5);
    let clockMs = 1_000;
    renderPage(store, () => clockMs);

    fireEvent.click(
      await screen.findByRole('button', { name: speedText.start }),
    );
    answerSpeedItem();
    clockMs += 61_000;

    const result = await screen.findByRole('region', {
      name: text.speed.resultTitle,
    });
    expect(
      within(result).queryByText(text.speed.newRecord),
    ).not.toBeInTheDocument();
    expect(store.logged).toHaveLength(1);
    expect((await store.getRecord('speed60'))?.value).toBe(5);
  });

  it('FR-4: a first run with a score above zero counts as a new record', async () => {
    const store = makeStore(['future', 'future', 'future', 'future']);
    let clockMs = 1_000;
    renderPage(store, () => clockMs);
    expect(await screen.findByText(text.speed.noBest)).toBeVisible();

    fireEvent.click(
      await screen.findByRole('button', { name: speedText.start }),
    );
    answerSpeedItem();
    clockMs += 61_000;

    const result = await screen.findByRole('region', {
      name: text.speed.resultTitle,
    });
    expect(within(result).getByText(text.speed.newRecord)).toBeVisible();
    expect((await store.getRecord('speed60'))?.value).toBe(1);
  });
});
