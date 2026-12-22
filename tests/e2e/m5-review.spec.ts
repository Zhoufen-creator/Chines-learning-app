import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  answerCurrentQuestion,
  flashcardText,
  loadLessonWordsByHanzi,
  loadSentences,
  type AnswerContext,
  type ContentWord,
  type GameName,
} from './support/solvers';
import {
  getSpokenUtterances,
  installSpeechWithVoice,
} from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LESSON_PATH = `/bai/${LESSON_ID}`;
const REVIEW_PATH = '/on-tap';
const START_TIME = new Date('2026-03-10T09:00:00');
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
/** A little more than the 60 seconds of the challenge. */
const PAST_CHALLENGE_MS = 61_000;
const SPEED_ANSWERS = 3;

const lessonText = vi.pages.lesson;
const reviewText = vi.pages.review;
const speedText = vi.games.speed;
const progressText = vi.pages.progress;

/** Records every request that goes to a Supabase host. */
function trackSupabase(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (request) => {
    if (/supabase/i.test(new URL(request.url()).hostname)) {
      urls.push(request.url());
    }
  });
  return urls;
}

/** Studies every card of the open New Words stage; returns its size. */
async function studyStage(page: Page): Promise<number> {
  const summary = page.getByRole('region', { name: lessonText.summary.title });
  const flip = page.getByRole('button', { name: flashcardText.flip });
  const good = page.getByRole('button', {
    name: flashcardText.grades.good,
    exact: true,
  });
  const counter = page.getByText(`${lessonText.cardsLeft}:`);
  await expect(counter).toBeVisible();
  const size = Number(((await counter.textContent()) ?? '').split(':')[1]);
  expect(size).toBeGreaterThanOrEqual(4);

  for (let left = size; left >= 1; left--) {
    await expect(flip).toBeVisible();
    await page.keyboard.press('Space');
    await expect(good).toBeVisible();
    await page.keyboard.press('3');
    if (left > 1) {
      await expect(
        page.getByText(`${lessonText.cardsLeft}: ${left - 1}`, { exact: true }),
      ).toBeVisible();
    }
  }
  await expect(summary).toBeVisible();
  return size;
}

function dueSection(page: Page): Locator {
  return page.getByRole('region', { name: reviewText.due.title });
}

async function expectTodayDue(page: Page, count: number): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('today-due')).toHaveText(String(count));
}

/** Text of the `dd` that follows the `dt` with this exact label. */
function valueOf(scope: Locator, label: string): Locator {
  return scope
    .getByText(label, { exact: true })
    .locator('xpath=following-sibling::dd');
}

/**
 * Answers the speed question on screen with the right meaning, then waits for
 * the next word. Returns the word that was answered.
 */
async function answerSpeedQuestion(
  page: Page,
  words: ReadonlyMap<string, ContentWord>,
): Promise<string> {
  const section = page.getByRole('region', {
    name: speedText.title,
    exact: true,
  });
  const hanziLocator = section.locator('p[lang="zh-Hans"]');
  await expect(hanziLocator).toBeVisible();
  const hanzi = ((await hanziLocator.textContent()) ?? '').trim();
  const meaning = words.get(hanzi)?.meaningVi[0];
  if (meaning === undefined) throw new Error(`${hanzi} is not a lesson word`);
  const choices = (
    await section
      .getByRole('group', { name: speedText.choicesLabel })
      .getByRole('button')
      .allTextContents()
  ).map((c) => c.trim().replace(/^\d/, '').trim());
  const index = choices.indexOf(meaning.trim());
  expect(index).toBeGreaterThanOrEqual(0);
  await page.keyboard.press(String(index + 1));
  // The same word is never asked twice in a row.
  await expect(hanziLocator).not.toHaveText(hanzi);
  return hanzi;
}

