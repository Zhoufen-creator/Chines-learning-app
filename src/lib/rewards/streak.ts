import { localDay } from './xp';

/** Minimal review-log shape needed for streaks: the ISO time of the review. */
export interface StreakLog {
  at: string;
}

export interface StreakInfo {
  /** Study days in the current chain (rest days keep the chain but add nothing). */
  current: number;
  /** Rest days filled automatically inside the current chain. */
  restDaysUsed: number;
  /** Longest chain (study days only) found in the logs. */
  longest: number;
}

const DAY_MS = 86_400_000;

/** Day number (days since 1970-01-01) of a local date key YYYY-MM-DD. DST-free: pure calendar maths. */
export function dayNumber(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Math.floor(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / DAY_MS);
}

/** Local date key YYYY-MM-DD of a day number. */
export function dateKeyOf(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Day number of the Monday that starts the week containing `day` (1970-01-01 was a Thursday). */
export function weekStartOf(day: number): number {
  return day - ((day + 3) % 7);
}

/** Local day numbers (in `timeZone`) that have at least one log. Invalid times are ignored. */
export function studyDayNumbers(
  logs: readonly StreakLog[],
  timeZone: string,
): Set<number> {
  const days = new Set<number>();
  for (const log of logs) {
    const at = new Date(log.at);
    if (Number.isNaN(at.getTime())) continue;
    days.add(dayNumber(localDay(at, timeZone)));
  }
  return days;
}

interface Chain {
  length: number;
  restDays: number;
}

/**
 * Walks back from `start` over consecutive days.
 * - A study day adds 1 to the length.
 * - An empty day is a rest day when its Monday-Sunday week has not used its one rest day yet;
 *   it keeps the chain going. A second empty day in the same week ends the chain.
 * - Rest days only count when a study day follows them further back, so a chain never ends on a rest day.
 */
function walkBack(studyDays: ReadonlySet<number>, start: number): Chain {
  const weeksWithRest = new Set<number>();
  let length = 0;
  let restDays = 0;
  let pendingRests = 0;
  for (let day = start; ; day -= 1) {
    if (studyDays.has(day)) {
      length += 1;
      restDays += pendingRests;
      pendingRests = 0;
      continue;
    }
    const week = weekStartOf(day);
    if (weeksWithRest.has(week)) break;
    weeksWithRest.add(week);
    pendingRests += 1;
  }
  return { length, restDays };
}

/**
 * Streak from review logs at local time in `timeZone`.
 * The chain is walked back from today, or from yesterday when today has no log yet: today is not
 * missed yet, so an empty today does not use up the week's rest day.
 */
export function computeStreak(
  logs: readonly StreakLog[],
  now: Date,
  timeZone: string,
): StreakInfo {
  const studyDays = studyDayNumbers(logs, timeZone);
  if (studyDays.size === 0) return { current: 0, restDaysUsed: 0, longest: 0 };

  const today = dayNumber(localDay(now, timeZone));
  const start = studyDays.has(today) ? today : today - 1;
  const currentChain = walkBack(studyDays, start);

  let longest = currentChain.length;
  for (const day of studyDays) {
    longest = Math.max(longest, walkBack(studyDays, day).length);
  }
  return {
    current: currentChain.length,
    restDaysUsed: currentChain.restDays,
    longest,
  };
}
