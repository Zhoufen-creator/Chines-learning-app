import { expect, type Locator, type Page } from '@playwright/test';
import { vi } from '../../../src/i18n/vi';
import { clearMailbox, waitForLoginLink } from './mailbox';

const loginText = vi.account.login;
const callbackText = vi.account.callback;
const syncText = vi.sync;

type SyncStateName = keyof typeof syncText.states;

/**
 * Seeded local account of a spec and project: every spec and project pair has its own, so
 * parallel projects never share an account (see supabase/seed.sql).
 */
export function accountEmail(
  spec: 'sync' | 'offline',
  projectName: string,
): string {
  return `e2e-${spec}-${projectName}@example.com`;
}

/** The sync status button, optionally only when it shows the given state. */
export function syncButton(page: Page, state?: SyncStateName): Locator {
  const name =
    state === undefined
      ? new RegExp(`^${syncText.buttonLabel}: `)
      : `${syncText.buttonLabel}: ${syncText.states[state]}`;
  return page.getByRole('button', { name });
}

/**
 * Waits for Đã đồng bộ with nothing left to send: the status panel lists no pending changes.
 * Leaves the panel closed.
 */
export async function expectFullySynced(page: Page): Promise<void> {
  const button = syncButton(page, 'synced');
  await expect(button).toBeVisible();
  await button.click();
  const panel = page.getByRole('group', { name: syncText.buttonLabel });
  await expect(panel).toContainText(syncText.lastSync);
  await expect(panel).not.toContainText(syncText.pending);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/**
 * Signs the page's browser context in through /dang-nhap and the link from the local inbox. Ends
 * on the success page with the status Đã đồng bộ.
 */
export async function signIn(page: Page, email: string): Promise<void> {
  await clearMailbox(email);
  await page.goto('/dang-nhap');
  await page.getByLabel(loginText.emailLabel).fill(email);
  await page.getByRole('button', { name: loginText.submit }).click();
  await expect(page.getByText(loginText.results.sent)).toBeVisible();

  const link = await waitForLoginLink(email);
  await page.goto(link);
  await expect(page).toHaveURL(/\/dang-nhap\/xong/);
  await expect(page.getByText(callbackText.success)).toBeVisible();
  await expect(syncButton(page, 'synced')).toBeVisible();
}
