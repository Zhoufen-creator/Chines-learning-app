import { useEffect, useRef } from 'react';
import { useProgress } from '../../data/progress/ProgressContext';
import type { Word } from '../../data/schema';
import Flashcard from '../../games/flashcard/Flashcard';
import type { AnswerResult } from '../../games/types';
import { vi } from '../../i18n/vi';
import {
  buildStage,
  createRng,
  flashcardMaker,
  type FlashcardQuestion,
  type MakerContext,
} from '../../lib/session';
import {
  SRS_RATING,
  createCard,
  ratingFromAnswer,
  rateCard,
  type SrsCard,
} from '../../lib/srs';
import { useSessionStore } from '../../state/sessionStore';

/** One flashcard per word; a word graded Quên comes back at the end. */
const QUESTIONS_PER_WORD = 1;

export interface StageResult {
  /** Distinct words in the stage. */
  studied: number;
  /** Words never graded Quên in this stage. */
  correct: number;
}

interface StageRunnerProps {
  /** Identifies the stage; change it to start another one. */
  stageId: string;
  /** Words of this stage, in lesson order. */
  words: readonly Word[];
  /** Existing cards by word id; a card here is rated instead of creating a new one. */
  cards: ReadonlyMap<string, SrsCard>;
  onFinish: (result: StageResult) => void;
}

/** Runs the flashcards of one stage and saves every answer before moving on. */
export default function StageRunner({
  stageId,
  words,
  cards,
  onFinish,
}: StageRunnerProps) {
  const progress = useProgress();
  const text = vi.pages.lesson;
  const stage = useSessionStore();
  const cardsRef = useRef<Map<string, SrsCard>>(new Map(cards));
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    // Randomness stays inside the stage; the stage's words are fixed by the caller.
    const context: MakerContext = {
      words: new Map(words.map((w) => [w.id, w])),
      rng: createRng(Date.now()),
      knownHanzi: words.map((w) => w.hanzi),
    };
    const questions = buildStage(
      words.map((w) => w.id),
      { flashcard: flashcardMaker },
      context,
      { questionsPerWord: QUESTIONS_PER_WORD },
    );
    useSessionStore.getState().startStage(stageId, questions, words.length);
    return () => useSessionStore.getState().reset();
  }, [stageId, words]);

  async function handleAnswer(
    question: FlashcardQuestion,
    result: AnswerResult,
  ): Promise<void> {
    const store = useSessionStore.getState();
    if (!store.beginSave(stageId)) return;
    const rating = result.rating ?? ratingFromAnswer(result.correct);
    const correct = rating !== SRS_RATING.Again;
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
        xp: 0,
      });
      cardsRef.current.set(question.wordId, saved.card);
    } catch {
      useSessionStore.getState().failSave(stageId);
      return;
    }
    const session = useSessionStore.getState();
    if (session.stageId !== stageId) return;
    session.completeAnswer(stageId, correct);
    const after = useSessionStore.getState();
    if (after.finished) {
      onFinishRef.current({
        studied: after.totalWords,
        correct: after.totalWords - after.missedWordIds.length,
      });
    }
  }

  if (stage.stageId !== stageId) return null;
  const question = stage.queue[0];
  const word =
    question === undefined
      ? undefined
      : words.find((w) => w.id === question.wordId);
  if (question === undefined || word === undefined) return null;

  return (
    <div>
      <p role="status" className="mb-3 text-sm text-slate-600">
        {`${text.cardsLeft}: ${stage.queue.length}`}
      </p>
      {stage.saveFailed ? (
        <p role="alert" className="mb-3 text-red-700">
          {text.saveError}
        </p>
      ) : null}
      <Flashcard
        key={`${question.id}:${stage.step}`}
        question={question}
        word={word}
        onAnswer={(result) => {
          void handleAnswer(question, result);
        }}
      />
    </div>
  );
}
