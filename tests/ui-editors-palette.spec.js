// The palette picker: docs/ui/spec/10_editors.md, section 1.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';
const trigger = (page) => page.locator('.helios-palette-picker__trigger').first();
const search = (page) => page.getByRole('combobox', { name: 'Find a palette' });

// What the list shows now.
const listState = (page) => page.evaluate(() => {
  const element = window.__ui.element.matches('.helios-palette-picker') ? window.__ui.element : window.__ui.element.querySelector('.helios-palette-picker');
  const list = element.listElement;
  const items = [...list.children];
  return {
    open: element.open,
    built: items.length,
    matches: element.matchCount,
    sizes: [...new Set(items.map((row) => row.getAttribute('aria-setsize')))],
    positions: items.map((row) => Number(row.getAttribute('aria-posinset'))),
    first: items[0]?.querySelector('.helios-palette-picker__item-name').textContent ?? null,
    selected: items.filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.index),
    active: element.searchElement.getAttribute('aria-activedescendant'),
    activeRows: items.filter((row) => row.hasAttribute('data-active')).map((row) => row.id),
    value: element.value,
  };
});

// Records the control's own events.
const record = (page) => page.evaluate(() => {
  const element = window.__ui.element.matches('.helios-palette-picker') ? window.__ui.element : window.__ui.element.querySelector('.helios-palette-picker');
  window.picker = element;
  window.seen = [];
  for (const type of ['input', 'change', 'helios-toggle']) {
    element.addEventListener(type, (event) => {
      if (event.target === element) window.seen.push([type, event.detail.value ?? event.detail.open]);
    });
  }
});

