import { useCallback, useEffect, useRef, useState } from 'react';
import AnswerFeedback from '../../components/game/AnswerFeedback';
import type { Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { HanvietQuestion } from '../../lib/session/types';
import type { GameProps } from '../types';

const t = vi.games.hanviet;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function choiceStyle(
  picked: string | null,
  answerId: string,
  id: string,
): string {
  if (picked === null)
    return 'border-line-strong bg-surface hover:bg-surface-muted';
  if (id === answerId)
    return 'border-success-ink bg-success-soft text-success-ink';
  if (id === picked) return 'border-danger-ink bg-danger-soft text-danger-ink';
  return 'border-line text-ink-muted';
}

/** Per-character Hán Việt readings, e.g. "học sinh" becomes ["học", "sinh"]. */
function readings(hanViet: string): string[] {
  return hanViet.split(/\s+/).filter((part) => part !== '');
}

function HanvietCard({
  question,
  word,
  extraWords = [],
  onAnswer,
}: GameProps<HanvietQuestion>): React.JSX.Element {
  const [picked, setPicked] = useState<string | null>(null);
  // Ref so a fast double input cannot pick or answer twice.
  const pickedRef = useRef<string | null>(null);
  const answered = useRef(false);
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
  }, [onAnswer]);

  const byId = new Map<string, Word>(extraWords.map((w) => [w.id, w]));
  byId.set(word.id, word);
  const choices = question.choiceIds
    .map((id) => byId.get(id))
    .filter((w): w is Word => w !== undefined);

  const pick = useCallback((id: string) => {
    if (pickedRef.current !== null) return;
    pickedRef.current = id;
    setPicked(id);
  }, []);

  const proceed = useCallback(() => {
    if (answered.current || pickedRef.current === null) return;
    answered.current = true;
    onAnswerRef.current({ correct: pickedRef.current === word.id });
  }, [word.id]);

  const choiceIds = choices.map((c) => c.id).join('|');
  useEffect(() => {
    const ids = choiceIds.split('|');
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const index = ['1', '2', '3', '4'].indexOf(event.key);
      const id = index >= 0 ? ids[index] : undefined;
      if (id !== undefined) {
        event.preventDefault();
        pick(id);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [choiceIds, pick]);

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-3xl flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-sm lg:p-6"
    >
      <p className="text-center text-lg font-medium">{t.prompt}</p>

      <div className="flex flex-col items-center gap-1">
        <span lang="zh-Hans" className="text-6xl font-semibold">
          {word.hanzi}
        </span>
        <p className="text-xl text-ink-muted">
          <span className="sr-only">{t.readingLabel}: </span>
          <span>{readings(word.hanViet).join(' · ')}</span>
        </p>
      </div>

      <div
        role="group"
        aria-label={t.choicesLabel}
        className="grid grid-cols-1 gap-3 lg:grid-cols-2"
      >
        {choices.map((choice, index) => (
          <button
            key={choice.id}
            type="button"
            disabled={picked !== null}
            aria-keyshortcuts={String(index + 1)}
            onClick={() => pick(choice.id)}
            className={`flex min-h-11 w-full items-center justify-start gap-3 rounded-xl border-2 px-4 py-3 text-left ${choiceStyle(picked, word.id, choice.id)}`}
          >
            <span aria-hidden="true" className="text-xs text-ink-muted">
              {index + 1}
            </span>
            <span className="text-lg font-medium">
              {choice.meaningVi[0] ?? ''}
            </span>
          </button>
        ))}
      </div>
      {picked === null ? (
        <p className="text-center text-xs text-ink-muted">{t.keyHint}</p>
      ) : null}

      {picked !== null ? (
        <AnswerFeedback
          correct={picked === word.id}
          correctAnswer={`${word.hanzi} · ${word.pinyin} · ${word.meaningVi.join('; ')}`}
          onContinue={proceed}
        />
      ) : null}
    </section>
  );
}

/** Guess a word's meaning from its Hán Việt reading; resets per question. */
export default function Hanviet(
  props: GameProps<HanvietQuestion>,
): React.JSX.Element {
  return <HanvietCard key={props.question.id} {...props} />;
}
