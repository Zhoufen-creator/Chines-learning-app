import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { ProgressStore } from '../../data/progress/ProgressStore';
import type { Dialogue, Lesson, Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { BadgeId } from '../../lib/rewards/badges';
import { createRng, type Question } from '../../lib/session';
import { buildQuiz, scoreQuiz, type QuizScore } from '../../lib/session/quiz';
import type { SrsCard } from '../../lib/srs';
import { useHasVoice } from '../../speech/SpeakerContext';
import { Pinyin } from '../Pinyin';
import { useRewardsCheck } from '../rewards/useRewardsCheck';
import StageRunner, { type StageResult } from './StageRunner';

const PART_ID = 'kiem-tra';

/**
 * Saves a finished quiz: keeps the other parts, adds the part only on a pass,
 * keeps the higher score and sets the completion date on a pass (an existing
 * date stays). Returns the best score now saved.
 */
async function saveQuiz(
  progress: ProgressStore,
  lessonId: string,
  score: QuizScore,
): Promise<number> {
  const existing = await progress.getLessonProgress(lessonId);
  const parts = existing?.completedParts ?? [];
  const oldBest = existing?.bestQuizScore ?? null;
  const best =
    oldBest === null ? score.percent : Math.max(oldBest, score.percent);
  const completedParts =
    score.pass && !parts.includes(PART_ID) ? [...parts, PART_ID] : parts;
  const completedAt =
    existing?.completedAt ?? (score.pass ? new Date().toISOString() : null);
  const unchanged =
    existing !== undefined &&
    best === oldBest &&
    completedParts.length === parts.length &&
    completedAt === existing.completedAt;
  if (!unchanged) {
    await progress.putLessonProgress({
      lessonId,
      completedParts: [...completedParts],
      bestQuizScore: best,
      completedAt,
    });
  }
  return best;
}

type QuizState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready';
      words: readonly Word[];
      dialogue: Dialogue | undefined;
      best: number | null;
    };

interface Run {
  /** Changes on every attempt so the stage starts fresh. */
  attempt: number;
  questions: readonly Question[];
  /** Distinct words the questions are about. */
  words: readonly Word[];
  cards: ReadonlyMap<string, SrsCard>;
}

interface Result {
  score: QuizScore;
  xp: number;
  missed: readonly Word[];
  saveFailed: boolean;
  newBadges: readonly BadgeId[];
}

