import { describe, expect, it } from 'vitest';
import type {
  AchievementRecord,
  CardRecord,
  LessonProgressRecord,
  PersonalRecord,
  ReviewLogRecord,
  SettingRecord,
  WordReportRecord,
} from '../../data/progress/ProgressStore';
import {
  emptyProgressDataSet,
  mergeAchievement,
  mergeAll,
  mergeCard,
  mergeLessonProgress,
  mergeRecord,
  mergeReviewLog,
  mergeSetting,
  mergeWordReport,
  type ProgressDataSet,
} from './index';

const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-01-02T00:00:00.000Z';
const T3 = '2026-01-03T00:00:00.000Z';

function log(id: string, over: Partial<ReviewLogRecord> = {}): ReviewLogRecord {
  return {
    id,
    wordId: 'w1',
    game: 'flashcard',
    correct: true,
    rating: 3,
    xp: 10,
    at: T1,
    deviceId: 'd1',
    updatedAt: T1,
    ...over,
  };
}

function card(over: Partial<CardRecord> = {}): CardRecord {
  return {
    wordId: 'w1',
    due: T2,
    stability: 1,
    difficulty: 5,
    scheduledDays: 1,
    learningSteps: 0,
    reps: 1,
    lapses: 0,
    state: 2,
    lastReview: T1,
    updatedAt: T1,
    ...over,
  };
}

function lesson(
  over: Partial<LessonProgressRecord> = {},
): LessonProgressRecord {
  return {
    lessonId: 'l1',
    completedParts: [],
    bestQuizScore: null,
    completedAt: null,
    updatedAt: T1,
    ...over,
  };
}

function report(over: Partial<WordReportRecord> = {}): WordReportRecord {
  return {
    id: 'r1',
    wordId: 'w1',
    note: 'typo',
    at: T1,
    resolved: false,
    updatedAt: T1,
    ...over,
  };
}

