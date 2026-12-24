import { expect, test, type Page } from '@playwright/test';

const PATHS = ['/', '/events', '/about', '/give'] as const;
const MOBILE_WIDTHS = [320, 360, 390] as const;
const DESKTOP_WIDTH = 1440;

async function setLanguage(page: Page, lang: 'en' | 'vi'): Promise<void> {
  await page.evaluate((l) => localStorage.setItem('vgc-lang', l), lang);
  await page.reload();
  await page.waitForLoadState('networkidle');
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function assertInViewport(locator: ReturnType<Page['locator']>, page: Page): Promise<void> {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
}

test.describe('mobile header layout', () => {
  for (const width of MOBILE_WIDTHS) {
    for (const path of PATHS) {
      for (const lang of ['en', 'vi'] as const) {
        test(`${width}px ${path} ${lang} — no overflow, mobile menu toggles`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(path);
          await setLanguage(page, lang);
          await assertNoHorizontalOverflow(page);

          const menuButton = page.locator('header .burger');
          await expect(menuButton).toBeVisible();
          await assertInViewport(menuButton, page);

          await menuButton.click();
          await expect(menuButton).toHaveAttribute('aria-expanded', 'true');
          await assertInViewport(menuButton, page);

          await menuButton.click();
          await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
        });
      }
    }
  }
});

test.describe('desktop header layout', () => {
  for (const path of PATHS) {
    for (const lang of ['en', 'vi'] as const) {
      test(`${DESKTOP_WIDTH}px ${path} ${lang} — no horizontal overflow`, async ({ page }) => {
        await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
        await page.goto(path);
        await setLanguage(page, lang);
        await assertNoHorizontalOverflow(page);
      });
    }
  }
});

test.describe('VI event category badges', () => {
  const englishCategory = /\b(Worship|Prayer|Family|Community|Youth)\b/;

  test('home upcoming section shows Thờ phượng, not English category names', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
    await page.goto('/');
    await setLanguage(page, 'vi');

    const tags = page.locator('.event-card__tag');
    await expect(tags.first()).toBeVisible();
    await expect(tags.first()).toHaveText('Thờ phượng');
    const tagTexts = await tags.allTextContents();
    for (const text of tagTexts) {
      expect(text).not.toMatch(englishCategory);
    }
  });

  test('events list shows localized category tag in VI', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
    await page.goto('/events');
    await setLanguage(page, 'vi');

    const tag = page.locator('.ev__tag').first();
    await expect(tag).toBeVisible();
    await expect(tag).toContainText('Thờ phượng');
    const tagTexts = await page.locator('.ev__tag').allTextContents();
    for (const text of tagTexts) {
      expect(text).not.toMatch(englishCategory);
    }
  });
});