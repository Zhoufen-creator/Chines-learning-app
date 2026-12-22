import { SRS_STATE, type SrsCard } from '../srs';

export type HskLevel = 1 | 2 | 3;

/** Badge ids in their stable display/unlock order. Names live in vi.ts. */
export const BADGE_IDS = [
  'first-lesson',
  'leg-1',
  'leg-2',
  'leg-3',
  'words-100',
  'words-500',
  'streak-7',
  'streak-30',
  'speed-20',
] as const;

export type BadgeId = (typeof BADGE_IDS)[number];

export const WORDS_100_THRESHOLD = 100;
export const WORDS_500_THRESHOLD = 500;
export const STREAK_7_THRESHOLD = 7;
export const STREAK_30_THRESHOLD = 30;
export const SPEED_20_THRESHOLD = 20;

export interface BadgeStats {
  completedLessonIds: readonly string[];
  lessonIdsByLevel: Readonly<Record<HskLevel, readonly string[]>>;
  masteredCount: number;
  currentStreak: number;
  /** Best score of the 60-second speed game (0 when never played). */
  speed60Record: number;
}

/** A word is mastered when its FSRS card is in the Review state. */
export function isMastered(card: Pick<SrsCard, 'state'>): boolean {
  return card.state === SRS_STATE.Review;
}

export function countMastered(
  cards: readonly Pick<SrsCard, 'state'>[],
): number {
  return cards.filter(isMastered).length;
}

function levelComplete(
  lessonIds: readonly string[],
  completed: ReadonlySet<string>,
): boolean {
  return lessonIds.length > 0 && lessonIds.every((id) => completed.has(id));
}

/** True when the badge condition holds for the given stats. */
export function isBadgeEarned(id: BadgeId, stats: BadgeStats): boolean {
  const completed = new Set(stats.completedLessonIds);
  switch (id) {
    case 'first-lesson':
      return completed.size >= 1;
    case 'leg-1':
      return levelComplete(stats.lessonIdsByLevel[1], completed);
    case 'leg-2':
      return levelComplete(stats.lessonIdsByLevel[2], completed);
    case 'leg-3':
      return levelComplete(stats.lessonIdsByLevel[3], completed);
    case 'words-100':
      return stats.masteredCount >= WORDS_100_THRESHOLD;
    case 'words-500':
      return stats.masteredCount >= WORDS_500_THRESHOLD;
    case 'streak-7':
      return stats.currentStreak >= STREAK_7_THRESHOLD;
    case 'streak-30':
      return stats.currentStreak >= STREAK_30_THRESHOLD;
    case 'speed-20':
      return stats.speed60Record >= SPEED_20_THRESHOLD;
  }
}

/** Badge ids newly earned by `stats` and not in `unlockedIds`, in `BADGE_IDS` order. */
export function newlyUnlockedBadges(
  stats: BadgeStats,
  unlockedIds: readonly string[],
): BadgeId[] {
  const unlocked = new Set(unlockedIds);
  return BADGE_IDS.filter(
    (id) => !unlocked.has(id) && isBadgeEarned(id, stats),
  );
}
