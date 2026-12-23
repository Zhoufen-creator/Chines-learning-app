import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { usePersistence } from '../data/progress/ProgressContext';
import { vi } from '../i18n/vi';
import SyncStatus from './SyncStatus';

interface NavItem {
  label: string;
  to: string;
  /** Path prefix under which the link counts as active. */
  matchPrefix: string;
  /** Further prefixes that also count, e.g. lesson pages under Journey. */
  alsoMatch?: readonly string[];
  exact?: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { label: vi.nav.today, to: '/', matchPrefix: '/', exact: true },
  {
    label: vi.nav.journey,
    to: '/hanh-trinh/1',
    matchPrefix: '/hanh-trinh',
    alsoMatch: ['/bai'],
  },
  { label: vi.nav.review, to: '/on-tap', matchPrefix: '/on-tap' },
  { label: vi.nav.dictionary, to: '/tu-dien', matchPrefix: '/tu-dien' },
  { label: vi.nav.progress, to: '/tien-do', matchPrefix: '/tien-do' },
  { label: vi.nav.settings, to: '/cai-dat', matchPrefix: '/cai-dat' },
];

function isActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.matchPrefix;
  return [item.matchPrefix, ...(item.alsoMatch ?? [])].some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const persistent = usePersistence();
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 lg:flex dark:bg-slate-900 dark:text-slate-100">
      <nav
        aria-label={vi.nav.ariaLabel}
        className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 h-(--nav-h) lg:h-auto lg:inset-y-0 lg:right-auto lg:w-56 lg:border-t-0 lg:border-r"
      >
        <ul className="flex h-full lg:flex-col lg:gap-1 lg:p-3">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item, pathname);
            return (
              <li key={item.to} className="min-w-0 flex-1 lg:flex-none">
                <Link
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-full items-center justify-center whitespace-nowrap px-0.5 text-center text-[11px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 lg:block lg:h-auto lg:whitespace-normal lg:rounded-md lg:px-3 lg:py-3 lg:text-left lg:text-base ${
                    active
                      ? 'bg-red-50 font-bold text-red-700 dark:bg-red-950 dark:text-red-300'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {/* Phone: a bar that sticks to the top of the column. Laptop: the foot of the sidebar. */}
      <div className="sticky top-0 z-20 border-b border-slate-200 bg-white lg:fixed lg:top-auto lg:bottom-0 lg:left-0 lg:w-56 lg:border-t lg:border-r lg:border-b-0 dark:border-slate-700 dark:bg-slate-800">
        <SyncStatus />
      </div>
      <main className="flex-1 p-4 pb-[calc(var(--nav-h)+1rem)] lg:ml-56 lg:p-8">
        {persistent ? null : (
          <p
            role="status"
            className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            {vi.shell.notSaved}
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
