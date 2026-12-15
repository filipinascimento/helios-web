// Settings rows: docs/ui/spec/04_settings.md, sections 2 to 7.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';

const PANEL_SETTINGS = {
  'demo.render.sampling': { type: 'string', default: 'off', ui: { label: 'Supersampling', controller: 'select', options: [['off', 'Off'], ['1.5', '1.5×'], ['2', '2×']] } },
  'demo.render.blend': { type: 'boolean', default: false, ui: { label: 'Blend nodes', controller: 'toggle' } },
  'demo.render.exponent': { type: 'number', default: 0.5, ui: { label: 'Semantic zoom exponent', controller: 'number', step: 0.1 } },
  'demo.render.nodeScale': { type: 'number', default: 1, ui: { label: 'Node size', controller: 'slider', min: 0, max: 4, step: 0.01 } },
  'demo.render.edgeScale': { type: 'number', default: 1, ui: { label: 'Edge width', controller: 'slider', min: 0, max: 4, step: 0.01 } },
  'demo.render.opacity': { type: 'number', default: 1, ui: { label: 'Opacity', controller: 'slider', min: 0, max: 1, step: 0.01 } },
  'demo.shading.enabled': { type: 'boolean', default: true, ui: { controller: 'toggle' } },
  'demo.shading.diffuse': { type: 'number', default: 0.5, ui: { label: 'Diffuse intensity', controller: 'slider', min: 0, max: 2, step: 0.01 } },
  'demo.shading.specular': { type: 'number', default: 0.2, ui: { label: 'Specular intensity', controller: 'slider', min: 0, max: 2, step: 0.01 } },
  'demo.shading.shininess': { type: 'number', default: 24, ui: { label: 'Shininess', controller: 'slider', min: 1, max: 128, step: 1 } },
  'ui.disclosures': { type: 'object', default: {} },
};

// A body like a panel's: two groups, one of them with a disclosure.
function panel({ lib, el }) {
  const { HeliosSetting, HeliosSettingGroup, HeliosDisclosure } = lib;
  const setting = (key) => el(HeliosSetting, { key });
  return el('div', { class: 'test-body' },
    el(HeliosSettingGroup, { heading: 'Rendering' },
      setting('demo.render.sampling'), setting('demo.render.blend'), setting('demo.render.exponent'),
      setting('demo.render.nodeScale'), setting('demo.render.edgeScale'), setting('demo.render.opacity')),
    el(HeliosSettingGroup, { heading: 'Shading', section: 'shading', toggleKey: 'demo.shading.enabled' },
      setting('demo.shading.diffuse'), setting('demo.shading.specular'),
      el(HeliosDisclosure, { heading: 'Material & targets', name: 'demo.material' }, setting('demo.shading.shininess'))));
}

const mountPanel = (page, options = {}) => mountCustom(page, panel, { settings: PANEL_SETTINGS, width: 297, ...options });

// The labels of the rows whose mark is visible.
const changed = (page) => page.evaluate(() => [...window.__ui.scope.querySelectorAll('.helios-setting-row')]
  .filter((row) => {
    const mark = row.querySelector('.helios-setting-row__label .helios-setting-mark');
    return mark && getComputedStyle(mark).visibility === 'visible' && row.offsetParent !== null;
  })
  .map((row) => row.querySelector('.helios-setting-row__text').textContent));

const labelBoxes = (page) => page.evaluate(() => [...window.__ui.scope.querySelectorAll('.helios-setting-row__label')]
  .filter((label) => label.offsetParent !== null)
  .map((label) => {
    const box = label.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height].map((value) => Math.round(value * 10) / 10).join(' ');
  }));

