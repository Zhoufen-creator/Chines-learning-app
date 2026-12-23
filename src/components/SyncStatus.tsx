import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { vi } from '../i18n/vi';
import { useSync } from '../sync/SyncContext';
import type { SyncStatus as Status } from '../sync/SyncEngine';

const text = vi.sync;

/** The label always carries the state; shape and colour of the mark only support it. */
const MARKS: Record<Status['state'], { sign: string; className: string }> = {
  synced: { sign: '✓', className: 'text-green-700 dark:text-green-400' },
  syncing: { sign: '↻', className: 'text-blue-700 dark:text-blue-400' },
  offline: { sign: '○', className: 'text-slate-600 dark:text-slate-300' },
  error: { sign: '!', className: 'text-red-700 dark:text-red-400' },
  signedOut: { sign: '–', className: 'text-slate-600 dark:text-slate-300' },
};

const actionClass =
  'inline-flex min-h-11 items-center rounded-md bg-red-700 px-4 font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600';

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Always-visible sync state (FR-20): a button that opens a small panel with the details. */
export default function SyncStatus() {
  const { status, user, pendingChanges, syncNow } = useSync();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const { target } = event;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const { state } = status;
  const label = text.states[state];
  const mark = MARKS[state];
  const needsSignIn =
    state === 'signedOut' || (state === 'error' && status.kind === 'auth');

  function retry(): void {
    // The retry button goes away with the error; keep the focus in the component.
    buttonRef.current?.focus();
    void syncNow();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${text.buttonLabel}: ${label}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center gap-2 px-4 text-left text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-red-600 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <span aria-hidden="true" className={`font-bold ${mark.className}`}>
          {mark.sign}
        </span>
        {label}
      </button>
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label={text.buttonLabel}
          className="absolute inset-x-2 top-full mt-1 flex max-h-[calc(100dvh-var(--nav-h)-4rem)] flex-col items-start gap-3 overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-900 shadow-lg lg:top-auto lg:right-auto lg:bottom-full lg:mt-0 lg:mb-1 lg:w-72 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
        >
          <p>
            {status.state === 'error'
              ? text.errors[status.kind]
              : text.details[status.state]}
          </p>
          {user ? (
            <p className="break-all">
              {text.account}: {user.email}
            </p>
          ) : null}
          {status.state === 'synced' ? (
            <p>
              {text.lastSync}: {timeOf(status.at)}
            </p>
          ) : null}
          {user && pendingChanges > 0 ? (
            <p>
              {text.pending}: {pendingChanges}
            </p>
          ) : null}
          {state === 'error' ? (
            <button type="button" onClick={retry} className={actionClass}>
              {text.retry}
            </button>
          ) : null}
          {needsSignIn ? (
            <Link
              to="/dang-nhap"
              onClick={() => setOpen(false)}
              className={actionClass}
            >
              {text.signIn}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
