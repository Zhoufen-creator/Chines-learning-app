import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  listenPickAnswerKey,
  listenPickText,
  loadLessonWordsByHanzi,
  toneAnswerKey,
  toneText,
  waitForNewUtterance,
  type ContentWord,
} from './support/solvers';
import {
  getSpokenUtterances,
  installSpeechWithoutVoice,
  installSpeechWithVoice,
} from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LISTENING_PATH = `/bai/${LESSON_ID}/nghe`;

const lessonText = vi.pages.lesson;
const listening = lessonText.listening;
const flashcardText = vi.games.flashcard;
const hanvietText = vi.games.hanviet;
const continueText = vi.gameCommon.feedback.continue;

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

function stageLabel(page: Page, index: number, total: number): Locator {
  return page.getByText(`${lessonText.stage} ${index}/${total}`, {
    exact: true,
  });
}

function summaryRegion(page: Page): Locator {
  return page.getByRole('region', { name: lessonText.summary.title });
}

/** Number after "<label>:" in the remaining-count line, e.g. "Câu còn lại: 16". */
async function remaining(page: Page, label: string): Promise<number> {
  const status = page.getByText(`${label}:`);
  await expect(status).toBeVisible();
  const text = (await status.textContent()) ?? '';
  const count = Number(text.split(':')[1]?.trim());
  if (!Number.isInteger(count)) throw new Error(`Bad count line: ${text}`);
  return count;
}

async function stageTotal(page: Page): Promise<number> {
  const text = await page
    .getByText(new RegExp(`^${lessonText.stage} 1/\\d+$`))
    .textContent();
  const total = Number(text?.split('/')[1]);
  expect(total).toBeGreaterThanOrEqual(2);
  return total;
}

/** Waits for the next question (or the stage summary after the last one). */
async function expectProgress(
  page: Page,
  label: string,
  left: number,
): Promise<void> {
  if (left === 1) {
    await expect(summaryRegion(page)).toBeVisible();
  } else {
    await expect(
      page.getByText(`${label}: ${left - 1}`, { exact: true }),
    ).toBeVisible();
  }
}