describe('NFR-7 reviewLogs union by id', () => {
  it('NFR-7: keeps every log from both sides and lists duplicates once', () => {
    const { merged, changed } = mergeAll(
      { reviewLogs: [log('a'), log('b')] },
      { reviewLogs: [log('b'), log('c'), log('d')] },
    );
    expect(merged.reviewLogs.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(changed.reviewLogs.map((l) => l.id)).toEqual(['c', 'd']);
  });

  it('NFR-7: never loses a log when local is empty or incoming is empty', () => {
    expect(
      mergeAll({}, { reviewLogs: [log('x')] }).merged.reviewLogs,
    ).toHaveLength(1);
    expect(
      mergeAll({ reviewLogs: [log('x')] }, {}).merged.reviewLogs,
    ).toHaveLength(1);
  });

  it('NFR-7: collapses duplicate ids inside one side', () => {
    const { merged } = mergeAll(
      { reviewLogs: [log('a'), log('a')] },
      { reviewLogs: [log('a')] },
    );
    expect(merged.reviewLogs).toHaveLength(1);
  });
});

describe('NFR-7 cards rule', () => {
  it('keeps the newer updatedAt', () => {
    const older = card({ updatedAt: T1, reps: 9 });
    const newer = card({ updatedAt: T2, reps: 2 });
    expect(mergeCard(older, newer)).toBe(newer);
    expect(mergeCard(newer, older)).toBe(newer);
  });

  it('on equal updatedAt keeps the higher reps, in both directions', () => {
    const low = card({ reps: 2 });
    const high = card({ reps: 5 });
    expect(mergeCard(low, high)).toBe(high);
    expect(mergeCard(high, low)).toBe(high);
  });

  it('is symmetric for updatedAt ties broken by lastReview', () => {
    const a = card({ reps: 3, lastReview: T1 });
    const b = card({ reps: 3, lastReview: T2 });
    expect(mergeCard(a, b)).toEqual(mergeCard(b, a));
  });
});

describe('NFR-7 lessonProgress rule', () => {
  const a = lesson({
    completedParts: ['words', 'dialogue'],
    bestQuizScore: 70,
    completedAt: T3,
    updatedAt: T2,
  });
  const b = lesson({
    completedParts: ['dialogue', 'quiz'],
    bestQuizScore: 90,
    completedAt: T2,
    updatedAt: T3,
  });

  it('unions parts, keeps the higher score and the earlier completedAt', () => {
    const merged = mergeLessonProgress(a, b);
    expect([...merged.completedParts].sort()).toEqual([
      'dialogue',
      'quiz',
      'words',
    ]);
    expect(merged.bestQuizScore).toBe(90);
    expect(merged.completedAt).toBe(T2);
    expect(merged.updatedAt).toBe(T3);
  });

  it('is symmetric apart from part order', () => {
    const ab = mergeLessonProgress(a, b);
    const ba = mergeLessonProgress(b, a);
    expect({ ...ab, completedParts: [...ab.completedParts].sort() }).toEqual({
      ...ba,
      completedParts: [...ba.completedParts].sort(),
    });
  });

  it('keeps a completedAt that only one side has, and a number over null', () => {
    const none = lesson();
    const done = lesson({ completedAt: T2, bestQuizScore: 80 });
    for (const merged of [
      mergeLessonProgress(none, done),
      mergeLessonProgress(done, none),
    ]) {
      expect(merged.completedAt).toBe(T2);
      expect(merged.bestQuizScore).toBe(80);
    }
  });
});

describe('NFR-7 achievements, records, wordReports, settings rules', () => {
  it('achievements keep the earlier unlockedAt', () => {
    const x: AchievementRecord = { id: 'first', unlockedAt: T2, updatedAt: T2 };
    const y: AchievementRecord = { id: 'first', unlockedAt: T1, updatedAt: T3 };
    expect(mergeAchievement(x, y)).toEqual({
      id: 'first',
      unlockedAt: T1,
      updatedAt: T3,
    });
    expect(mergeAchievement(y, x)).toEqual({
      id: 'first',
      unlockedAt: T1,
      updatedAt: T3,
    });
  });

  it('records keep the higher value', () => {
    const x: PersonalRecord = { key: 'speed60', value: 12, updatedAt: T1 };
    const y: PersonalRecord = { key: 'speed60', value: 20, updatedAt: T2 };
    expect(mergeRecord(x, y).value).toBe(20);
    expect(mergeRecord(y, x).value).toBe(20);
  });

  it('wordReports resolve if either side resolved, in both directions', () => {
    const open = report({ resolved: false, updatedAt: T2 });
    const closed = report({ resolved: true, updatedAt: T1 });
    expect(mergeWordReport(open, closed).resolved).toBe(true);
    expect(mergeWordReport(closed, open).resolved).toBe(true);
    expect(mergeWordReport(report(), report()).resolved).toBe(false);
  });

  it('wordReports from both sides are unioned by id', () => {
    const { merged } = mergeAll(
      { wordReports: [report({ id: 'r1' })] },
      { wordReports: [report({ id: 'r2' })] },
    );
    expect(merged.wordReports.map((r) => r.id)).toEqual(['r1', 'r2']);
  });

  it('settings keep the newer updatedAt', () => {
    const x: SettingRecord = { key: 'dailyGoal', value: 10, updatedAt: T1 };
    const y: SettingRecord = { key: 'dailyGoal', value: 30, updatedAt: T2 };
    expect(mergeSetting(x, y)).toBe(y);
    expect(mergeSetting(y, x)).toBe(y);
  });
});

describe('NFR-7 mergeAll change report', () => {
  it('reports only rows that differ from local, by value and not by identity', () => {
    const local = {
      cards: [card({ wordId: 'w1' }), card({ wordId: 'w2', updatedAt: T3 })],
      lessonProgress: [lesson({ completedParts: ['words'] })],
      records: [{ key: 'speed60', value: 5, updatedAt: T1 }],
    };
    const incoming = {
      // equal copy of w1 (new object), older copy of w2, plus a new card
      cards: [
        card({ wordId: 'w1' }),
        card({ wordId: 'w2', updatedAt: T1 }),
        card({ wordId: 'w3' }),
      ],
      lessonProgress: [lesson({ completedParts: ['words'] })],
      records: [{ key: 'speed60', value: 9, updatedAt: T2 }],
    };
    const { merged, changed } = mergeAll(local, incoming);
    expect(changed.cards.map((c) => c.wordId)).toEqual(['w3']);
    expect(changed.lessonProgress).toEqual([]);
    expect(changed.records).toEqual([
      { key: 'speed60', value: 9, updatedAt: T2 },
    ]);
    expect(merged.cards.map((c) => c.wordId)).toEqual(['w1', 'w2', 'w3']);
  });

  it('never reports rows that exist only in local', () => {
    const { merged, changed } = mergeAll(
      { achievements: [{ id: 'a', unlockedAt: T1, updatedAt: T1 }] },
      {},
    );
    expect(merged.achievements).toHaveLength(1);
    expect(changed.achievements).toEqual([]);
  });

  it('reports nothing when both sides are equal', () => {
    const data = {
      settings: [{ key: 'k', value: true, updatedAt: T1 }],
      cards: [card()],
    };
    const { changed } = mergeAll(data, structuredClone(data));
    expect(Object.values(changed).every((rows) => rows.length === 0)).toBe(
      true,
    );
  });
});

describe('commutative rules', () => {
  function expectCommutative<T>(rule: (a: T, b: T) => T, a: T, b: T): void {
    expect(rule(a, b)).toEqual(rule(b, a));
  }

  it('reviewLogs: equal updatedAt but different rows', () => {
    const a = log('a', { rating: 1, xp: 1 });
    const b = log('a', { rating: 4, xp: 5 });
    expectCommutative(mergeReviewLog, a, b);
    expectCommutative(mergeReviewLog, a, log('a', { updatedAt: T2 }));
  });

  it('cards: equal updatedAt, reps and lastReview but different other fields', () => {
    const a = card({ stability: 1, difficulty: 5 });
    const b = card({ stability: 2, difficulty: 4 });
    expectCommutative(mergeCard, a, b);
    expect(mergeCard(a, b)).toEqual(a);
    expectCommutative(mergeCard, card({ lastReview: null }), b);
    expectCommutative(
      mergeCard,
      card({ lastReview: null, stability: 3 }),
      card({ lastReview: null, stability: 7 }),
    );
    expectCommutative(mergeCard, card({ reps: 2 }), card({ reps: 5 }));
    expectCommutative(mergeCard, card({ updatedAt: T2 }), card());
  });

  it('lessonProgress', () => {
    expectCommutative(
      mergeLessonProgress,
      lesson({ completedParts: ['b', 'a'], bestQuizScore: 5, completedAt: T2 }),
      lesson({ completedParts: ['c', 'a'], updatedAt: T2 }),
    );
  });

  it('achievements', () => {
    expectCommutative(
      mergeAchievement,
      { id: 'x', unlockedAt: T2, updatedAt: T1 },
      { id: 'x', unlockedAt: T1, updatedAt: T3 },
    );
  });

  it('records', () => {
    expectCommutative(
      mergeRecord,
      { key: 'k', value: 1, updatedAt: T1 },
      { key: 'k', value: 4, updatedAt: T1 },
    );
  });

  it('wordReports: equal updatedAt but different rows', () => {
    const a = report({ note: 'typo', resolved: true });
    const b = report({ note: 'wrong tone', resolved: false });
    expectCommutative(mergeWordReport, a, b);
    expect(mergeWordReport(a, b).resolved).toBe(true);
    expectCommutative(
      mergeWordReport,
      report({ updatedAt: '2026-01-01T00:00:00Z' }),
      report({ updatedAt: '2026-01-01T00:00:00.000Z', note: 'x' }),
    );
  });

  it('settings: equal updatedAt but different values', () => {
    const x: SettingRecord = { key: 'k', value: 10, updatedAt: T1 };
    const y: SettingRecord = { key: 'k', value: 30, updatedAt: T1 };
    expectCommutative(mergeSetting, x, y);
    expectCommutative(mergeSetting, x, { key: 'k', value: 'a', updatedAt: T1 });
  });
});

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
      item,
      ...rest,
    ]),
  );
}