test.describe('M5 Review and 60-second challenge', () => {
  test('FR-4 FR-9: due words appear after time passes, the session can be finished and the 60-second challenge ends with a personal best', async ({
    page,
    request,
  }) => {
    const supabaseRequests = trackSupabase(page);
    // Fake time must be in place before the app first reads the clock.
    await page.clock.install({ time: START_TIME });
    await installSpeechWithVoice(page);
    const words = await loadLessonWordsByHanzi(request, LESSON_ID);
    const context: AnswerContext = {
      words,
      sentences: await loadSentences(request),
      spoken: { count: 0 },
    };

    // --- Study the first New Words stage.
    await page.goto(LESSON_PATH);
    const stageSize = await studyStage(page);

    // Nothing is due yet: the next review of each card is still ahead.
    await expectTodayDue(page, 0);
    await page.goto(REVIEW_PATH);
    await expect(page.getByText(reviewText.due.empty)).toBeVisible();
    await expect(
      page.getByRole('button', { name: reviewText.due.start }),
    ).toHaveCount(0);
    await expect(page.getByText(speedText.noPool)).toHaveCount(0);

    // --- Two days later every studied word is due.
    await page.clock.fastForward(TWO_DAYS_MS);
    await expectTodayDue(page, stageSize);
    await page.goto(REVIEW_PATH);
    await expect(dueSection(page)).toContainText(
      `${reviewText.due.count}: ${stageSize}`,
    );
    context.spoken.count = (await getSpokenUtterances(page)).length;
    await page.getByRole('button', { name: reviewText.due.start }).click();

    const counter = page.getByText(
      new RegExp(`^${reviewText.due.questionsLeft}: \\d+$`),
    );
    await expect(counter).toBeVisible();
    const total = Number(((await counter.textContent()) ?? '').split(':')[1]);
    expect(total).toBeGreaterThanOrEqual(stageSize);

    const games = new Set<GameName>();
    for (let left = total; left >= 1; left--) {
      await expect(
        page.getByText(`${reviewText.due.questionsLeft}: ${left}`, {
          exact: true,
        }),
      ).toBeVisible();
      games.add(await answerCurrentQuestion(page, context, 'right'));
    }
    // More than flashcards were asked (hanviet, match or the listening games).
    expect(games.size).toBeGreaterThanOrEqual(2);

    const summary = page.getByRole('region', {
      name: reviewText.summary.title,
    });
    await expect(summary).toBeVisible();
    await expect(valueOf(summary, reviewText.summary.studied)).toHaveText(
      String(stageSize),
    );
    await expect(valueOf(summary, reviewText.summary.correct)).toHaveText(
      `${stageSize}/${stageSize}`,
    );
    const xp = Number(
      (
        (await valueOf(summary, reviewText.summary.xp).textContent()) ?? ''
      ).replace('+', ''),
    );
    expect(xp).toBeGreaterThan(0);

    // Back on the Review page nothing is due any more.
    await summary
      .getByRole('button', { name: reviewText.summary.back })
      .click();
    await expect(page.getByText(reviewText.due.empty)).toBeVisible();

    // --- 60-second challenge: answer a few, then let the clock run out.
    await expect(page.getByText(reviewText.speed.noBest)).toBeVisible();
    await page
      .getByRole('button', { name: speedText.start, exact: true })
      .click();
    const timer = page.getByRole('timer', { name: speedText.timerLabel });
    await expect(timer).toBeVisible();
    for (let n = 0; n < SPEED_ANSWERS; n++) {
      await answerSpeedQuestion(page, words);
    }
    await expect(timer).toBeVisible();

    await page.clock.runFor(PAST_CHALLENGE_MS);

    await expect(page.getByText(speedText.timeUp)).toBeVisible();
    await expect(timer).toHaveCount(0);
    const result = page.getByRole('region', {
      name: reviewText.speed.resultTitle,
    });
    await expect(result).toBeVisible();
    await expect(valueOf(result, speedText.scoreLabel)).toHaveText(
      String(SPEED_ANSWERS),
    );
    await expect(valueOf(result, reviewText.speed.best)).toHaveText(
      String(SPEED_ANSWERS),
    );
    await expect(result.getByText(reviewText.speed.newRecord)).toBeVisible();
    await expect(
      page.getByText(`${reviewText.speed.best}: ${SPEED_ANSWERS}`, {
        exact: true,
      }),
    ).toBeVisible();

    // The personal best is kept after a reload.
    await page.goto(REVIEW_PATH);
    await expect(
      page.getByText(`${reviewText.speed.best}: ${SPEED_ANSWERS}`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText(reviewText.speed.noBest)).toHaveCount(0);

    expect(supabaseRequests).toEqual([]);
  });

  test('FR-4: with too few studied words the 60-second challenge cannot start', async ({
    page,
  }) => {
    await page.clock.install({ time: START_TIME });
    await installSpeechWithVoice(page);

    await page.goto(REVIEW_PATH);
    await expect(page.getByText(reviewText.due.empty)).toBeVisible();
    await expect(page.getByText(reviewText.speed.needWords)).toBeVisible();
    await expect(
      page.getByRole('button', { name: speedText.start, exact: true }),
    ).toBeDisabled();
  });

  test('FR-11: the Progress page fits the phone screen without sideways scrolling', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'Phone layout only');

    await page.goto('/tien-do');
    await expect(
      page.getByRole('heading', { level: 1, name: progressText.title }),
    ).toBeVisible();
    const heatmap = page.getByTestId('heatmap');
    await expect(heatmap).toBeVisible();
    const lastCell = page.getByTestId('heatmap-cell').last();
    await lastCell.scrollIntoViewIfNeeded();

    const viewport = page.viewportSize();
    if (viewport === null) throw new Error('No viewport');
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);

    const cellBox = await lastCell.boundingBox();
    const mapBox = await heatmap.boundingBox();
    if (cellBox === null || mapBox === null) throw new Error('No boxes');
    expect(cellBox.x).toBeGreaterThanOrEqual(0);
    expect(cellBox.x + cellBox.width).toBeLessThanOrEqual(viewport.width);
    expect(mapBox.x + mapBox.width).toBeLessThanOrEqual(viewport.width);
  });
});
