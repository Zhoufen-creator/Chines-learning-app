import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  answerCurrentQuestion,
  listenPickAnswerKey,
  listenPickText,
  toneAnswerKey,
  toneText,
  loadLessonWordsByHanzi,
  loadSentences,
  waitForNewUtterance,
  type AnswerContext,
} from './support/solvers';
import {
  getSpokenUtterances,
  installSpeechWithVoice,
} from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const LESSON_PATH = `/bai/${LESSON_ID}`;
const START_TIME = new Date('2026-03-10T09:00:00');
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
/** Smallest comfortable touch target (NFR-3). */
const MIN_TAP_PX = 44;
const NEW_GOAL = 100;
const REPORT_NOTE = 'Kiểm tra báo lỗi trên điện thoại';
const REPORTED_HANZI = '学生';

const PHONES = [
  { width: 390, height: 844, colorScheme: 'dark' },
  { width: 360, height: 800, colorScheme: 'light' },
] as const;

const lessonText = vi.pages.lesson;
const journeyText = vi.pages.journey;
const quizText = lessonText.quiz;
const reviewText = vi.pages.review;
const dictionaryText = vi.pages.dictionary;
const settingsText = vi.pages.settings;
const reportText = vi.wordReport;
const todayText = vi.pages.today;

interface LayoutArgs {
  navLabel: string;
  linesLabel: string;
  minTap: number;
}

/**
 * Runs in the page. Lists what is wrong with the layout of the screen that is
 * open: sideways scrolling, a fixed panel on top of the bottom navigation and
 * buttons or links in the main area that are too short to tap. Words inside
 * dialogue text are exempt from the size rule (they are inline text).
 */
function collectLayoutProblems(args: LayoutArgs): string[] {
  const problems: string[] = [];
  const describe = (element: Element): string => {
    const label =
      element.getAttribute('aria-label') ??
      (element.textContent ?? '').trim().slice(0, 30);
    return `${element.tagName.toLowerCase()} "${label}"`;
  };
  const isVisible = (element: Element): boolean => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      style.display !== 'none'
    );
  };

  // (a) No sideways scrolling.
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth) {
    problems.push(
      `page scrolls sideways (${root.scrollWidth} > ${root.clientWidth})`,
    );
  }
  if (document.body.scrollWidth > root.clientWidth) {
    problems.push(
      `body is wider than the screen (${document.body.scrollWidth} > ${root.clientWidth})`,
    );
  }

  // (b) No fixed panel covers the bottom navigation.
  const nav = Array.from(
    document.querySelectorAll(`nav[aria-label="${args.navLabel}"]`),
  ).find(isVisible);
  if (nav === undefined) {
    problems.push('the bottom navigation is not visible');
  } else {
    const navRect = nav.getBoundingClientRect();
    if (navRect.bottom > window.innerHeight + 1 || navRect.top < 0) {
      problems.push('the bottom navigation is not on screen');
    }
    for (const element of Array.from(document.querySelectorAll('body *'))) {
      if (getComputedStyle(element).position !== 'fixed') continue;
      if (!isVisible(element)) continue;
      if (nav.contains(element) || element.contains(nav)) continue;
      const rect = element.getBoundingClientRect();
      const overlapsHorizontally =
        rect.left < navRect.right && rect.right > navRect.left;
      // One pixel is the nav's own top border.
      const overlapsVertically =
        rect.bottom > navRect.top + 1 && rect.top < navRect.bottom;
      if (overlapsHorizontally && overlapsVertically) {
        problems.push(`${describe(element)} covers the bottom navigation`);
      }
    }
  }

  // (c) Buttons and links in the main area are at least 44 px high.
  const main = document.querySelector('main');
  if (main === null) {
    problems.push('there is no main area');
  } else {
    const targets = main.querySelectorAll(
      'button, a[href], [role="button"], [role="link"]',
    );
    for (const element of Array.from(targets)) {
      if (!isVisible(element)) continue;
      const isDialogueWord =
        element.matches('button[aria-haspopup="dialog"]') &&
        element.closest(`[aria-label="${args.linesLabel}"]`) !== null;
      if (isDialogueWord) continue;
      const height = element.getBoundingClientRect().height;
      if (height < args.minTap - 0.5) {
        problems.push(`${describe(element)} is only ${height}px high`);
      }
    }
  }
  return problems;
}

