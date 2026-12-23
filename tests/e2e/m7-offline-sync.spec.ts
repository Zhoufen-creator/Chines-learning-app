import { expect, test } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import { requireLocalSupabase } from './support/mailbox';
import {
  expectTotalXpEventually,
  findOpenLesson,
  loadLessonIds,
  studyOpenStage,
  totalXp,
} from './support/progress';
import {
  accountEmail,
  expectFullySynced,
  signIn,
  syncButton,
} from './support/signIn';

const CONTENT_URL = '/content/hsk1.json';

test.describe('M7 offline study and sync', () => {
  test.beforeEach(async () => {
    test.setTimeout(240_000);
    await requireLocalSupabase();
  });

  test('FR-19 FR-20: study offline shows Ngoại tuyến; back online it reaches Đã đồng bộ and a second device shows the same XP', async ({
    page,
    context,
    browser,
    request,
  }, testInfo) => {
    const email = accountEmail('offline', testInfo.project.name);
    const lessonIds = await loadLessonIds(request);

    // Device A signs in and opens the first lesson that still has a stage to study.
    await signIn(page, email);
    await expectFullySynced(page);
    const lessonId = await findOpenLesson(page, lessonIds);
    const xpBefore = await totalXp(page);
    await page.goto(`/bai/${lessonId}`);

    // The service worker serves the app and the content once the network is gone.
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
    await expect(syncButton(page, 'synced')).toBeVisible();

    // Offline: the status says so, and the stage can still be studied.
    await context.setOffline(true);
    await expect(syncButton(page, 'offline')).toBeVisible();
    await studyOpenStage(page);
    await expect(syncButton(page, 'offline')).toBeVisible();

    // Back online: the answers are sent and the status reaches Đã đồng bộ with nothing pending.
    await context.setOffline(false);
    await expectFullySynced(page);
    const xpAfter = await totalXp(page);
    expect(xpAfter).toBeGreaterThan(xpBefore);

    // A second device (a new browser context) signs in and shows the same XP as A.
    const contextC = await browser.newContext();
    try {
      const pageC = await contextC.newPage();
      await pageC.goto('/');
      await expect(syncButton(pageC, 'signedOut')).toBeVisible();
      await signIn(pageC, email);
      await expectTotalXpEventually(pageC, xpAfter);
      await expect(
        pageC.getByRole('button', {
          name: `${vi.sync.buttonLabel}: ${vi.sync.states.synced}`,
        }),
      ).toBeVisible();
    } finally {
      await contextC.close();
    }
  });
});