describe('duplicate keys within one side', () => {
  it('give the same merged rows for every input order', () => {
    const cards = [
      card({ stability: 1 }),
      card({ stability: 2 }),
      card({ stability: 3, reps: 1 }),
      card({ updatedAt: T1, reps: 1, stability: 4 }),
    ];
    const reports = [
      report({ note: 'a', resolved: false }),
      report({ note: 'b', resolved: true }),
      report({ note: 'c', resolved: false }),
    ];
    const lessons = [
      lesson({ completedParts: ['b'], bestQuizScore: 3 }),
      lesson({ completedParts: ['a', 'c'], updatedAt: T2 }),
      lesson({ completedParts: ['b', 'd'], completedAt: T3 }),
    ];
    const settings: SettingRecord[] = [
      { key: 'k', value: 1, updatedAt: T1 },
      { key: 'k', value: 2, updatedAt: T1 },
      { key: 'k', value: 3, updatedAt: T1 },
    ];
    const baseline = mergeAll(
      { cards, wordReports: reports, lessonProgress: lessons, settings },
      {},
    ).merged;
    for (const [cs, rs, ls, ss] of [
      [
        permutations(cards),
        permutations(reports),
        permutations(lessons),
        permutations(settings),
      ],
    ] as const) {
      for (let i = 0; i < cs.length; i++) {
        const merged = mergeAll(
          {
            cards: cs[i],
            wordReports: rs[i % rs.length],
            lessonProgress: ls[i % ls.length],
            settings: ss[i % ss.length],
          },
          {},
        ).merged;
        expect(merged).toEqual(baseline);
      }
    }
    expect(baseline.wordReports[0]?.resolved).toBe(true);
    // Also when the duplicates sit on the incoming side.
    for (const perm of permutations(reports)) {
      expect(mergeAll({}, { wordReports: perm }).merged).toEqual(
        mergeAll({}, { wordReports: reports }).merged,
      );
    }
  });
});

