import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

const SETTINGS_PATH = '/cai-dat';
const DICTIONARY_PATH = '/tu-dien';
const DATABASE = 'hoc-tieng-trung';

const dictionaryText = vi.pages.dictionary;
const preferencesText = vi.pages.settings.preferences;

/** Reads the saved settings straight from IndexedDB, as key to value. */
async function savedSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    (name) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const all = db
            .transaction('settings', 'readonly')
            .objectStore('settings')
            .getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            db.close();
            const result: Record<string, unknown> = {};
            for (const row of all.result as { key: string; value: unknown }[]) {
              result[row.key] = row.value;
            }
            resolve(result);
          };
        };
      }),
    DATABASE,
  );
}

test('FR-10: search by toneless pinyin finds a word and opens its detail', async ({
  page,
}) => {
  await page.goto(DICTIONARY_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: dictionaryText.title }),
  ).toBeVisible();

  await page.getByLabel(dictionaryText.searchLabel).fill('xuesheng');
  const results = page.getByRole('list', { name: dictionaryText.resultsLabel });
  const result = results
    .getByRole('button')
    .filter({ hasText: '学生' })
    .first();
  await expect(result).toBeVisible();
  await expect(result).toContainText('xué shēng');
  await expect(page.getByTestId('dictionary-count')).not.toHaveText(
    dictionaryText.noResults,
  );

  await result.click();
  const detail = page.getByRole('article', { name: '学生' });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { level: 2 })).toHaveText('学生');
  await expect(detail).toContainText('xué shēng');
  await expect(detail).toContainText('học sinh');
  await expect(detail).toContainText('HSK 1');
});

test('FR-13: tone colours off and dark theme are kept after reload', async ({
  page,
}) => {
  await page.goto(SETTINGS_PATH);
  const toneColors = page.getByLabel(preferencesText.toneColors);
  const darkTheme = page.getByLabel(preferencesText.themeOptions.dark, {
    exact: true,
  });
  await expect(toneColors).toBeChecked();
  await expect(darkTheme).not.toBeChecked();
  await expect(page.locator('html')).not.toHaveClass(/dark/);

  await toneColors.uncheck();
  await page
    .getByText(preferencesText.themeOptions.dark, { exact: true })
    .click();
  await expect(toneColors).not.toBeChecked();
  await expect(darkTheme).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains('dark')),
    )
    .toBe(true);

  // Wait until both values are saved, then reload.
  await expect
    .poll(() => savedSettings(page))
    .toMatchObject({ toneColors: false, theme: 'dark' });
  await page.reload();

  await expect(page.getByLabel(preferencesText.toneColors)).not.toBeChecked();
  await expect(
    page.getByLabel(preferencesText.themeOptions.dark, { exact: true }),
  ).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains('dark')),
    )
    .toBe(true);

  // Pinyin on another page is no longer coloured.
  await page.goto(`${DICTIONARY_PATH}?q=xuesheng`);
  const pinyin = page
    .getByRole('list', { name: dictionaryText.resultsLabel })
    .getByRole('button')
    .filter({ hasText: '学生' })
    .first()
    .locator('[lang="zh-Latn-pinyin"] [data-tone]')
    .first();
  await expect(pinyin).toBeVisible();
  await expect(pinyin).not.toHaveAttribute('style', /color/);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.classList.contains('dark')),
    )
    .toBe(true);
});
