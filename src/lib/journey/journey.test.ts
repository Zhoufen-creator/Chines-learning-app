import { describe, expect, it } from 'vitest';
import {
  buildJourneyStops,
  getLessonStatus,
  getRecommendedLessonId,
  type JourneyLesson,
  type JourneyProgress,
} from './index';

const lesson: JourneyLesson = {
  id: 'h1-l01',
  order: 1,
  wordIds: ['h1-0001', 'h1-0002'],
};

function progress(
  lessonId: string,
  patch: Partial<JourneyProgress> = {},
): JourneyProgress {
  return { lessonId, completedParts: [], completedAt: null, ...patch };
}

describe('FR-1: getLessonStatus', () => {
  it('FR-1: is not started without progress and cards', () => {
    expect(getLessonStatus(lesson, undefined, [])).toBe('not-started');
    expect(getLessonStatus(lesson, progress(lesson.id), [])).toBe(
      'not-started',
    );
  });

  it('FR-1: is completed when completedAt is set', () => {
    const done = progress(lesson.id, { completedAt: '2026-01-01T00:00:00Z' });
    expect(getLessonStatus(lesson, done, [])).toBe('completed');
    expect(getLessonStatus(lesson, done, [{ wordId: 'h1-0001' }])).toBe(
      'completed',
    );
  });

  it('FR-1: is in progress when any part is completed', () => {
    const started = progress(lesson.id, { completedParts: ['words'] });
    expect(getLessonStatus(lesson, started, [])).toBe('in-progress');
  });

  it('FR-1: is in progress when any word of the lesson has a card', () => {
    expect(getLessonStatus(lesson, undefined, [{ wordId: 'h1-0002' }])).toBe(
      'in-progress',
    );
  });

  it('FR-1: ignores cards of words from other lessons', () => {
    expect(getLessonStatus(lesson, undefined, [{ wordId: 'h1-0099' }])).toBe(
      'not-started',
    );
  });
});

describe('FR-1: recommended lesson', () => {
  it('FR-1: is the first not-completed lesson in order', () => {
    expect(
      getRecommendedLessonId([
        { lessonId: 'a', status: 'completed' },
        { lessonId: 'b', status: 'in-progress' },
        { lessonId: 'c', status: 'not-started' },
      ]),
    ).toBe('b');
    expect(
      getRecommendedLessonId([
        { lessonId: 'a', status: 'completed' },
        { lessonId: 'b', status: 'not-started' },
      ]),
    ).toBe('b');
  });

  it('FR-1: is null when every lesson is completed or there are none', () => {
    expect(
      getRecommendedLessonId([{ lessonId: 'a', status: 'completed' }]),
    ).toBeNull();
    expect(getRecommendedLessonId([])).toBeNull();
  });

  it('FR-1: buildJourneyStops sorts by order and marks one next stop', () => {
    const lessons: JourneyLesson[] = [
      { id: 'h1-l03', order: 3, wordIds: ['h1-0005'] },
      { id: 'h1-l01', order: 1, wordIds: ['h1-0001'] },
      { id: 'h1-l02', order: 2, wordIds: ['h1-0003'] },
    ];
    const stops = buildJourneyStops(
      lessons,
      [progress('h1-l01', { completedAt: '2026-01-01T00:00:00Z' })],
      [{ wordId: 'h1-0005' }],
    );
    expect(stops.map((s) => s.lesson.id)).toEqual([
      'h1-l01',
      'h1-l02',
      'h1-l03',
    ]);
    expect(stops.map((s) => s.status)).toEqual([
      'completed',
      'not-started',
      'in-progress',
    ]);
    expect(stops.map((s) => s.isNext)).toEqual([false, true, false]);
  });
});