describe('changed and toPush', () => {
  it('lists a field-wise lessonProgress merge that differs from both inputs in both', () => {
    const local = lesson({ completedParts: ['a'], bestQuizScore: 90 });
    const incoming = lesson({ completedParts: ['b'], bestQuizScore: 50 });
    const { changed, toPush } = mergeAll(
      { lessonProgress: [local] },
      { lessonProgress: [incoming] },
    );
    const expected = lesson({ completedParts: ['a', 'b'], bestQuizScore: 90 });
    expect(changed.lessonProgress).toEqual([expected]);
    expect(toPush.lessonProgress).toEqual([expected]);
  });

  it('treats rows that differ only in completedParts order as equal', () => {
    const { merged, changed, toPush } = mergeAll(
      { lessonProgress: [lesson({ completedParts: ['b', 'a'] })] },
      { lessonProgress: [lesson({ completedParts: ['a', 'b'] })] },
    );
    expect(changed.lessonProgress).toEqual([]);
    expect(toPush.lessonProgress).toEqual([]);
    expect(merged.lessonProgress[0]?.completedParts).toEqual(['a', 'b']);
    expect(
      mergeLessonProgress(
        lesson({ completedParts: ['b', 'a', 'a'] }),
        lesson({ completedParts: ['c'] }),
      ).completedParts,
    ).toEqual(['a', 'b', 'c']);
  });

  it('pushes local-only rows and merged rows that differ from incoming, not equal ones', () => {
    const { changed, toPush } = mergeAll(
      {
        cards: [
          card({ wordId: 'only-local' }),
          card({ wordId: 'newer-local', updatedAt: T3 }),
          card({ wordId: 'same' }),
          card({ wordId: 'newer-incoming', updatedAt: T1 }),
        ],
      },
      {
        cards: [
          card({ wordId: 'newer-local', updatedAt: T1 }),
          card({ wordId: 'same' }),
          card({ wordId: 'newer-incoming', updatedAt: T3 }),
          card({ wordId: 'only-incoming' }),
        ],
      },
    );
    expect(toPush.cards.map((c) => c.wordId)).toEqual([
      'only-local',
      'newer-local',
    ]);
    expect(changed.cards.map((c) => c.wordId)).toEqual([
      'newer-incoming',
      'only-incoming',
    ]);
  });

  it('ignores doubles that the server rounded to 15 significant digits', () => {
    const exact = card({ stability: 0.30000000000000004 });
    const rounded = card({ stability: 0.3 });
    const { changed, toPush } = mergeAll(
      { cards: [exact] },
      { cards: [rounded] },
    );
    expect(changed.cards).toEqual([]);
    expect(toPush.cards).toEqual([]);
    const other = mergeAll({ cards: [rounded] }, { cards: [exact] });
    expect(other.changed.cards).toEqual([]);
    expect(other.toPush.cards).toEqual([]);
  });
});

