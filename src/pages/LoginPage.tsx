import { useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { fill } from '../components/progress/dateFormat';
import { vi } from '../i18n/vi';
import type { RequestLinkResult } from '../sync/AuthService';
import { useSync } from '../sync/SyncContext';

const text = vi.account.login;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Outcome = RequestLinkResult | 'invalid';

const linkClass =
  'font-medium text-red-800 underline underline-offset-2 hover:text-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 dark:text-red-300';

/** Email login (FR-18): a link is sent to an account that already exists. No sign-up here. */
export default function LoginPage() {
  const { user, configured, requestLink } = useSync();
  const emailId = useId();
  const messageId = useId();
  // Ref so a fast double submit cannot send two requests.
  const busyRef = useRef(false);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busyRef.current || !configured) return;
    const value = email.trim();
    if (!EMAIL_PATTERN.test(value)) {
      setOutcome('invalid');
      return;
    }
    busyRef.current = true;
    setSending(true);
    setOutcome(null);
    try {
      setOutcome(await requestLink(value));
    } catch {
      setOutcome('failed');
    } finally {
      busyRef.current = false;
      setSending(false);
    }
  }

  const heading = <h1 className="text-2xl font-bold">{text.title}</h1>;

  if (user) {
    return (
      <section className="flex max-w-[40rem] flex-col gap-4">
        {heading}
        <p role="status" className="break-all">
          {fill(text.signedIn, { email: user.email })}
        </p>
        <p>
          <Link to="/cai-dat" className={linkClass}>
            {text.settingsLink}
          </Link>
        </p>
      </section>
    );
  }

  const disabled = !configured;
  const message =
    outcome === null
      ? null
      : outcome === 'invalid'
        ? text.invalidEmail
        : text.results[outcome];
  const success = outcome === 'sent';

  return (
    <section className="flex max-w-[40rem] flex-col gap-4">
      {heading}
      <p className="text-slate-700 dark:text-slate-300">{text.intro}</p>
      {disabled ? (
        <p
          role="status"
          className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          {text.unconfigured}
        </p>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-3"
      >
        <label htmlFor={emailId} className="font-semibold">
          {text.emailLabel}
        </label>
        <input
          id={emailId}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          disabled={disabled}
          aria-invalid={outcome === 'invalid'}
          aria-describedby={message ? messageId : undefined}
          onChange={(event) => setEmail(event.target.value)}
          className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-3 text-base text-slate-900 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        />
        <div>
          <button
            type="submit"
            disabled={disabled || sending}
            className="min-h-11 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
          >
            {sending ? text.sending : text.submit}
          </button>
        </div>
      </form>
      <div aria-live="polite">
        {message ? (
          <p
            id={messageId}
            role={success ? 'status' : 'alert'}
            className={
              success
                ? 'rounded-md border border-green-300 bg-green-50 p-3 text-sm text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200'
                : 'rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200'
            }
          >
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
