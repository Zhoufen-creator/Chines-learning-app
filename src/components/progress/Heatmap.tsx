import { vi } from '../../i18n/vi';
import type { CalendarDay } from '../../lib/rewards/summary';
import { fill, formatFullDate } from './dateFormat';

const text = vi.pages.progress;

/** XP thresholds for intensity levels 1..4 (level 0 is no XP). */
const INTENSITY_FROM = [1, 20, 50, 100] as const;

function intensityOf(xp: number): 0 | 1 | 2 | 3 | 4 {
  let level = 0;
  INTENSITY_FROM.forEach((from, index) => {
    if (xp >= from) level = index + 1;
  });
  return level as 0 | 1 | 2 | 3 | 4;
}

const INTENSITY_CLASS = [
  'border-line-strong bg-surface',
  'border-line-strong bg-heat-1 text-heat-1-ink',
  'border-line-strong bg-heat-2 text-heat-2-ink',
  'border-line-strong bg-heat-3 text-heat-3-ink',
  'border-line-strong bg-heat-4 text-heat-4-ink',
] as const;

const FUTURE_CLASS = 'border-dashed border-line bg-surface-muted';

interface HeatmapProps {
  /** Consecutive days starting on a Monday; length is a multiple of 7. */
  days: readonly CalendarDay[];
  /** Local date YYYY-MM-DD of today; later days are shown as future. */
  today: string;
}

export default function Heatmap({ days, today }: HeatmapProps) {
  const weeks = Math.ceil(days.length / 7);
  return (
    <div>
      <div className="flex gap-1">
        <div
          aria-hidden="true"
          className="grid w-6 shrink-0 grid-rows-7 gap-0.5 text-[10px] leading-none text-ink-muted"
        >
          {text.weekdaysShort.map((label) => (
            <span key={label} className="flex items-center">
              {label}
            </span>
          ))}
        </div>
        <div
          role="group"
          aria-label={text.heatmapLabel}
          data-testid="heatmap"
          className="grid min-w-0 flex-1 grid-flow-col grid-rows-7 gap-0.5"
          style={{
            gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`,
          }}
        >
          {days.map((day) => {
            const future = day.date > today;
            const date = formatFullDate(day.date);
            const label = future
              ? fill(text.heatmapFuture, { date })
              : fill(text.heatmapDayLabel, { date, xp: day.xp });
            const style = future
              ? FUTURE_CLASS
              : INTENSITY_CLASS[intensityOf(day.xp)];
            return (
              <div
                key={day.date}
                role="img"
                aria-label={label}
                data-testid="heatmap-cell"
                data-date={day.date}
                data-xp={day.xp}
                data-studied={!future && day.studied ? 'true' : 'false'}
                data-future={future ? 'true' : 'false'}
                className={`flex aspect-square min-w-0 items-center justify-center rounded-sm border text-[10px] leading-none ${style}`}
              >
                {!future && day.studied ? (
                  <span aria-hidden="true">{text.heatmapStudiedMark}</span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <ul
        aria-label={text.heatmapLegendTitle}
        className="mt-3 flex flex-col gap-1 text-sm text-ink-muted"
      >
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block size-4 rounded-sm border ${INTENSITY_CLASS[0]}`}
          />
          {text.heatmapLegendNone}
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="flex gap-0.5">
            {([1, 2, 3, 4] as const).map((level) => (
              <span
                key={level}
                className={`flex size-4 items-center justify-center rounded-sm border text-[10px] leading-none ${INTENSITY_CLASS[level]}`}
              >
                {text.heatmapStudiedMark}
              </span>
            ))}
          </span>
          {text.heatmapLegendStudied}
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block size-4 rounded-sm border ${FUTURE_CLASS}`}
          />
          {text.heatmapLegendFuture}
        </li>
      </ul>
    </div>
  );
}
