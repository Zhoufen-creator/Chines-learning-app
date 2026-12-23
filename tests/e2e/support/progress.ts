import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { vi } from '../../../src/i18n/vi';
import { answerCurrentQuestion, type AnswerContext } from './solvers';

const lessonText = vi.pages.lesson;

/** Where the New Words part of a lesson stands on one device. */
export type LessonView =
  { kind: 'open'; stage: number; total: number } | { kind: 'done' };

/** How many stages are finished: the stage before the open one, or everything when done. */
export function stagesDone(view: LessonView): number {
  return view.kind === 'done' ? Number.POSITIVE_INFINITY : view.stage - 1;
}

/** Ids of the HSK 1 lessons, in order, from the built content. */
export async function loadLessonIds(
  request: APIRequestContext,
): Promise<string[]> {
  const response = await request.get('/content/hsk1.json');
  if (!response.ok()) throw new Error('Cannot load /content/hsk1.json');
  const content = (await response.json()) as { lessons: { id: string }[] };
  return content.lessons.map((lesson) => lesson.id);
}

/** Opens a lesson and reads which New Words stage it offers, or that all are done. */
export async function lessonView(
  page: Page,
  lessonId: string,
): Promise<LessonView> {
  await page.goto(`/bai/${lessonId}`);
  const stage = page.getByText(new RegExp(`^${lessonText.stage} \\d+/\\d+$`));
  const allDone = page.getByText(lessonText.allDone, { exact: true });
  await expect(stage.or(allDone)).toBeVisible();
  if (await allDone.isVisible()) return { kind: 'done' };
  const [position = '', total = ''] = (
    ((await stage.textContent()) ?? '').split(' ').pop() ?? ''
  ).split('/');
  return { kind: 'open', stage: Number(position), total: Number(total) };
}

/** The first lesson whose New Words part still has a stage to study, on the signed-in account. */
export async function findOpenLesson(
  page: Page,
  lessonIds: readonly string[],
): Promise<string> {
  for (const id of lessonIds) {
    if ((await lessonView(page, id)).kind === 'open') return id;
  }
  throw new Error(
    'Every New Words stage of this local account is done. Reset the local database: npm run db:reset',
  );
}

/**
 * Studies every card of the open stage on the lesson page, grading each Nhớ with the m2 solver,
 * and waits for the stage summary. Returns the number of cards.
 */
export async function studyOpenStage(page: Page): Promise<number> {
  const counter = page.getByText(`${lessonText.cardsLeft}:`);
  await expect(counter).toBeVisible();
  const size = Number(((await counter.textContent()) ?? '').split(':')[1]);
  expect(size).toBeGreaterThanOrEqual(1);
  const context: AnswerContext = {
    words: new Map(),
    sentences: [],
    spoken: { count: 0 },
  };

  for (let left = size; left >= 1; left--) {
    await answerCurrentQuestion(page, context);
    if (left > 1) {
      await expect(
        page.getByText(`${lessonText.cardsLeft}: ${left - 1}`, { exact: true }),
      ).toBeVisible();
    }
  }
  await expect(
    page.getByRole('region', { name: lessonText.summary.title }),
  ).toBeVisible();
  return size;
}

/** The total XP shown on the Today page (opens the page, so it reads the stored data). */
export async function totalXp(page: Page): Promise<number> {
  await page.goto('/');
  const value = page.getByTestId('today-total-xp');
  await expect(value).toHaveText(/^\d+$/);
  return Number(await value.textContent());
}

/**
 * Reloads the Today page until the total XP equals the expected value, which covers the time a
 * pull from the server needs. Returns when it matches; the assertion fails after the timeout.
 */
export async function expectTotalXpEventually(
  page: Page,
  expected: number,
  timeoutMs = 45_000,
): Promise<void> {
  await expect
    .poll(() => totalXp(page), { timeout: timeoutMs, intervals: [500, 1000] })
    .toBe(expected);
}
