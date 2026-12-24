import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { vi } from '../i18n/vi';
import { useSync } from '../sync/SyncContext';

const text = vi.account.callback;

/** How long to wait for supabase-js to read the link before it counts as invalid. */
const CALLBACK_TIMEOUT_MS = 10_000;

/** Whether the part after # or ? of the URL reports a failed login (expired, used link). */
function hasAuthError(hash: string, search: string): boolean {
  return [hash.replace(/^#/, ''), search.replace(/^\?/, '')].some((part) => {
    const params = new URLSearchParams(part);
    return params.has('error') || params.has('error_code');
  });
}

const linkClass =
  'inline-flex min-h-11 items-center rounded-md bg-primary px-4 font-bold text-on-primary hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink';

/**
 * Where the login link lands. It must not redirect or change the URL: supabase-js reads the
 * tokens from the hash after the first render, and may remove the hash itself, so an error in
 * the URL is read once at the first render.
 */
export default function LoginCallbackPage() {
  const { user } = useSync();
  const location = useLocation();
  const [urlError] = useState(() =>
    hasAuthError(location.hash, location.search),
  );
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), CALLBACK_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  // A user who arrives after the time ran out still gets the success message.
  const state = urlError
    ? 'invalid'
    : user
      ? 'success'
      : timedOut
        ? 'invalid'
        : 'waiting';

  return (
    <section className="flex max-w-[40rem] flex-col gap-4">
      <h1 className="text-2xl font-bold">{text.title}</h1>
      {state === 'waiting' ? <p role="status">{text.waiting}</p> : null}
      {state === 'success' ? (
        <>
          <p role="status">{text.success}</p>
          <p>
            <Link to="/" className={linkClass}>
              {text.home}
            </Link>
          </p>
        </>
      ) : null}
      {state === 'invalid' ? (
        <>
          <p role="alert">{text.invalid}</p>
          <p>
            <Link to="/dang-nhap" className={linkClass}>
              {text.back}
            </Link>
          </p>
        </>
      ) : null}
    </section>
  );
}
