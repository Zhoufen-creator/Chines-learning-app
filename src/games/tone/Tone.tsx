import { useCallback, useEffect, useRef, useState } from 'react';
import AnswerFeedback from '../../components/game/AnswerFeedback';
import { Pinyin } from '../../components/Pinyin';
import { vi } from '../../i18n/vi';
import type { Tone as ToneValue } from '../../lib/pinyin';
import { syllableCharIndexes } from '../../lib/session/makers/tone';
import type { ToneQuestion } from '../../lib/session/types';
import { useSpeaker } from '../../speech/SpeakerContext';
import type { GameProps } from '../types';

const t = vi.games.tone;

interface ToneChoice {
  readonly key: string;
  readonly tone: ToneValue;
  readonly label: string;
}

const CHOICES: readonly ToneChoice[] = [
  { key: '1', tone: 1, label: t.choices[1] },
  { key: '2', tone: 2, label: t.choices[2] },
  { key: '3', tone: 3, label: t.choices[3] },
  { key: '4', tone: 4, label: t.choices[4] },
  { key: '5', tone: 0, label: t.choices[0] },
];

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

function ToneRound({
  question,
  word,
  onAnswer,
}: GameProps<ToneQuestion>): React.JSX.Element {
  const speaker = useSpeaker();
  const [chosen, setChosen] = useState<ToneValue | null>(null);
  const answered = useRef(false);
  const startedAt = useRef(0);
  const durationMs = useRef(0);
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
  }, [onAnswer]);

  const expected = word.tones[question.syllableIndex] as ToneValue | undefined;
  const askedChar =
    syllableCharIndexes(word.hanzi, word.pinyin)[question.syllableIndex] ??
    null;
  const chars = Array.from(word.hanzi);

  useEffect(() => {
    startedAt.current = Date.now();
    void speaker.speak(word.hanzi);
    return () => speaker.cancel();
  }, [speaker, word.hanzi]);

  const choose = useCallback((tone: ToneValue): void => {
    if (answered.current) return;
    answered.current = true;
    durationMs.current = Date.now() - startedAt.current;
    setChosen(tone);
  }, []);

  useEffect(() => {
    if (chosen !== null) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      const option = CHOICES.find((c) => c.key === event.key);
      if (option) {
        event.preventDefault();
        choose(option.tone);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chosen, choose]);

  const correct = chosen !== null && chosen === expected;
  const correctLabel =
    CHOICES.find((c) => c.tone === expected)?.label ?? t.choices[0];

  const handleContinue = useCallback((): void => {
    onAnswerRef.current({
      correct,
      durationMs: durationMs.current,
    });
  }, [correct]);

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-2xl flex-col gap-4 rounded-2xl border border-line bg-surface p-6 text-center shadow-sm"
    >
      <p className="text-sm text-ink-muted">{t.prompt}</p>

      <p lang="zh-Hans" className="text-6xl font-semibold">
        {chars.map((ch, i) =>
          i === askedChar ? (
            <mark
              key={i}
              data-asked="true"
              className="rounded bg-warning-soft px-1 text-warning-ink"
            >
              <span className="sr-only">{t.askedCharSr}</span>
              <span>{ch}</span>
            </mark>
          ) : (
            <span key={i}>{ch}</span>
          ),
        )}
      </p>

      <p className="text-lg">{word.meaningVi.join('; ')}</p>

      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => void speaker.speak(word.hanzi)}
          className="min-h-11 rounded-lg border border-line-strong px-4 py-2 font-medium hover:bg-surface-muted"
        >
          {t.replay}
        </button>
        <button
          type="button"
          onClick={() => void speaker.speak(word.hanzi, 'slow')}
          className="min-h-11 rounded-lg border border-line-strong px-4 py-2 font-medium hover:bg-surface-muted"
        >
          {t.replaySlow}
        </button>
      </div>

      <div
        role="group"
        aria-label={t.choicesLabel}
        className="grid grid-cols-2 gap-2 sm:grid-cols-5"
      >
        {CHOICES.map((choice) => (
          <button
            key={choice.key}
            type="button"
            disabled={chosen !== null}
            aria-keyshortcuts={choice.key}
            aria-pressed={chosen === choice.tone}
            onClick={() => choose(choice.tone)}
            className="min-h-11 rounded-lg border border-line-strong bg-surface px-3 py-2 font-medium hover:bg-surface-muted disabled:opacity-70 aria-pressed:border-accent-ink aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
          >
            {choice.label}
          </button>
        ))}
      </div>
      {chosen === null ? (
        <p className="text-xs text-ink-muted">{t.choicesHint}</p>
      ) : (
        <p data-testid="tone-pinyin" className="text-2xl">
          <span className="sr-only">{`${t.pinyinLabel}: `}</span>
          <Pinyin text={word.pinyin} />
        </p>
      )}

      {chosen !== null ? (
        <AnswerFeedback
          correct={correct}
          correctAnswer={correctLabel}
          onContinue={handleContinue}
        />
      ) : null}
    </section>
  );
}

/** Tone-catching game; state resets whenever the question changes. */
export default function Tone(
  props: GameProps<ToneQuestion>,
): React.JSX.Element {
  return <ToneRound key={props.question.id} {...props} />;
}