// Where the parts of the row with a label are.
const rowPlaces = (page, label) => page.evaluate((label) => {
  const row = [...window.__ui.scope.querySelectorAll('.helios-setting-row')]
    .find((candidate) => candidate.querySelector('.helios-setting-row__text')?.textContent === label);
  const box = (node) => {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
  };
  const words = document.createRange();
  words.selectNodeContents(row.querySelector('.helios-setting-row__text'));
  const mark = row.querySelector('.helios-setting-mark');
  return {
    row: box(row),
    label: box(row.querySelector('.helios-setting-row__label')),
    text: box(words),
    control: box(row.querySelector('.helios-setting-row__control')),
    mark: mark ? box(mark) : null,
  };
}, label);

const markOf = (page, label) => page.locator('.helios-setting-row', { hasText: label }).locator('.helios-setting-row__label .helios-setting-mark');
const store = (page, key) => page.evaluate((key) => window.__ui.settings.get(key), key);

test.describe('settings: row', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-row-04: pressing the label focuses the control, and toggles a switch once', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    await page.locator('.helios-setting-row__text').click();
    await expect(page.getByRole('spinbutton', { name: 'Diffuse intensity' })).toBeFocused();

    await openGallery(page, { component: 'setting-row', state: 'bound' });
    expect(await store(page, 'demo.blend')).toBe(true);
    await page.locator('.helios-setting-row__text').click();
    expect(await store(page, 'demo.blend')).toBe(false);
    await expect(page.getByRole('switch', { name: 'Blend nodes' })).toBeFocused();
    await page.locator('.helios-setting-row__text').click();
    expect(await store(page, 'demo.blend')).toBe(true);
  });
});