/** Answers every question of the open stage correctly, using the keyboard. */
async function answerStage(
  page: Page,
  words: ReadonlyMap<string, ContentWord>,
  seen: { listenPick: number; tone: number },
  spokenCount: number,
): Promise<number> {
  const listenPick = page.getByRole('region', { name: listenPickText.title });
  const tone = page.getByRole('region', { name: toneText.title });
  const next = page.getByRole('button', { name: continueText });

  let left = await remaining(page, listening.questionsLeft);
  expect(left).toBeGreaterThanOrEqual(1);
  let spoken = spokenCount;
  while (left > 0) {
    await expect(listenPick.or(tone)).toBeVisible();
    const isListenPick = await listenPick.isVisible();
    const heard = await waitForNewUtterance(page, spoken);
    spoken = heard.count;
    if (isListenPick) {
      await page.keyboard.press(await listenPickAnswerKey(page, heard.text));
      seen.listenPick += 1;
    } else {
      await page.keyboard.press(await toneAnswerKey(page, heard.text, words));
      seen.tone += 1;
    }
    await expect(next).toBeVisible();
    // Every answer was right, so the feedback must say so.
    await expect(
      page.getByText(vi.gameCommon.feedback.correct, { exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Enter');
    await expectProgress(page, listening.questionsLeft, left);
    left -= 1;
  }
  return spoken;
}

test.describe('M3 Listening part', () => {
  test('FR-5: with a zh-CN voice the whole Listening part can be completed and stays done after reload', async ({
    page,
    request,
  }) => {
    const supabaseRequests = trackSupabase(page);
    await installSpeechWithVoice(page);
    const words = await loadLessonWordsByHanzi(request, LESSON_ID);

    await page.goto(LISTENING_PATH);
    await expect(page).toHaveURL(new RegExp(`${LISTENING_PATH}$`));
    await expect(page.getByRole('note')).toHaveCount(0);
    const total = await stageTotal(page);

    const seen = { listenPick: 0, tone: 0 };
    let spoken = 0;
    for (let stage = 1; stage <= total; stage++) {
      await expect(stageLabel(page, stage, total)).toBeVisible();
      spoken = await answerStage(page, words, seen, spoken);
      const summary = summaryRegion(page);
      await expect(summary).toBeVisible();
      if (stage < total) {
        await summary
          .getByRole('button', { name: lessonText.summary.nextStage })
          .click();
      } else {
        await expect(summary).toContainText(listening.partDone);
        await expect(
          summary.getByRole('link', { name: listening.nextPart }),
        ).toHaveAttribute('href', `/bai/${LESSON_ID}/hoi-thoai`);
      }
    }
    // Both listening games were played, and every question was spoken.
    expect(seen.listenPick).toBeGreaterThan(0);
    expect(seen.tone).toBeGreaterThan(0);
    expect((await getSpokenUtterances(page)).length).toBe(spoken);

    // After a reload the part is done: no stage is offered again.
    await page.reload();
    await expect(page.getByText(listening.allDone)).toBeVisible();
    await expect(
      page.getByRole('link', { name: listening.nextPart }),
    ).toBeVisible();
    await expect(page.getByText(/^Chặng \d+\/\d+$/)).toHaveCount(0);

    expect(supabaseRequests).toEqual([]);
  });

  test('FR-15: without a zh-CN voice the notice is visible and the first stage is completed with flashcards and Hán Việt questions', async ({
    page,
    request,
  }) => {
    const supabaseRequests = trackSupabase(page);
    await installSpeechWithoutVoice(page);
    const words = await loadLessonWordsByHanzi(request, LESSON_ID);

    await page.goto(LISTENING_PATH);
    await expect(page).toHaveURL(new RegExp(`${LISTENING_PATH}$`));
    await expect(
      page.getByRole('note', { name: listening.voiceNotice.title }),
    ).toBeVisible();
    const total = await stageTotal(page);

    // Flashcards and Hán Việt questions replace the games that need to hear the word.
    const hanviet = page.getByRole('region', { name: hanvietText.title });
    const next = page.getByRole('button', { name: continueText });
    const flip = page.getByRole('button', { name: flashcardText.flip });
    const good = page.getByRole('button', {
      name: flashcardText.grades.good,
      exact: true,
    });
    let left = await remaining(page, lessonText.cardsLeft);
    expect(left).toBeGreaterThanOrEqual(1);
    await expect(page.getByText(`${listening.questionsLeft}:`)).toHaveCount(0);
    const stageSize = left;
    while (left > 0) {
      await expect(flip.or(hanviet)).toBeVisible();
      if (await hanviet.isVisible()) {
        const hanzi = await hanviet.locator('[lang="zh-Hans"]').textContent();
        const meaning = words.get(hanzi ?? '')?.meaningVi[0];
        if (meaning === undefined) throw new Error(`Unknown word ${hanzi}`);
        const choices = await hanviet
          .getByRole('group', { name: hanvietText.choicesLabel })
          .getByRole('button')
          .allTextContents();
        const index = choices.findIndex(
          (c, i) => c.trim() === `${i + 1}${meaning}`,
        );
        expect(index).toBeGreaterThanOrEqual(0);
        await page.keyboard.press(String(index + 1));
        await expect(next).toBeVisible();
        await page.keyboard.press('Enter');
      } else {
        await page.keyboard.press('Space');
        await expect(good).toBeVisible();
        await page.keyboard.press('3');
      }
      await expectProgress(page, lessonText.cardsLeft, left);
      left -= 1;
    }

    const summary = summaryRegion(page);
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(`${stageSize}/${stageSize}`);
    await expect(stageLabel(page, 1, total)).toBeVisible();
    await expect(
      summary.getByRole('button', { name: lessonText.summary.nextStage }),
    ).toBeVisible();

    // Nothing was spoken: there is no voice to speak with.
    expect(await getSpokenUtterances(page)).toEqual([]);

    // The stage is kept after a reload, and the notice stays while stages remain.
    await page.reload();
    await expect(stageLabel(page, 2, total)).toBeVisible();
    await expect(stageLabel(page, 1, total)).toHaveCount(0);
    await expect(
      page.getByRole('note', { name: listening.voiceNotice.title }),
    ).toBeVisible();

    expect(supabaseRequests).toEqual([]);
  });
});