test.describe('editors: palette picker', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => {
    watch.assertClean();
    expect(watch.warnings).toEqual([]);
  });

  test('edit-palette-05: ArrowDown from the trigger, three more and Enter choose the fourth row, close the list and focus the trigger', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    await record(page);
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(search(page)).toBeFocused();
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true');
    const fourth = await page.evaluate(() => window.picker.listElement.children[3].querySelector('.helios-palette-picker__item-name').textContent);
    for (let press = 0; press < 3; press += 1) await page.keyboard.press('ArrowDown');
    expect((await listState(page)).active.endsWith('-3')).toBe(true);
    await page.keyboard.press('Enter');
    await expect(trigger(page)).toBeFocused();
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
    await expect(page.locator('.helios-palette-picker__name')).toHaveText(fourth);
    const result = await page.evaluate(() => ({ seen: window.seen, value: window.picker.value, label: window.picker.entry.label, open: window.picker.hasAttribute('open') }));
    expect(result.label).toBe(fourth);
    expect(result.open).toBe(false);
    expect(result.seen).toEqual([['helios-toggle', true], ['helios-toggle', false], ['input', result.value], ['change', result.value]]);
    await expect(page.getByRole('button', { name: `Choose palette, ${fourth}`, exact: true })).toBeVisible();
    // ArrowUp does not go above the first row; ArrowDown on an open list goes back to the search field.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    expect((await listState(page)).active.endsWith('-0')).toBe(true);
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(search(page)).toBeFocused();
    expect((await listState(page)).open).toBe(true);
  });

  test('edit-palette-06: Escape closes the list and not the dialog that holds the picker', async ({ page }) => {
    await openGallery(page);
    await page.evaluate(async () => {
      const ui = window.__ui;
      const { lib } = ui;
      lib.defineHeliosUI();
      const scope = new lib.HeliosScope();
      scope.theme = 'dark';
      ui.stage.append(scope);
      const element = lib.createElement(document, lib.HeliosPalettePicker, { kind: 'sequential', value: 'interpolateViridis' });
      const dialog = lib.HeliosDialog.open(scope, { heading: 'Mapping', body: element });
      Object.assign(ui, { scope, element, dialog });
      await new Promise((resolve) => { dialog.addEventListener('helios-open', resolve, { once: true }); });
    });
    await trigger(page).click();
    await expect(search(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
    await expect(trigger(page)).toBeFocused();
    expect(await page.evaluate(() => window.__ui.dialog.opened)).toBe(true);
    await expect(page.getByRole('dialog', { name: 'Mapping' })).toBeVisible();
    // The trigger has the keyboard focus again and shows its tooltip: the next Escape is the tooltip's.
    await expect(page.getByRole('tooltip')).toHaveText('Viridis · d3');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.dialog.opened)).toBe(true);
    // With the list and the tooltip closed, Escape is the dialog's.
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => window.__ui.dialog.opened)).toBe(false);
  });

  test('focus leaving the picker closes the list, and a second press of the trigger does too', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosPalettePicker, { kind: 'sequential', value: 'interpolateViridis' }),
      el(lib.HeliosButton, { label: 'Elsewhere' })), { width: 295 });
    await record(page);
    await trigger(page).click();
    await expect(search(page)).toBeFocused();
    await page.getByRole('button', { name: 'Elsewhere' }).focus();
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Elsewhere' })).toBeFocused();
    await trigger(page).click();
    await expect(page.locator('.helios-palette-picker__panel')).toBeVisible();
    await trigger(page).click();
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
    expect(await page.evaluate(() => window.seen)).toEqual([['helios-toggle', true], ['helios-toggle', false], ['helios-toggle', true], ['helios-toggle', false]]);
    expect(await page.evaluate(() => window.picker.value)).toBe('interpolateViridis');
  });

  test('a second press spanning a frame cancels a filtered palette without reopening it', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'bound' });
    await record(page);
    const button = trigger(page);
    await button.click();
    await search(page).fill('magma');
    await page.keyboard.press('ArrowDown');
    await button.hover();
    await page.mouse.down();
    // Give a focusout caused by the press time to run before the click.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect((await listState(page)).open).toBe(true);
    await page.mouse.up();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(search(page)).toBeHidden();
    await expect(button).toBeFocused();
    expect(await page.evaluate(() => window.seen)).toEqual([['helios-toggle', true], ['helios-toggle', false]]);
    expect((await listState(page)).value).toBe('interpolateViridis');
    await button.click();
    await expect(search(page)).toBeFocused();
    await expect(search(page)).toHaveValue('');
  });

  test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('a second tap cancels the search and keeps the current palette', async ({ page }) => {
      await openGallery(page, { component: 'palette-picker', state: 'bound' });
      await record(page);
      await trigger(page).tap();
      await search(page).fill('magma');
      await trigger(page).tap();
      await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(search(page)).toBeHidden();
      expect((await listState(page)).value).toBe('interpolateViridis');
      expect(await page.evaluate(() => window.seen)).toEqual([['helios-toggle', true], ['helios-toggle', false]]);
    });
  });

  test('bound to a key, a choice writes the key, the row shows its mark, and the mark restores the default', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'bound' });
    await record(page);
    await expect(page.locator('.helios-palette-picker__name')).toHaveText('Viridis');
    const mark = page.locator('.helios-setting-row', { hasText: 'Palette' }).locator('.helios-setting-mark');
    await expect(mark).toBeHidden();
    await trigger(page).click();
    await search(page).fill('magma');
    await search(page).press('Enter');
    await expect(page.locator('.helios-palette-picker__name')).toHaveText('Magma');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.palette'))).toBe('interpolateMagma');
    await expect(mark).toBeVisible();
    await resetByMark(mark);
    await expect(page.locator('.helios-palette-picker__name')).toHaveText('Viridis');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.palette'))).toBe('interpolateViridis');
    // A change in the store is shown without an event.
    const events = await page.evaluate(() => window.seen.length);
    await page.evaluate(() => window.__ui.settings.set('demo.palette', 'interpolateInferno'));
    await expect(page.locator('.helios-palette-picker__name')).toHaveText('Inferno');
    expect(await page.evaluate(() => window.seen.length)).toBe(events);
    // The kind "palette" is the picker.
    expect(await page.evaluate(() => window.__ui.lib.defaultRegistry.controls.get('palette') === window.__ui.lib.HeliosPalettePicker)).toBe(true);
  });
});
