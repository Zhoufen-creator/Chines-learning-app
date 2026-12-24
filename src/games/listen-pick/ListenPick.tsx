import { useCallback, useEffect, useRef, useState } from 'react';
import AnswerFeedback from '../../components/game/AnswerFeedback';
import type { Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import type { ListenPickQuestion } from '../../lib/session/types';
import { useSpeaker } from '../../speech/SpeakerContext';
import type { GameProps } from '../types';

const t = vi.games['listen-pick'];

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

function ListenPickCard({
  question,
  word,
  extraWords = [],
  onAnswer,
}: GameProps<ListenPickQuestion>): React.JSX.Element {
  const speaker = useSpeaker();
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

  useEffect(() => {
    void speaker.speak(word.hanzi);
    return () => speaker.cancel();
  }, [speaker, word.hanzi]);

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

      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => void speaker.speak(word.hanzi)}
          className="min-h-11 rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
        >
          {t.replay}
        </button>
        <button
          type="button"
          onClick={() => void speaker.speak(word.hanzi, 'slow')}
          className="min-h-11 rounded-lg border border-line-strong px-4 py-2 font-medium hover:bg-surface-muted"
        >
          {t.slow}
        </button>
      </div>

      <div
        role="group"
        aria-label={t.choicesLabel}
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {choices.map((choice, index) => (
          <button
            key={choice.id}
            type="button"
            disabled={picked !== null}
            aria-keyshortcuts={String(index + 1)}
            onClick={() => pick(choice.id)}
            className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border-2 px-3 py-3 ${choiceStyle(picked, word.id, choice.id)}`}
          >
            <span lang="zh-Hans" className="text-4xl font-semibold">
              {choice.hanzi}
            </span>
            <span aria-hidden="true" className="text-xs text-ink-muted">
              {index + 1}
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

/** Hear a word, pick its hanzi; state resets whenever the question changes. */
export default function ListenPick(
  props: GameProps<ListenPickQuestion>,
): React.JSX.Element {
  return <ListenPickCard key={props.question.id} {...props} />;
}