describe('convergence', () => {
  function table<T>(rows: T[], key: (r: T) => string): Map<string, T> {
    return new Map(rows.map((r) => [key(r), r]));
  }

  function applyPush(
    incoming: ProgressDataSet,
    toPush: ProgressDataSet,
  ): ProgressDataSet {
    const upsert = <T>(rows: T[], push: T[], key: (r: T) => string): T[] => [
      ...table([...rows, ...push], key).values(),
    ];
    return {
      cards: upsert(incoming.cards, toPush.cards, (r) => r.wordId),
      reviewLogs: upsert(incoming.reviewLogs, toPush.reviewLogs, (r) => r.id),
      lessonProgress: upsert(
        incoming.lessonProgress,
        toPush.lessonProgress,
        (r) => r.lessonId,
      ),
      achievements: upsert(
        incoming.achievements,
        toPush.achievements,
        (r) => r.id,
      ),
      records: upsert(incoming.records, toPush.records, (r) => r.key),
      wordReports: upsert(
        incoming.wordReports,
        toPush.wordReports,
        (r) => r.id,
      ),
      settings: upsert(incoming.settings, toPush.settings, (r) => r.key),
    };
  }

  it('merging again after both sides took their share yields nothing for every table', () => {
    const local: ProgressDataSet = {
      cards: [
        card({ wordId: 'a', stability: 1 }),
        card({ wordId: 'b', updatedAt: T3 }),
        card({ wordId: 'c' }),
      ],
      reviewLogs: [log('l1'), log('l2', { rating: 1 })],
      lessonProgress: [
        lesson({
          lessonId: 'x',
          completedParts: ['b', 'a'],
          bestQuizScore: 80,
        }),
        lesson({ lessonId: 'y', completedParts: ['z'] }),
      ],
      achievements: [{ id: 'a1', unlockedAt: T2, updatedAt: T2 }],
      records: [{ key: 'r', value: 9, updatedAt: T1 }],
      wordReports: [report({ id: 'r1', note: 'mine', resolved: true })],
      settings: [{ key: 's', value: 1, updatedAt: T1 }],
    };
    const incoming: ProgressDataSet = {
      cards: [
        card({ wordId: 'a', stability: 2 }),
        card({ wordId: 'b', updatedAt: T1 }),
        card({ wordId: 'd' }),
      ],
      reviewLogs: [log('l2', { rating: 4 }), log('l3')],
      lessonProgress: [
        lesson({ lessonId: 'x', completedParts: ['c'], completedAt: T2 }),
      ],
      achievements: [{ id: 'a1', unlockedAt: T1, updatedAt: T3 }],
      records: [{ key: 'r', value: 12, updatedAt: T2 }],
      wordReports: [report({ id: 'r1', note: 'theirs', resolved: false })],
      settings: [{ key: 's', value: 2, updatedAt: T1 }],
    };
    const first = mergeAll(local, incoming);
    const second = mergeAll(first.merged, applyPush(incoming, first.toPush));
    expect(second.changed).toEqual(emptyProgressDataSet());
    expect(second.toPush).toEqual(emptyProgressDataSet());
    // The other direction converges to the same rows.
    const reverse = mergeAll(incoming, local);
    const sortRows = (set: ProgressDataSet): string =>
      JSON.stringify(
        Object.entries(set).map(([name, rows]) => [
          name,
          (rows as object[])
            .map((row) => JSON.stringify(row, Object.keys(row).sort()))
            .sort(),
        ]),
      );
    expect(sortRows(reverse.merged)).toBe(sortRows(first.merged));
  });
});
