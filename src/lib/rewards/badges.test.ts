import { describe, expect, it } from 'vitest';
import { SRS_STATE, type SrsCard } from '../srs';
import {
  isBadgeEarned,
  isMastered,
  countMastered,
  newlyUnlockedBadges,
  type BadgeStats,
  type BadgeId,
} from './badges';

function stats(over: Partial<BadgeStats> = {}): BadgeStats {
  return {
    completedLessonIds: [],
    lessonIdsByLevel: { 1: ['a1', 'a2'], 2: ['b1'], 3: ['c1'] },
    masteredCount: 0,
    currentStreak: 0,
    speed60Record: 0,
    ...over,
  };
}

function card(state: SrsCard['state']): Pick<SrsCard, 'state'> {
  return { state };
}

describe('mastered word (FR-9)', () => {
  it('FR-9: isMastered is true only for the Review state', () => {
    expect(isMastered(card(SRS_STATE.New))).toBe(false);
    expect(isMastered(card(SRS_STATE.Learning))).toBe(false);
    expect(isMastered(card(SRS_STATE.Review))).toBe(true);
    expect(isMastered(card(SRS_STATE.Relearning))).toBe(false);
  });

  it('FR-9: countMastered counts Review cards only', () => {
    expect(countMastered([card(0), card(1), card(2), card(2), card(3)])).toBe(
      2,
    );
  });
});

describe('badge thresholds (FR-9)', () => {
  it('FR-9: first-lesson unlocks at 1 completed lesson, not 0', () => {
    expect(isBadgeEarned('first-lesson', stats())).toBe(false);
    expect(
      isBadgeEarned('first-lesson', stats({ completedLessonIds: ['a1'] })),
    ).toBe(true);
  });

  it.each([
    ['leg-1', ['a1', 'a2']],
    ['leg-2', ['b1']],
    ['leg-3', ['c1']],
  ] as const)('FR-9: %s needs every lesson of its level', (id, all) => {
    const partial = all.slice(0, -1);
    expect(isBadgeEarned(id, stats({ completedLessonIds: partial }))).toBe(
      false,
    );
    expect(isBadgeEarned(id, stats({ completedLessonIds: [...all] }))).toBe(
      true,
    );
  });

  it('FR-9: leg-N ignores lessons of other levels', () => {
    expect(
      isBadgeEarned('leg-1', stats({ completedLessonIds: ['b1', 'c1'] })),
    ).toBe(false);
  });

  it('FR-9: leg-N never unlocks for a level with no lessons', () => {
    const s = stats({
      lessonIdsByLevel: { 1: [], 2: [], 3: [] },
      completedLessonIds: ['x'],
    });
    expect(isBadgeEarned('leg-1', s)).toBe(false);
    expect(isBadgeEarned('leg-2', s)).toBe(false);
    expect(isBadgeEarned('leg-3', s)).toBe(false);
  });

  it.each([
    ['words-100', 'masteredCount', 100],
    ['words-500', 'masteredCount', 500],
    ['streak-7', 'currentStreak', 7],
    ['streak-30', 'currentStreak', 30],
    ['speed-20', 'speed60Record', 20],
  ] as const)(
    'FR-9: %s unlocks exactly at %i and not one below',
    (id, field, threshold) => {
      expect(isBadgeEarned(id, stats({ [field]: threshold - 1 }))).toBe(false);
      expect(isBadgeEarned(id, stats({ [field]: threshold }))).toBe(true);
      expect(isBadgeEarned(id, stats({ [field]: threshold + 1 }))).toBe(true);
    },
  );
});

describe('newlyUnlockedBadges (FR-9)', () => {
  it('FR-9: returns nothing when nothing is earned', () => {
    expect(newlyUnlockedBadges(stats(), [])).toEqual([]);
  });

  it('FR-9: never returns already unlocked ids', () => {
    const s = stats({ completedLessonIds: ['a1'], currentStreak: 7 });
    expect(newlyUnlockedBadges(s, [])).toEqual(['first-lesson', 'streak-7']);
    expect(newlyUnlockedBadges(s, ['first-lesson'])).toEqual(['streak-7']);
    expect(newlyUnlockedBadges(s, ['first-lesson', 'streak-7'])).toEqual([]);
  });

  it('FR-9: returns ids in a stable order regardless of unlocked order', () => {
    const s = stats({
      completedLessonIds: ['a1', 'a2', 'b1', 'c1'],
      masteredCount: 500,
      currentStreak: 30,
      speed60Record: 25,
    });
    const expected: BadgeId[] = [
      'first-lesson',
      'leg-1',
      'leg-2',
      'leg-3',
      'words-100',
      'words-500',
      'streak-7',
      'streak-30',
      'speed-20',
    ];
    expect(newlyUnlockedBadges(s, [])).toEqual(expected);
    expect(newlyUnlockedBadges(s, ['speed-20', 'leg-2'])).toEqual(
      expected.filter((id) => id !== 'speed-20' && id !== 'leg-2'),
    );
  });
});
