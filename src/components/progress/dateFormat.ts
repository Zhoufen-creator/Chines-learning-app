import { vi } from '../../i18n/vi';
import { dayNumber } from '../../lib/rewards/streak';

const text = vi.pages.progress;

export function fill(
  template: string,
  values: Record<string, string | number>,
) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    String(values[key] ?? ''),
  );
}

/** "21/12/2026" from a YYYY-MM-DD key. */
export function formatShortDate(dateKey: string): string {
  const [year = '', month = '', day = ''] = dateKey.split('-');
  return fill(text.shortDateFormat, { day, month, year });
}

/** "Thứ Hai, 21/12/2026" from a YYYY-MM-DD key. */
export function formatFullDate(dateKey: string): string {
  const [year = '', month = '', day = ''] = dateKey.split('-');
  // Day 0 of the numbering (1970-01-01) was a Thursday, so Monday is index 0.
  const weekdayIndex = (dayNumber(dateKey) + 3) % 7;
  return fill(text.dateFormat, {
    weekday: text.weekdays[weekdayIndex] ?? '',
    day,
    month,
    year,
  });
}
