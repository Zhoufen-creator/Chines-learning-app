import type { Dialogue, Word } from '../../data/schema';
import { shuffle } from './index';
import { makeBuildQuestion } from './makers/build';
import { fillMaker } from './makers/fill';
import { hanvietMaker } from './makers/hanviet';
import { listenPickMaker } from './makers/listenPick';
import { matchMaker } from './makers/match';
import { makeToneQuestion } from './makers/tone';
import type {
  GameCode,
  MakerContext,
  Question,
  QuestionMaker,
  Rng,
} from './types';

/** Questions in an end-of-lesson quiz (FR-7). */
export const QUIZ_SIZE = 10;
/** Percent of correct answers at which the lesson counts as done. */
export const QUIZ_PASS_PERCENT = 80;

/** Every game except flashcard (self-graded) and speed (a timed challenge). */
const QUIZ_MAKERS: Partial<Record<GameCode, QuestionMaker<Question>>> = {
  match: matchMaker,
  hanviet: hanvietMaker,
  fill: fillMaker,
  build: makeBuildQuestion,
  'listen-pick': listenPickMaker,
  tone: makeToneQuestion,
};

/** Games that need to hear the word; used only when a zh-CN voice exists. */
const VOICE_GAMES: readonly GameCode[] = ['listen-pick', 'tone'];

export interface QuizInput {
  /** Words of the lesson; questions and distractors come from these. */
  words: readonly Word[];
  /** The lesson's dialogue, for fill and build; optional. */
  dialogue?: Dialogue;
  /** True when a zh-CN voice exists, which allows listen-pick and tone. */
  hasVoice: boolean;
  rng: Rng;
  /** Number of questions to aim for (default 10). */
  size?: number;
}

/**
 * Builds the questions of an end-of-lesson quiz: up to `size`, one per word
 * while words last (then a second round), each word's game being the least
 * used one so far so games spread evenly. A maker that cannot make a question
 * for a word is skipped for that word, so the quiz still reaches `size` when
 * the lesson can supply it. Pure: the same input and rng state give the same
 * quiz.
 */
export function buildQuiz(input: QuizInput): Question[] {
  const { words, dialogue, hasVoice, rng } = input;
  const size = Math.max(0, input.size ?? QUIZ_SIZE);
  const context: MakerContext = {
    words: new Map(words.map((w) => [w.id, w])),
    rng,
    knownHanzi: words.map((w) => w.hanzi),
    ...(dialogue ? { dialogue } : {}),
  };
  const games = shuffle(
    (Object.keys(QUIZ_MAKERS) as GameCode[]).filter(
      (game) => hasVoice || !VOICE_GAMES.includes(game),
    ),
    rng,
  );
  if (games.length === 0 || size === 0) return [];

  const gameCount = new Map<GameCode, number>();
  const gamesOfWord = new Map<string, Set<GameCode>>();
  const questions: Question[] = [];

  function askWord(wordId: string): Question | null {
    const used = gamesOfWord.get(wordId) ?? new Set<GameCode>();
    // Fresh game for this word first, then the least used game overall.
    const order = games
      .map((game, index) => ({ game, index }))
      .sort(
        (a, b) =>
          Number(used.has(a.game)) - Number(used.has(b.game)) ||
          (gameCount.get(a.game) ?? 0) - (gameCount.get(b.game) ?? 0) ||
          a.index - b.index,
      );
    for (const { game } of order) {
      const make = QUIZ_MAKERS[game] as QuestionMaker<Question>;
      const made = make(
        wordId,
        `${wordId}:${game}:${questions.length}`,
        context,
      );
      if (made === null) continue;
      used.add(game);
      gamesOfWord.set(wordId, used);
      gameCount.set(game, (gameCount.get(game) ?? 0) + 1);
      return made;
    }
    return null;
  }

  const wordOrder = shuffle(
    words.map((w) => w.id),
    rng,
  );
  let madeInRound = 1;
  while (questions.length < size && madeInRound > 0) {
    madeInRound = 0;
    for (const wordId of wordOrder) {
      if (questions.length >= size) break;
      const made = askWord(wordId);
      if (made === null) continue;
      questions.push(made);
      madeInRound++;
    }
  }
  return shuffle(questions, rng);
}

export interface QuizScore {
  correct: number;
  total: number;
  /** Whole percent of correct answers, 0 to 100. */
  percent: number;
  /** True when at least 80 percent of the answers are correct. */
  pass: boolean;
}

/** Scores a quiz from the first answer to each question (true = correct). */
export function scoreQuiz(answers: readonly boolean[]): QuizScore {
  const total = answers.length;
  const correct = answers.filter(Boolean).length;
  return {
    correct,
    total,
    percent: total === 0 ? 0 : Math.round((correct * 100) / total),
    pass: total > 0 && correct * 100 >= QUIZ_PASS_PERCENT * total,
  };
}
