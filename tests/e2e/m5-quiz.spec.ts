import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  answerCurrentQuestion,
  loadLessonWordsByHanzi,
  loadSentences,
  type AnswerContext,
  type GameName,
} from './support/solvers';
import {
  getSpokenUtterances,
  installSpeechWithVoice,
} from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const QUIZ_PATH = `/bai/${LESSON_ID}/kiem-tra`;
const JOURNEY_PATH = '/hanh-trinh/1';

const journeyText = vi.pages.journey;
const quizText = vi.pages.lesson.quiz;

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

async function loadContext(
  page: Page,
  request: Parameters<typeof loadLessonWordsByHanzi>[0],
): Promise<AnswerContext> {
  await installSpeechWithVoice(page);
  return {
    words: await loadLessonWordsByHanzi(request, LESSON_ID),
    sentences: await loadSentences(request),
    spoken: { count: 0 },
  };
}

/** Total XP shown on the Today page (opened with a fresh page load). */
async function todayTotalXp(page: Page): Promise<number> {
  await page.goto('/');
  const xp = page.getByTestId('today-total-xp');
  await expect(xp).toBeVisible();
  const value = Number(await xp.textContent());
  expect(Number.isInteger(value)).toBe(true);
  return value;
}

function lessonStop(page: Page): Locator {
  return page.getByRole('link', { name: new RegExp(LESSON_TITLE) });
}

async function expectLessonStatus(
  page: Page,
  status: keyof typeof journeyText.status,
): Promise<void> {
  await page.goto(JOURNEY_PATH);
  await expect(lessonStop(page)).toContainText(
    `${journeyText.statusLabel}: ${journeyText.status[status]}`,
  );
}

function resultRegion(page: Page): Locator {
  return page.getByRole('region', { name: quizText.resultTitle });
}

interface QuizRun {
  total: number;
  games: GameName[];
}

/**
 * Starts the quiz and answers every question; the first `wrongAnswers`
 * questions on purpose with a wrong answer. Ends on the result screen.
 */
async function takeQuiz(
  page: Page,
  context: AnswerContext,
  wrongAnswers: number,
): Promise<QuizRun> {
  // A page load starts a new utterance record; count from what it holds now.
  context.spoken.count = (await getSpokenUtterances(page)).length;
  await page.getByRole('button', { name: quizText.start }).click();
  const counter = page.getByText(
    new RegExp(`^${quizText.questionsLeft}: \\d+$`),
  );
  await expect(counter).toBeVisible();
  const total = Number(((await counter.textContent()) ?? '').split(':')[1]);
  expect(total).toBeGreaterThanOrEqual(5);

  const games: GameName[] = [];
  for (let index = 0; index < total; index++) {
    await expect(
      page.getByText(`${quizText.questionsLeft}: ${total - index}`, {
        exact: true,
      }),
    ).toBeVisible();
    games.push(
      await answerCurrentQuestion(
        page,
        context,
        index < wrongAnswers ? 'wrong' : 'right',
      ),
    );
  }
  await expect(resultRegion(page)).toBeVisible();
  return { total, games };
}

/** The "+N" XP of the result screen. */
async function resultXp(page: Page): Promise<number> {
  const text = await resultRegion(page)
    .getByText(quizText.xp, { exact: true })
    .locator('xpath=following-sibling::dd')
    .textContent();
  const value = Number((text ?? '').replace('+', ''));
  expect(Number.isInteger(value)).toBe(true);
  return value;
}

