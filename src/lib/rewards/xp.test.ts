import { describe, expect, it } from 'vitest';
import {
  answerXp,
  dailyGoalProgress,
  dailyXp,
  flashcardXp,
  levelForXp,
  levelProgress,
  levelStartXp,
  localDay,
  matchBonusXp,
  nextStreak,
  speedItemXp,
  systemTimeZone,
} from './xp';

describe('answer XP (FR-9)', () => {
  it('FR-9: gives 10 for correct, 0 for wrong and 15 from the third consecutive correct', () => {
    expect(answerXp(true, 1)).toBe(10);
    expect(answerXp(true, 2)).toBe(10);
    expect(answerXp(true, 3)).toBe(15);
    expect(answerXp(true, 7)).toBe(15);
    expect(answerXp(false, 0)).toBe(0);
    expect(answerXp(false, 5)).toBe(0);
  });

  it('FR-9: tracks the combo streak and resets it on a wrong answer', () => {
    let streak = 0;
    const earned: number[] = [];
    for (const correct of [true, true, true, false, true]) {
      streak = nextStreak(streak, correct);
      earned.push(answerXp(correct, streak));
    }
    expect(earned).toEqual([10, 10, 15, 0, 10]);
  });

  it('FR-9: flashcard Quên gives 0 while Khó, Nhớ and Dễ give correct-answer XP', () => {
    expect(flashcardXp(1, 1)).toBe(0);
    expect(flashcardXp(2, 1)).toBe(10);
    expect(flashcardXp(3, 1)).toBe(10);
    expect(flashcardXp(4, 1)).toBe(10);
    expect(flashcardXp(3, 3)).toBe(15);
  });

  it('FR-9: match bonus needs no mistakes and a duration under 20 s', () => {
    expect(matchBonusXp(0, 19_999)).toBe(5);
    expect(matchBonusXp(0, 20_000)).toBe(0);
    expect(matchBonusXp(1, 5_000)).toBe(0);
  });

  it('FR-9: each correct speed item gives 2 XP', () => {
    expect(speedItemXp(true)).toBe(2);
    expect(speedItemXp(false)).toBe(0);
  });
});

describe('player level (FR-9)', () => {
  it('FR-9: levels 1-4 start at 0, 100, 300, 600', () => {
    expect([1, 2, 3, 4].map(levelStartXp)).toEqual([0, 100, 300, 600]);
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(299)).toBe(2);
    expect(levelForXp(300)).toBe(3);
    expect(levelForXp(599)).toBe(3);
    expect(levelForXp(600)).toBe(4);
    expect(levelForXp(-5)).toBe(1);
  });

  it('FR-9: progress helpers are right at and between boundaries', () => {
    expect(levelProgress(0)).toEqual({
      level: 1,
      xpIntoLevel: 0,
      xpForNextLevel: 100,
      xpRemaining: 100,
    });
    expect(levelProgress(99)).toEqual({
      level: 1,
      xpIntoLevel: 99,
      xpForNextLevel: 100,
      xpRemaining: 1,
    });
    expect(levelProgress(100)).toEqual({
      level: 2,
      xpIntoLevel: 0,
      xpForNextLevel: 200,
      xpRemaining: 200,
    });
    expect(levelProgress(250)).toEqual({
      level: 2,
      xpIntoLevel: 150,
      xpForNextLevel: 200,
      xpRemaining: 50,
    });
    expect(levelProgress(600)).toEqual({
      level: 4,
      xpIntoLevel: 0,
      xpForNextLevel: 400,
      xpRemaining: 400,
    });
  });

  it('FR-9: level lookup is consistent for large totals', () => {
    for (let level = 1; level <= 60; level += 1) {
      expect(levelForXp(levelStartXp(level))).toBe(level);
      expect(levelForXp(levelStartXp(level + 1) - 1)).toBe(level);
    }
  });
});

describe('daily XP and goal (FR-9)', () => {
  const tz = 'Asia/Ho_Chi_Minh'; // UTC+7

  it('FR-9: counts only logs of the local day, including 23:59 and 00:00 boundaries', () => {
    const now = new Date('2026-03-10T05:00:00Z'); // 12:00 local on 10 March
    const logs = [
      { at: '2026-03-09T16:59:59Z', xp: 100 }, // 23:59:59 on 9 March local
      { at: '2026-03-09T17:00:00Z', xp: 10 }, // 00:00 on 10 March local
      { at: '2026-03-10T05:00:00Z', xp: 15 },
      { at: new Date('2026-03-10T16:59:59Z'), xp: 5 }, // 23:59:59 on 10 March local
      { at: '2026-03-10T17:00:00Z', xp: 200 }, // 00:00 on 11 March local
      { at: 'not a date', xp: 999 },
    ];
    expect(dailyXp(logs, now, tz)).toBe(30);
  });

  it('FR-9: depends on the given time zone', () => {
    const now = new Date('2026-03-10T05:00:00Z');
    const logs = [{ at: '2026-03-10T23:30:00Z', xp: 10 }];
    expect(dailyXp(logs, now, 'UTC')).toBe(10);
    expect(dailyXp(logs, now, tz)).toBe(0);
    expect(localDay(now, 'America/Los_Angeles')).toBe('2026-03-09');
  });

  it('FR-9: defaults to the system time zone', () => {
    const now = new Date('2026-03-10T05:00:00Z');
    expect(dailyXp([{ at: now, xp: 7 }], now)).toBe(7);
    expect(localDay(now)).toBe(localDay(now, systemTimeZone()));
  });

  it('FR-9: goal progress is capped at 1', () => {
    expect(dailyGoalProgress(0, 50)).toBe(0);
    expect(dailyGoalProgress(25, 50)).toBe(0.5);
    expect(dailyGoalProgress(50, 50)).toBe(1);
    expect(dailyGoalProgress(500, 20)).toBe(1);
    expect(dailyGoalProgress(75, 150)).toBe(0.5);
    expect(dailyGoalProgress(30, 100)).toBeCloseTo(0.3);
    expect(dailyGoalProgress(-5, 20)).toBe(0);
  });
});
