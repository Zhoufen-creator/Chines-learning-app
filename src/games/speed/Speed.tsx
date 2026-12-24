import { useEffect, useRef, useState } from 'react';
import type { Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import { nextSpeedItem, type SpeedItem } from '../../lib/session/makers/speed';
import type { Rng, SpeedQuestion } from '../../lib/session/types';
import type { AnswerItem, GameProps } from '../types';

const t = vi.games.speed;

/** Length of one challenge. */
export const SPEED_DURATION_MS = 60_000;
/** How long the right/wrong flash stays on screen. */
export const FLASH_MS = 350;
const TICK_MS = 100;

export interface SpeedProps extends GameProps<SpeedQuestion> {
  /** Milliseconds clock; defaults to `Date.now`. */
  readonly clock?: () => number;
  /** Random source for picking items; defaults to `Math.random`. */
  readonly rng?: Rng;
  /** Override the challenge length. */
  readonly durationMs?: number;
  /** Override how long the flash is shown. */
  readonly flashMs?: number;
}

type Phase = 'start' | 'running' | 'done';

const CHOICE_CLASS =
  'flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-line-strong bg-surface px-3 py-2 text-center text-base hover:bg-surface-muted';

function SpeedRound({
  question,
  word,
  extraWords = [],
  onAnswer,
  clock = Date.now,
  rng = Math.random,
  durationMs = SPEED_DURATION_MS,
  flashMs = FLASH_MS,
}: SpeedProps): React.JSX.Element {
  const byId = new Map<string, Word>(extraWords.map((w) => [w.id, w]));
  byId.set(word.id, word);
  const pool = question.poolIds
    .map((id) => byId.get(id))
    .filter((w): w is Word => w !== undefined);

  const [phase, setPhase] = useState<Phase>('start');
  const [item, setItem] = useState<SpeedItem | null>(null);
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const [flash, setFlash] = useState<boolean | null>(null);
  const [score, setScore] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);

  const startedAt = useRef(0);
  const finished = useRef(false);
  const items = useRef<AnswerItem[]>([]);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAnswerRef = useRef(onAnswer);
  const clockRef = useRef(clock);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
    clockRef.current = clock;
  }, [onAnswer, clock]);

  // Checked once with a fixed rng so the real rng is not consumed by renders.
  const [canPlay] = useState(
    () => nextSpeedItem(pool, null, () => 0.5) !== null,
  );

  function finish(): void {
    if (finished.current) return;
    finished.current = true;
    if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    flashTimer.current = null;
    const correctCount = items.current.filter((i) => i.correct).length;
    setFlash(null);
    setItem(null);
    setRemainingMs(0);
    setScore(correctCount);
    setAnsweredCount(items.current.length);
    setPhase('done');
    onAnswerRef.current({
      correct: correctCount > 0,
      score: correctCount,
      items: items.current.map((i) => ({ ...i })),
      durationMs: Math.min(
        durationMs,
        Math.max(0, clockRef.current() - startedAt.current),
      ),
    });
  }

  function start(): void {
    startedAt.current = clock();
    finished.current = false;
    items.current = [];
    const first = nextSpeedItem(pool, null, rng);
    if (first === null) return;
    setItem(first);
    setRemainingMs(durationMs);
    setPhase('running');
  }

  function choose(index: number): void {
    if (finished.current || item === null) return;
    if (clock() - startedAt.current >= durationMs) {
      finish();
      return;
    }
    const picked = item.choices[index];
    if (picked === undefined) return;
    const correct = picked.id === item.word.id;
    items.current.push({ wordId: item.word.id, correct });
    setScore(items.current.filter((i) => i.correct).length);
    setAnsweredCount(items.current.length);
    setFlash(correct);
    if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => {
      flashTimer.current = null;
      setFlash(null);
    }, flashMs);
    const next = nextSpeedItem(pool, item.word.id, rng);
    if (next === null) {
      finish();
      return;
    }
    setItem(next);
  }

  // Countdown: driven by the clock, polled with a short interval.
  const finishRef = useRef(finish);
  const chooseRef = useRef(choose);
  useEffect(() => {
    finishRef.current = finish;
    chooseRef.current = choose;
  });
  useEffect(() => {
    if (phase !== 'running') return undefined;
    const id = setInterval(() => {
      const left = durationMs - (clockRef.current() - startedAt.current);
      if (left <= 0) {
        clearInterval(id);
        finishRef.current();
        return;
      }
      setRemainingMs(left);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [phase, durationMs]);

  // Keys 1-4 pick a choice.
  useEffect(() => {
    if (phase !== 'running') return undefined;
    function onKey(event: KeyboardEvent): void {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key < '1' || event.key > '4' || event.key.length !== 1) return;
      event.preventDefault();
      chooseRef.current(Number(event.key) - 1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase]);

  useEffect(
    () => () => {
      if (flashTimer.current !== null) clearTimeout(flashTimer.current);
    },
    [],
  );

  const seconds = Math.ceil(remainingMs / 1000);
  const timer = (
    <div className="flex items-center justify-between gap-3">
      <p
        role="timer"
        aria-label={t.timerLabel}
        className="text-2xl font-bold tabular-nums"
      >
        {seconds} {t.secondsUnit}
      </p>
      <p className="text-lg font-medium">
        {t.scoreLabel}: <span className="font-bold tabular-nums">{score}</span>
      </p>
    </div>
  );

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-3xl flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-sm lg:p-6"
    >
      {phase === 'start' ? (
        <div className="flex flex-col items-center gap-4 py-6 text-center">
          <h2 className="text-xl font-bold">{t.title}</h2>
          {canPlay ? (
            <>
              <p>{t.intro}</p>
              <button
                type="button"
                onClick={start}
                className="min-h-11 rounded-xl bg-primary px-6 py-2 font-medium text-on-primary hover:opacity-90"
              >
                {t.start}
              </button>
            </>
          ) : (
            <p>{t.noPool}</p>
          )}
        </div>
      ) : null}
      {phase === 'running' && item !== null ? (
        <>
          {timer}
          <div
            aria-hidden="true"
            className="h-2 overflow-hidden rounded-full bg-line-strong"
          >
            <div
              className="h-full bg-primary"
              style={{ width: `${(remainingMs / durationMs) * 100}%` }}
            />
          </div>
          <p className="text-center text-sm text-ink-muted">{t.prompt}</p>
          <p
            lang="zh-Hans"
            className="py-2 text-center text-7xl font-semibold lg:text-8xl"
          >
            {item.word.hanzi}
          </p>
          <div
            role="group"
            aria-label={t.choicesLabel}
            className="grid grid-cols-2 gap-3 lg:gap-4"
          >
            {item.choices.map((choice, index) => (
              <button
                key={`${item.word.id}:${choice.id}`}
                type="button"
                onClick={() => choose(index)}
                className={CHOICE_CLASS}
              >
                <span aria-hidden="true" className="text-sm text-ink-muted">
                  {index + 1}
                </span>
                <span>{choice.meaningVi[0]}</span>
              </button>
            ))}
          </div>
          <p
            role="status"
            aria-live="polite"
            className={`min-h-6 text-center font-medium ${
              flash === null
                ? 'text-transparent'
                : flash
                  ? 'text-success-ink'
                  : 'text-danger-ink'
            }`}
          >
            {flash === null ? '' : flash ? `✓ ${t.right}` : `✗ ${t.wrong}`}
          </p>
          <p className="text-center text-xs text-ink-muted">{t.keyHint}</p>
        </>
      ) : null}
      {phase === 'done' ? (
        <div
          role="status"
          className="flex flex-col items-center gap-2 py-6 text-center"
        >
          <h2 className="text-xl font-bold">{t.timeUp}</h2>
          <p className="text-lg">
            {t.scoreLabel}:{' '}
            <span className="font-bold tabular-nums">{score}</span>
          </p>
          <p className="text-sm text-ink-muted">
            {t.correctLabel}: {score} · {t.answeredLabel}: {answeredCount}
          </p>
        </div>
      ) : null}
    </section>
  );
}

/** 60-second speed challenge; state resets per question. */
export default function Speed(props: SpeedProps): React.JSX.Element {
  return <SpeedRound key={props.question.id} {...props} />;
}
