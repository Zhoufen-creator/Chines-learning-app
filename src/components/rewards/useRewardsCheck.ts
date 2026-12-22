import { useCallback } from 'react';
import { useContent } from '../../data/content/ContentContext';
import { useProgress } from '../../data/progress/ProgressContext';
import type { Level } from '../../data/schema';
import {
  countMastered,
  newlyUnlockedBadges,
  type BadgeId,
  type BadgeStats,
} from '../../lib/rewards/badges';
import { computeStreak } from '../../lib/rewards/streak';

const LEVELS: readonly Level[] = [1, 2, 3];
const SPEED_RECORD_KEY = 'speed60';

/**
 * Returns a function that unlocks the badges the learner has newly earned and
 * gives back their ids. A lesson counts as completed when its progress has a
 * `completedAt`, the same rule the journey map uses. The check never throws:
 * on any failure it returns the badges unlocked so far (usually none), so a
 * stage summary is never blocked by it.
 */
export function useRewardsCheck(): () => Promise<BadgeId[]> {
  const progress = useProgress();
  const content = useContent();

  return useCallback(async () => {
    const unlockedNow: BadgeId[] = [];
    try {
      // Time and zone are read here, at the edge, and passed to pure functions.
      const now = new Date();
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const [logs, cards, lessonProgress, speedRecord, achievements, lessons] =
        await Promise.all([
          progress.getReviewLogs(),
          progress.getAllCards(),
          progress.getAllLessonProgress(),
          progress.getRecord(SPEED_RECORD_KEY),
          progress.getAchievements(),
          // A level that fails to load has no lesson ids, so it earns no leg badge.
          Promise.all(
            LEVELS.map((level) => content.getLessons(level).catch(() => [])),
          ),
        ]);
      const [level1, level2, level3] = lessons;
      const stats: BadgeStats = {
        completedLessonIds: lessonProgress
          .filter((p) => p.completedAt !== null)
          .map((p) => p.lessonId),
        lessonIdsByLevel: {
          1: (level1 ?? []).map((l) => l.id),
          2: (level2 ?? []).map((l) => l.id),
          3: (level3 ?? []).map((l) => l.id),
        },
        masteredCount: countMastered(cards),
        currentStreak: computeStreak(logs, now, timeZone).current,
        speed60Record: speedRecord?.value ?? 0,
      };
      const fresh = newlyUnlockedBadges(
        stats,
        achievements.map((a) => a.id),
      );
      for (const id of fresh) {
        await progress.unlockAchievement(id);
        unlockedNow.push(id);
      }
      return unlockedNow;
    } catch {
      return unlockedNow;
    }
  }, [progress, content]);
}
