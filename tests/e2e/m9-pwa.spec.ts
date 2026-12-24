import { expect, test, type Page } from '@playwright/test';
import { vi } from '../../src/i18n/vi';

const LESSON_PATH = '/bai/h1-l01';
const LESSON_TITLE = 'Xin chào, Bắc Kinh!';
const CONTENT_FILES = [
  'lessons.json',
  'search-index.json',
  'hsk1.json',
  'hsk2.json',
  'hsk3.json',
];

interface ManifestIcon {
  src: string;
  sizes: string;
  type?: string;
  purpose?: string;
}

interface Manifest {
  name: string;
  short_name?: string;
  start_url: string;
  display: string;
  icons: ManifestIcon[];
}

interface InstallabilityError {
  errorId: string;
  errorArguments: { name: string; value: string }[];
}

/** Resolves once a service worker controls the page. */
async function waitForController(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
}

/** Names of the given content files that no cache holds yet. */
function missingContent(page: Page, files: string[]): Promise<string[]> {
  return page.evaluate(async (names) => {
    const missing: string[] = [];
    for (const name of names) {
      if ((await caches.match(`/content/${name}`)) === undefined) {
        missing.push(name);
      }
    }
    return missing;
  }, files);
}

test('NFR-1: the built index.html links the manifest exactly once', async ({
  request,
}) => {
  const response = await request.get('/');
  expect(response.ok()).toBe(true);
  const html = await response.text();
  const links = html.match(/<link\b[^>]*\brel=["']manifest["'][^>]*>/g) ?? [];
  expect(links).toHaveLength(1);
});

test('NFR-1: the manifest is complete and every icon loads', async ({
  page,
}) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).not.toBeNull();
  const manifestUrl = new URL(href ?? '', page.url()).toString();
  const response = await page.request.get(manifestUrl);
  expect(response.ok()).toBe(true);
  const manifest = (await response.json()) as Manifest;

  expect(manifest.name).toBeTruthy();
  expect(manifest.short_name).toBeTruthy();
  expect(manifest.start_url).toBe('/');
  expect(manifest.display).toBe('standalone');

  const sizes = manifest.icons.map((icon) => icon.sizes);
  expect(sizes).toContain('192x192');
  expect(sizes).toContain('512x512');
  expect(
    manifest.icons.some(
      (icon) => icon.purpose === 'maskable' && icon.sizes === '512x512',
    ),
  ).toBe(true);

  for (const icon of manifest.icons) {
    const iconResponse = await page.request.get(
      new URL(icon.src, manifestUrl).toString(),
    );
    expect(iconResponse.status(), icon.src).toBe(200);
    expect(iconResponse.headers()['content-type'], icon.src).toContain(
      'image/png',
    );
    expect((await iconResponse.body()).length, icon.src).toBeGreaterThan(100);
  }
});

test('NFR-1: Chromium reports no installability error except the private window one', async ({
  page,
}) => {
  await page.goto('/');
  await waitForController(page);
  const session = await page.context().newCDPSession(page);
  await session.send('Page.enable');

  // Playwright contexts are private windows; that is the only error allowed.
  const blocking = async (): Promise<string[]> => {
    const result = (await session.send('Page.getInstallabilityErrors')) as {
      installabilityErrors: InstallabilityError[];
    };
    return result.installabilityErrors
      .map((error) => error.errorId)
      .filter((id) => id !== 'in-incognito');
  };
  await expect.poll(blocking, { timeout: 20_000 }).toEqual([]);
});

test('FR-14: a first visit that opens a lesson directly works offline everywhere', async ({
  page,
  context,
}) => {
  // The very first page is the lesson, so the worker takes control mid-visit.
  await page.goto(LESSON_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();
  await waitForController(page);
  await expect
    .poll(() => missingContent(page, CONTENT_FILES), { timeout: 30_000 })
    .toEqual([]);

  await context.setOffline(true);

  await page.goto(LESSON_PATH);
  await expect(
    page.getByRole('heading', { level: 1, name: LESSON_TITLE }),
  ).toBeVisible();
  await expect(
    page.getByText(new RegExp(`^${vi.pages.lesson.stage} 1/\\d+$`)),
  ).toBeVisible();

  await page.goto('/hanh-trinh/3');
  await expect(
    page.getByRole('heading', { level: 1, name: vi.pages.journey.title }),
  ).toBeVisible();
  await expect(
    page.getByRole('link').filter({ hasText: /\S/ }),
  ).not.toHaveCount(0);

  await page.goto('/tu-dien');
  await expect(
    page.getByRole('heading', { level: 1, name: vi.pages.dictionary.title }),
  ).toBeVisible();
  await page.getByLabel(vi.pages.dictionary.searchLabel).fill('xuesheng');
  await expect(
    page
      .getByRole('list', { name: vi.pages.dictionary.resultsLabel })
      .getByRole('button')
      .filter({ hasText: '学生' })
      .first(),
  ).toBeVisible();
  await expect(page.getByText(vi.pages.dictionary.loadError)).toHaveCount(0);
});

test('FR-14: a content file that does not exist leaves no cache entry', async ({
  page,
}) => {
  await page.goto('/');
  await waitForController(page);
  await expect
    .poll(() => missingContent(page, ['lessons.json']), { timeout: 30_000 })
    .toEqual([]);

  const missing = '/content/does-not-exist.json';
  const info = await page.evaluate(async (url) => {
    const response = await fetch(url);
    return {
      status: response.status,
      type: response.headers.get('content-type') ?? '',
    };
  }, missing);
  // The static host answers with the HTML fallback, which must not be cached.
  expect(info.type).toContain('text/html');

  // Let the worker finish any background cache write before looking.
  await page.waitForTimeout(1_000);
  const cached = await page.evaluate(async (url) => {
    const entries: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (request.url.endsWith(url)) entries.push(`${name} ${request.url}`);
      }
    }
    return entries;
  }, missing);
  expect(cached).toEqual([]);
});
