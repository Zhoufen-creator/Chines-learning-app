import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import {
  buildText,
  fillAnswerKey,
  fillText,
  loadAllWords,
  loadLessonDialogueLines,
  loadSentences,
  placeBuildPieces,
} from './support/solvers';
import {
  getSpokenUtterances,
  installSpeechWithVoice,
} from './support/speechMock';

const LESSON_ID = 'h1-l01';
const DIALOGUE_PATH = `/bai/${LESSON_ID}/hoi-thoai`;
/** Width from which the shell uses the side bar (Tailwind `lg`). */
const LAPTOP_MIN_WIDTH = 1024;

const lessonText = vi.pages.lesson;
const part = lessonText.dialogue;
const reader = vi.dialogue;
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

test.describe('M4 Dialogue part', () => {
  test('FR-6 and FR-8: read episode 1, inspect a word, finish fill and build, and stay done after reload', async ({
    page,
    request,
  }) => {
    const supabaseRequests = trackSupabase(page);
    await installSpeechWithVoice(page);
    const lines = await loadLessonDialogueLines(request, LESSON_ID);
    const lastLine = lines[lines.length - 1];
    if (lastLine === undefined) throw new Error('The dialogue has no lines');
    const sentences = await loadSentences(request);
    const words = await loadAllWords(request);

    // --- Read episode 1 to its last line (FR-6).
    await page.goto(DIALOGUE_PATH);
    await expect(page).toHaveURL(new RegExp(`${DIALOGUE_PATH}$`));
    await expect(
      page.getByText(`${reader.episode} 1`, { exact: true }),
    ).toBeVisible();
    const list = page.getByRole('list', { name: reader.linesLabel });
    const items = list.getByRole('listitem');
    await expect(items).toHaveCount(lines.length);
    await expect(page.getByText(part.allDone)).toHaveCount(0);

    const last = items.last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await expect(last).toContainText(lastLine.zh.replace(/\s/g, ''));
    await expect(last).toContainText(lastLine.vi);

    // Pinyin off and on again (the meaning stays as it was).
    const pinyinToggle = page.getByRole('button', {
      name: reader.pinyin,
      exact: true,
    });
    const pinyin = last.locator('[lang="zh-Latn-pinyin"]');
    await expect(pinyinToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(pinyin).toHaveText(lastLine.pinyin);
    await pinyinToggle.click();
    await expect(pinyinToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(pinyin).toHaveCount(0);
    await expect(last).toContainText(lastLine.vi);
    await pinyinToggle.click();
    await expect(pinyinToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(pinyin).toHaveText(lastLine.pinyin);

    // Listening to a line speaks it with the mocked voice.
    await last
      .getByRole('button', { name: `${reader.listenLine}: ${lastLine.zh}` })
      .click();
    await expect
      .poll(async () => (await getSpokenUtterances(page)).map((u) => u.text))
      .toContain(lastLine.zh);

    // --- Tap a word: the popover shows its pinyin and meaning.
    const wordButton = last.locator('button[aria-haspopup="dialog"]').first();
    await expect(wordButton).toBeVisible();
    const hanzi = ((await wordButton.textContent()) ?? '').trim();
    const word = words.find((w) => w.hanzi === hanzi);
    if (word === undefined) throw new Error(`${hanzi} is not in the content`);
    await wordButton.click();
    const popover = page.getByRole('dialog', { name: hanzi });
    await expect(popover).toBeVisible();
    await expect(popover).toContainText(
      `${reader.popover.pinyinLabel}: ${word.pinyin}`,
    );
    await expect(popover).toContainText(
      `${reader.popover.meaningLabel}: ${word.meaningVi.join('; ')}`,
    );

    const viewport = page.viewportSize();
    if (viewport === null) throw new Error('No viewport');
    if (viewport.width < LAPTOP_MIN_WIDTH) {
      // On a phone the sheet is fully on screen and sits above the bottom nav.
      const nav = page.getByRole('navigation', { name: vi.nav.ariaLabel });
      const sheetBox = await popover.boundingBox();
      const navBox = await nav.boundingBox();
      if (sheetBox === null || navBox === null) throw new Error('No boxes');
      expect(sheetBox.x).toBeGreaterThanOrEqual(0);
      expect(sheetBox.y).toBeGreaterThanOrEqual(0);
      expect(sheetBox.x + sheetBox.width).toBeLessThanOrEqual(viewport.width);
      // The sheet's `bottom-16` (64px) is one pixel less than the nav's height
      // (64px plus its 1px top border), so it covers that border. Anything
      // beyond that would hide the nav links, which this check must catch.
      const navBorderOverlap = 1;
      expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(
        navBox.y + navBorderOverlap,
      );
    }

    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect(wordButton).toBeFocused();

    // --- Practice with fill and build until the part is complete (FR-8).
    await page
      .getByRole('button', { name: part.practice, exact: true })
      .click();
    await expect(
      page.getByRole('heading', { name: part.practiceHeading }),
    ).toBeVisible();
    const left = page.getByText(`${part.questionsLeft}:`);
    await expect(left).toBeVisible();
    const total = Number(((await left.textContent()) ?? '').split(':')[1]);
    expect(Number.isInteger(total)).toBe(true);
    expect(total).toBeGreaterThanOrEqual(2);

    const fill = page.getByRole('region', { name: fillText.title });
    const build = page.getByRole('region', { name: buildText.title });
    const summary = page.getByRole('region', {
      name: lessonText.summary.title,
    });
    const next = page.getByRole('button', { name: continueText });
    const seen = { fill: 0, build: 0 };
    for (let remaining = total; remaining >= 1; remaining--) {
      await expect(
        page.getByText(`${part.questionsLeft}: ${remaining}`, { exact: true }),
      ).toBeVisible();
      await expect(fill.or(build)).toBeVisible();
      if (await fill.isVisible()) {
        await page.keyboard.press(await fillAnswerKey(page, sentences));
        seen.fill += 1;
      } else {
        await placeBuildPieces(page, sentences);
        await build.getByRole('button', { name: buildText.check }).click();
        seen.build += 1;
      }
      await expect(next).toBeVisible();
      // Every answer was right, so the feedback must say so.
      await expect(
        page.getByText(vi.gameCommon.feedback.correct, { exact: true }),
      ).toBeVisible();
      await page.keyboard.press('Enter');
    }
    expect(seen.fill).toBeGreaterThan(0);
    expect(seen.build).toBeGreaterThan(0);

    await expect(summary).toBeVisible();
    await expect(summary).toContainText(part.partDone);
    await expect(summary).toContainText(`${total / 2}/${total / 2}`);
    await expect(
      summary.getByRole('link', { name: part.nextPart }),
    ).toHaveAttribute('href', `/bai/${LESSON_ID}/kiem-tra`);

    // --- After a reload the part is done and the reader shows the note.
    await page.reload();
    await expect(page.getByText(part.allDone)).toBeVisible();
    await expect(page.getByRole('link', { name: part.nextPart })).toBeVisible();
    await expect(
      page.getByRole('button', { name: part.practiceAgain }),
    ).toBeVisible();
    await expect(page.getByText(`${part.questionsLeft}:`)).toHaveCount(0);

    expect(supabaseRequests).toEqual([]);
  });
});
