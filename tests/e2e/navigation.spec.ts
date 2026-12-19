import { expect, test } from '@playwright/test';

const PAGES = [
  { name: 'Hôm nay', hash: '#/' },
  { name: 'Hành trình', hash: '#/hanh-trinh/1' },
  { name: 'Ôn tập', hash: '#/on-tap' },
  { name: 'Từ điển', hash: '#/tu-dien' },
  { name: 'Tiến độ', hash: '#/tien-do' },
  { name: 'Cài đặt', hash: '#/cai-dat' },
] as const;

async function currentHash(page: import('@playwright/test').Page) {
  return page.evaluate(() => window.location.hash);
}

test.describe('M0: navigation', () => {
  test('M0: each nav link shows its page and URL hash', async ({ page }) => {
    await page.goto('./');
    const nav = page.getByRole('navigation');
    for (const { name, hash } of PAGES) {
      await nav.getByRole('link', { name, exact: true }).click();
      await expect.poll(() => currentHash(page)).toBe(hash);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    }
  });

  test('M0: #/hanh-trinh redirects to #/hanh-trinh/1', async ({ page }) => {
    await page.goto('./#/hanh-trinh');
    await expect.poll(() => currentHash(page)).toBe('#/hanh-trinh/1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Hành trình',
    );
  });

  test('M0: reload on #/tu-dien keeps the dictionary page', async ({
    page,
  }) => {
    await page.goto('./#/tu-dien');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Từ điển');
    await page.reload();
    await expect.poll(() => currentHash(page)).toBe('#/tu-dien');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Từ điển');
  });

  test('M0: nav layout matches the viewport', async ({ page }, testInfo) => {
    await page.goto('./');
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
