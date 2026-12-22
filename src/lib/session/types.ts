/** The eight mini-game codes (PROJECT_SPEC section 5.3). */
export const GAME_CODES = [
  'flashcard',
  'match',
  'listen-pick',
  'tone',
  'hanviet',
  'build',
  'fill',
  'speed',
] as const;

export type GameCode = (typeof GAME_CODES)[number];

/** Fields every question payload shares. */
export interface QuestionBase {
  /** Unique within one stage; stable when the question is re-queued. */
  readonly id: string;
  readonly game: GameCode;
  /** The word this question is mainly about. */
  readonly wordId: string;
}

export interface FlashcardQuestion extends QuestionBase {
  readonly game: 'flashcard';
}

/** Discriminated union on `game`; later game tasks add their variants here. */
export type Question = FlashcardQuestion;
