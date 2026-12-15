import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('controls: buttons', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-button-02: Enter and Space press once each; a disabled or busy button does nothing', async ({ page }) => {
    await openGallery(page, { component: 'button', state: 'default' });
    await page.evaluate(() => {
      window.presses = 0;
      document.addEventListener('helios-press', () => { window.presses += 1; });
    });
    const button = page.getByRole('button', { name: 'Run layout' });
    await button.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    expect(await page.evaluate(() => window.presses)).toBe(2);
    await button.click();
    expect(await page.evaluate(() => window.presses)).toBe(3);

    for (const state of ['disabled', 'busy']) {
      await openGallery(page, { component: 'button', state });
      const result = await page.evaluate(() => {
        let presses = 0;
        let clicks = 0;
        const { element } = window.__ui;
        document.addEventListener('helios-press', () => { presses += 1; });
        document.addEventListener('click', () => { clicks += 1; });
        element.click();
        for (const key of ['Enter', ' ']) element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return { presses, clicks, disabled: element.getAttribute('aria-disabled'), busy: element.getAttribute('aria-busy'), tabIndex: element.tabIndex };
      });
      expect(result.presses, state).toBe(0);
      // A blocked button swallows the click, so a listener further out does not act on it.
      expect(result.clicks, state).toBe(0);
      // A busy button stays in the tab order, so focus is not lost while it works.
      if (state === 'busy') expect(result).toMatchObject({ busy: 'true', disabled: 'false', tabIndex: 0 });
      else expect(result).toMatchObject({ disabled: 'true', tabIndex: -1 });
    }
  });

  test('controls-iconbutton-03: keyboard focus shows the tooltip and Escape hides it', async ({ page }) => {
    await openGallery(page, { component: 'icon-button', state: 'header' });
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Close panel' })).toBeFocused();
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText('Close panel');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    // The button keeps its name without the tooltip, and has no native title.
    expect(await page.evaluate(() => window.__ui.element.hasAttribute('title'))).toBe(false);
  });
});

test.describe('controls: mode switch', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-modeswitch-03: two quick presses with a slow store apply both, in order', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'bound' });
    await page.evaluate(() => {
      const { settings, element } = window.__ui;
      window.writes = [];
      window.busy = 0;
      const set = settings.set.bind(settings);
      settings.set = (key, value, options) => new Promise((resolve) => {
        setTimeout(() => {
          window.writes.push(value);
          set(key, value, options);
          resolve();
        }, 200);
      });
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.oldValue !== 'true' && element.getAttribute('aria-busy') === 'true') window.busy += 1;
        }
      }).observe(element, { attributes: true, attributeFilter: ['aria-busy'], attributeOldValue: true });
    });
    const control = page.getByRole('switch', { name: /^Dimension, / });
    await control.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await expect(control).toHaveAttribute('aria-busy', 'true');
    await expect(control).not.toHaveAttribute('aria-busy', 'true', { timeout: 3000 });
    const result = await page.evaluate(() => ({
      writes: window.writes,
      busy: window.busy,
      stored: window.__ui.settings.get('demo.dimension'),
      value: window.__ui.element.value,
      checked: window.__ui.element.getAttribute('aria-checked'),
    }));
    expect(result.writes).toEqual(['3d', '2d']);
    expect(result.busy).toBe(1);
    expect(result.stored).toBe('2d');
    expect(result.value).toBe('2d');
    expect(result.checked).toBe('false');
  });

  test('controls-modeswitch-04: a rejected change returns the thumb to the applied option', async ({ page }) => {
    await openGallery(page, { component: 'mode-switch', state: 'bound' });
    await page.evaluate(() => {
      const { settings, element } = window.__ui;
      window.failures = [];
      element.addEventListener('helios-error', (event) => window.failures.push(event.detail.error.message));
      settings.set = () => new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('the layout could not change')), 60);
      });
    });
    const control = page.getByRole('switch', { name: /^Dimension, / });
    await control.click();
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await expect(control).toHaveAttribute('aria-checked', 'false', { timeout: 3000 });
    await expect(control).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => ({ failures: window.failures, value: window.__ui.element.value, shown: window.__ui.element.dataset.shown }))).toEqual({
      failures: ['the layout could not change'],
      value: '2d',
      shown: 'off',
    });
  });
});

test.describe('controls: segmented and select', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-segmented-01: one tab stop; arrows move selection and focus together and wrap', async ({ page }) => {
    await openGallery(page, { component: 'segmented', state: 'default' });
    const checked = () => page.evaluate(() => {
      const { element } = window.__ui;
      return {
        value: element.value,
        focused: document.activeElement?.textContent.trim(),
        inside: element.contains(document.activeElement),
        stops: [...element.querySelectorAll('[role="radio"]')].filter((radio) => radio.tabIndex === 0).length,
      };
    });
    // Something to tab to after the group: a text input, which every engine reaches with Tab.
    await page.evaluate(() => {
      const after = document.createElement('input');
      after.id = 'after';
      window.__ui.stage.append(after);
    });
    await page.keyboard.press('Tab');
    expect(await checked()).toEqual({ value: 'Auto labels', focused: 'Auto labels', inside: true, stops: 1 });
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id), 'the group is one tab stop').toBe('after');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('ArrowRight');
    expect(await checked()).toEqual({ value: 'All labels', focused: 'All labels', inside: true, stops: 1 });
    await page.keyboard.press('ArrowDown');
    expect((await checked()).value).toBe('Hidden');
    await page.keyboard.press('ArrowRight');
    expect(await checked(), 'the end wraps to the start').toEqual({ value: 'Auto labels', focused: 'Auto labels', inside: true, stops: 1 });
    await page.keyboard.press('ArrowLeft');
    expect((await checked()).value, 'the start wraps to the end').toBe('Hidden');
    await page.keyboard.press('Home');
    expect((await checked()).value).toBe('Auto labels');
    await page.keyboard.press('End');
    expect((await checked()).value).toBe('Hidden');
  });
});
