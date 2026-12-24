import { vi } from '../../i18n/vi';
import type { WeeklySummary as WeeklySummaryData } from '../../lib/rewards/summary';
import { formatShortDate } from './dateFormat';

const text = vi.pages.progress;

export default function WeeklySummary({
  summary,
}: {
  summary: WeeklySummaryData;
}) {
  const range = text.weeklyRange
    .replace('{start}', formatShortDate(summary.weekStart))
    .replace('{end}', formatShortDate(summary.weekEnd));
  return (
    <div>
      <p className="text-sm text-ink-muted">{range}</p>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        <div>
          <dt className="text-sm text-ink-muted">{text.weeklyNewWords}</dt>
          <dd
            data-testid="weekly-new-words"
            className="text-3xl font-semibold tabular-nums"
          >
            {summary.newWords}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">{text.weeklyXp}</dt>
          <dd
            data-testid="weekly-xp"
            className="text-3xl font-semibold tabular-nums"
          >
            {summary.xp}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-ink-muted">{text.weeklyStudyDays}</dt>
          <dd
            data-testid="weekly-study-days"
            className="text-3xl font-semibold tabular-nums"
          >
            {summary.studyDays}
          </dd>
        </div>
      </dl>
    </div>
  );
}
