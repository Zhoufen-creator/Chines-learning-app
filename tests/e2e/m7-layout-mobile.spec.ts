import { expect, test, type Locator, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import { waitForNewUtterance } from './support/solvers';
import { installSpeechWithVoice } from './support/speechMock';

const LESSON_ID = 'h1-l01';
const LISTENING_PATH = `/bai/${LESSON_ID}/nghe`;
const DIALOGUE_PATH = `/bai/${LESSON_ID}/hoi-thoai`;

const continueText = vi.gameCommon.feedback.continue;
const PHONE_SIZES = [
  { width: 390, height: 844 },
  { width: 360, height: 800 },
] as const;

function navOf(page: Page): Locator {
  return page.getByRole('navigation', { name: vi.nav.ariaLabel });
}

async function boxOf(
  locator: Locator,
): Promise<{ top: number; bottom: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('Element has no box');
  return { top: box.y, bottom: box.y + box.height };
}

/** Opens the Listening part and answers the first question (any answer shows the feedback). */
async function openListeningFeedback(page: Page): Promise<Locator> {
  await installSpeechWithVoice(page);
  await page.goto(LISTENING_PATH);
  await waitForNewUtterance(page, 0);
  // Both listening games take the keys 1-4, so "1" always answers.
  await page.keyboard.press('1');
  const next = page.getByRole('button', { name: continueText });
  await expect(next).toBeVisible();
  return next;
}

test.describe('M7 mobile layout: bottom nav and floating panels', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'Phone layout only');
  });

  for (const size of PHONE_SIZES) {
    test(`nav labels stay on one line and the nav is --nav-h tall at ${size.width}x${size.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      const nav = navOf(page);
      await expect(nav.getByRole('link')).toHaveCount(6);

      const measured = await nav.evaluate((element) => {
        const probe = document.createElement('div');
        probe.style.cssText =
          'position:absolute;visibility:hidden;height:var(--nav-h)';
        document.body.append(probe);
        const expected = probe.getBoundingClientRect().height;
        probe.remove();
        const links = Array.from(element.querySelectorAll('a')).map((link) => {
          const range = document.createRange();
          range.selectNodeContents(link);
          return {
            label: link.textContent ?? '',
            lines: new Set(
              Array.from(range.getClientRects()).map((r) => Math.round(r.top)),
            ).size,
            clipped: link.scrollWidth > link.clientWidth,
          };
        });
        return {
          expected,
          actual: element.getBoundingClientRect().height,
          links,
        };
      });

      expect(measured.expected).toBeGreaterThan(0);
      expect(measured.actual).toBeCloseTo(measured.expected, 1);
      expect(measured.links).toHaveLength(6);
      for (const link of measured.links) {
        expect(link.lines, `${link.label} wraps`).toBe(1);
        expect(link.clipped, `${link.label} is clipped`).toBe(false);
      }
    });
  }

  test('AnswerFeedback sits above the nav, its Continue button is clickable', async ({
    page,
  }) => {
    const next = await openListeningFeedback(page);
    const feedback = next.locator('xpath=..');
    const nav = navOf(page);

    // The panel slides in; wait for it to settle before measuring.
    await expect
      .poll(async () => {
        const [panel, bar] = await Promise.all([boxOf(feedback), boxOf(nav)]);
        return bar.top - panel.bottom;
      })
      .toBeGreaterThanOrEqual(0);

    const onTop = await next.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      return hit === button || button.contains(hit);
    });
    expect(onTop).toBe(true);
  });

  test('a nav link can be used while AnswerFeedback is open', async ({
    page,
  }) => {
    const next = await openListeningFeedback(page);
    await expect(next).toBeVisible();
    await navOf(page).getByRole('link', { name: vi.nav.review }).click();
    await expect(page).toHaveURL(/\/on-tap$/);
  });

  test('the dialogue WordPopover sits above the nav', async ({ page }) => {
    await installSpeechWithVoice(page);
    await page.goto(DIALOGUE_PATH);
    const items = page
      .getByRole('list', { name: vi.dialogue.linesLabel })
      .getByRole('listitem');
    const last = items.last();
    await last.scrollIntoViewIfNeeded();
    const wordButton = last.locator('button[aria-haspopup="dialog"]').first();
    await expect(wordButton).toBeVisible();
    const hanzi = ((await wordButton.textContent()) ?? '').trim();
    await wordButton.click();
    const popover = page.getByRole('dialog', { name: hanzi });
    await expect(popover).toBeVisible();

    const [panel, bar] = await Promise.all([
      boxOf(popover),
      boxOf(navOf(page)),
    ]);
    expect(panel.bottom).toBeLessThanOrEqual(bar.top);
  });
});

test.describe('M7 laptop layout', () => {
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'laptop', 'Laptop layout only');
  });

  test('AnswerFeedback stays in the flow and the nav is the left sidebar at 1280x800', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const next = await openListeningFeedback(page);
    const feedback = next.locator('xpath=..');
    await expect(feedback).toHaveCSS('position', 'static');

    const nav = await navOf(page).boundingBox();
    if (nav === null) throw new Error('No nav box');
    expect(nav.x).toBe(0);
    expect(nav.width).toBeLessThan(300);
    expect(nav.height).toBeGreaterThanOrEqual(800 - 1);
  });
});
