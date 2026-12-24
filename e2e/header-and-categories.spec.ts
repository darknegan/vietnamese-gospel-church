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

const IVORY = '#f6f1e9';
const CRIMSON = '#8a2433';
const RAISED = '#211b17';
const MUTED_ON_DARK = '#b9ad9d';

function hexRgb(css: string): string {
  const trimmed = css.trim().toLowerCase();
  if (trimmed.startsWith('#')) {
    return trimmed.length === 4
      ? `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
      : trimmed;
  }
  const match = trimmed.match(/rgba?\(([^)]+)\)/);
  if (!match) {
    return trimmed;
  }
  const parts = match[1].split(',').map((s) => s.trim());
  const r = Math.round(Number(parts[0]));
  const g = Math.round(Number(parts[1]));
  const b = Math.round(Number(parts[2]));
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

function isTransparentBackground(css: string): boolean {
  const v = css.trim().toLowerCase();
  return v === 'transparent' || v === 'rgba(0, 0, 0, 0)';
}

async function computedStyles(
  locator: ReturnType<Page['locator']>,
  properties: string[],
): Promise<Record<string, string>> {
  return locator.evaluate((el, props) => {
    const cs = getComputedStyle(el);
    const out: Record<string, string> = {};
    for (const p of props) {
      out[p] = cs.getPropertyValue(p);
    }
    return out;
  }, properties);
}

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

test.describe('computed brand styles (PrimeNG overrides)', () => {
  test('visit-cta primary & outline buttons', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 1200 });
    await page.goto('/');
    await page.locator('.visit-cta').scrollIntoViewIfNeeded();

    const primary = page.locator('.visit-cta .visit-cta__btn-ivory').first();
    const outline = page.locator('.visit-cta .visit-cta__btn-outline').first();
    await expect(primary).toBeVisible();
    await expect(outline).toBeVisible();

    const primaryStyles = await computedStyles(primary, ['background-color', 'color']);
    expect(hexRgb(primaryStyles['background-color'])).toBe(IVORY);
    expect(hexRgb(primaryStyles['color'])).toBe(CRIMSON);

    const outlineStyles = await computedStyles(outline, ['background-color', 'color', 'border-top-color']);
    expect(isTransparentBackground(outlineStyles['background-color'])).toBe(true);
    expect(hexRgb(outlineStyles['color'])).toBe(IVORY);
    expect(hexRgb(outlineStyles['border-top-color'])).toBe(IVORY);
  });

  test('about beliefs accordion dark surface', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/about');
    await page.locator('p-accordion.beliefs__accordion').scrollIntoViewIfNeeded();

    const header = page.locator('.beliefs__accordion .p-accordionheader').first();
    const content = page.locator('.beliefs__accordion .p-accordioncontent-content').first();
    await expect(content).toBeVisible();

    const headerStyles = await computedStyles(header, ['background-color', 'color']);
    expect(hexRgb(headerStyles['background-color'])).toBe(RAISED);
    expect(hexRgb(headerStyles['color'])).toBe(IVORY);
    expect(hexRgb(headerStyles['background-color'])).not.toBe('#334155');

    const contentStyles = await computedStyles(content, ['background-color', 'color']);
    expect(hexRgb(contentStyles['background-color'])).toBe(RAISED);
    expect(hexRgb(contentStyles['color'])).toBe(MUTED_ON_DARK);
    expect(hexRgb(contentStyles['background-color'])).not.toBe('#ffffff');
  });

  test('home hero Watch online outlined button', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
    await page.goto('/');
    const btn = page.locator('.hero .hero__btn-outline').first();
    await expect(btn).toBeVisible();
    const styles = await computedStyles(btn, ['color', 'border-top-color']);
    expect(hexRgb(styles['color'])).toBe(IVORY);
    expect(hexRgb(styles['border-top-color'])).toBe(IVORY);
  });

  test('mobile drawer links on dark header', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await page.locator('header .burger').click();
    const link = page.locator('.mobile__link:not(.is-active)').first();
    await expect(link).toBeVisible();
    const styles = await computedStyles(link, ['color']);
    expect(hexRgb(styles['color'])).toBe(IVORY);

    const planVisit = page.locator('.mobile__cta.p-button, a.mobile__cta').first();
    await expect(planVisit).toBeVisible();
    const ctaStyles = await computedStyles(planVisit, ['color', 'border-top-color']);
    expect(hexRgb(ctaStyles['color'])).toBe(IVORY);
  });
});

test.describe('spec photo assets', () => {
  test('key hero and mosaic images match REFRESH-SPEC paths', async ({ page }) => {
    await page.setViewportSize({ width: DESKTOP_WIDTH, height: 900 });
    await page.goto('/');
    await expect(page.locator('.hero__media img')).toHaveAttribute('src', /1000014645/);
    await expect(page.locator('.bento__tile--tall img')).toHaveAttribute('src', /1000015313/);

    await page.goto('/ministries');
    await expect(page.locator('.inner-hero__media img')).toHaveAttribute('src', /1000014625/);
    await expect(page.locator('.min-card').filter({ hasText: /Worship|Thờ/i }).locator('img').first()).toHaveAttribute(
      'src',
      /1000014645/,
    );
  });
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