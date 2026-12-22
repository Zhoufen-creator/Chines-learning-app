/** XP, combo, player level and daily goal rules. Pure: no storage, no React. */

export const CORRECT_XP = 10;
export const COMBO_BONUS_XP = 5;
/** Consecutive correct answers (counting the current one) needed to start earning the combo bonus. */
export const COMBO_START = 3;
export const MATCH_BONUS_XP = 5;
export const MATCH_BONUS_MAX_MS = 20_000;
export const SPEED_ITEM_XP = 2;
export const DAILY_GOALS = [20, 50, 100, 150] as const;
export type DailyGoal = (typeof DAILY_GOALS)[number];

/** Combo streak after an answer: grows on a correct answer, resets on a wrong one. */
export function nextStreak(streak: number, correct: boolean): number {
  return correct ? streak + 1 : 0;
}

/**
 * XP for one answer. `streak` is the number of consecutive correct answers in the stage
 * including this one (so the third correct in a row passes 3 and earns 15).
 */
export function answerXp(correct: boolean, streak: number): number {
  if (!correct) return 0;
  return CORRECT_XP + (streak >= COMBO_START ? COMBO_BONUS_XP : 0);
}

/** Flashcard grade 1 Quên, 2 Khó, 3 Nhớ, 4 Dễ: Quên is wrong, the rest count as correct. */
export function flashcardXp(rating: 1 | 2 | 3 | 4, streak: number): number {
  return answerXp(rating !== 1, streak);
}

/** Bonus for a match question finished with no mistakes in under 20 seconds. */
export function matchBonusXp(mistakes: number, durationMs: number): number {
  return mistakes === 0 && durationMs < MATCH_BONUS_MAX_MS ? MATCH_BONUS_XP : 0;
}

/** XP for one speed item: 2 when correct, otherwise 0. */
export function speedItemXp(correct: boolean): number {
  return correct ? SPEED_ITEM_XP : 0;
}

/** Total XP at which level `n` (>= 1) starts: 50 * n * (n - 1). */
export function levelStartXp(level: number): number {
  return 50 * level * (level - 1);
}

/** Player level for a total XP (level 1 starts at 0). */
export function levelForXp(totalXp: number): number {
  const xp = Math.max(0, totalXp);
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (4 * xp) / 50)) / 2));
  while (levelStartXp(level + 1) <= xp) level += 1;
  while (level > 1 && levelStartXp(level) > xp) level -= 1;
  return level;
}

export interface LevelProgress {
  level: number;
  /** XP earned since the current level started. */
  xpIntoLevel: number;
  /** XP the whole current level needs to reach the next one. */
  xpForNextLevel: number;
  /** XP still missing to reach the next level. */
  xpRemaining: number;
}

export function levelProgress(totalXp: number): LevelProgress {
  const xp = Math.max(0, totalXp);
  const level = levelForXp(xp);
  const start = levelStartXp(level);
  const span = levelStartXp(level + 1) - start;
  return {
    level,
    xpIntoLevel: xp - start,
    xpForNextLevel: span,
    xpRemaining: span - (xp - start),
  };
}

/** The minimal review-log shape needed to total XP: an ISO time (or Date) and the XP earned. */
export interface XpLogEntry {
  at: string | Date;
  xp: number;
}

/** System IANA time zone. */
export function systemTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Local calendar day (YYYY-MM-DD) of an instant in the given time zone. */
export function localDay(
  date: Date,
  timeZone: string = systemTimeZone(),
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Sum of log XP whose time falls on the local calendar day of `now` in `timeZone`. */
export function dailyXp(
  logs: readonly XpLogEntry[],
  now: Date,
  timeZone: string = systemTimeZone(),
): number {
  const today = localDay(now, timeZone);
  let total = 0;
  for (const log of logs) {
    const at = log.at instanceof Date ? log.at : new Date(log.at);
    if (Number.isNaN(at.getTime())) continue;
    if (localDay(at, timeZone) === today) total += log.xp;
  }
  return total;
}

/** Daily goal progress: daily XP over the goal, capped at 1. */
export function dailyGoalProgress(
  dailyXpTotal: number,
  goal: DailyGoal,
): number {
  return Math.min(1, Math.max(0, dailyXpTotal) / goal);
}
