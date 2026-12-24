import { useEffect, useState } from 'react';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { WordReportRecord } from '../../data/progress/ProgressStore';
import { vi } from '../../i18n/vi';
import { localDateKey } from '../../lib/rewards/sentenceOfDay';
import { fill, formatShortDate } from '../progress/dateFormat';
import { downloadTextFile } from './download';

const text = vi.pages.settings.reports;

function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Local dd/mm/yyyy of an ISO time; the raw text when it is not a valid time. */
function formatReportDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatShortDate(localDateKey(date, systemTimeZone()));
}

export default function ReportsSection() {
  const store = useProgress();
  const content = useContent();
  const [reports, setReports] = useState<WordReportRecord[] | null>(null);
  const [hanziById, setHanziById] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      let loaded: WordReportRecord[];
      try {
        loaded = await store.getWordReports();
      } catch {
        if (!cancelled) setError(text.loadFailed);
        return;
      }
      let hanzi: ReadonlyMap<string, string> = new Map();
      try {
        const ids = [...new Set(loaded.map((report) => report.wordId))];
        const words = await content.getWords(ids);
        hanzi = new Map(words.map((word) => [word.id, word.hanzi]));
      } catch {
        // Hanzi are a nicety; the word id is shown instead.
      }
      if (cancelled) return;
      setReports(loaded);
      setHanziById(hanzi);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [store, content, version]);

  async function resolve(id: string): Promise<void> {
    setError(null);
    try {
      await store.resolveWordReport(id);
      setVersion((v) => v + 1);
    } catch {
      setError(text.actionFailed);
    }
  }

  function exportReports(): void {
    const now = new Date();
    const fileName = `hoc-tieng-trung-bao-loi-${localDateKey(now, systemTimeZone())}.json`;
    downloadTextFile(fileName, JSON.stringify(reports ?? [], null, 2));
    setNotice(fill(text.exportDone, { fileName }));
  }

  const buttonClass =
    'min-h-11 rounded-md border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink disabled:opacity-60';

  return (
    <section
      aria-labelledby="reports-heading"
      className="mt-8 flex flex-col gap-4"
    >
      <h2 id="reports-heading" className="text-xl font-bold">
        {text.title}
      </h2>
      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger-ink/40 bg-danger-soft p-3 text-sm text-danger-ink"
        >
          {error}
        </p>
      ) : null}
      {reports !== null && reports.length === 0 ? (
        <p className="text-sm text-ink-muted">{text.empty}</p>
      ) : null}
      {reports !== null && reports.length > 0 ? (
        <ul aria-label={text.listLabel} className="flex flex-col gap-3">
          {reports.map((report) => {
            const hanzi = hanziById.get(report.wordId) ?? report.wordId;
            return (
              <li
                key={report.id}
                className="flex flex-col gap-2 rounded-md border border-line p-3"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span lang="zh-Hans" className="text-xl font-semibold">
                    {hanzi}
                  </span>
                  <time dateTime={report.at} className="text-sm text-ink-muted">
                    {formatReportDate(report.at)}
                  </time>
                  <span
                    className={`text-sm font-medium ${report.resolved ? 'text-success-ink' : 'text-warning-ink'}`}
                  >
                    {report.resolved ? text.resolved : text.open}
                  </span>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {report.note === '' ? text.noNote : report.note}
                </p>
                {report.resolved ? null : (
                  <div>
                    <button
                      type="button"
                      aria-label={fill(text.markResolvedLabel, { hanzi })}
                      onClick={() => void resolve(report.id)}
                      className={buttonClass}
                    >
                      {text.markResolved}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div>
        <button
          type="button"
          onClick={exportReports}
          disabled={reports === null || reports.length === 0}
          className={buttonClass}
        >
          {text.export}
        </button>
      </div>
      <div aria-live="polite">
        {notice ? <p className="text-sm">{notice}</p> : null}
      </div>
    </section>
  );
}
