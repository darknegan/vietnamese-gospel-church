import { expect, test, type Page } from '@playwright/test';

const ROUTES = [
  '/',
  '/about',
  '/ministries',
  '/events',
  '/sermons',
  '/gallery',
  '/visit',
  '/give',
] as const;

const MOBILE_WIDTHS = [320, 360, 390] as const;
const DESKTOP_WIDTH = 1440;

const FORBIDDEN = [
  'Garden Grove',
  'Denny',
  '626 W Olive St',
  '(714) 555-0142',
  'hello@vietnamesegospel.church',
] as const;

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

async function assertNoForbiddenCopy(page: Page): Promise<void> {
  const text = await page.locator('body').innerText();
  for (const phrase of FORBIDDEN) {
    expect(text).not.toContain(phrase);
  }
}

test.describe('mobile header layout', () => {
  for (const width of MOBILE_WIDTHS) {
    for (const path of ROUTES) {
      for (const lang of ['en', 'vi'] as const) {
        test(`${width}px ${path} ${lang} — no overflow, mobile menu toggles`, async ({ page }) => {
          await page.setViewportSize({ width, height: 800 });
          await page.goto(path);
          await setLanguage(page, lang);
          await assertNoHorizontalOverflow(page);
          await assertNoForbiddenCopy(page);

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
  for (const path of ROUTES) {
    for (const lang of ['en', 'vi'] as const) {
      test(`${DESKTOP_WIDTH}px ${path} ${lang} — no overflow, single-line nav`, async ({ page }) => {
        await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
        await page.goto(path);
        await setLanguage(page, lang);
        await assertNoHorizontalOverflow(page);
        await assertNoForbiddenCopy(page);

        const nav = page.locator('header .nav');
        await expect(nav).toBeVisible();

        const links = nav.locator('.nav__link');
        const count = await links.count();
        expect(count).toBe(7);

        for (let i = 0; i < count; i++) {
          const link = links.nth(i);
          const wraps = await link.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.scrollHeight > r.height + 1;
          });
          expect(wraps).toBe(false);
        }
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

    const tags = page.locator('.vgc-badge');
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