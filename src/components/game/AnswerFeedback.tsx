import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { vi } from '../../i18n/vi';
import { playFeedbackSound } from './sfx';

const t = vi.gameCommon.feedback;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

interface AnswerFeedbackProps {
  correct: boolean;
  /** The right answer as text, shown whether or not the learner got it. */
  correctAnswer: string;
  onContinue: () => void;
}

/**
 * Feedback shown after an answer in every game except the flashcard. On a
 * phone it sits above the bottom navigation; on a wide screen it sits in the
 * flow, inside the game card.
 */
export default function AnswerFeedback({
  correct,
  correctAnswer,
  onContinue,
}: AnswerFeedbackProps) {
  const [reduced] = useState(prefersReducedMotion);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const onContinueRef = useRef(onContinue);
  const continued = useRef(false);

  useEffect(() => {
    onContinueRef.current = onContinue;
  }, [onContinue]);

  useEffect(() => {
    buttonRef.current?.focus();
    playFeedbackSound(correct);
  }, [correct]);

  const proceed = useCallback((): void => {
    if (continued.current) return;
    continued.current = true;
    onContinueRef.current();
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Enter' || event.repeat || event.defaultPrevented) {
        return;
      }
      // Another focused link or button keeps its own Enter, e.g. a navigation link (NFR-3).
      const { target } = event;
      if (
        target instanceof HTMLElement &&
        target !== buttonRef.current &&
        target.closest('a[href], button, [role="button"], [role="link"]') !==
          null
      ) {
        return;
      }
      // Stops the focused button from also firing a click for this key press.
      event.preventDefault();
      proceed();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proceed]);

  const tone = correct
    ? 'border-success-ink/40 bg-success-soft text-success-ink'
    : 'border-danger-ink/40 bg-danger-soft text-danger-ink';

  return (
    <motion.div
      data-motion={reduced ? 'off' : 'on'}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.18 }}
      className={`fixed inset-x-0 bottom-(--nav-h) z-20 flex flex-col gap-3 border-t-2 p-4 lg:static lg:mt-4 lg:rounded-xl lg:border-2 ${tone}`}
    >
      <div role="status" aria-live="polite" className="flex flex-col gap-1">
        <p className="text-lg font-bold">{correct ? t.correct : t.incorrect}</p>
        <p>
          <span className="text-sm">{`${t.correctAnswerLabel}: `}</span>
          <span className="font-semibold">{correctAnswer}</span>
        </p>
      </div>
      <button
        ref={buttonRef}
        type="button"
        onClick={proceed}
        className="w-full rounded-lg bg-primary px-4 py-3 font-medium text-on-primary lg:w-auto lg:self-end"
      >
        {t.continue}
      </button>
    </motion.div>
  );
}
