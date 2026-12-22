/** Pure helpers for the journey map (FR-1). No React, no storage. */

export type LessonStatus = 'not-started' | 'in-progress' | 'completed';

/** The part of a lesson the journey needs. */
export interface JourneyLesson {
  id: string;
  order: number;
  wordIds: readonly string[];
}

/** The part of a lesson progress record the journey needs. */
export interface JourneyProgress {
  lessonId: string;
  completedParts: readonly string[];
  completedAt: string | null;
}

/** The part of a card record the journey needs. */
export interface JourneyCard {
  wordId: string;
}

export interface JourneyStop<L extends JourneyLesson = JourneyLesson> {
  lesson: L;
  status: LessonStatus;
  /** True for the recommended next stop (the first lesson not completed). */
  isNext: boolean;
}

/**
 * Completed when `completedAt` is set; in progress when any part is done or
 * any word of the lesson already has a card; otherwise not started.
 */
export function getLessonStatus(
  lesson: Pick<JourneyLesson, 'wordIds'>,
  progress: Pick<JourneyProgress, 'completedParts' | 'completedAt'> | undefined,
  cards: readonly JourneyCard[],
): LessonStatus {
  if (progress?.completedAt) return 'completed';
  if (progress && progress.completedParts.length > 0) return 'in-progress';
  const wordIds = new Set(lesson.wordIds);
  if (cards.some((card) => wordIds.has(card.wordId))) return 'in-progress';
  return 'not-started';
}

/** Id of the first lesson (in the given order) that is not completed, or null. */
export function getRecommendedLessonId(
  stops: readonly { lessonId: string; status: LessonStatus }[],
): string | null {
  return stops.find((stop) => stop.status !== 'completed')?.lessonId ?? null;
}

/** Stops of one level in lesson order, with status and the highlighted next stop. */
export function buildJourneyStops<L extends JourneyLesson>(
  lessons: readonly L[],
  progress: readonly JourneyProgress[],
  cards: readonly JourneyCard[],
): JourneyStop<L>[] {
  const progressByLesson = new Map(progress.map((p) => [p.lessonId, p]));
  const ordered = [...lessons].sort((a, b) => a.order - b.order);
  const withStatus = ordered.map((lesson) => ({
    lesson,
    status: getLessonStatus(lesson, progressByLesson.get(lesson.id), cards),
  }));
  const nextId = getRecommendedLessonId(
    withStatus.map((s) => ({ lessonId: s.lesson.id, status: s.status })),
  );
  return withStatus.map((s) => ({ ...s, isNext: s.lesson.id === nextId }));
}