test.describe('settings: mark', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-mark-01 to -06: marks are hidden by default, follow changes without moving a label, sit between label and control, persist and restore', async ({ page }) => {
    await mountPanel(page);
    const sampling = page.getByRole('combobox', { name: 'Supersampling' });
    const blend = page.getByRole('switch', { name: 'Blend nodes' });
    const exponent = page.getByRole('spinbutton', { name: 'Semantic zoom exponent' });

    // 01: every setting starts at its default, with its mark hidden.
    expect(await page.locator('.helios-setting-row__label .helios-setting-mark').count()).toBeGreaterThan(5);
    expect(await changed(page)).toEqual([]);
    await expect(markOf(page, 'Blend nodes')).toBeHidden();
    const before = await labelBoxes(page);

    // 02: changing three settings shows exactly their marks.
    await sampling.selectOption({ index: 2 });
    await blend.click();
    await exponent.fill('0.6');
    await exponent.press('Enter');
    expect(await changed(page)).toEqual(['Supersampling', 'Blend nodes', 'Semantic zoom exponent']);

    // 03: no label moved or changed size.
    expect(await labelBoxes(page)).toEqual(before);

    // 04: each mark lies after the text, before the control, within the row.
    for (const label of ['Blend nodes', 'Semantic zoom exponent', 'Supersampling']) {
      const places = await rowPlaces(page, label);
      expect(places.mark.left, label).toBeGreaterThanOrEqual(places.text.right + 2);
      expect(places.mark.right, label).toBeLessThanOrEqual(places.control.left - 2);
      expect(places.mark.top, label).toBeGreaterThanOrEqual(places.row.top);
      expect(places.mark.bottom, label).toBeLessThanOrEqual(places.row.bottom);
      expect(places.mark.width, label).toBeCloseTo(7, 1);
      expect(places.mark.height, label).toBeCloseTo(7, 1);
    }

    // 05: the marks stay with their settings when the body leaves the page and returns, and when it is drawn again.
    await page.evaluate(async () => {
      const { element, frame } = window.__ui;
      element.remove();
      await new Promise((resolve) => setTimeout(resolve, 20));
      frame.append(element);
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(await changed(page)).toEqual(['Supersampling', 'Blend nodes', 'Semantic zoom exponent']);
    await page.evaluate(async (source) => {
      const { lib, frame, element } = window.__ui;
      const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
      // eslint-disable-next-line no-new-func
      const again = new Function('context', `return (${source})(context);`)({ lib, el });
      element.replaceWith(again);
      window.__ui.element = again;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }, panel.toString());
    expect(await changed(page)).toEqual(['Supersampling', 'Blend nodes', 'Semantic zoom exponent']);

    // 06: a press opens a menu anchored to the mark and changes nothing; its item restores the default.
    const menu = page.getByRole('menu');
    await markOf(page, 'Blend nodes').click();
    await expect(menu).toBeVisible();
    await expect(markOf(page, 'Blend nodes')).toHaveAttribute('aria-expanded', 'true');
    expect(await store(page, 'demo.render.blend')).toBe(true);
    await menu.getByRole('menuitem', { name: 'Reset to default' }).click();
    await expect(menu).toHaveCount(0);
    await expect(blend).toHaveAttribute('aria-checked', 'false');
    // Enter on a focused mark opens the menu with focus on its item, and Enter chooses it.
    await markOf(page, 'Supersampling').focus();
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitem', { name: 'Reset to default' })).toBeFocused();
    expect(await store(page, 'demo.render.sampling')).toBe('2');
    await page.keyboard.press('Enter');
    expect(await store(page, 'demo.render.sampling')).toBe('off');
    expect(await sampling.evaluate((select) => select.selectedOptions[0].textContent)).toBe('Off');
    // The mark hid under the keyboard: focus went to the control, not to nothing.
    await expect(sampling).toBeFocused();
    await resetByMark(markOf(page, 'Semantic zoom exponent'));
    expect(Number(await exponent.inputValue())).toBe(0.5);
    expect(await changed(page)).toEqual([]);
  });

  test('settings-mark-07: neither the press on the mark of a switch nor its item toggles the switch', async ({ page }) => {
    await mountPanel(page);
    await page.getByRole('switch', { name: 'Blend nodes' }).click();
    expect(await store(page, 'demo.render.blend')).toBe(true);
    await markOf(page, 'Blend nodes').click();
    expect(await store(page, 'demo.render.blend')).toBe(true);
    await page.getByRole('menuitem', { name: 'Reset to default' }).click();
    expect(await store(page, 'demo.render.blend')).toBe(false);
    await expect(page.getByRole('switch', { name: 'Blend nodes' })).toHaveAttribute('aria-checked', 'false');
  });

  test('settings-mark-12: Escape, and a press outside, close the menu of a mark and change nothing', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'changed' });
    const mark = page.locator('.helios-setting-mark');
    const menu = page.getByRole('menu');
    await mark.focus();
    await page.keyboard.press('Space');
    await expect(menu.getByRole('menuitem', { name: 'Reset to default' })).toBeFocused();
    await expect(mark).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(mark).toBeFocused();
    await expect(mark).toHaveAttribute('aria-expanded', 'false');
    await expect(mark).toBeVisible();
    expect(await store(page, 'demo.shading.diffuse')).toBe(1.2);
    // A press outside.
    await mark.click();
    await expect(menu).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(menu).toHaveCount(0);
    expect(await store(page, 'demo.shading.diffuse')).toBe(1.2);
    // A second press on the mark closes its menu.
    await mark.click();
    await expect(menu).toBeVisible();
    await mark.click();
    await expect(menu).toHaveCount(0);
    expect(await store(page, 'demo.shading.diffuse')).toBe(1.2);
    await expect(mark).toBeVisible();
  });
});

test.describe('settings: disclosure', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('an update between a press and the browser\'s report of it does not undo the press; isOpen says what is shown', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'closed' });
    expect(await page.evaluate(async () => {
      const fold = window.__ui.element;
      const before = [fold.open, fold.isOpen];
      // What a press does, before the browser has said so: the toggle event comes in a task of its own.
      fold.querySelector('details').open = true;
      const pressed = [fold.open, fold.isOpen];
      fold.heading = 'Another name';
      await fold.updateComplete;
      const updated = [fold.isOpen, fold.querySelector('details').open];
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { before, pressed, updated, after: [fold.open, fold.isOpen] };
    })).toEqual({ before: [false, false], pressed: [false, true], updated: [true, true], after: [true, true] });
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
  });
});