/** Fails with the list of layout problems of the open screen, once it has settled. */
async function expectPhoneLayout(page: Page, screen: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(collectLayoutProblems, {
          navLabel: vi.nav.ariaLabel,
          linesLabel: vi.dialogue.linesLabel,
          minTap: MIN_TAP_PX,
        }),
      { message: `layout of ${screen}`, timeout: 5000 },
    )
    .toEqual([]);
}

function navLink(page: Page, name: string): Locator {
  return page
    .getByRole('navigation', { name: vi.nav.ariaLabel })
    .getByRole('link', { name, exact: true });
}

function summaryRegion(page: Page): Locator {
  return page.getByRole('region', { name: lessonText.summary.title });
}

/** The N of the "<label>: N" line. */
async function remaining(page: Page, label: string): Promise<number> {
  const status = page.getByText(new RegExp(`^${label}: \\d+$`));
  await expect(status).toBeVisible();
  return Number(((await status.textContent()) ?? '').split(':')[1]);
}

/** Records how many utterances were heard so the next listening question is not missed. */
async function syncSpoken(page: Page, context: AnswerContext): Promise<void> {
  context.spoken.count = (await getSpokenUtterances(page)).length;
}

/**
 * Plays every stage of one lesson part with the existing solvers, checking the
 * layout on the first question, while feedback is open and on each summary.
 * Ends by following the "next part" link on the last summary.
 */
async function playPart(
  page: Page,
  context: AnswerContext,
  counterLabel: string,
  nextPartLabel: string,
  screen: string,
  checkFeedback: boolean,
): Promise<void> {
  const nextStage = page.getByRole('button', {
    name: lessonText.summary.nextStage,
  });
  const nextPart = page.getByRole('link', { name: nextPartLabel, exact: true });
  let stages = 0;
  for (;;) {
    stages += 1;
    const total = await remaining(page, counterLabel);
    await expectPhoneLayout(page, `${screen}, stage ${stages}`);
    for (let left = total; left >= 1; left--) {
      await expect(
        page.getByText(`${counterLabel}: ${left}`, { exact: true }),
      ).toBeVisible();
      if (checkFeedback && stages === 1 && left === total) {
        // Answer the first question of the part and look at it with the
        // feedback panel open above the navigation.
        await answerListeningWithFeedbackLayout(
          page,
          context,
          `${screen}, feedback`,
        );
      } else {
        await answerCurrentQuestion(page, context, 'right');
      }
    }
    await expect(summaryRegion(page)).toBeVisible();
    await expectPhoneLayout(page, `${screen}, summary ${stages}`);
    await expect(nextStage.or(nextPart)).toBeVisible();
    await syncSpoken(page, context);
    if (await nextStage.isVisible()) {
      await nextStage.click();
      continue;
    }
    await nextPart.click();
    return;
  }
}

/**
 * Answers a listening question right, but looks at the layout first while the
 * feedback panel (fixed above the navigation) is open.
 */
async function answerListeningWithFeedbackLayout(
  page: Page,
  context: AnswerContext,
  screen: string,
): Promise<void> {
  const listenPick = page.getByRole('region', {
    name: listenPickText.title,
    exact: true,
  });
  const tone = page.getByRole('region', { name: toneText.title, exact: true });
  await expect(listenPick.or(tone)).toBeVisible();
  const isListenPick = await listenPick.isVisible();
  const heard = await waitForNewUtterance(page, context.spoken.count);
  context.spoken.count = heard.count;
  const key = isListenPick
    ? await listenPickAnswerKey(page, heard.text)
    : await toneAnswerKey(page, heard.text, context.words);
  await page.keyboard.press(key);
  await expect(
    page.getByRole('button', { name: vi.gameCommon.feedback.continue }),
  ).toBeVisible();
  await expectPhoneLayout(page, screen);
  context.spoken.count = (await getSpokenUtterances(page)).length;
  await page.keyboard.press('Enter');
}

async function todayTotalXp(page: Page): Promise<number> {
  const xp = page.getByTestId('today-total-xp');
  await expect(xp).toBeVisible();
  const value = Number(await xp.textContent());
  expect(Number.isInteger(value)).toBe(true);
  return value;
}

