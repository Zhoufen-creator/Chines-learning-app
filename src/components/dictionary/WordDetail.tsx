import { useEffect, useRef, useState } from 'react';
import type { Word } from '../../data/schema';
import { vi } from '../../i18n/vi';
import { useHasVoice, useSpeaker } from '../../speech/SpeakerContext';
import { Pinyin } from '../Pinyin';
import WordReportDialog from '../WordReportDialog';

const BUTTON_CLASS =
  'min-h-11 rounded-lg border-2 border-primary px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

/** True when the layout is the single-column one (below lg), where the detail replaces the list. */
function isNarrowLayout(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    !window.matchMedia('(min-width: 1024px)').matches
  );
}

/**
 * Back button of the full detail panel (below lg only). It takes focus when the panel opens, so
 * keyboard focus does not stay on the list button that is now hidden.
 */
export function DetailBackButton({ onBack }: { onBack: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isNarrowLayout()) ref.current?.focus();
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onBack}
      className={`${BUTTON_CLASS} mb-3 lg:hidden`}
    >
      {vi.pages.dictionary.back}
    </button>
  );
}

interface WordDetailProps {
  word: Word;
  /** Whether the word has a card (FR-10 "learned"). */
  learned: boolean;
  onBack: () => void;
  /** Saves a word report (FR-17) for this word. */
  onReport: (note: string) => Promise<void>;
}

export default function WordDetail({
  word,
  learned,
  onBack,
  onReport,
}: WordDetailProps) {
  const t = vi.pages.dictionary;
  const speaker = useSpeaker();
  const hasVoice = useHasVoice();
  const noVoice = hasVoice === false;
  const reportText = vi.wordReport;
  const [reportOpen, setReportOpen] = useState(false);
  const [reportSaved, setReportSaved] = useState(false);

  return (
    <article
      aria-label={word.hanzi}
      className="rounded-2xl border border-line bg-surface p-4 shadow-sm sm:p-6"
    >
      <DetailBackButton onBack={onBack} />
      <div className="flex flex-col items-center gap-2 text-center">
        {word.emoji ? (
          <span className="text-5xl" aria-hidden="true">
            {word.emoji}
          </span>
        ) : null}
        <h2 lang="zh-Hans" className="text-6xl font-semibold">
          {word.hanzi}
        </h2>
        <div
          role="group"
          aria-label={t.listenGroupLabel}
          className="flex gap-2"
        >
          <button
            type="button"
            disabled={noVoice}
            onClick={() => void speaker.speak(word.hanzi, 'normal')}
            className={BUTTON_CLASS}
          >
            {t.listen}
          </button>
          <button
            type="button"
            disabled={noVoice}
            onClick={() => void speaker.speak(word.hanzi, 'slow')}
            className={BUTTON_CLASS}
          >
            {t.listenSlow}
          </button>
        </div>
      </div>

      <dl className="mt-4 flex flex-col gap-3">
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
          <dd>
            <ul className="list-disc pl-5">
              {word.meaningVi.map((meaning) => (
                <li key={meaning}>{meaning}</li>
              ))}
            </ul>
          </dd>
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
                disabled={noVoice}
                aria-label={t.listenExampleLabel}
                onClick={() => void speaker.speak(word.example.zh, 'normal')}
                className={`shrink-0 ${BUTTON_CLASS}`}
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
        <div>
          <dt className="text-sm text-ink-muted">{t.levelLabel}</dt>
          <dd>{t.resultLevel.replace('{level}', String(word.level))}</dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">{t.statusLabel}</dt>
          <dd data-testid="dictionary-status">
            {learned ? t.statusLearned : t.statusNotLearned}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={(event) => {
            // Safari does not focus buttons on click; make sure focus can return here.
            event.currentTarget.focus();
            setReportSaved(false);
            setReportOpen(true);
          }}
          className={BUTTON_CLASS}
        >
          {reportText.open}
        </button>
        {reportSaved ? (
          <p className="text-sm text-success-ink">{reportText.saved}</p>
        ) : null}
      </div>
      {reportOpen ? (
        <WordReportDialog
          hanzi={word.hanzi}
          onSubmit={async (note) => {
            await onReport(note);
            setReportSaved(true);
          }}
          onClose={() => setReportOpen(false)}
        />
      ) : null}
    </article>
  );
}
