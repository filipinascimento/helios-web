import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('gallery', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  for (const theme of ['dark', 'light', 'high-contrast']) {
    for (const size of ['pointer', 'touch']) {
      test(`every state of every entry mounts in the ${theme} theme, ${size} size`, async ({ page }) => {
        await openGallery(page);
        const result = await page.evaluate(async ({ theme, size }) => {
          const { entries, mountState, stage } = window.__ui;
          const out = { count: 0, quiet: [], titles: [], empty: [] };
          for (const entry of entries) {
            for (const [stateId, state] of Object.entries(entry.states)) {
              const mounted = mountState(stage, entry.id, stateId, { theme, size });
              await mounted.element.updateComplete;
              out.count += 1;
              const box = mounted.element.getBoundingClientRect();
              if (!state.blank && (box.width < 4 || box.height < 4)) out.empty.push(`${entry.id}/${stateId}: ${box.width}x${box.height}`);
              // No native title: the library has its own tooltips.
              if (mounted.scope.querySelector('[title]')) out.titles.push(`${entry.id}/${stateId}`);
              if (!state.warns) out.quiet.push(`${entry.id}/${stateId}`);
              mounted.scope.remove();
            }
          }
          return out;
        }, { theme, size });
        expect(result.count).toBeGreaterThan(80);
        expect(result.empty).toEqual([]);
        expect(result.titles).toEqual([]);
        // Only the states that say so may warn (an unknown key).
        const expected = ['demo.nothing', 'demo.mappers.node', 'layout-positions', 'demo.layout.missing'];
        expect(watch.warnings.filter((text) => !expected.some((name) => text.includes(name)))).toEqual([]);
      });
    }
  }

  test('the gallery page lists every entry', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/docs/ui-gallery/index.html');
    await expect(page.locator('.gallery-entry')).toHaveCount(await page.evaluate(async () => (await import('/docs/ui-gallery/entries/index.js')).entries.length));
    await expect(page.getByRole('switch', { name: 'Dimension, 3D' }).first()).toBeVisible();
    if (process.env.UI_GALLERY_SHOT) await page.screenshot({ path: process.env.UI_GALLERY_SHOT, fullPage: true });
  });

  // UI_GALLERY_SHOT=/path.png UI_GALLERY_QUERY='only=setting-row&theme=light' saves a picture of part of the gallery.
  // UI_GALLERY_SCALE=3 magnifies it; UI_GALLERY_WIDTH=700 narrows the page.
  test('a picture of the entries named in UI_GALLERY_QUERY', async ({ browser, baseURL }) => {
    test.skip(!process.env.UI_GALLERY_SHOT || !process.env.UI_GALLERY_QUERY, 'only on request');
    const context = await browser.newContext({
      baseURL,
      viewport: { width: Number(process.env.UI_GALLERY_WIDTH) || 1240, height: 900 },
      deviceScaleFactor: Number(process.env.UI_GALLERY_SCALE) || 1,
    });
    const page = await context.newPage();
    await page.goto(`/docs/ui-gallery/index.html?${process.env.UI_GALLERY_QUERY}`);
    await expect(page.locator('.gallery-entry').first()).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.UI_GALLERY_SHOT, fullPage: true });
    await context.close();
  });
});
