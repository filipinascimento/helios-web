import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

const record = (page) => page.evaluate(() => {
  window.events = [];
  const parent = window.__ui.element.parentNode;
  for (const type of ['input', 'change']) {
    parent.addEventListener(type, (event) => window.events.push({ type, value: event.detail?.value, host: event.target === window.__ui.element }));
  }
});
const events = (page, type) => page.evaluate((type) => window.events.filter((event) => !type || event.type === type), type);
const value = (page) => page.evaluate(() => window.__ui.element.value);
const settled = (page) => page.evaluate(() => window.__ui.element.updateComplete);

test.describe('controls: text and search fields', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-text-01: typing dispatches no change until Enter or blur', async ({ page }) => {
    await openGallery(page, { component: 'text-field', state: 'default' });
    await record(page);
    const field = page.getByRole('textbox', { name: 'Name' });
    await field.fill('Figure 2');
    expect(await events(page)).toEqual([]);
    expect(await value(page)).toBe('Untitled');
    await page.keyboard.press('Enter');
    expect(await events(page)).toEqual([
      { type: 'input', value: 'Figure 2', host: true },
      { type: 'change', value: 'Figure 2', host: true },
    ]);
    await field.fill('Figure 3');
    await field.blur();
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['Figure 2', 'Figure 3']);
    // Escape during an edit restores the text.
    await field.fill('Discarded');
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('Figure 3');
    expect(await events(page, 'change')).toHaveLength(2);
    // With commit-on="input" every keystroke commits.
    await openGallery(page, { component: 'text-field', state: 'live' });
    await record(page);
    await page.getByRole('textbox', { name: 'Filter' }).pressSequentially('ab');
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['a', 'ab']);
  });

  test('controls-text-02: a search field commits once, after the pause', async ({ page }) => {
    await openGallery(page, { component: 'search-field', state: 'empty' });
    await record(page);
    const field = page.getByRole('searchbox', { name: 'Search attributes' });
    await field.pressSequentially('abc');
    expect(await events(page), 'nothing before the pause').toEqual([]);
    await expect.poll(() => events(page, 'change')).toHaveLength(1);
    await page.waitForTimeout(250);
    expect(await events(page)).toEqual([
      { type: 'input', value: 'abc', host: true },
      { type: 'change', value: 'abc', host: true },
    ]);
    // Enter commits at once, ahead of the pause.
    await field.pressSequentially('d');
    await page.keyboard.press('Enter');
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['abc', 'abcd']);
    await page.waitForTimeout(250);
    expect(await events(page, 'change'), 'the pause does not commit a second time').toHaveLength(2);
  });

  test('controls-text-03: Escape clears a search field first, and only then reaches the surface', async ({ page }) => {
    await openGallery(page, { component: 'search-field', state: 'text' });
    await record(page);
    await page.evaluate(() => {
      window.surfaceEscapes = 0;
      // A popover closes on an Escape that reaches it.
      window.__ui.scope.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.surfaceEscapes += 1; });
    });
    const field = page.getByRole('searchbox', { name: 'Search attributes' });
    await expect(field).toHaveValue('deg');
    await field.focus();
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('');
    expect(await value(page)).toBe('');
    expect(await page.evaluate(() => window.surfaceEscapes), 'the first Escape clears the text').toBe(0);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['']);
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.surfaceEscapes), 'the second Escape is left for the surface').toBe(1);
  });
});

test.describe('controls: colour field', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  // The platform's picker cannot be driven; its two events are what the control listens to.
  const pick = (page, hex, { close = true } = {}) => page.evaluate(({ hex, close }) => {
    const native = window.__ui.element.querySelector('input[type="color"]');
    native.value = hex;
    native.dispatchEvent(new Event('input', { bubbles: true }));
    if (close) native.dispatchEvent(new Event('change', { bubbles: true }));
  }, { hex, close });

  test('controls-color-02: bound to an array entry, the stored value stays four numbers from 0 to 1', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'bound' });
    await record(page);
    expect(await page.evaluate(() => window.__ui.element.effectiveFormat)).toBe('rgb01');
    await expect(page.getByRole('spinbutton', { name: 'Opacity of Background' })).toHaveValue('1');
    await pick(page, '#ff8000', { close: false });
    await settled(page);
    expect(await events(page, 'change'), 'while the picker is open the value is not final').toEqual([]);
    expect((await events(page, 'input')).length).toBe(1);
    await pick(page, '#ff8000');
    await settled(page);
    const stored = await page.evaluate(() => window.__ui.settings.get('demo.background'));
    expect(stored).toHaveLength(4);
    expect(stored.every((channel) => typeof channel === 'number' && channel >= 0 && channel <= 1)).toBe(true);
    expect(stored[0]).toBe(1);
    expect(stored[1]).toBeCloseTo(128 / 255, 6);
    expect(stored[2]).toBe(0);
    expect(stored[3]).toBe(1);
    expect(await events(page, 'change')).toHaveLength(1);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.background') !== window.__ui.element.value)).toBe(true);
    // The opacity is part of the same value.
    const alpha = page.getByRole('spinbutton', { name: 'Opacity of Background' });
    await alpha.fill('0.5');
    await page.keyboard.press('Enter');
    expect((await page.evaluate(() => window.__ui.settings.get('demo.background')))[3]).toBe(0.5);
    expect((await page.evaluate(() => window.__ui.settings.get('demo.background'))).slice(0, 3)).toEqual(stored.slice(0, 3));
    await expect(page.locator('helios-color-field')).toHaveAttribute('data-state', 'changed');
  });

  test('controls-color-03: a store value that only differs by rounding does not mark the key changed', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'bound' });
    await record(page);
    // The picker reports the colour the control already shows.
    const hex = await page.evaluate(() => window.__ui.element.toHex(window.__ui.element.value));
    await pick(page, hex);
    await settled(page);
    expect(await events(page)).toEqual([]);
    expect(await page.evaluate(() => window.__ui.settings.status('demo.background').state)).toBe('default');
    await expect(page.locator('helios-color-field')).toHaveAttribute('data-state', 'default');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.background'))).toEqual([0.05, 0.07, 0.09, 1]);
  });
});