for (const phone of PHONES) {
  test.describe(`M9 phone flow at ${phone.width}x${phone.height} (${phone.colorScheme})`, () => {
    // eslint-disable-next-line no-empty-pattern
    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'Phone layout only');
    });
    test.use({
      viewport: { width: phone.width, height: phone.height },
      colorScheme: phone.colorScheme,
      hasTouch: true,
    });

    test('a new learner finishes lesson 1, reviews two days later, reports a word and changes the goal without layout problems', async ({
      page,
      request,
    }) => {
      test.setTimeout(240_000);
      await page.clock.install({ time: START_TIME });
      await installSpeechWithVoice(page);
      const context: AnswerContext = {
        words: await loadLessonWordsByHanzi(request, LESSON_ID),
        sentences: await loadSentences(request),
        spoken: { count: 0 },
      };

      // --- Today for a new learner.
      await page.goto('/');
      await expect(
        page.getByRole('heading', { level: 1, name: todayText.title }),
      ).toBeVisible();
      expect(await todayTotalXp(page)).toBe(0);
      await expectPhoneLayout(page, 'Today (new learner)');

      // --- Lesson 1, part 1: New Words.
      await page
        .getByRole('link', { name: todayText.continueLink, exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}$`));
      await playPart(
        page,
        context,
        lessonText.cardsLeft,
        lessonText.summary.nextPart,
        'New Words',
        false,
      );

      // --- Part 2: Listening.
      await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}/nghe$`));
      await playPart(
        page,
        context,
        lessonText.listening.questionsLeft,
        lessonText.listening.nextPart,
        'Listening',
        true,
      );

      // --- Part 3: Dialogue, first read, then practice.
      await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}/hoi-thoai$`));
      const lines = page.getByRole('list', { name: vi.dialogue.linesLabel });
      await expect(lines).toBeVisible();
      await expectPhoneLayout(page, 'Dialogue reader');
      await page
        .getByRole('button', {
          name: lessonText.dialogue.practice,
          exact: true,
        })
        .click();
      await expect(
        page.getByRole('heading', {
          name: lessonText.dialogue.practiceHeading,
        }),
      ).toBeVisible();
      await expectPhoneLayout(page, 'Dialogue practice');
      const dialogueTotal = await remaining(
        page,
        lessonText.dialogue.questionsLeft,
      );
      for (let left = dialogueTotal; left >= 1; left--) {
        await expect(
          page.getByText(`${lessonText.dialogue.questionsLeft}: ${left}`, {
            exact: true,
          }),
        ).toBeVisible();
        if (left === dialogueTotal) {
          await expectPhoneLayout(page, 'Dialogue practice, first question');
        }
        await answerCurrentQuestion(page, context, 'right');
      }
      await expect(summaryRegion(page)).toBeVisible();
      await expectPhoneLayout(page, 'Dialogue summary');
      await page
        .getByRole('link', { name: lessonText.dialogue.nextPart, exact: true })
        .click();

      // --- Part 4: Quiz.
      await expect(page).toHaveURL(new RegExp(`${LESSON_PATH}/kiem-tra$`));
      const start = page.getByRole('button', { name: quizText.start });
      await expect(start).toBeVisible();
      await expectPhoneLayout(page, 'Quiz intro');
      await syncSpoken(page, context);
      await start.click();
      const quizTotal = await remaining(page, quizText.questionsLeft);
      for (let left = quizTotal; left >= 1; left--) {
        await expect(
          page.getByText(`${quizText.questionsLeft}: ${left}`, { exact: true }),
        ).toBeVisible();
        // The first answer is wrong on purpose (still above 80%): that word
        // comes back for review soon, the rest are pushed far ahead.
        await answerCurrentQuestion(
          page,
          context,
          left === quizTotal ? 'wrong' : 'right',
        );
      }
      const result = page.getByRole('region', { name: quizText.resultTitle });
      await expect(result).toBeVisible();
      await expect(result).toContainText(quizText.pass);
      await expectPhoneLayout(page, 'Quiz result');
      await result.getByRole('link', { name: quizText.backToJourney }).click();

      // --- The lesson is done.
      await expect(page).toHaveURL(/\/hanh-trinh\/1$/);
      const stop = page.getByRole('link', {
        name: new RegExp(LESSON_TITLE),
      });
      await expect(stop).toContainText(
        `${journeyText.statusLabel}: ${journeyText.status.completed}`,
      );
      await expectPhoneLayout(page, 'Journey');

      // --- Today shows the XP.
      await navLink(page, vi.nav.today).click();
      await expect(page).toHaveURL(/\/$/);
      const earned = await todayTotalXp(page);
      expect(earned).toBeGreaterThan(0);
      await expectPhoneLayout(page, 'Today (after the lesson)');

      // --- Two days later the lesson words are due; finish a review session.
      await page.clock.fastForward(TWO_DAYS_MS);
      await page.goto('/');
      const due = page.getByTestId('today-due');
      await expect(due).toBeVisible();
      await expect(due).not.toHaveText('0');
      await expectPhoneLayout(page, 'Today (words due)');
      await page.getByRole('link', { name: todayText.dueLink }).click();
      await expect(page).toHaveURL(/\/on-tap$/);
      const startReview = page.getByRole('button', {
        name: reviewText.due.start,
      });
      await expect(startReview).toBeVisible();
      await expectPhoneLayout(page, 'Review');
      await syncSpoken(page, context);
      await startReview.click();
      const reviewTotal = await remaining(page, reviewText.due.questionsLeft);
      expect(reviewTotal).toBeGreaterThan(0);
      for (let left = reviewTotal; left >= 1; left--) {
        await expect(
          page.getByText(`${reviewText.due.questionsLeft}: ${left}`, {
            exact: true,
          }),
        ).toBeVisible();
        await answerCurrentQuestion(page, context, 'right');
      }
      const reviewSummary = page.getByRole('region', {
        name: reviewText.summary.title,
      });
      await expect(reviewSummary).toBeVisible();
      await expectPhoneLayout(page, 'Review summary');
      await reviewSummary
        .getByRole('button', { name: reviewText.summary.back })
        .click();
      await expect(page.getByText(reviewText.due.empty)).toBeVisible();
      await expectPhoneLayout(page, 'Review (nothing due)');

      // --- Dictionary: look a word up and report an error on it.
      await navLink(page, vi.nav.dictionary).click();
      await page.getByLabel(dictionaryText.searchLabel).fill('xuesheng');
      await expectPhoneLayout(page, 'Dictionary results');
      await page
        .getByRole('list', { name: dictionaryText.resultsLabel })
        .getByRole('button')
        .filter({ hasText: REPORTED_HANZI })
        .first()
        .click();
      const detail = page.getByRole('article', { name: REPORTED_HANZI });
      await expect(detail).toBeVisible();
      await expectPhoneLayout(page, 'Dictionary word');
      await detail.getByRole('button', { name: reportText.open }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(reportText.noteLabel).fill(REPORT_NOTE);
      await dialog.getByRole('button', { name: reportText.submit }).click();
      await expect(dialog).toHaveCount(0);
      await expect(detail.getByText(reportText.saved)).toBeVisible();
      await expectPhoneLayout(page, 'Dictionary word after the report');

      // --- Progress.
      await navLink(page, vi.nav.progress).click();
      await expect(
        page.getByRole('heading', { level: 1, name: vi.pages.progress.title }),
      ).toBeVisible();
      await expect(page.getByText(vi.pages.progress.loading)).toHaveCount(0);
      await expectPhoneLayout(page, 'Progress');

      // --- Settings: the report is listed and the daily goal can be changed.
      await navLink(page, vi.nav.settings).click();
      await expect(
        page.getByRole('heading', { level: 1, name: settingsText.title }),
      ).toBeVisible();
      const reports = page.getByRole('list', {
        name: settingsText.reports.listLabel,
      });
      await expect(reports).toContainText(REPORTED_HANZI);
      await expect(reports).toContainText(REPORT_NOTE);
      await expectPhoneLayout(page, 'Settings');
      const goal = page.getByLabel(
        settingsText.preferences.dailyGoalUnit.replace(
          '{xp}',
          String(NEW_GOAL),
        ),
        { exact: true },
      );
      // The radio itself is visually hidden; a person taps its label.
      await page
        .getByText(
          settingsText.preferences.dailyGoalUnit.replace(
            '{xp}',
            String(NEW_GOAL),
          ),
          { exact: true },
        )
        .click();
      await expect(goal).toBeChecked();
      await expectPhoneLayout(page, 'Settings after the goal change');

      // --- Today shows the new goal.
      await navLink(page, vi.nav.today).click();
      await expect(
        page.getByRole('img', {
          name: new RegExp(`^${todayText.goalLabelPrefix} \\d+/${NEW_GOAL} `),
        }),
      ).toBeVisible();
      await expect(
        page.getByText(new RegExp(`^\\d+/${NEW_GOAL}$`)),
      ).toBeVisible();
      await expectPhoneLayout(page, 'Today (new goal)');
    });
  });
}
