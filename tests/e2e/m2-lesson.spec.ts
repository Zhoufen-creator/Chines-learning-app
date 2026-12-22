import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

const LESSON_ID = 'h1-l01';
const LESSON_PATH = `/bai/${LESSON_ID}`;
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
/** Lesson 1 has 24 words, so three stages of 8; a stage never exceeds 8 cards. */
const MAX_CARDS_PER_STAGE = 8;

const journeyText = vi.pages.journey;
const lessonText = vi.pages.lesson;
const flashcardText = vi.games.flashcard;

function lessonStop(page: Page): Locator {
  return page.getByRole('link', { name: new RegExp(LESSON_TITLE) });
}

function stageLabel(page: Page, index: number, total: number): Locator {
  return page.getByText(`${lessonText.stage} ${index}/${total}`, {
    exact: true,
  });
}

async function cardsLeft(page: Page): Promise<number> {
  const status = page.getByText(`${lessonText.cardsLeft}:`);
  await expect(status).toBeVisible();
  const text = (await status.textContent()) ?? '';
  const count = Number(text.split(':')[1]?.trim());
  if (!Number.isInteger(count)) throw new Error(`Bad cards left: ${text}`);
  return count;
}

/** Flips and grades every card Nhớ until the stage summary appears. */
async function studyStage(page: Page, useKeyboard: boolean): Promise<void> {
  const summary = page.getByRole('region', { name: lessonText.summary.title });
  const flip = page.getByRole('button', { name: flashcardText.flip });
  const good = page.getByRole('button', {
    name: flashcardText.grades.good,
    exact: true,
  });

  let left = await cardsLeft(page);
  expect(left).toBeGreaterThanOrEqual(1);
  expect(left).toBeLessThanOrEqual(MAX_CARDS_PER_STAGE);

  for (let i = 0; i < MAX_CARDS_PER_STAGE; i++) {
    await expect(flip).toBeVisible();
    if (useKeyboard) {
      await page.keyboard.press('Space');
      await expect(good).toBeVisible();
      await page.keyboard.press('3');
    } else {
      await flip.click();
      await good.click();
    }
    if (left === 1) break;
    left -= 1;
    await expect(
      page.getByText(`${lessonText.cardsLeft}: ${left}`, { exact: true }),
    ).toBeVisible();
  }
  await expect(summary).toBeVisible();
}

test('FR-2 FR-3: study the first New Words stage and keep progress after reload', async ({
  page,
}) => {
  const supabaseRequests: string[] = [];
  page.on('request', (request) => {
    if (/supabase/i.test(new URL(request.url()).hostname)) {
      supabaseRequests.push(request.url());
    }
  });

  // Open the journey map and pick HSK 1.
  await page.goto('/');
  await page
    .getByRole('navigation')
    .getByRole('link', { name: vi.nav.journey, exact: true })
    .click();
  await expect(page).toHaveURL(/\/hanh-trinh\/1$/);
  await page
    .getByRole('list', { name: journeyText.tabsLabel })
    .getByRole('link', { name: new RegExp(`${journeyText.levelLabel} 1`) })
    .click();
  await expect(page).toHaveURL(/\/hanh-trinh\/1$/);

  // Lesson 1 starts as not started.
  const stop = lessonStop(page);
  await expect(stop).toBeVisible();
  await expect(stop).toContainText(
    `${journeyText.statusLabel}: ${journeyText.status['not-started']}`,
  );

  // Open lesson 1: the first stage of the New Words part.
  await stop.click();
  await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}$`));
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();
  const stageText = await page
    .getByText(new RegExp(`^${lessonText.stage} 1/\\d+$`))
    .textContent();
  const total = Number(stageText?.split('/')[1]);
  expect(total).toBeGreaterThanOrEqual(2);

  // Study every card of stage 1 with the keyboard (Space, then 3 for Nhớ).
  await studyStage(page, true);
  await expect(stageLabel(page, 1, total)).toBeVisible();
  await expect(
    page.getByRole('region', { name: lessonText.summary.title }),
  ).toContainText(`${MAX_CARDS_PER_STAGE}/${MAX_CARDS_PER_STAGE}`);
  await expect(
    page.getByRole('button', { name: lessonText.summary.nextStage }),
  ).toBeVisible();

  // Reload on the lesson page: stage 1 is not offered again.
  await page.reload();
  await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}$`));
  await expect(stageLabel(page, 2, total)).toBeVisible();
  await expect(stageLabel(page, 1, total)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: flashcardText.flip }),
  ).toBeVisible();

  // Reload on the map: lesson 1 is in progress, not done and not new.
  await page
    .getByRole('navigation')
    .getByRole('link', { name: vi.nav.journey, exact: true })
    .click();
  await expect(page).toHaveURL(/\/hanh-trinh\/1$/);
  await page.reload();
  const reloadedStop = lessonStop(page);
  await expect(reloadedStop).toContainText(
    `${journeyText.statusLabel}: ${journeyText.status['in-progress']}`,
  );
  await expect(reloadedStop).not.toContainText(journeyText.status.completed);
  await expect(reloadedStop).not.toContainText(
    journeyText.status['not-started'],
  );

  // Reopening the lesson from the map still skips the finished stage.
  await reloadedStop.click();
  await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}$`));
  await expect(stageLabel(page, 2, total)).toBeVisible();

  // Stage 2 works with mouse clicks and its progress is kept too.
  await studyStage(page, false);
  await page.reload();
  await expect(stageLabel(page, 3, total)).toBeVisible();

  expect(supabaseRequests).toEqual([]);
});
