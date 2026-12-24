import { vi } from '../../i18n/vi';
import { BADGE_IDS } from '../../lib/rewards/badges';
import { formatShortDate } from './dateFormat';

const text = vi.pages.progress;

interface BadgeGridProps {
  /** Local unlock date (YYYY-MM-DD) by badge id; ids missing here are locked. */
  unlockedDates: Readonly<Record<string, string>>;
}

export default function BadgeGrid({ unlockedDates }: BadgeGridProps) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {BADGE_IDS.map((id) => {
        const date = unlockedDates[id];
        const unlocked = date !== undefined;
        return (
          <li
            key={id}
            data-testid={`badge-${id}`}
            data-unlocked={unlocked ? 'true' : 'false'}
            className={`flex min-w-0 flex-col rounded-lg border-2 p-3 ${
              unlocked
                ? 'border-success-ink bg-success-soft'
                : 'border-dashed border-line-strong bg-surface'
            }`}
          >
            <span className="font-medium">{vi.badges[id]}</span>
            <span className="text-sm text-ink-muted">
              {unlocked
                ? text.badgeUnlocked.replace('{date}', formatShortDate(date))
                : text.badgeLocked}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
