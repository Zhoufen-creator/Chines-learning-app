import { describe, expect, it } from 'vitest';
import { computeStreak, dateKeyOf, dayNumber, weekStartOf } from './streak';

const HCM = 'Asia/Ho_Chi_Minh';
const PARIS = 'Europe/Paris';

/** A log at local noon in Ho Chi Minh (UTC+7) on the given date. */
function noon(date: string): { at: string } {
  return { at: `${date}T12:00:00+07:00` };
}

function at(now: string): Date {
  return new Date(`${now}T12:00:00+07:00`);
}

// Week Monday 2026-03-02 .. Sunday 2026-03-08; the week before starts 2026-02-23.
describe('day helpers', () => {
  it('maps date keys to day numbers and back, and finds the Monday', () => {
    expect(dateKeyOf(dayNumber('2026-03-02'))).toBe('2026-03-02');
    expect(dayNumber('2026-03-03') - dayNumber('2026-03-02')).toBe(1);
    expect(dateKeyOf(weekStartOf(dayNumber('2026-03-02')))).toBe('2026-03-02');
    expect(dateKeyOf(weekStartOf(dayNumber('2026-03-08')))).toBe('2026-03-02');
    expect(dateKeyOf(weekStartOf(dayNumber('2026-03-09')))).toBe('2026-03-09');
  });
});

describe('computeStreak (FR-9)', () => {
  it('FR-9: no logs means no streak', () => {
    expect(computeStreak([], at('2026-03-04'), HCM)).toEqual({
      current: 0,
      restDaysUsed: 0,
      longest: 0,
    });
  });

  it('FR-9: consecutive study days give the matching streak', () => {
    const logs = [noon('2026-03-02'), noon('2026-03-03'), noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-04'), HCM)).toEqual({
      current: 3,
      restDaysUsed: 0,
      longest: 3,
    });
  });

  it('FR-9: several logs on one day count as one study day', () => {
    const logs = [noon('2026-03-03'), noon('2026-03-03'), noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-04'), HCM).current).toBe(2);
  });

  it('FR-9: today without a log keeps yesterday streak', () => {
    const logs = [noon('2026-03-02'), noon('2026-03-03'), noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-05'), HCM).current).toBe(3);
  });

  it('FR-9: two empty days in a row break the streak', () => {
    const logs = [noon('2026-03-02'), noon('2026-03-03')];
    // Today (Fri) has no log yet; Thu and Wed are both empty in the same week.
    expect(computeStreak(logs, at('2026-03-06'), HCM).current).toBe(0);
  });

  it('FR-9: one empty day in a Monday-Sunday week is filled as a rest day', () => {
    const logs = [noon('2026-03-02'), noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-04'), HCM)).toEqual({
      current: 2,
      restDaysUsed: 1,
      longest: 2,
    });
  });

  it('FR-9: a second empty day in the same week breaks the streak', () => {
    // Mon study, Tue + Wed empty, Thu study.
    const logs = [noon('2026-03-02'), noon('2026-03-05')];
    expect(computeStreak(logs, at('2026-03-05'), HCM)).toEqual({
      current: 1,
      restDaysUsed: 0,
      longest: 1,
    });
  });

  it('FR-9: an empty today does not use up the rest day', () => {
    // Mon, Wed, Thu studied; Tue is the rest day; Fri (today) has no log yet.
    const logs = [noon('2026-03-02'), noon('2026-03-04'), noon('2026-03-05')];
    expect(computeStreak(logs, at('2026-03-06'), HCM)).toEqual({
      current: 3,
      restDaysUsed: 1,
      longest: 3,
    });
  });

  it('FR-9: the rest day is allowed once in each week', () => {
    // Sat 02-28 study, Sun 03-01 empty (rest of previous week), Mon 03-02 study, Tue empty (rest of this week), Wed study.
    const logs = [noon('2026-02-28'), noon('2026-03-02'), noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-04'), HCM)).toEqual({
      current: 3,
      restDaysUsed: 2,
      longest: 3,
    });
  });

  it('FR-9: a rest day never ends a chain', () => {
    // Only Wed studied; Tue empty would be a rest day but nothing lies before it.
    const info = computeStreak([noon('2026-03-04')], at('2026-03-04'), HCM);
    expect(info).toEqual({ current: 1, restDaysUsed: 0, longest: 1 });
  });

  it('FR-9: longest streak is found in older logs', () => {
    const logs = [
      noon('2026-02-02'),
      noon('2026-02-03'),
      noon('2026-02-04'),
      noon('2026-02-05'),
      noon('2026-03-04'),
    ];
    expect(computeStreak(logs, at('2026-03-04'), HCM)).toEqual({
      current: 1,
      restDaysUsed: 0,
      longest: 4,
    });
  });

  it('FR-9: logs at 23:59 and 00:01 local time count as two different days', () => {
    const logs = [
      { at: '2026-03-03T23:59:00+07:00' },
      { at: '2026-03-04T00:01:00+07:00' },
    ];
    expect(computeStreak(logs, at('2026-03-04'), HCM).current).toBe(2);
    // Same two minutes inside one day are one study day.
    const sameDay = [
      { at: '2026-03-03T23:58:00+07:00' },
      { at: '2026-03-03T23:59:00+07:00' },
    ];
    expect(computeStreak(sameDay, at('2026-03-03'), HCM).current).toBe(1);
  });

  it('FR-9: the same logs give each time zone its own day assignment', () => {
    // 18:30 UTC on 4 March: 01:30 on 5 March in Ho Chi Minh, 19:30 on 4 March in Paris.
    const logs = [
      { at: '2026-03-04T18:30:00Z' },
      { at: '2026-03-03T10:00:00Z' },
    ];
    const now = new Date('2026-03-04T18:45:00Z');
    // Ho Chi Minh: logs on 5 March (today) and 3 March; 4 March is a rest day.
    expect(computeStreak(logs, now, HCM)).toEqual({
      current: 2,
      restDaysUsed: 1,
      longest: 2,
    });
    // Paris: logs on 4 March (today) and 3 March, consecutive.
    expect(computeStreak(logs, now, PARIS)).toEqual({
      current: 2,
      restDaysUsed: 0,
      longest: 2,
    });
  });

  it('FR-9: counts consecutive days across the Paris DST change', () => {
    // 28 Mar 2026 23:30 CET, 29 Mar (clocks go forward) 00:30 CET, 30 Mar 23:30 CEST.
    const logs = [
      { at: '2026-03-28T22:30:00Z' },
      { at: '2026-03-28T23:30:00Z' },
      { at: '2026-03-30T21:30:00Z' },
    ];
    const now = new Date('2026-03-30T21:45:00Z');
    expect(computeStreak(logs, now, PARIS)).toEqual({
      current: 3,
      restDaysUsed: 0,
      longest: 3,
    });
  });

  it('FR-9: ignores logs with an invalid time', () => {
    const logs = [{ at: 'not a date' }, noon('2026-03-04')];
    expect(computeStreak(logs, at('2026-03-04'), HCM).current).toBe(1);
  });
});
