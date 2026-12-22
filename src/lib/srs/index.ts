import { createEmptyCard, fsrs, State, type Card, type Grade } from 'ts-fsrs';

/** FSRS rating, numerically equal to the ts-fsrs grade (1 Again .. 4 Easy). */
export type SrsRating = 1 | 2 | 3 | 4;

/** UI labels: Quên / Khó / Nhớ / Dễ. */
export const SRS_RATING = {
  Again: 1,
  Hard: 2,
  Good: 3,
  Easy: 4,
} as const satisfies Record<string, SrsRating>;

/** FSRS card state, numerically equal to ts-fsrs State (0 New, 1 Learning, 2 Review, 3 Relearning). */
export type SrsState = 0 | 1 | 2 | 3;

export const SRS_STATE = {
  New: 0,
  Learning: 1,
  Review: 2,
  Relearning: 3,
} as const satisfies Record<string, SrsState>;

/** Serializable card (plain JSON, dates as ISO strings), keyed by `wordId`. */
export interface SrsCard {
  wordId: string;
  due: string;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  reps: number;
  lapses: number;
  state: SrsState;
  lastReview: string | null;
}

/** One review entry produced by `rateCard`; `state`, `due`, ... describe the card before the review. */
export interface SrsReviewLog {
  wordId: string;
  rating: SrsRating;
  state: SrsState;
  due: string;
  stability: number;
  difficulty: number;
  scheduledDays: number;
  learningSteps: number;
  review: string;
}

// Fuzz is off so the same card, rating and now always give the same result.
const scheduler = fsrs({ enable_fuzz: false });

function toIso(date: Date): string {
  return date.toISOString();
}

function toFsrsCard(card: SrsCard): Card {
  return {
    due: new Date(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduledDays,
    learning_steps: card.learningSteps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as State,
    last_review:
      card.lastReview === null ? undefined : new Date(card.lastReview),
  };
}

function fromFsrsCard(wordId: string, card: Card): SrsCard {
  return {
    wordId,
    due: toIso(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as SrsState,
    lastReview: card.last_review ? toIso(card.last_review) : null,
  };
}

/** Creates a new card that is due at `now`. */
export function createCard(wordId: string, now: Date): SrsCard {
  return fromFsrsCard(wordId, createEmptyCard(now));
}

/** Applies a rating at `now`; returns the updated card and a log entry. Does not mutate `card`. */
export function rateCard(
  card: SrsCard,
  rating: SrsRating,
  now: Date,
): { card: SrsCard; log: SrsReviewLog } {
  const result = scheduler.next(toFsrsCard(card), now, rating as Grade);
  return {
    card: fromFsrsCard(card.wordId, result.card),
    log: {
      wordId: card.wordId,
      rating,
      state: card.state,
      due: card.due,
      stability: card.stability,
      difficulty: card.difficulty,
      scheduledDays: card.scheduledDays,
      learningSteps: card.learningSteps,
      review: toIso(now),
    },
  };
}

/** Maps a game answer to a rating: correct gives Good, wrong gives Again. */
export function ratingFromAnswer(correct: boolean): SrsRating {
  return correct ? SRS_RATING.Good : SRS_RATING.Again;
}

/** True when the card is due at `now` (due time is not after now). */
export function isDue(card: SrsCard, now: Date): boolean {
  return new Date(card.due).getTime() <= now.getTime();
}

/** Cards due at `now`, earliest due first (ties keep input order via wordId). */
export function listDue(cards: readonly SrsCard[], now: Date): SrsCard[] {
  return cards
    .filter((card) => isDue(card, now))
    .sort((a, b) => {
      const diff = new Date(a.due).getTime() - new Date(b.due).getTime();
      if (diff !== 0) return diff;
      return a.wordId < b.wordId ? -1 : a.wordId > b.wordId ? 1 : 0;
    });
}
