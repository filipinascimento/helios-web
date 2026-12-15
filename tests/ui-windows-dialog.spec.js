// Surfaces and the dialog: docs/ui/spec/05_panels.md, section 1, and
// docs/ui/spec/06_windows_and_overlays.md, sections 4 and 10.
import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

const box = (page) => page.locator('dialog.helios-dialog__box');
const result = (page) => page.locator('.gallery-result');
const opener = (page) => page.locator('.helios-button').first();

test.describe('windows: dialog', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('windows-dialog-01: confirm resolves true on the confirming action, false on Cancel, on Escape, on the close button and on a backdrop press', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await opener(page).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(result(page)).toHaveText('true');
    await expect(box(page)).toHaveCount(0);

    await opener(page).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(result(page)).toHaveText('false');

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(result(page)).toHaveText('false');
    await expect(box(page)).toHaveCount(0);

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(result(page)).toHaveText('false');

    await page.evaluate(() => { document.querySelector('.gallery-result').textContent = ''; });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    // A press inside, on the padding, does not close it.
    const place = await box(page).boundingBox();
    await page.mouse.click(place.x + 4, place.y + place.height - 4);
    await expect(box(page)).toBeVisible();
    await expect(result(page)).toHaveText('');
    await page.mouse.click(place.x - 30, place.y - 30);
    await expect(result(page)).toHaveText('false');
    await expect(box(page)).toHaveCount(0);
  });

  test('windows-dialog-02: while a dialog is open, Tab never reaches an element behind it', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'content' });
    await opener(page).click();
    await expect(box(page)).toBeVisible();
    const seen = [];
    for (let step = 0; step < 14; step += 1) {
      await page.keyboard.press('Tab');
      seen.push(await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body) return 'outside the page';
        return active.closest('dialog.helios-dialog__box') ? 'dialog' : `behind: ${active.className}`;
      }));
    }
    // Focus may leave to the browser's own interface, and never goes to the page behind.
    expect(seen.filter((where) => where.startsWith('behind'))).toEqual([]);
    expect(seen.filter((where) => where === 'dialog').length).toBeGreaterThan(8);
    // The page behind does not take a press either.
    expect(await opener(page).evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return top === node || node.contains(top);
    })).toBe(false);
    await page.getByRole('button', { name: 'Done' }).click();
  });

  test('windows-dialog-03: closing returns focus to the button that opened the dialog', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    for (const close of [
      () => page.getByRole('button', { name: 'Cancel' }).click(),
      () => page.keyboard.press('Escape'),
      () => page.getByRole('button', { name: 'Restore', exact: true }).press('Enter'),
    ]) {
      await opener(page).focus();
      await page.keyboard.press('Enter');
      await expect(box(page)).toBeVisible();
      await expect(opener(page)).not.toBeFocused();
      await close();
      await expect(box(page)).toHaveCount(0);
      await expect(opener(page)).toBeFocused();
    }
  });

  test('windows-dialog-06: two confirmations asked in one task are shown one after the other and resolve separately', async ({ page }) => {
    await openGallery(page, { component: 'dialog', state: 'confirm' });
    await page.evaluate(() => {
      const { lib, scope } = window.__ui;
      window.answers = [];
      lib.HeliosDialog.confirm(scope, { heading: 'First', message: 'One?' }).then((value) => window.answers.push(['first', value]));
      lib.HeliosDialog.confirm(scope, { heading: 'Second', message: 'Two?' }).then((value) => window.answers.push(['second', value]));
    });
    await expect(page.getByRole('dialog', { name: 'First' })).toBeVisible();
    expect(await page.locator('.helios-dialog').count()).toBe(1);
    await expect(page.getByRole('dialog', { name: 'Second' })).toHaveCount(0);
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByRole('dialog', { name: 'Second' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'First' })).toHaveCount(0);
    expect(await page.evaluate(() => window.answers)).toEqual([['first', true]]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(box(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.answers)).toEqual([['first', true], ['second', false]]);
  });
});
