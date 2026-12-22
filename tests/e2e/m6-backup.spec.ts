import { readFile } from 'node:fs/promises';
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { DATABASE_NAME } from '../../src/data/progress/DexieProgressStore';
import { vi } from '../../src/i18n/vi';

const LESSON_ID = 'h1-l01';
const LESSON_PATH = `/bai/${LESSON_ID}`;
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const JOURNEY_PATH = '/hanh-trinh/1';
const SETTINGS_PATH = '/cai-dat';
const CORRUPT_FIXTURE = 'tests/fixtures/backup/corrupt.json';

const journeyText = vi.pages.journey;
const lessonText = vi.pages.lesson;
const flashcardText = vi.games.flashcard;
const backupText = vi.pages.settings.backup;

interface BackupJson {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  data: Record<string, unknown[]>;
}

function lessonStop(page: Page): Locator {
  return page.getByRole('link', { name: new RegExp(LESSON_TITLE) });
}

function stageLabel(page: Page, index: number, total: number): Locator {
  return page.getByText(`${lessonText.stage} ${index}/${total}`, {
    exact: true,
  });
}

async function expectLessonStatus(
  page: Page,
  status: keyof typeof journeyText.status,
): Promise<void> {
  await page.goto(JOURNEY_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: journeyText.title }),
  ).toBeVisible();
  const stop = lessonStop(page);
  await expect(stop).toContainText(
    `${journeyText.statusLabel}: ${journeyText.status[status]}`,
  );
}

/** Studies every card of the first New Words stage of lesson 1 with the keyboard. */
async function studyFirstStage(page: Page): Promise<{ total: number }> {
  await page.goto(LESSON_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();
  const stageText = await page
    .getByText(new RegExp(`^${lessonText.stage} 1/\\d+$`))
    .textContent();
  const total = Number(stageText?.split('/')[1]);
  expect(total).toBeGreaterThanOrEqual(2);

  const status = page.getByText(`${lessonText.cardsLeft}:`);
  await expect(status).toBeVisible();
  const stageSize = Number(((await status.textContent()) ?? '').split(':')[1]);
  expect(stageSize).toBeGreaterThanOrEqual(1);

  const flip = page.getByRole('button', { name: flashcardText.flip });
  const good = page.getByRole('button', {
    name: flashcardText.grades.good,
    exact: true,
  });
  for (let left = stageSize; left >= 1; left--) {
    await expect(flip).toBeVisible();
    await page.keyboard.press('Space');
    await expect(good).toBeVisible();
    await page.keyboard.press('3');
    if (left === 1) break;
    await expect(
      page.getByText(`${lessonText.cardsLeft}: ${left - 1}`, { exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByRole('region', { name: lessonText.summary.title }),
  ).toBeVisible();
  return { total };
}

/** Opens the settings page and exports a backup; returns the parsed file. */
async function exportBackup(
  page: Page,
  testInfo: TestInfo,
  name: string,
): Promise<BackupJson> {
  await page.goto(SETTINGS_PATH);
  const exportButton = page.getByRole('button', { name: backupText.export });
  await expect(exportButton).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(
    /^hoc-tieng-trung-backup-\d{4}-\d{2}-\d{2}\.json$/,
  );
  const path = testInfo.outputPath(name);
  await download.saveAs(path);
  const file = JSON.parse(await readFile(path, 'utf8')) as BackupJson;
  expect(file.app).toBe('hoc-tieng-trung');
  return file;
}

/** Deletes the progress database and reloads, so the app starts empty. */
async function clearProgress(page: Page): Promise<void> {
  const outcome = await page.evaluate(
    (name) =>
      new Promise<string>((resolve) => {
        const request = indexedDB.deleteDatabase(name);
        // The app's Dexie connection closes itself on versionchange, which
        // unblocks the request, so keep waiting for success after a block.
        request.onsuccess = () => resolve('success');
        request.onerror = () => resolve('error');
      }),
    DATABASE_NAME,
  );
  expect(outcome).toBe('success');
  await page.reload();
}

async function importFile(page: Page, path: string): Promise<void> {
  await page.goto(SETTINGS_PATH);
  await page.getByLabel(backupText.importLabel).setInputFiles(path);
}

test('FR-12: export, clear data and import restore the same progress', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const { total } = await studyFirstStage(page);
  await expectLessonStatus(page, 'in-progress');

  const before = await exportBackup(page, testInfo, 'before.json');
  expect(before.schemaVersion).toBe(1);
  expect(before.data['cards']?.length).toBeGreaterThan(0);
  expect(before.data['reviewLogs']?.length).toBeGreaterThan(0);

  // Wipe the database: the journey shows lesson 1 as not started again.
  await clearProgress(page);
  await expectLessonStatus(page, 'not-started');

  const emptyExport = await exportBackup(page, testInfo, 'empty.json');
  expect(emptyExport.data['cards']).toEqual([]);
  expect(emptyExport.data['reviewLogs']).toEqual([]);

  // Import the first backup.
  await importFile(page, testInfo.outputPath('before.json'));
  await expect(
    page.getByRole('status').filter({ hasText: 'Đã nhập:' }),
  ).toBeVisible();
  await expect(page.getByText(backupText.importReloadHint)).toBeVisible();
  await page.reload();

  // The same progress is back: lesson 1 in progress and stage 2 offered.
  await expectLessonStatus(page, 'in-progress');
  await page.goto(LESSON_PATH);
  await expect(stageLabel(page, 2, total)).toBeVisible();
  await expect(stageLabel(page, 1, total)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: flashcardText.flip }),
  ).toBeVisible();

  // A new export holds the same data; only exportedAt may differ.
  const after = await exportBackup(page, testInfo, 'after.json');
  expect({ ...after, exportedAt: '' }).toEqual({ ...before, exportedAt: '' });
});

test('FR-12: importing the corrupt fixture is rejected and progress is unchanged', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const { total } = await studyFirstStage(page);
  const before = await exportBackup(page, testInfo, 'before.json');

  await importFile(page, CORRUPT_FIXTURE);
  const alert = page
    .getByRole('alert')
    .filter({ hasText: backupText.errors['not-json'] });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(backupText.unchanged);
  await expect(page.getByText('Đã nhập:')).toHaveCount(0);

  // Progress is intact on the page, after a reload and in a new export.
  await expectLessonStatus(page, 'in-progress');
  await page.goto(LESSON_PATH);
  await expect(stageLabel(page, 2, total)).toBeVisible();
  const after = await exportBackup(page, testInfo, 'after.json');
  expect({ ...after, exportedAt: '' }).toEqual({ ...before, exportedAt: '' });
});