export default function QuizPart({ lesson }: { lesson: Lesson }) {
  const content = useContent();
  const progress = useProgress();
  const checkRewards = useRewardsCheck();
  const hasVoice = useHasVoice();
  const text = vi.pages.lesson;
  const quiz = text.quiz;
  const [state, setState] = useState<QuizState>({ kind: 'loading' });
  const [run, setRun] = useState<Run | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [starting, setStarting] = useState(false);
  /** True when no question could be made from the lesson's words. */
  const [empty, setEmpty] = useState(false);
  const [attempts, setAttempts] = useState(0);
  /** First answer to each question of the running quiz. */
  const answersRef = useRef<{ question: Question; correct: boolean }[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [words, saved, dialogue] = await Promise.all([
          content.getWords(lesson.wordIds),
          progress.getLessonProgress(lesson.id),
          // Without the dialogue the quiz only skips the fill game.
          content.getDialogue(lesson.dialogueId).catch(() => null),
        ]);
        if (cancelled) return;
        setState({
          kind: 'ready',
          words,
          dialogue: dialogue ?? undefined,
          best: saved?.bestQuizScore ?? null,
        });
        setRun(null);
        setResult(null);
      } catch {
        if (!cancelled) setState({ kind: 'error' });
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [content, progress, lesson]);

  if (state.kind === 'loading' || hasVoice === null) {
    return (
      <p role="status" className="mt-4 text-slate-600">
        {text.loading}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p role="alert" className="mt-4 text-slate-600">
        {text.loadError}
      </p>
    );
  }

  const ready = state;
  const voice = hasVoice;

  async function start() {
    if (starting) return;
    setStarting(true);
    try {
      const questions = buildQuiz({
        words: ready.words,
        ...(ready.dialogue ? { dialogue: ready.dialogue } : {}),
        hasVoice: voice,
        rng: createRng(Date.now()),
      });
      if (questions.length === 0) {
        setResult(null);
        setEmpty(true);
        return;
      }
      const ids = new Set(questions.map((q) => q.wordId));
      // Cards are read again so a retake rates the cards the last try saved.
      const cards = await progress
        .getCards(lesson.wordIds)
        .catch((): SrsCard[] => []);
      answersRef.current = [];
      setResult(null);
      setRun({
        attempt: attempts + 1,
        questions,
        words: ready.words.filter((w) => ids.has(w.id)),
        cards: new Map(cards.map((c) => [c.wordId, c])),
      });
      setAttempts(attempts + 1);
    } finally {
      setStarting(false);
    }
  }

  async function handleFinish(stageResult: StageResult) {
    const answers = answersRef.current;
    const score = scoreQuiz(answers.map((a) => a.correct));
    let saveFailed = false;
    let best = ready.best;
    try {
      best = await saveQuiz(progress, lesson.id, score);
    } catch {
      saveFailed = true;
    }
    const newBadges = await checkRewards();
    const missedIds = new Set(
      answers.filter((a) => !a.correct).map((a) => a.question.wordId),
    );
    setState({ ...ready, best });
    setResult({
      score,
      xp: stageResult.xp,
      missed: ready.words.filter((w) => missedIds.has(w.id)),
      saveFailed,
      newBadges,
    });
    setRun(null);
  }

  if (empty) {
    return <p className="mt-4 text-slate-600">{quiz.noQuestions}</p>;
  }

  if (result !== null) {
    return (
      <section
        aria-label={quiz.resultTitle}
        className="mt-4 max-w-3xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      >
        <h2 className="text-xl font-semibold">{quiz.resultTitle}</h2>
        <dl className="mt-4 grid grid-cols-3 gap-3 text-center">
          <div>
            <dt className="text-sm text-slate-500">{quiz.score}</dt>
            <dd className="text-3xl font-semibold">{`${result.score.percent}%`}</dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">{quiz.correctCount}</dt>
            <dd className="text-3xl font-semibold">
              {`${result.score.correct}/${result.score.total}`}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-slate-500">{quiz.xp}</dt>
            <dd className="text-3xl font-semibold">{`+${result.xp}`}</dd>
          </div>
        </dl>
        <p
          role="status"
          className={`mt-4 font-medium ${
            result.score.pass ? 'text-green-700' : 'text-slate-900'
          }`}
        >
          {result.score.pass ? quiz.pass : quiz.fail}
        </p>
        {result.saveFailed ? (
          <p role="alert" className="mt-2 text-red-700">
            {quiz.saveError}
          </p>
        ) : null}
        {result.newBadges.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-sm font-medium text-slate-700">
              {quiz.newBadges}
            </h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {result.newBadges.map((id) => (
                <li
                  key={id}
                  className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-900"
                >
                  {vi.badges[id]}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <h3 className="mt-6 text-sm font-medium text-slate-700">
          {quiz.missedHeading}
        </h3>
        {result.missed.length === 0 ? (
          <p className="mt-2 text-slate-600">{quiz.noMissed}</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-200">
            {result.missed.map((word) => (
              <li
                key={word.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2"
              >
                <span lang="zh-Hans" className="text-2xl font-semibold">
                  {word.hanzi}
                </span>
                <Pinyin text={word.pinyin} />
                <span className="min-w-0 break-words text-slate-700">
                  {word.meaningVi.join('; ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => {
              void start();
            }}
            className={`min-h-11 rounded-lg px-4 py-2 font-medium ${
              result.score.pass
                ? 'border border-slate-300'
                : 'bg-slate-900 text-white'
            }`}
          >
            {quiz.retry}
          </button>
          <Link
            to={`/hanh-trinh/${lesson.level}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-4 py-2"
          >
            {quiz.backToJourney}
          </Link>
        </div>
      </section>
    );
  }

  if (run !== null) {
    return (
      <div className="mt-4">
        <StageRunner
          stageId={`${lesson.id}:${PART_ID}:${run.attempt}`}
          words={run.words}
          cards={run.cards}
          extraWords={ready.words}
          questions={run.questions}
          requeueWrong={false}
          dialogue={ready.dialogue}
          remainingLabel={quiz.questionsLeft}
          onAnswered={(question, correct) => {
            answersRef.current.push({ question, correct });
          }}
          onFinish={(stageResult) => {
            void handleFinish(stageResult);
          }}
        />
      </div>
    );
  }

  if (ready.words.length === 0) {
    return <p className="mt-4 text-slate-600">{text.noWords}</p>;
  }

  return (
    <div className="mt-4 flex max-w-3xl flex-col items-start gap-3">
      <p>{quiz.intro}</p>
      <p className="font-medium">
        {ready.best === null
          ? quiz.noScore
          : `${quiz.bestScore}: ${ready.best}%`}
      </p>
      <button
        type="button"
        onClick={() => {
          void start();
        }}
        className="min-h-11 rounded-lg bg-slate-900 px-4 py-2 font-medium text-white"
      >
        {quiz.start}
      </button>
    </div>
  );
}