test.describe('M5 End-of-lesson quiz', () => {
  test('FR-7 FR-9: passing the quiz marks lesson 1 Đã xong and raises XP; a failed retake keeps it done', async ({
    page,
    request,
  }) => {
    test.slow();
    const supabaseRequests = trackSupabase(page);
    const context = await loadContext(page, request);

    // Nothing is done and no XP is earned before the quiz.
    expect(await todayTotalXp(page)).toBe(0);
    await expectLessonStatus(page, 'not-started');

    // --- Pass: every answer right.
    await page.goto(QUIZ_PATH);
    await expect(page).toHaveURL(new RegExp(`${QUIZ_PATH}$`));
    await expect(page.getByText(quizText.noScore)).toBeVisible();
    const pass = await takeQuiz(page, context, 0);
    // Several different games were asked (the voice makes listening games possible).
    expect(new Set(pass.games).size).toBeGreaterThanOrEqual(3);

    const result = resultRegion(page);
    await expect(result.getByText(quizText.pass)).toBeVisible();
    await expect(result).toContainText(`${pass.total}/${pass.total}`);
    await expect(result).toContainText('100%');
    await expect(result.getByText(quizText.noMissed)).toBeVisible();
    const passXp = await resultXp(page);
    expect(passXp).toBeGreaterThan(0);

    // The journey shows lesson 1 as done, also after a fresh load.
    await result.getByRole('link', { name: quizText.backToJourney }).click();
    await expect(page).toHaveURL(new RegExp(`${JOURNEY_PATH}$`));
    await expect(lessonStop(page)).toContainText(
      `${journeyText.statusLabel}: ${journeyText.status.completed}`,
    );
    await expectLessonStatus(page, 'completed');

    // Today shows the XP the quiz gave.
    expect(await todayTotalXp(page)).toBe(passXp);

    // --- Retake with several wrong answers: fail result, lesson stays done.
    const wrongAnswers = Math.floor(pass.total * 0.2) + 1;
    await page.goto(QUIZ_PATH);
    await expect(
      page.getByText(`${quizText.bestScore}: 100%`, { exact: true }),
    ).toBeVisible();
    const fail = await takeQuiz(page, context, wrongAnswers);
    const failResult = resultRegion(page);
    const correct = fail.total - wrongAnswers;
    await expect(failResult.getByText(quizText.fail)).toBeVisible();
    await expect(failResult.getByText(quizText.pass)).toHaveCount(0);
    await expect(failResult).toContainText(`${correct}/${fail.total}`);
    await expect(failResult.getByText(quizText.noMissed)).toHaveCount(0);
    await expect(
      failResult.getByRole('button', { name: quizText.retry }),
    ).toBeVisible();

    await failResult
      .getByRole('link', { name: quizText.backToJourney })
      .click();
    await expect(lessonStop(page)).toContainText(
      `${journeyText.statusLabel}: ${journeyText.status.completed}`,
    );
    await expectLessonStatus(page, 'completed');

    // The best score is kept and the XP did not go down.
    await page.goto(QUIZ_PATH);
    await expect(
      page.getByText(`${quizText.bestScore}: 100%`, { exact: true }),
    ).toBeVisible();
    expect(await todayTotalXp(page)).toBeGreaterThanOrEqual(passXp);

    expect(supabaseRequests).toEqual([]);
  });

  test('FR-7: a failed first quiz shows the fail result and does not mark the lesson done', async ({
    page,
    request,
  }) => {
    const supabaseRequests = trackSupabase(page);
    const context = await loadContext(page, request);

    await page.goto(QUIZ_PATH);
    await expect(page.getByText(quizText.noScore)).toBeVisible();
    const wrongAnswers = 4;
    const run = await takeQuiz(page, context, wrongAnswers);

    const result = resultRegion(page);
    await expect(result.getByText(quizText.fail)).toBeVisible();
    await expect(result).toContainText(
      `${run.total - wrongAnswers}/${run.total}`,
    );

    await page.goto(JOURNEY_PATH);
    await expect(lessonStop(page)).not.toContainText(
      journeyText.status.completed,
    );

    // The score is saved even though the lesson is not done.
    await page.goto(QUIZ_PATH);
    const percent = Math.round(((run.total - wrongAnswers) * 100) / run.total);
    await expect(
      page.getByText(`${quizText.bestScore}: ${percent}%`, { exact: true }),
    ).toBeVisible();

    expect(supabaseRequests).toEqual([]);
  });
});
