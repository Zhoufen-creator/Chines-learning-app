import { useCallback, useEffect, useRef, useState } from 'react';
import { Pinyin } from '../../components/Pinyin';
import WordReportDialog from '../../components/WordReportDialog';
import { useProgress } from '../../data/progress/ProgressContext';
import { vi } from '../../i18n/vi';
import type { FlashcardQuestion } from '../../lib/session/types';
import { SRS_RATING, type SrsRating } from '../../lib/srs';
import { useSpeaker } from '../../speech/SpeakerContext';
import type { GameProps } from '../types';

const t = vi.games.flashcard;
const reportText = vi.wordReport;

interface GradeOption {
  readonly key: string;
  readonly rating: SrsRating;
  readonly label: string;
}

const GRADES: readonly GradeOption[] = [
  { key: '1', rating: SRS_RATING.Again, label: t.grades.again },
  { key: '2', rating: SRS_RATING.Hard, label: t.grades.hard },
  { key: '3', rating: SRS_RATING.Good, label: t.grades.good },
  { key: '4', rating: SRS_RATING.Easy, label: t.grades.easy },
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

/**
 * Links and buttons keep their own Space/Enter behaviour: a listen button
 * plays, a navigation link leaves the lesson, the flip button flips (NFR-3).
 */
function isControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest(
      'a[href], button, summary, [role="button"], [role="link"]',
    ) !== null
  );
}

const LISTEN_BUTTON_CLASS =
  'min-h-11 rounded-lg border border-line-strong px-3 py-1 text-sm font-medium hover:bg-surface-muted';

function FlashcardCard({
  word,
  onAnswer,
}: GameProps<FlashcardQuestion>): React.JSX.Element {
  const speaker = useSpeaker();
  const progress = useProgress();
  const [flipped, setFlipped] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSaved, setReportSaved] = useState(false);
  // Ref so a fast double input cannot grade the same card twice.
  const answered = useRef(false);
  const onAnswerRef = useRef(onAnswer);
  useEffect(() => {
    onAnswerRef.current = onAnswer;
  }, [onAnswer]);

  const grade = useCallback((rating: SrsRating) => {
    if (answered.current) return;
    answered.current = true;
    onAnswerRef.current({
      correct: rating !== SRS_RATING.Again,
      rating,
    });
  }, []);

  const wordId = word.id;
  const submitReport = useCallback(
    async (note: string) => {
      await progress.addWordReport(wordId, note);
      setReportSaved(true);
    },
    [progress, wordId],
  );

  useEffect(() => {
    // The report dialog owns the keyboard while it is open.
    if (reportOpen) return;
    function onKeyDown(event: KeyboardEvent): void {
      if (event.repeat || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      if (!flipped) {
        if (event.key === ' ' || event.key === 'Enter') {
          if (isControl(event.target)) return;
          event.preventDefault();
          setFlipped(true);
        }
        return;
      }
      const option = GRADES.find((g) => g.key === event.key);
      if (option) {
        event.preventDefault();
        grade(option.rating);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flipped, grade, reportOpen]);

  return (
    <section
      aria-label={t.title}
      className="mx-auto flex max-w-md flex-col gap-4 rounded-2xl border border-line bg-surface p-6 text-center shadow-sm"
    >
      <div className="flex flex-col items-center gap-2">
        {word.emoji ? (
          <span className="text-5xl" aria-hidden="true">
            {word.emoji}
          </span>
        ) : null}
        <p lang="zh-Hans" className="text-6xl font-semibold">
          {word.hanzi}
        </p>
        <div
          role="group"
          aria-label={t.listenGroupLabel}
          className="flex gap-2"
        >
          <button
            type="button"
            data-listen=""
            onClick={() => void speaker.speak(word.hanzi, 'normal')}
            className={LISTEN_BUTTON_CLASS}
          >
            {t.listen}
          </button>
          <button
            type="button"
            data-listen=""
            onClick={() => void speaker.speak(word.hanzi, 'slow')}
            className={LISTEN_BUTTON_CLASS}
          >
            {t.listenSlow}
          </button>
        </div>
      </div>

      <div aria-live="polite" className="flex flex-col gap-3 text-left">
        {flipped ? (
          <dl className="flex flex-col gap-2">
            <div>
              <dt className="text-sm text-ink-muted">{t.pinyinLabel}</dt>
              <dd className="text-2xl">
                <Pinyin text={word.pinyin} />
              </dd>
            </div>
            {word.hanViet ? (
              <div>
                <dt className="text-sm text-ink-muted">{t.hanVietLabel}</dt>
                <dd>{word.hanViet}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-sm text-ink-muted">{t.meaningLabel}</dt>
              <dd>{word.meaningVi.join('; ')}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-muted">{t.exampleLabel}</dt>
              <dd>
                <span className="flex items-center justify-between gap-2">
                  <span lang="zh-Hans" className="text-lg">
                    {word.example.zh}
                  </span>
                  <button
                    type="button"
                    data-listen=""
                    aria-label={t.listenExampleLabel}
                    onClick={() =>
                      void speaker.speak(word.example.zh, 'normal')
                    }
                    className={`shrink-0 ${LISTEN_BUTTON_CLASS}`}
                  >
                    {t.listenExample}
                  </button>
                </span>
                <Pinyin text={word.example.pinyin} className="block text-sm" />
                <span className="block text-sm text-ink-muted">
                  {word.example.vi}
                </span>
              </dd>
            </div>
            {word.mnemonic ? (
              <div>
                <dt className="text-sm text-ink-muted">{t.mnemonicLabel}</dt>
                <dd>{word.mnemonic}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {flipped ? (
          <div className="flex flex-col items-start gap-1">
            <button
              type="button"
              onClick={(event) => {
                // Safari does not focus buttons on click; make sure focus can return here.
                event.currentTarget.focus();
                setReportSaved(false);
                setReportOpen(true);
              }}
              className={LISTEN_BUTTON_CLASS}
            >
              {reportText.open}
            </button>
            {reportSaved ? (
              <p className="text-sm text-success-ink">{reportText.saved}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      {flipped ? (
        <div
          role="group"
          aria-label={t.gradeGroupLabel}
          className="grid grid-cols-4 gap-2"
        >
          {GRADES.map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => grade(option.rating)}
              className="min-h-11 rounded-lg border border-line-strong px-2 py-2 font-medium hover:bg-surface-muted"
            >
              {option.label}
            </button>
          ))}
          <p className="col-span-4 text-xs text-ink-muted">{t.gradeHint}</p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setFlipped(true)}
            className="min-h-11 rounded-lg bg-primary px-4 py-2 font-medium text-on-primary"
          >
            {t.flip}
          </button>
          <p className="text-xs text-ink-muted">{t.flipHint}</p>
        </div>
      )}
      {reportOpen ? (
        <WordReportDialog
          hanzi={word.hanzi}
          onSubmit={submitReport}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
    </section>
  );
}

/** Self-graded flashcard; state resets whenever the question changes. */
export default function Flashcard(
  props: GameProps<FlashcardQuestion>,
): React.JSX.Element {
  return <FlashcardCard key={props.question.id} {...props} />;
}
