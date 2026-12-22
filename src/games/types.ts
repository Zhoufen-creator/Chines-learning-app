import type { Word } from '../data/schema';
import type { Question } from '../lib/session/types';
import type { SrsRating } from '../lib/srs';

/** What a game reports after one question. */
export interface AnswerResult {
  readonly correct: boolean;
  /** Set by self-graded games (flashcard); other games leave it out. */
  readonly rating?: SrsRating;
}

/**
 * Props shared by every mini-game. Generic over the question variant so each
 * game narrows `question` to its own type.
 */
export interface GameProps<Q extends Question = Question> {
  readonly question: Q;
  /** The word the question is mainly about (`question.wordId`). */
  readonly word: Word;
  /** Other words the game needs (distractors, pairs); empty when unused. */
  readonly extraWords?: readonly Word[];
  /** Called once per question when the learner has answered. */
  readonly onAnswer: (result: AnswerResult) => void;
}
