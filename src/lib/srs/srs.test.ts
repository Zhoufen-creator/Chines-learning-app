import { describe, expect, it } from 'vitest';
import {
  SRS_RATING,
  SRS_STATE,
  createCard,
  isDue,
  listDue,
  ratingFromAnswer,
  rateCard,
  type SrsCard,
} from './index';

const NOW = new Date('2026-03-01T08:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function dueMs(card: SrsCard): number {
  return new Date(card.due).getTime();
}

/** A card that has graduated to the Review state. */
function reviewCard(wordId = 'w1'): SrsCard {
  let card = createCard(wordId, NOW);
  let t = NOW;
  for (let i = 0; i < 6 && card.state !== SRS_STATE.Review; i++) {
    card = rateCard(card, SRS_RATING.Good, t).card;
    t = new Date(card.due);
  }
  expect(card.state).toBe(SRS_STATE.Review);
  return card;
}

describe('FR-3 srs scheduling', () => {
  it('FR-3 a new card is due at creation time', () => {
    const card = createCard('w1', NOW);
    expect(card.wordId).toBe('w1');
    expect(card.state).toBe(SRS_STATE.New);
    expect(card.due).toBe(NOW.toISOString());
    expect(card.lastReview).toBeNull();
    expect(isDue(card, NOW)).toBe(true);
  });

  it('FR-3 rating Good on a new card moves due later than now', () => {
    const { card, log } = rateCard(createCard('w1', NOW), SRS_RATING.Good, NOW);
    expect(dueMs(card)).toBeGreaterThan(NOW.getTime());
    expect(card.reps).toBe(1);
    expect(card.lastReview).toBe(NOW.toISOString());
    expect(log.rating).toBe(SRS_RATING.Good);
    expect(log.wordId).toBe('w1');
    expect(log.review).toBe(NOW.toISOString());
    expect(log.state).toBe(SRS_STATE.New);
    expect(isDue(card, NOW)).toBe(false);
  });

  it('FR-3 Easy interval is longer than Good, and Good longer than Hard', () => {
    for (const base of [createCard('w1', NOW), reviewCard()]) {
      const at = new Date(Math.max(dueMs(base), NOW.getTime()));
      const gap = (rating: 1 | 2 | 3 | 4): number =>
        dueMs(rateCard(base, rating, at).card) - at.getTime();
      expect(gap(SRS_RATING.Easy)).toBeGreaterThan(gap(SRS_RATING.Good));
      expect(gap(SRS_RATING.Good)).toBeGreaterThan(gap(SRS_RATING.Hard));
    }
  });

  it('FR-3 Again on a card in review state increments lapses', () => {
    const card = reviewCard();
    expect(card.lapses).toBe(0);
    const at = new Date(card.due);
    const { card: next } = rateCard(card, SRS_RATING.Again, at);
    expect(next.lapses).toBe(1);
    expect(next.state).toBe(SRS_STATE.Relearning);
    expect(dueMs(next)).toBeGreaterThan(at.getTime());
  });

  it('FR-3 results are identical for the same input and now', () => {
    const card = reviewCard();
    const at = new Date(new Date(card.due).getTime() + 3 * DAY);
    const a = rateCard(card, SRS_RATING.Good, at);
    const b = rateCard(card, SRS_RATING.Good, at);
    expect(a).toEqual(b);
    expect(JSON.parse(JSON.stringify(a.card))).toEqual(a.card);
  });

  it('FR-3 rateCard does not mutate the input card', () => {
    const card = createCard('w1', NOW);
    const copy = { ...card };
    rateCard(card, SRS_RATING.Good, NOW);
    expect(card).toEqual(copy);
  });

  it('FR-3 a correct answer maps to Good and a wrong answer to Again', () => {
    expect(ratingFromAnswer(true)).toBe(SRS_RATING.Good);
    expect(ratingFromAnswer(false)).toBe(SRS_RATING.Again);
  });

  it('FR-3 due list excludes cards due after now and is sorted by due', () => {
    const make = (wordId: string, offsetMs: number): SrsCard => ({
      ...createCard(wordId, NOW),
      due: new Date(NOW.getTime() + offsetMs).toISOString(),
    });
    const cards = [
      make('late', 2 * DAY),
      make('b', -DAY),
      make('exact', 0),
      make('a', -3 * DAY),
      make('future', 1),
    ];
    const due = listDue(cards, NOW);
    expect(due.map((c) => c.wordId)).toEqual(['a', 'b', 'exact']);
    expect(isDue(cards[4], NOW)).toBe(false);
  });
});
