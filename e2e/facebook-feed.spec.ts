import { expect, test, type Page } from '@playwright/test';

const DESKTOP = 1440;
const MOBILE = 390;
const RAISED = '#211b17';
const GOLD = '#d9a45b';
const IVORY = '#f6f1e9';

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

function relativeLuminance(hex: string): number {
  const h = hexRgb(hex).slice(1);
  const channels = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(fg: string, bg: string): number {
  const L1 = relativeLuminance(fg);
  const L2 = relativeLuminance(bg);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

async function computedColor(locator: ReturnType<Page['locator']>): Promise<string> {
  const color = await locator.evaluate((el) => getComputedStyle(el).color);
  return hexRgb(color);
}

async function setLanguage(page: Page, lang: 'en' | 'vi'): Promise<void> {
  await page.evaluate((l) => localStorage.setItem('vgc-lang', l), lang);
  await page.reload();
  await page.waitForLoadState('networkidle');
}

const MOCK_POSTS = {
  configured: true,
  items: [
    {
      id: 'post1',
      createdTime: '2025-06-01T15:00:00Z',
      message: 'Mock church update',
      permalinkUrl: 'https://www.facebook.com/vgc/posts/1',
      imageUrl: '/api/facebook/media/mockpost',
    },
  ],
};

const MOCK_PHOTOS = {
  configured: true,
  items: [
    {
      id: 'ph1',
      createdTime: '2025-05-01T12:00:00Z',
      imageUrl: '/api/facebook/media/mockphoto',
      name: 'Fellowship Sunday',
    },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `ph-extra-${i}`,
      createdTime: '2025-05-01T12:00:00Z',
      imageUrl: `/api/facebook/media/extra${i}`,
    })),
  ],
};

test.describe('Facebook feed — unconfigured fallback', () => {
  for (const width of [DESKTOP, MOBILE] as const) {
    for (const lang of ['en', 'vi'] as const) {
      test(`${width}px ${lang}: no Latest Updates section, static gallery`, async ({ page }) => {
        await page.route('**/api/facebook/posts', (route) =>
          route.fulfill({ json: { configured: false, items: [] } }),
        );
        await page.route('**/api/facebook/photos', (route) =>
          route.fulfill({ json: { configured: false, items: [] } }),
        );
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/');
        await setLanguage(page, lang);
        await expect(page.locator('[data-testid="latest-updates"]')).toHaveCount(0);

        await page.goto('/gallery');
        await setLanguage(page, lang);
        const src = await page.locator('.mosaic img').first().getAttribute('src');
        expect(src).toMatch(/\/assets\//);
      });
    }
  }
});

test.describe('Facebook feed — mocked API', () => {
  for (const width of [DESKTOP, MOBILE] as const) {
    for (const lang of ['en', 'vi'] as const) {
      test(`${width}px ${lang}: synced posts on Home and photos on Gallery`, async ({ page }) => {
        await page.route('**/api/facebook/posts', (route) => route.fulfill({ json: MOCK_POSTS }));
        await page.route('**/api/facebook/photos', (route) => route.fulfill({ json: MOCK_PHOTOS }));
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/');
        await setLanguage(page, lang);
        const updates = page.locator('[data-testid="latest-updates"]');
        await expect(updates).toBeVisible();
        await expect(updates).toContainText(lang === 'vi' ? 'Tin tức mới nhất' : 'Latest updates');
        await expect(updates).toContainText('Mock church update');

        await page.goto('/gallery');
        await setLanguage(page, lang);
        const src = await page.locator('.mosaic img').first().getAttribute('src');
        expect(src).toBe('/api/facebook/media/mockphoto');
      });
    }
  }
});

test.describe('events Add to calendar contrast', () => {
  for (const lang of ['en', 'vi'] as const) {
    test(`${lang}: calendar text button >= 4.5:1 on raised band`, async ({ page }) => {
      await page.setViewportSize({ width: DESKTOP, height: 900 });
      await page.goto('/events');
      await setLanguage(page, lang);
      const btn = page.locator('.ev__btns .ev__btn-calendar').first();
      await expect(btn).toBeVisible();
      const color = await computedColor(btn);
      expect(contrastRatio(color, RAISED)).toBeGreaterThanOrEqual(4.5);

      await btn.hover();
      const hoverColor = await computedColor(btn);
      expect(contrastRatio(hoverColor, RAISED)).toBeGreaterThanOrEqual(4.5);
    });
  }
});