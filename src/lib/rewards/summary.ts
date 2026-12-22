import { dateKeyOf, dayNumber, weekStartOf } from './streak';
import { localDay } from './xp';

/** Review-log shape needed here; a ReviewLogRecord can be passed directly. */
export interface SummaryLog {
  at: string;
  xp: number;
  wordId: string;
}

export interface CalendarDay {
  /** Local date YYYY-MM-DD. */
  date: string;
  xp: number;
  /** True when the day has at least one review log. */
  studied: boolean;
}

export interface WeeklySummary {
  /** Monday of the week (local date YYYY-MM-DD). */
  weekStart: string;
  /** Sunday of the week (local date YYYY-MM-DD). */
  weekEnd: string;
  /** Words whose first-ever log falls in this week. */
  newWords: number;
  xp: number;
  studyDays: number;
}

interface DatedLog {
  time: number;
  day: number;
  xp: number;
  wordId: string;
}

function datedLogs(logs: readonly SummaryLog[], timeZone: string): DatedLog[] {
  const result: DatedLog[] = [];
  for (const log of logs) {
    const at = new Date(log.at);
    if (Number.isNaN(at.getTime())) continue;
    result.push({
      time: at.getTime(),
      day: dayNumber(localDay(at, timeZone)),
      xp: log.xp,
      wordId: log.wordId,
    });
  }
  return result;
}

/** Per local day from `from` to `to` (inclusive, YYYY-MM-DD): XP sum and whether it was a study day. */
export function studyCalendar(
  logs: readonly SummaryLog[],
  from: string,
  to: string,
  timeZone: string,
): CalendarDay[] {
  const first = dayNumber(from);
  const last = dayNumber(to);
  const xpByDay = new Map<number, number>();
  for (const log of datedLogs(logs, timeZone)) {
    xpByDay.set(log.day, (xpByDay.get(log.day) ?? 0) + log.xp);
  }
  const days: CalendarDay[] = [];
  for (let day = first; day <= last; day += 1) {
    days.push({
      date: dateKeyOf(day),
      xp: xpByDay.get(day) ?? 0,
      studied: xpByDay.has(day),
    });
  }
  return days;
}

/** New words, XP and study days of the Monday-Sunday week containing `now` in `timeZone`. */
export function weeklySummary(
  logs: readonly SummaryLog[],
  now: Date,
  timeZone: string,
): WeeklySummary {
  const monday = weekStartOf(dayNumber(localDay(now, timeZone)));
  const sunday = monday + 6;
  const dated = datedLogs(logs, timeZone);

  const firstLogDay = new Map<string, { time: number; day: number }>();
  for (const log of dated) {
    const known = firstLogDay.get(log.wordId);
    if (!known || log.time < known.time) {
      firstLogDay.set(log.wordId, { time: log.time, day: log.day });
    }
  }
  let newWords = 0;
  for (const first of firstLogDay.values()) {
    if (first.day >= monday && first.day <= sunday) newWords += 1;
  }

  let xp = 0;
  const studied = new Set<number>();
  for (const log of dated) {
    if (log.day < monday || log.day > sunday) continue;
    xp += log.xp;
    studied.add(log.day);
  }
  return {
    weekStart: dateKeyOf(monday),
    weekEnd: dateKeyOf(sunday),
    newWords,
    xp,
    studyDays: studied.size,
  };
}
