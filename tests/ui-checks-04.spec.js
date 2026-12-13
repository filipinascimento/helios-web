// Open checks of docs/ui/spec/04_settings.md.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('settings', () => {
  test('settings-disclosure-05: the browser\'s find-in-page opens a closed disclosure that contains the match (Chromium)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Chromium opens a closed <details> for a match of find-in-page; the check is for Chromium');
    const watch = watchPage(page);
    await openGallery(page, { component: 'disclosure', state: 'closed' });
    const content = page.locator('.helios-disclosure__content');
    await expect(content).toBeHidden();
    expect(await page.evaluate(() => window.__ui.element.open)).toBe(false);
    // A text fragment is the search of find-in-page started from the address: the browser looks for the text in the
    // page, closed <details> included, and opens the one that holds it.
    const url = new URL(page.url());
    url.hash = ':~:text=Rim%20light';
    await page.goto(url.href);
    await expect(content).toBeVisible();
    await expect(page.locator('.helios-disclosure')).toHaveAttribute('open', '');
    // The element took the browser's opening as its own state.
    expect(await page.evaluate(() => window.__ui.element.open)).toBe(true);
    watch.assertClean();
  });
});
