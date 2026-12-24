import { useEffect, useRef } from 'react';
import { useProgress } from '../../data/progress/ProgressContext';
import type { Dialogue, Word } from '../../data/schema';
import GameView from '../../games/GameView';
import type { AnswerResult } from '../../games/types';
import { vi } from '../../i18n/vi';
import { answerXp, matchBonusXp, nextStreak } from '../../lib/rewards/xp';
import {
  buildStage,
  createRng,
  flashcardMaker,
  type MakerContext,
  type Question,
  type QuestionMakers,
} from '../../lib/session';
import {
  SRS_RATING,
  createCard,
  ratingFromAnswer,
  rateCard,
  type SrsCard,
} from '../../lib/srs';
import { useSessionStore } from '../../state/sessionStore';

/** Flashcards only, one per word; a word graded Quên comes back at the end. */
const DEFAULT_MAKERS: QuestionMakers<Question> = { flashcard: flashcardMaker };
const DEFAULT_QUESTIONS_PER_WORD = 1;
const NO_WORDS: readonly Word[] = [];

export interface StageResult {
  /** Distinct words in the stage. */
  studied: number;
  /** Words never graded Quên in this stage. */
  correct: number;
  /** XP earned by the answers saved in this stage. */
  xp: number;
}

/** XP of one answer: combo-aware, plus the match bonus for a fast clean round. */
function xpForAnswer(
  question: Question,
  result: AnswerResult,
  correct: boolean,
  streak: number,
): number {
  const base = answerXp(correct, streak);
  if (question.game !== 'match' || !correct) return base;
  const items = result.items ?? [];
  const mistakes = items.filter((item) => !item.correct).length;
  if (result.durationMs === undefined) return base;
  return base + matchBonusXp(mistakes, result.durationMs);
}

interface StageRunnerProps {
  /** Identifies the stage; change it to start another one. */
  stageId: string;
  /** Words of this stage, in lesson order. */
  words: readonly Word[];
  /** Existing cards by word id; a card here is rated instead of creating a new one. */
  cards: ReadonlyMap<string, SrsCard>;
  /** Extra words games may draw on (distractors, match pairs); default none. */
  extraWords?: readonly Word[];
  /** Question makers of the games to use; default flashcard only. */
  makers?: QuestionMakers<Question>;
  /** Questions per word (default 1). */
  questionsPerWord?: number;
  /** The lesson's dialogue, for games that quote it. */
  dialogue?: Dialogue;
  /** Ready-made questions, asked as given; the makers and per-word count are then not used. */
  questions?: readonly Question[];
  /** Ask a wrong answer again at the end of the stage (default true); a quiz turns it off. */
  requeueWrong?: boolean;
  /** Called with the first-seen result of each saved answer, before the stage finishes. */
  onAnswered?: (question: Question, correct: boolean) => void;
  /** Label before the number of questions left; default "Thẻ còn lại". */
  remainingLabel?: string;
  onFinish: (result: StageResult) => void;
}

/** Runs the questions of one stage and saves every answer before moving on. */
export default function StageRunner({
  stageId,
  words,
  cards,
  extraWords = NO_WORDS,
  makers = DEFAULT_MAKERS,
  questionsPerWord = DEFAULT_QUESTIONS_PER_WORD,
  dialogue,
  questions: fixedQuestions,
  requeueWrong = true,
  onAnswered,
  remainingLabel,
  onFinish,
}: StageRunnerProps) {
  const progress = useProgress();
  const text = vi.pages.lesson;
  const label = remainingLabel ?? text.cardsLeft;
  const stage = useSessionStore();
  const cardsRef = useRef<Map<string, SrsCard>>(new Map(cards));
  /** XP of the saved answers of the running stage. */
  const xpRef = useRef(0);
  const onFinishRef = useRef(onFinish);
  const onAnsweredRef = useRef(onAnswered);
  useEffect(() => {
    onFinishRef.current = onFinish;
    onAnsweredRef.current = onAnswered;
  }, [onFinish, onAnswered]);

  // The stage is built once per stage id and words; the other inputs are read
  // from here so a caller passing fresh objects does not rebuild it.
  const buildRef = useRef({
    extraWords,
    makers,
    questionsPerWord,
    dialogue,
    fixedQuestions,
  });
  useEffect(() => {
    buildRef.current = {
      extraWords,
      makers,
      questionsPerWord,
      dialogue,
      fixedQuestions,
    };
  }, [extraWords, makers, questionsPerWord, dialogue, fixedQuestions]);

  useEffect(() => {
    const build = buildRef.current;
    // Randomness stays inside the stage; the stage's words are fixed by the caller.
    const pool = [...words, ...build.extraWords];
    const context: MakerContext = {
      words: new Map(pool.map((w) => [w.id, w])),
      rng: createRng(Date.now()),
      knownHanzi: pool.map((w) => w.hanzi),
      ...(build.dialogue ? { dialogue: build.dialogue } : {}),
    };
    const questions =
      build.fixedQuestions ??
      buildStage(
        words.map((w) => w.id),
        build.makers,
        context,
        { questionsPerWord: build.questionsPerWord },
      );
    xpRef.current = 0;
    useSessionStore.getState().startStage(stageId, questions, words.length);
    return () => useSessionStore.getState().reset();
  }, [stageId, words]);

  async function handleAnswer(
    question: Question,
    result: AnswerResult,
  ): Promise<void> {
    const store = useSessionStore.getState();
    if (!store.beginSave(stageId)) return;
    const rating = result.rating ?? ratingFromAnswer(result.correct);
    const correct = rating !== SRS_RATING.Again;
    const xp = xpForAnswer(
      question,
      result,
      correct,
      nextStreak(store.combo, correct),
    );
    try {
      const now = new Date();
      const base =
        cardsRef.current.get(question.wordId) ??
        createCard(question.wordId, now);
      const rated = rateCard(base, rating, now).card;
      const saved = await progress.saveReview(rated, {
        game: question.game,
        correct,
        rating,
        xp,
      });
      cardsRef.current.set(question.wordId, saved.card);
    } catch {
      useSessionStore.getState().failSave(stageId);
      return;
    }
    const session = useSessionStore.getState();
    if (session.stageId !== stageId) return;
    xpRef.current += xp;
    onAnsweredRef.current?.(question, correct);
    session.completeAnswer(stageId, correct, requeueWrong);
    const after = useSessionStore.getState();
    if (after.finished) {
      onFinishRef.current({
        studied: after.totalWords,
        correct: after.totalWords - after.missedWordIds.length,
        xp: xpRef.current,
      });
    }
  }

  if (stage.stageId !== stageId) return null;
  const question = stage.queue[0];
  const word =
    question === undefined
      ? undefined
      : (words.find((w) => w.id === question.wordId) ??
        extraWords.find((w) => w.id === question.wordId));
  if (question === undefined || word === undefined) return null;

  return (
    <div>
      <p role="status" className="mb-3 text-sm text-ink-muted">
        {`${label}: ${stage.queue.length}`}
      </p>
      {stage.saveFailed ? (
        <p role="alert" className="mb-3 text-danger-ink">
          {text.saveError}
        </p>
      ) : null}
      <GameView
        key={`${question.id}:${stage.step}`}
        question={question}
        word={word}
        extraWords={extraWords}
        onAnswer={(result) => {
          void handleAnswer(question, result);
        }}
      />
    </div>
  );
}
