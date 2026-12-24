import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

// With the service worker blocked, page.route sees every request, so the bundle can be held back.
test.use({ serviceWorkers: 'block' });

const SETTINGS_PATH = '/cai-dat';
const MIRROR_KEY = 'hoc-tieng-trung:theme';
const BUNDLE = /\/assets\/.*\.js$/;
const themeText = vi.pages.settings.preferences.themeOptions;

/** Dark theme values of --page and --ink in src/index.css, as computed colours. */
const DARK_PAGE = 'rgb(15, 23, 42)';
const DARK_INK = 'rgb(241, 245, 249)';
const DARK_THEME_COLOR = '#0f172a';
const LIGHT_THEME_COLOR = '#b91c1c';

const PAGES = [
  '/',
  '/hanh-trinh/1',
  '/on-tap',
  '/tu-dien',
  '/tien-do',
  '/cai-dat',
  '/dang-nhap',
] as const;

function htmlIsDark(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    document.documentElement.classList.contains('dark'),
  );
}

function themeColor(page: Page): Promise<string | null> {
  return page.evaluate(
    () =>
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute('content') ?? null,
  );
}

function mirror(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), MIRROR_KEY);
}

async function chooseTheme(
  page: Page,
  option: keyof typeof themeText,
): Promise<void> {
  await page.getByText(themeText[option], { exact: true }).click();
  await expect(
    page.getByLabel(themeText[option], { exact: true }),
  ).toBeChecked();
  // Saved to IndexedDB and mirrored for the next start.
  await expect.poll(() => mirror(page)).toBe(option);
}

/** Reloads with the app bundle held back, so only index.html and its inline script run. */
async function reloadWithoutBundle(page: Page): Promise<void> {
  await page.route(BUNDLE, (route) => route.abort());
  await page.reload();
  await expect(page.locator('#root')).toBeEmpty();
}

async function allowBundle(page: Page): Promise<void> {
  await page.unroute(BUNDLE);
}

test('FR-13: after choosing Tối and reloading, html is dark before the app bundle runs', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(SETTINGS_PATH);
  await chooseTheme(page, 'dark');
  expect(await htmlIsDark(page)).toBe(true);
  expect(await themeColor(page)).toBe(DARK_THEME_COLOR);

  await reloadWithoutBundle(page);
  expect(await htmlIsDark(page)).toBe(true);
  expect(await themeColor(page)).toBe(DARK_THEME_COLOR);

  await allowBundle(page);
  await page.reload();
  await expect(page.getByLabel(themeText.dark, { exact: true })).toBeChecked();
  expect(await htmlIsDark(page)).toBe(true);
});

test('FR-13: Theo máy follows the system preference, also without a reload', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(SETTINGS_PATH);
  await chooseTheme(page, 'dark');
  await chooseTheme(page, 'system');
  await expect.poll(() => htmlIsDark(page)).toBe(true);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => htmlIsDark(page)).toBe(false);
  expect(await themeColor(page)).toBe(LIGHT_THEME_COLOR);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => htmlIsDark(page)).toBe(true);
  expect(await themeColor(page)).toBe(DARK_THEME_COLOR);

  // Before the bundle runs, the inline script reads the system preference too.
  await reloadWithoutBundle(page);
  expect(await htmlIsDark(page)).toBe(true);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('#root')).toBeEmpty();
  expect(await htmlIsDark(page)).toBe(false);

  await allowBundle(page);
  await page.reload();
  await expect(
    page.getByLabel(themeText.system, { exact: true }),
  ).toBeChecked();
  expect(await htmlIsDark(page)).toBe(false);
});

test('FR-13: with Sáng the page stays light under a dark system preference', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(SETTINGS_PATH);
  await expect.poll(() => htmlIsDark(page)).toBe(true);
  await chooseTheme(page, 'light');
  await expect.poll(() => htmlIsDark(page)).toBe(false);
  expect(await themeColor(page)).toBe(LIGHT_THEME_COLOR);

  await reloadWithoutBundle(page);
  expect(await htmlIsDark(page)).toBe(false);

  await allowBundle(page);
  await page.reload();
  await expect(page.getByLabel(themeText.light, { exact: true })).toBeChecked();
  expect(await htmlIsDark(page)).toBe(false);
});

test('FR-13: in the dark theme every main page and the login page have a dark background and light text', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(SETTINGS_PATH);
  await chooseTheme(page, 'dark');

  for (const path of PAGES) {
    await page.goto(path);
    const main = page.locator('main');
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await htmlIsDark(page)).toBe(true);
    const colours = await main.evaluate((element) => {
      const shell = getComputedStyle(element.parentElement as HTMLElement);
      const heading = element.querySelector('h1') as HTMLElement;
      return {
        html: getComputedStyle(document.documentElement).backgroundColor,
        shell: shell.backgroundColor,
        text: getComputedStyle(element).color,
        heading: getComputedStyle(heading).color,
      };
    }, undefined);
    expect(colours, path).toEqual({
      html: DARK_PAGE,
      shell: DARK_PAGE,
      text: DARK_INK,
      heading: DARK_INK,
    });
  }
});
