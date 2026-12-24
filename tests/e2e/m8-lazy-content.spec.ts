import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

// With the service worker blocked, the offline warm-up cannot hide page requests.
test.use({ serviceWorkers: 'block' });

const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const BUNDLE = /\/content\/hsk[123]\.json$/;

/** Names of the content files the page requests, e.g. "hsk1.json". */
function trackContentRequests(page: Page): string[] {
  const files: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/content/')) {
      files.push(url.pathname.slice('/content/'.length));
    }
  });
  return files;
}

test('NFR-2: a new learner on Today and Progress loads no level bundle', async ({
  page,
}) => {
  const files = trackContentRequests(page);

  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: vi.pages.today.title }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: vi.pages.today.continueLink }),
  ).toBeVisible();

  await page.goto('/tien-do');
  await expect(
    page.getByRole('heading', { level: 1, name: vi.pages.progress.title }),
  ).toBeVisible();
  await expect(page.getByTestId('mastered-level-1')).toContainText(
    `${vi.pages.progress.masteredOf}`,
  );

  expect(files).toContain('lessons.json');
  expect(files.filter((file) => BUNDLE.test(`/content/${file}`))).toEqual([]);
});

test('NFR-2: opening lesson 1 loads the HSK 1 bundle and no other level', async ({
  page,
}) => {
  const files = trackContentRequests(page);

  await page.goto('/bai/h1-l01');
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();

  // The title comes from lessons.json; the bundle request follows it.
  await expect.poll(() => files).toContain('hsk1.json');
  expect(files).not.toContain('hsk2.json');
  expect(files).not.toContain('hsk3.json');
});
