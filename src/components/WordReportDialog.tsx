import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { vi } from '../i18n/vi';
import { fill } from './progress/dateFormat';

const text = vi.wordReport;

interface WordReportDialogProps {
  hanzi: string;
  /** Saves the report; a rejection keeps the dialog open with an error. */
  onSubmit: (note: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Modal for reporting a wrong word (FR-17). An empty note is allowed: the
 * report still tells the owner which word to check.
 */
export default function WordReportDialog({
  hanzi,
  onSubmit,
  onClose,
}: WordReportDialogProps) {
  const titleId = useId();
  const noteId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const submittingRef = useRef(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  // Focus starts in the note; it goes back to the opener when the dialog unmounts.
  useEffect(() => {
    const opener = document.activeElement;
    noteRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  async function submit(): Promise<void> {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    setFailed(false);
    try {
      await onSubmit(note.trim());
      onClose();
    } catch {
      setFailed(true);
      submittingRef.current = false;
      setSaving(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    // Keep keys inside the dialog away from the page's own shortcuts.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'textarea, button:not(:disabled)',
      ) ?? [],
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-[rgb(0_0_0/0.5)] sm:items-center"
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-full w-full flex-col gap-3 overflow-y-auto rounded-t-2xl bg-surface p-4 text-ink shadow-lg sm:max-w-md sm:rounded-2xl"
      >
        <h2 id={titleId} className="text-lg font-bold">
          {fill(text.title, { hanzi })}
        </h2>
        <label htmlFor={noteId} className="font-semibold">
          {text.noteLabel}
        </label>
        <textarea
          ref={noteRef}
          id={noteId}
          value={note}
          rows={4}
          maxLength={1000}
          onChange={(event) => setNote(event.target.value)}
          className="w-full rounded-md border border-line-strong bg-surface p-2 text-base text-ink"
        />
        {failed ? (
          <p role="alert" className="text-sm text-danger-ink">
            {text.failed}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-md border border-line-strong px-4 py-2 text-sm font-medium hover:bg-surface-muted"
          >
            {text.cancel}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void submit()}
            className="min-h-11 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary disabled:opacity-60"
          >
            {saving ? text.saving : text.submit}
          </button>
        </div>
      </div>
    </div>
  );
}
