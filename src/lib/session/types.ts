import type { Dialogue, Word } from '../../data/schema';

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

/** Seeded random source returning a float in [0, 1). */
export type Rng = () => number;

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

/** Hear the word, pick its hanzi among four choices. */
export interface ListenPickQuestion extends QuestionBase {
  readonly game: 'listen-pick';
  /** Four word ids in display order; one of them is `wordId`. */
  readonly choiceIds: readonly string[];
}

/** Hear one syllable of the word and pick its tone. */
export interface ToneQuestion extends QuestionBase {
  readonly game: 'tone';
  /** Index of the asked syllable within the word (0-based). */
  readonly syllableIndex: number;
}

/** Match five hanzi to their Vietnamese meanings. */
export interface MatchQuestion extends QuestionBase {
  readonly game: 'match';
  /** Five word ids; includes `wordId`. */
  readonly wordIds: readonly string[];
}

/** Guess the meaning from the Han-Viet reading, four choices. */
export interface HanvietQuestion extends QuestionBase {
  readonly game: 'hanviet';
  /** Four word ids in display order; one of them is `wordId`. */
  readonly choiceIds: readonly string[];
}

/** A dialogue line as shown by the fill game. */
export interface FillLine {
  readonly zh: string;
  readonly pinyin: string;
  readonly vi: string;
}

/** A dialogue line with one word blanked; pick the missing word. */
export interface FillQuestion extends QuestionBase {
  readonly game: 'fill';
  readonly line: FillLine;
  /** The blanked text (the answer word's hanzi as it appears in `line.zh`). */
  readonly blank: string;
  /** Character offset of `blank` within `line.zh`. */
  readonly blankOffset: number;
  /** Four word ids in display order; one of them is `wordId`. */
  readonly choiceIds: readonly string[];
}

/** A target sentence for the build game. */
export interface BuildSentence {
  readonly zh: string;
  readonly vi: string;
}

/** Arrange pieces into the sentence matching the Vietnamese meaning. */
export interface BuildQuestion extends QuestionBase {
  readonly game: 'build';
  readonly sentence: BuildSentence;
  /** Pieces of `sentence.zh` in correct order; the game shuffles them. */
  readonly pieces: readonly string[];
}

/** 60-second challenge over a pool of words. */
export interface SpeedQuestion extends QuestionBase {
  readonly game: 'speed';
  /** Word ids the challenge draws from; includes `wordId`. */
  readonly poolIds: readonly string[];
}

/** Discriminated union on `game`, one variant per entry of GAME_CODES. */
export type Question =
  | FlashcardQuestion
  | MatchQuestion
  | ListenPickQuestion
  | ToneQuestion
  | HanvietQuestion
  | BuildQuestion
  | FillQuestion
  | SpeedQuestion;

/** Everything a question maker may draw on besides the word id. */
export interface MakerContext {
  /** Words available for the question (answer and distractors), by id. */
  readonly words: ReadonlyMap<string, Word>;
  readonly rng: Rng;
  /** The current lesson's dialogue, when one is loaded. */
  readonly dialogue?: Dialogue;
  /** Hanzi of words the learner knows, used to segment sentences. */
  readonly knownHanzi: readonly string[];
}

/**
 * Creates one question of a given game for a word, or returns null when it
 * cannot (e.g. too few distractors, no dialogue line with the word).
 */
export type QuestionMaker<Q extends QuestionBase> = (
  wordId: string,
  id: string,
  context: MakerContext,
) => Q | null;
