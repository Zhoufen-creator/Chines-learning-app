import { expect, test } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

const LESSON_PATH = '/bai/h1-l01';
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const JOURNEY_PATH = '/hanh-trinh/1';
const CONTENT_URL = '/content/hsk1.json';

const journeyText = vi.pages.journey;
const lessonText = vi.pages.lesson;
const flashcardText = vi.games.flashcard;

test('FR-14: the journey and lesson 1 open offline after one online visit', async ({
  page,
  context,
}) => {
  // Online visit: the journey, then lesson 1.
  await page.goto(JOURNEY_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: journeyText.title }),
  ).toBeVisible();
  const stop = page.getByRole('link', { name: new RegExp(LESSON_TITLE) });
  await expect(stop).toBeVisible();
  // The service worker takes control of the journey page, which then warms
  // the content cache.
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(async (url) => {
          if ((await caches.keys()).length === 0) return false;
          return (await caches.match(url)) !== undefined;
        }, CONTENT_URL),
      { timeout: 20_000 },
    )
    .toBe(true);

  // Lesson 1 is visited online too.
  await page.goto(LESSON_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();

  // Offline: lesson 1 reloads from the cache.
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();
  await expect(
    page.getByText(new RegExp(`^${lessonText.stage} 1/\\d+$`)),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: flashcardText.flip }),
  ).toBeVisible();

  // The journey opens offline too, and still lists lesson 1.
  await page.goto(JOURNEY_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: journeyText.title }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: new RegExp(LESSON_TITLE) }),
  ).toBeVisible();
});
