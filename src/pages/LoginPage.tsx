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
  'font-medium text-accent-ink underline underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink';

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
      <p className="text-ink-muted">{text.intro}</p>
      {disabled ? (
        <p
          role="status"
          className="rounded-md border border-warning-ink/40 bg-warning-soft p-3 text-sm text-warning-ink"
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
          className="min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink disabled:opacity-60"
        />
        <div>
          <button
            type="submit"
            disabled={disabled || sending}
            className="min-h-11 rounded-md bg-primary px-4 py-2 text-sm font-medium text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink disabled:opacity-60"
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
                ? 'rounded-md border border-success-ink/40 bg-success-soft p-3 text-sm text-success-ink'
                : 'rounded-md border border-danger-ink/40 bg-danger-soft p-3 text-sm text-danger-ink'
            }
          >
            {message}
          </p>
        ) : null}
      </div>
    </section>
  );
}
