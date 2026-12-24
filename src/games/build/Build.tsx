import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AnswerFeedback from '../../components/game/AnswerFeedback';
import { vi } from '../../i18n/vi';
import { shufflePieces } from '../../lib/session/makers/build';
import type { BuildQuestion } from '../../lib/session/types';
import type { GameProps } from '../types';

const t = vi.games.build;

const PIECE_CLASS =
  'min-h-11 min-w-11 rounded-lg border border-line-strong bg-surface px-3 py-2 text-2xl font-medium hover:bg-surface-muted';

type FocusTarget =
  | { readonly kind: 'bank'; readonly index: number }
  | { readonly kind: 'check' };

function BuildRound({
  question,
  onAnswer,
}: GameProps<BuildQuestion>): React.JSX.Element {
  const { pieces, sentence } = question;
  const bank = useMemo(
    () => shufflePieces(pieces, question.id),
    [pieces, question.id],
  );
  /** Bank indexes in the order the learner placed them. */
  const [placed, setPlaced] = useState<readonly number[]>([]);
  const [checked, setChecked] = useState(false);
  const startedAt = useRef(0);
  const durationMs = useRef(0);
  const onAnswerRef = useRef(onAnswer);
  const bankRefs = useRef(new Map<number, HTMLButtonElement>());
  const checkRef = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
  }, [onAnswer]);

  // Placing or removing a piece unmounts the button that had focus; move
  // focus on so keyboard play can continue.
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    if (target.kind === 'check') checkRef.current?.focus();
    else bankRefs.current.get(target.index)?.focus();
  }, [placed]);

  const place = useCallback(
    (index: number): void => {
      if (checked) return;
      const remaining = bank
        .map((_, i) => i)
        .filter((i) => i !== index && !placed.includes(i));
      const next = remaining.find((i) => i > index) ?? remaining[0];
      pendingFocus.current =
        next === undefined ? { kind: 'check' } : { kind: 'bank', index: next };
      setPlaced([...placed, index]);
    },
    [bank, checked, placed],
  );

  const unplace = useCallback(
    (index: number): void => {
      if (checked) return;
      pendingFocus.current = { kind: 'bank', index };
      setPlaced(placed.filter((i) => i !== index));
    },
    [checked, placed],
  );

  useEffect(() => {
    if (checked) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Backspace' || event.repeat || event.defaultPrevented) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const last = placed[placed.length - 1];
      if (last === undefined) return;
      event.preventDefault();
      pendingFocus.current = { kind: 'bank', index: last };
      setPlaced(placed.slice(0, -1));
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checked, placed]);

  const allPlaced = placed.length === bank.length;
  const answer = placed.map((i) => bank[i]).join('');
  const correct = checked && answer === pieces.join('');

  const check = useCallback((): void => {
    if (checked || !allPlaced) return;
    durationMs.current = Date.now() - startedAt.current;
    setChecked(true);
  }, [checked, allPlaced]);

  const handleContinue = useCallback((): void => {
    onAnswerRef.current({ correct, durationMs: durationMs.current });
  }, [correct]);

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-2xl flex-col gap-4 rounded-2xl border border-line bg-surface p-6 shadow-sm"
    >
      <p className="text-sm text-ink-muted">{t.prompt}</p>
      <p className="text-center text-xl font-semibold">{sentence.vi}</p>

      <div
        role="group"
        aria-label={t.answerLabel}
        lang="zh-Hans"
        className="flex min-h-16 flex-wrap items-center gap-2 rounded-xl border-2 border-dashed border-line-strong p-2"
      >
        {placed.length === 0 ? (
          <span lang="vi" className="text-sm text-ink-muted">
            {t.answerPlaceholder}
          </span>
        ) : (
          placed.map((index, position) => (
            <button
              key={`${index}-${position}`}
              type="button"
              disabled={checked}
              onClick={() => unplace(index)}
              className={`${PIECE_CLASS} disabled:opacity-80`}
            >
              {bank[index]}
            </button>
          ))
        )}
      </div>

      <div
        role="group"
        aria-label={t.bankLabel}
        lang="zh-Hans"
        className="flex min-h-12 flex-wrap items-center gap-2"
      >
        {bank.map((piece, index) =>
          placed.includes(index) ? null : (
            <button
              key={index}
              type="button"
              disabled={checked}
              ref={(node) => {
                if (node) bankRefs.current.set(index, node);
                else bankRefs.current.delete(index);
              }}
              onClick={() => place(index)}
              className={PIECE_CLASS}
            >
              {piece}
            </button>
          ),
        )}
      </div>

      <p className="text-xs text-ink-muted">{t.hint}</p>

      <button
        ref={checkRef}
        type="button"
        disabled={!allPlaced || checked}
        onClick={check}
        className="min-h-11 w-full rounded-lg bg-primary px-4 py-3 font-medium text-on-primary disabled:opacity-50 sm:w-auto sm:self-end"
      >
        {t.check}
      </button>

      {checked ? (
        <AnswerFeedback
          correct={correct}
          correctAnswer={sentence.zh}
          onContinue={handleContinue}
        />
      ) : null}
    </section>
  );
}

/** Sentence-ordering game; state resets whenever the question changes. */
export default function Build(
  props: GameProps<BuildQuestion>,
): React.JSX.Element {
  return <BuildRound key={props.question.id} {...props} />;
}
