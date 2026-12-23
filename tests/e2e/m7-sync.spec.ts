import { expect, test } from '@playwright/test';
import { vi } from '../../src/i18n/vi';
import { requireLocalSupabase } from './support/mailbox';
import {
  expectTotalXpEventually,
  findOpenLesson,
  lessonView,
  loadLessonIds,
  stagesDone,
  studyOpenStage,
  totalXp,
} from './support/progress';
import {
  accountEmail,
  expectFullySynced,
  signIn,
  syncButton,
} from './support/signIn';

test.describe('M7 sign-in and sync between two devices', () => {
  test.beforeEach(async () => {
    test.setTimeout(240_000);
    await requireLocalSupabase();
  });

  test('FR-18 FR-19: A signs in and learns; B learns logged out, signs in, and both end up with both', async ({
    browser,
    page: pageA,
    request,
  }, testInfo) => {
    const email = accountEmail('sync', testInfo.project.name);
    const lessonIds = await loadLessonIds(request);

    // Device A: sign in through the local inbox link; the status reads Đã đồng bộ.
    await signIn(pageA, email);
    await expect(pageA.getByText(vi.account.callback.success)).toBeVisible();
    await expectFullySynced(pageA);

    // A learns the first open New Words stage (lesson 1 on a fresh database). The account keeps
    // data between runs, so what counts is that A's stage moved forward in this run.
    const lessonA = await findOpenLesson(pageA, lessonIds);
    const aBefore = await lessonView(pageA, lessonA);
    const xpABefore = await totalXp(pageA);
    await pageA.goto(`/bai/${lessonA}`);
    await studyOpenStage(pageA);
    await expectFullySynced(pageA);
    const aAfter = await lessonView(pageA, lessonA);
    const xpAAfter = await totalXp(pageA);
    expect(stagesDone(aAfter)).toBeGreaterThan(stagesDone(aBefore));
    expect(xpAAfter).toBeGreaterThan(xpABefore);

    // Device B: a new browser context. Logged out it learns the first stage of another lesson
    // (lesson 2 on a fresh database).
    const contextB = await browser.newContext();
    try {
      const pageB = await contextB.newPage();
      const lessonB = lessonIds.find((id) => id !== lessonA);
      if (lessonB === undefined) throw new Error('Need two lessons');
      await pageB.goto('/');
      await expect(syncButton(pageB, 'signedOut')).toBeVisible();
      expect((await lessonView(pageB, lessonA)).kind).toBe('open');
      expect(stagesDone(await lessonView(pageB, lessonA))).toBe(0);
      await pageB.goto(`/bai/${lessonB}`);
      await studyOpenStage(pageB);
      const xpBLocal = await totalXp(pageB);
      expect(xpBLocal).toBeGreaterThan(0);
      const bOwn = await lessonView(pageB, lessonB);
      expect(stagesDone(bOwn)).toBeGreaterThan(0);

      // B signs in: its own data is merged with A's. B must now show A's stage of lesson A, its
      // own stage of lesson B, and the XP of both devices together.
      await signIn(pageB, email);
      await expectTotalXpEventually(pageB, xpAAfter + xpBLocal);
      const bSeesA = await lessonView(pageB, lessonA);
      expect(stagesDone(bSeesA)).toBe(stagesDone(aAfter));
      expect(stagesDone(bSeesA)).toBeGreaterThan(0);
      const bSeesOwn = await lessonView(pageB, lessonB);
      expect(stagesDone(bSeesOwn)).toBeGreaterThanOrEqual(stagesDone(bOwn));
      await expectFullySynced(pageB);

      // A reloads and now shows B's lesson too: same XP as B, same stage of lesson B.
      await expectTotalXpEventually(pageA, xpAAfter + xpBLocal);
      const aSeesB = await lessonView(pageA, lessonB);
      expect(stagesDone(aSeesB)).toBe(stagesDone(bSeesOwn));
      expect(stagesDone(aSeesB)).toBeGreaterThanOrEqual(stagesDone(bOwn));
      expect(stagesDone(await lessonView(pageA, lessonA))).toBe(
        stagesDone(aAfter),
      );
    } finally {
      await contextB.close();
    }
  });
});
