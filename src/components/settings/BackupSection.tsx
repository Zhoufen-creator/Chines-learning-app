import { useId, useRef, useState, type ChangeEvent } from 'react';
import {
  exportBackupFile,
  importBackupText,
  type ImportBackupResult,
} from '../../data/progress/backupService';
import { useProgress } from '../../data/progress/ProgressContext';
import type {
  ImportCounts,
  SyncedTable,
} from '../../data/progress/ProgressStore';
import { vi } from '../../i18n/vi';
import { fill } from '../progress/dateFormat';
import { downloadTextFile } from './download';

const text = vi.pages.settings.backup;

const COUNT_ORDER: readonly SyncedTable[] = [
  'reviewLogs',
  'cards',
  'lessonProgress',
  'achievements',
  'records',
  'wordReports',
  'settings',
];

interface Message {
  kind: 'success' | 'error';
  lines: string[];
}

function isSyncedTable(value: string): value is SyncedTable {
  return (COUNT_ORDER as readonly string[]).includes(value);
}

function describeCounts(counts: ImportCounts): string {
  const parts = COUNT_ORDER.filter((table) => counts[table] > 0).map((table) =>
    fill(text.countParts[table], { n: counts[table] }),
  );
  return parts.join(', ');
}

function describeFailure(
  result: Extract<ImportBackupResult, { ok: false }>,
): string {
  if (result.reason === 'invalid') {
    if (result.table !== undefined && isSyncedTable(result.table)) {
      return fill(text.errors.invalidTable, {
        table: text.tableNames[result.table],
      });
    }
    return text.errors.invalid;
  }
  return text.errors[result.reason];
}

function importMessage(result: ImportBackupResult): Message {
  if (result.ok) {
    const summary = describeCounts(result.counts);
    return {
      kind: 'success',
      lines: [
        summary === ''
          ? text.importNothing
          : fill(text.importSuccess, { counts: summary }),
        text.importReloadHint,
      ],
    };
  }
  return {
    kind: 'error',
    lines: [describeFailure(result), text.unchanged],
  };
}

export default function BackupSection() {
  const store = useProgress();
  const fileInputId = useId();
  const hintId = `${fileInputId}-hint`;
  const inputRef = useRef<HTMLInputElement>(null);
  // Ref so a fast double submit cannot start two imports.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

  async function handleExport(): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy('export');
    setMessage(null);
    try {
      const file = await exportBackupFile(store, new Date());
      downloadTextFile(file.fileName, file.text);
      setMessage({
        kind: 'success',
        lines: [fill(text.exportDone, { fileName: file.fileName })],
      });
    } catch {
      setMessage({ kind: 'error', lines: [text.exportFailed] });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || busyRef.current) {
      input.value = '';
      return;
    }
    busyRef.current = true;
    setBusy('import');
    setMessage(null);
    try {
      let content: string;
      try {
        content = await file.text();
      } catch {
        setMessage({
          kind: 'error',
          lines: [text.errors.read, text.unchanged],
        });
        return;
      }
      setMessage(importMessage(await importBackupText(store, content)));
    } finally {
      busyRef.current = false;
      setBusy(null);
      // Let the same file be chosen again.
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  const buttonClass =
    'min-h-11 rounded-md border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink disabled:opacity-60';

  return (
    <section
      aria-labelledby="backup-heading"
      className="mt-8 flex flex-col gap-4"
    >
      <h2 id="backup-heading" className="text-xl font-bold">
        {text.title}
      </h2>
      <p className="text-sm text-ink-muted">{text.intro}</p>
      <div>
        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={busy !== null}
          className={buttonClass}
        >
          {busy === 'export' ? text.exporting : text.export}
        </button>
      </div>
      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <label htmlFor={fileInputId} className="font-semibold">
          {text.importLabel}
        </label>
        <input
          ref={inputRef}
          id={fileInputId}
          type="file"
          accept="application/json,.json"
          aria-describedby={hintId}
          disabled={busy !== null}
          onChange={(event) => void handleFile(event)}
          className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-line-strong file:bg-surface file:px-4 file:py-2 file:text-sm file:font-medium"
        />
        <p id={hintId} className="text-sm text-ink-muted">
          {text.importHint}
        </p>
        {busy === 'import' ? (
          <p role="status" className="text-sm">
            {text.importing}
          </p>
        ) : null}
      </div>
      <div aria-live="polite">
        {message ? (
          <div
            role={message.kind === 'error' ? 'alert' : 'status'}
            className={
              message.kind === 'error'
                ? 'rounded-md border border-danger-ink/40 bg-danger-soft p-3 text-sm text-danger-ink'
                : 'rounded-md border border-success-ink/40 bg-success-soft p-3 text-sm text-success-ink'
            }
          >
            {message.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
