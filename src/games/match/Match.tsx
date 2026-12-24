import { useEffect, useRef, useState } from 'react';
import type { Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import { shuffleStable } from '../../lib/session/makers/match';
import type { MatchQuestion } from '../../lib/session/types';
import type { GameProps } from '../types';

const t = vi.games.match;

/** How long a wrong pair stays visible before the selection clears. */
export const WRONG_PAIR_MS = 700;

export interface MatchProps extends GameProps<MatchQuestion> {
  /** Milliseconds clock for the elapsed time; defaults to `Date.now`. */
  readonly clock?: () => number;
  /** Override how long a wrong pair is shown. */
  readonly wrongMs?: number;
}

interface Wrong {
  readonly left: string;
  readonly right: string;
}

function itemClass(state: 'idle' | 'selected' | 'matched' | 'wrong'): string {
  const base =
    'flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-center';
  switch (state) {
    case 'matched':
      return `${base} border-success-ink bg-success-soft text-success-ink`;
    case 'wrong':
      return `${base} border-danger-ink bg-danger-soft text-danger-ink`;
    case 'selected':
      return `${base} border-accent-ink bg-accent-soft text-accent-ink`;
    default:
      return `${base} border-line-strong bg-surface hover:bg-surface-muted`;
  }
}

function MatchRound({
  question,
  word,
  extraWords = [],
  onAnswer,
  clock = Date.now,
  wrongMs = WRONG_PAIR_MS,
}: MatchProps): React.JSX.Element {
  const byId = new Map<string, Word>(extraWords.map((w) => [w.id, w]));
  byId.set(word.id, word);
  const pairs = question.wordIds
    .map((id) => byId.get(id))
    .filter((w): w is Word => w !== undefined);
  // Cheap and seeded from the question id, so the order is stable per render.
  const pairIds = pairs.map((w) => w.id);
  const leftOrder = shuffleStable(pairIds, `${question.id}:hanzi`);
  const rightOrder = shuffleStable(pairIds, `${question.id}:meaning`);

  const [matched, setMatched] = useState<readonly string[]>([]);
  const [left, setLeft] = useState<string | null>(null);
  const [right, setRight] = useState<string | null>(null);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [done, setDone] = useState(false);
  const [startedAt] = useState(() => clock());
  /** Word ids that took part in at least one wrong attempt. */
  const failed = useRef(new Set<string>());
  const answered = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
  }, [onAnswer]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  function finish(): void {
    if (answered.current) return;
    answered.current = true;
    setDone(true);
    onAnswerRef.current({
      correct: !failed.current.has(word.id),
      durationMs: Math.max(0, clock() - startedAt),
      // One entry per pair word; correct means no wrong attempt touched it.
      items: pairs.map((w) => ({
        wordId: w.id,
        correct: !failed.current.has(w.id),
      })),
    });
  }

  function choose(side: 'left' | 'right', id: string): void {
    if (done || wrong !== null || matched.includes(id)) return;
    const nextLeft = side === 'left' ? (left === id ? null : id) : left;
    const nextRight = side === 'right' ? (right === id ? null : id) : right;
    if (nextLeft === null || nextRight === null) {
      setLeft(nextLeft);
      setRight(nextRight);
      return;
    }
    if (nextLeft === nextRight) {
      const nextMatched = [...matched, nextLeft];
      setMatched(nextMatched);
      setLeft(null);
      setRight(null);
      if (nextMatched.length === pairs.length) finish();
      return;
    }
    failed.current.add(nextLeft);
    failed.current.add(nextRight);
    setLeft(nextLeft);
    setRight(nextRight);
    setWrong({ left: nextLeft, right: nextRight });
    timer.current = setTimeout(() => {
      timer.current = null;
      setWrong(null);
      setLeft(null);
      setRight(null);
    }, wrongMs);
  }

  function stateOf(
    side: 'left' | 'right',
    id: string,
  ): 'idle' | 'selected' | 'matched' | 'wrong' {
    if (matched.includes(id)) return 'matched';
    if (wrong !== null && wrong[side] === id) return 'wrong';
    if ((side === 'left' ? left : right) === id) return 'selected';
    return 'idle';
  }

  function renderItem(side: 'left' | 'right', id: string): React.JSX.Element {
    const w = byId.get(id);
    if (w === undefined) return <></>;
    const state = stateOf(side, id);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={state === 'selected' || state === 'wrong'}
        aria-disabled={state === 'matched' ? true : undefined}
        onClick={() => choose(side, id)}
        className={itemClass(state)}
      >
        {state === 'matched' ? (
          <span aria-hidden="true" className="font-bold">
            ✓
          </span>
        ) : null}
        {state === 'wrong' ? (
          <span aria-hidden="true" className="font-bold">
            ✗
          </span>
        ) : null}
        {side === 'left' ? (
          <span lang="zh-Hans" className="text-3xl font-semibold">
            {w.hanzi}
          </span>
        ) : (
          <span className="text-base">{w.meaningVi[0]}</span>
        )}
        {state === 'matched' ? (
          <span className="sr-only">{t.matchedLabel}</span>
        ) : null}
        {state === 'wrong' ? (
          <span className="sr-only">{t.wrongLabel}</span>
        ) : null}
      </button>
    );
  }

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-3xl flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-sm lg:p-6"
    >
      <p className="text-center text-lg font-medium">{t.prompt}</p>
      <div className="grid grid-cols-2 gap-3 lg:gap-6">
        <div
          role="group"
          aria-label={t.hanziColumn}
          className="flex flex-col gap-2"
        >
          {leftOrder.map((id) => renderItem('left', id))}
        </div>
        <div
          role="group"
          aria-label={t.meaningColumn}
          className="flex flex-col gap-2"
        >
          {rightOrder.map((id) => renderItem('right', id))}
        </div>
      </div>
      {done ? (
        <p role="status" className="text-center font-medium text-success-ink">
          {t.done}
        </p>
      ) : (
        <p className="text-center text-xs text-ink-muted">{t.keyHint}</p>
      )}
    </section>
  );
}

/** Pair five hanzi with their meanings; state resets per question. */
export default function Match(props: MatchProps): React.JSX.Element {
  return <MatchRound key={props.question.id} {...props} />;
}
