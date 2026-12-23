import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, useInRouterContext } from 'react-router';
import { vi } from '../../i18n/vi';
import { useSync } from '../../sync/SyncContext';
import { fill } from '../progress/dateFormat';

const text = vi.account;

const linkClass =
  'inline-flex min-h-11 items-center rounded-md bg-red-700 px-4 font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600';
const buttonClass =
  'min-h-11 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-60 aria-disabled:opacity-60 dark:border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700';

/** A router link; a plain anchor where the section is shown outside a router (in tests). */
function PageLink({ to, children }: { to: string; children: ReactNode }) {
  return useInRouterContext() ? (
    <Link to={to} className={linkClass}>
      {children}
    </Link>
  ) : (
    <a href={to} className={linkClass}>
      {children}
    </a>
  );
}

interface SignOutDialogProps {
  pendingChanges: number;
  /** A sign-out is under way. */
  busy: boolean;
  /** The last attempt could not start. */
  failed: boolean;
  onChoose: (clearLocal: boolean) => void;
  onClose: () => void;
}

/**
 * Asks whether to delete the data on this device. Keep is the default and has the focus first.
 * Same keyboard pattern as WordReportDialog: Tab stays inside, Escape cancels.
 */
function SignOutDialog({
  pendingChanges,
  busy,
  failed,
  onChoose,
  onClose,
}: SignOutDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  // Focus starts on Keep; it goes back to the opener when the dialog unmounts.
  useEffect(() => {
    const opener = document.activeElement;
    keepRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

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
        'button:not(:disabled)',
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

  // aria-disabled instead of disabled: a disabled button would drop the focus out of the dialog.
  function choose(clearLocal: boolean): void {
    if (!busy) onChoose(clearLocal);
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center"
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="flex max-h-full w-full flex-col gap-3 overflow-y-auto rounded-t-2xl bg-white p-4 text-slate-900 shadow-lg sm:max-w-md sm:rounded-2xl dark:bg-slate-800 dark:text-slate-100"
      >
        <h2 id={titleId} className="text-lg font-bold">
          {text.signOutDialog.title}
        </h2>
        <div id={descriptionId} className="flex flex-col gap-2">
          <p>{text.signOutDialog.question}</p>
          {pendingChanges > 0 ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
              {fill(text.signOutDialog.unsynced, { n: pendingChanges })}
            </p>
          ) : null}
        </div>
        {busy ? <p role="status">{text.signOutDialog.working}</p> : null}
        {failed && !busy ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {text.section.signOutFailed}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            ref={keepRef}
            type="button"
            aria-disabled={busy}
            onClick={() => choose(false)}
            className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 aria-disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
          >
            {text.signOutDialog.keep}
          </button>
          <button
            type="button"
            aria-disabled={busy}
            onClick={() => choose(true)}
            className="min-h-11 rounded-md border border-red-400 px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 aria-disabled:opacity-60 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-950"
          >
            {text.signOutDialog.delete}
          </button>
          <button type="button" onClick={onClose} className={buttonClass}>
            {text.signOutDialog.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Login state in the settings (FR-18): a link to log in, or the account with a sign-out. */
export default function AccountSection() {
  const { user, pendingChanges, signOut } = useSync();
  // Ref so a fast double click cannot start two sign-outs.
  const busyRef = useRef(false);
  // The user the dialog was opened for, so it cannot reappear for a later login.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = user !== null && openFor === user.id;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function choose(clearLocal: boolean): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await signOut({ clearLocal });
      setOpenFor(null);
    } catch {
      // Nothing was changed: the dialog stays and can be used again.
      setFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="account-heading"
      className="mt-6 flex flex-col gap-3"
    >
      <h2 id="account-heading" className="text-xl font-bold">
        {text.section.title}
      </h2>
      {user ? (
        <>
          <p className="break-all">
            {text.section.signedInAs}: <strong>{user.email}</strong>
          </p>
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setFailed(false);
                setOpenFor(user.id);
              }}
              className={buttonClass}
            >
              {busy ? text.section.signingOut : text.section.signOut}
            </button>
          </div>
          {failed && !open ? (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {text.section.signOutFailed}
            </p>
          ) : null}
          {open ? (
            <SignOutDialog
              pendingChanges={pendingChanges}
              busy={busy}
              failed={failed}
              onChoose={(clearLocal) => void choose(clearLocal)}
              onClose={() => setOpenFor(null)}
            />
          ) : null}
        </>
      ) : (
        <>
          <p className="text-slate-700 dark:text-slate-300">
            {text.section.signedOutIntro}
          </p>
          <div>
            <PageLink to="/dang-nhap">{text.section.signInLink}</PageLink>
          </div>
        </>
      )}
    </section>
  );
}
