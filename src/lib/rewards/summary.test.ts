import { describe, expect, it } from 'vitest';
import { studyCalendar, weeklySummary, type SummaryLog } from './summary';

const HCM = 'Asia/Ho_Chi_Minh';
const PARIS = 'Europe/Paris';

function log(at: string, xp: number, wordId: string): SummaryLog {
  return { at, xp, wordId };
}

describe('studyCalendar (FR-9)', () => {
  it('FR-9: returns per-day XP and study flags for a range', () => {
    const logs = [
      log('2026-03-02T09:00:00+07:00', 10, 'a'),
      log('2026-03-02T21:00:00+07:00', 15, 'b'),
      log('2026-03-04T09:00:00+07:00', 5, 'a'),
      log('2026-03-10T09:00:00+07:00', 99, 'c'),
    ];
    expect(studyCalendar(logs, '2026-03-01', '2026-03-05', HCM)).toEqual([
      { date: '2026-03-01', xp: 0, studied: false },
      { date: '2026-03-02', xp: 25, studied: true },
      { date: '2026-03-03', xp: 0, studied: false },
      { date: '2026-03-04', xp: 5, studied: true },
      { date: '2026-03-05', xp: 0, studied: false },
    ]);
  });

  it('FR-9: a logged day with 0 XP is still a study day', () => {
    const logs = [log('2026-03-02T09:00:00+07:00', 0, 'a')];
    expect(studyCalendar(logs, '2026-03-02', '2026-03-02', HCM)).toEqual([
      { date: '2026-03-02', xp: 0, studied: true },
    ]);
  });

  it('FR-9: logs at 23:59 and 00:01 local time fall on different days', () => {
    const logs = [
      log('2026-03-02T23:59:00+07:00', 10, 'a'),
      log('2026-03-03T00:01:00+07:00', 20, 'a'),
    ];
    expect(studyCalendar(logs, '2026-03-02', '2026-03-03', HCM)).toEqual([
      { date: '2026-03-02', xp: 10, studied: true },
      { date: '2026-03-03', xp: 20, studied: true },
    ]);
  });

  it('FR-9: the same logs give each time zone its own day assignment', () => {
    // 18:30 UTC on 4 March is 01:30 on 5 March in Ho Chi Minh and 19:30 on 4 March in Paris.
    const logs = [log('2026-03-04T18:30:00Z', 10, 'a')];
    expect(studyCalendar(logs, '2026-03-04', '2026-03-05', HCM)).toEqual([
      { date: '2026-03-04', xp: 0, studied: false },
      { date: '2026-03-05', xp: 10, studied: true },
    ]);
    expect(studyCalendar(logs, '2026-03-04', '2026-03-05', PARIS)).toEqual([
      { date: '2026-03-04', xp: 10, studied: true },
      { date: '2026-03-05', xp: 0, studied: false },
    ]);
  });

  it('FR-9: steps over calendar dates across the Paris DST change', () => {
    const days = studyCalendar([], '2026-03-28', '2026-03-30', PARIS);
    expect(days.map((d) => d.date)).toEqual([
      '2026-03-28',
      '2026-03-29',
      '2026-03-30',
    ]);
  });

  it('FR-9: an inverted range is empty', () => {
    expect(studyCalendar([], '2026-03-05', '2026-03-01', HCM)).toEqual([]);
  });
});

describe('weeklySummary (FR-9)', () => {
  // Week Monday 2026-03-02 .. Sunday 2026-03-08.
  const logs: SummaryLog[] = [
    // Before the week: word "old" first seen here, so it is not new this week.
    log('2026-03-01T20:00:00+07:00', 10, 'old'),
    // In the week.
    log('2026-03-02T08:00:00+07:00', 10, 'old'),
    log('2026-03-02T08:05:00+07:00', 10, 'w1'),
    log('2026-03-02T08:10:00+07:00', 15, 'w2'),
    log('2026-03-04T08:00:00+07:00', 10, 'w1'),
    log('2026-03-08T23:59:00+07:00', 5, 'w3'),
    // After the week.
    log('2026-03-09T00:01:00+07:00', 50, 'w4'),
  ];

  it('FR-9: counts new words, XP and study days of the current week only', () => {
    expect(
      weeklySummary(logs, new Date('2026-03-04T12:00:00+07:00'), HCM),
    ).toEqual({
      weekStart: '2026-03-02',
      weekEnd: '2026-03-08',
      newWords: 3,
      xp: 50,
      studyDays: 3,
    });
  });

  it('FR-9: gives the same week from any day of it, Monday to Sunday', () => {
    const monday = weeklySummary(
      logs,
      new Date('2026-03-02T00:00:30+07:00'),
      HCM,
    );
    const sunday = weeklySummary(
      logs,
      new Date('2026-03-08T23:59:30+07:00'),
      HCM,
    );
    expect(monday).toEqual(sunday);
    expect(monday.weekStart).toBe('2026-03-02');
  });

  it('FR-9: the next week starts on Monday with its own words', () => {
    expect(
      weeklySummary(logs, new Date('2026-03-09T12:00:00+07:00'), HCM),
    ).toEqual({
      weekStart: '2026-03-09',
      weekEnd: '2026-03-15',
      newWords: 1,
      xp: 50,
      studyDays: 1,
    });
  });

  it('FR-9: uses the earliest log of a word even when logs are unordered', () => {
    const unordered = [
      log('2026-03-04T08:00:00+07:00', 10, 'x'),
      log('2026-02-20T08:00:00+07:00', 10, 'x'),
    ];
    const summary = weeklySummary(
      unordered,
      new Date('2026-03-04T12:00:00+07:00'),
      HCM,
    );
    expect(summary.newWords).toBe(0);
    expect(summary.studyDays).toBe(1);
  });

  it('FR-9: an empty week gives zeros', () => {
    expect(
      weeklySummary([], new Date('2026-03-04T12:00:00+07:00'), HCM),
    ).toEqual({
      weekStart: '2026-03-02',
      weekEnd: '2026-03-08',
      newWords: 0,
      xp: 0,
      studyDays: 0,
    });
  });

  it('FR-9: the week boundary follows the time zone', () => {
    // Sunday 8 March 23:30 UTC is already Monday 9 March 00:30 in Paris (UTC+1).
    const edge = [log('2026-03-08T23:30:00Z', 10, 'e')];
    const now = new Date('2026-03-08T12:00:00Z');
    expect(weeklySummary(edge, now, PARIS).xp).toBe(0);
    expect(weeklySummary(edge, now, 'UTC').xp).toBe(10);
  });
});
