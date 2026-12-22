import type { Word } from '../../data/schema';
import type { SrsCard } from '../srs';
import { flashcardMaker, type QuestionMakers } from './index';
import { hanvietMaker } from './makers/hanviet';
import { listenPickMaker } from './makers/listenPick';
import { matchMaker } from './makers/match';
import { makeToneQuestion } from './makers/tone';
import type { Question } from './types';

/** Most words one review session takes. */
export const MAX_REVIEW_WORDS = 20;
/** Fewest words with cards the 60-second challenge needs. */
export const MIN_SPEED_WORDS = 4;

/**
 * Makers of the review games. Fill and build are left out because they need a
 * dialogue; listen-pick and tone need a zh-CN voice.
 */
export function reviewMakers(hasVoice: boolean): QuestionMakers<Question> {
  return {
    flashcard: flashcardMaker,
    hanviet: hanvietMaker,
    match: matchMaker,
    ...(hasVoice
      ? { 'listen-pick': listenPickMaker, tone: makeToneQuestion }
      : {}),
  };
}

/**
 * Words whose card is due at `now` (due time at or before it), earliest due
 * first, in the order of the cards' due times. Cards whose word is not in
 * `words` are skipped. Equal due times keep the order of `cards`.
 */
export function dueWords(
  cards: readonly SrsCard[],
  words: ReadonlyMap<string, Word>,
  now: Date,
): Word[] {
  const nowMs = now.getTime();
  return cards
    .map((card, index) => ({ card, index, dueMs: Date.parse(card.due) }))
    .filter(({ dueMs }) => !Number.isNaN(dueMs) && dueMs <= nowMs)
    .sort((a, b) => a.dueMs - b.dueMs || a.index - b.index)
    .flatMap(({ card }) => {
      const word = words.get(card.wordId);
      return word === undefined ? [] : [word];
    });
}

export interface ReviewPlan {
  /** Every due word, earliest due first. */
  due: readonly Word[];
  /** The words this session asks: the first `MAX_REVIEW_WORDS` of `due`. */
  words: readonly Word[];
  makers: QuestionMakers<Question>;
}

/** Picks the words and games of one review session. Pure: `now` is a parameter. */
export function planReview(input: {
  cards: readonly SrsCard[];
  words: ReadonlyMap<string, Word>;
  now: Date;
  hasVoice: boolean;
}): ReviewPlan {
  const due = dueWords(input.cards, input.words, input.now);
  return {
    due,
    words: due.slice(0, MAX_REVIEW_WORDS),
    makers: reviewMakers(input.hasVoice),
  };
}

/** Words that have a card, in the order of `cards`; skips cards without a word. */
export function cardedWords(
  cards: readonly SrsCard[],
  words: ReadonlyMap<string, Word>,
): Word[] {
  return cards.flatMap((card) => {
    const word = words.get(card.wordId);
    return word === undefined ? [] : [word];
  });
}
