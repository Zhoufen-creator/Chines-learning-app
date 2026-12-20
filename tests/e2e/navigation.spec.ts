import { expect, test } from '@playwright/test';

const PAGES = [
  { name: 'Hôm nay', path: '/' },
  { name: 'Hành trình', path: '/hanh-trinh/1' },
  { name: 'Ôn tập', path: '/on-tap' },
  { name: 'Từ điển', path: '/tu-dien' },
  { name: 'Tiến độ', path: '/tien-do' },
  { name: 'Cài đặt', path: '/cai-dat' },
] as const;

async function currentPath(page: import('@playwright/test').Page) {
  return page.evaluate(() => window.location.pathname);
}

test.describe('M0: navigation', () => {
  test('M0: each nav link shows its page and URL path', async ({ page }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation');
    for (const { name, path } of PAGES) {
      await nav.getByRole('link', { name, exact: true }).click();
      await expect.poll(() => currentPath(page)).toBe(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    }
  });

  test('M0: /hanh-trinh redirects to /hanh-trinh/1', async ({ page }) => {
    await page.goto('/hanh-trinh');
    await expect.poll(() => currentPath(page)).toBe('/hanh-trinh/1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Hành trình',
    );
  });

  for (const { name, path } of [
    { name: 'Từ điển', path: '/tu-dien' },
    { name: 'Hành trình', path: '/hanh-trinh/1' },
  ]) {
    test(`M0: opening and reloading ${path} keeps the page`, async ({
      page,
    }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await page.reload();
      await expect.poll(() => currentPath(page)).toBe(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    });
  }

  test('M0: nav layout matches the viewport', async ({ page }, testInfo) => {
    await page.goto('/');
    const viewport = page.viewportSize();
    if (!viewport) throw new Error('Viewport is not set');
    const box = await page.getByRole('navigation').boundingBox();
    if (!box) throw new Error('Navigation has no bounding box');

    if (testInfo.project.name === 'mobile') {
      expect(box.y + box.height).toBeCloseTo(viewport.height, 0);
      expect(box.x).toBeCloseTo(0, 0);
      expect(box.width).toBeCloseTo(viewport.width, 0);
    } else {
      expect(box.x).toBeCloseTo(0, 0);
      expect(box.y).toBeCloseTo(0, 0);
      expect(box.height).toBeCloseTo(viewport.height, 0);
      expect(box.width).toBeLessThan(viewport.width / 2);
    }
  });
});
