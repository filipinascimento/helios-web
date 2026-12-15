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

  test('settings-row-01, -03: in a 295 pixel row the label cell is 113 wide, the gap 14, and the text ends at the gap', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    const places = await rowPlaces(page, 'Diffuse intensity');
    expect(places.row.width).toBeCloseTo(295, 0);
    expect(Math.abs(places.label.width - 113)).toBeLessThanOrEqual(1);
    expect(places.control.left - places.label.right).toBeCloseTo(14, 1);
    // The text is right aligned: it ends where the label cell ends, 14 pixels before the control.
    expect(places.control.left - places.text.right).toBeCloseTo(14, 0);
    expect(places.text.left).toBeGreaterThan(places.label.left + 5);
  });

  test('settings-row-02: a row is 32 pixels high, and 36 in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    expect((await rowPlaces(page, 'Diffuse intensity')).row.height).toBeCloseTo(32, 1);
    await openGallery(page, { component: 'setting-row', state: 'columns', size: 'touch' });
    expect((await rowPlaces(page, 'Diffuse intensity')).row.height).toBeCloseTo(36, 1);
  });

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

  test('settings-row-05: the parts of a value control in a row are found by role and name', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    await expect(page.getByRole('slider', { name: 'Diffuse intensity slider' })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Diffuse intensity', exact: true })).toBeVisible();
    // The name comes from the label element, not from a copy of its text.
    const id = await page.evaluate(() => window.__ui.element.querySelector('.helios-setting-row__text').id);
    await expect(page.getByRole('spinbutton', { name: 'Diffuse intensity', exact: true })).toHaveAttribute('aria-labelledby', id);
  });

  test('settings-row-06: a long label wraps, the row grows and the control keeps its column', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    const short = await rowPlaces(page, 'Diffuse intensity');
    await openGallery(page, { component: 'setting-row', state: 'long' });
    const long = await rowPlaces(page, 'Opacity of edges between nodes of different communities');
    expect(long.row.height).toBeGreaterThan(60);
    expect(long.label.width).toBeCloseTo(short.label.width, 0);
    expect(long.control.left).toBeCloseTo(short.control.left, 0);
    expect(long.control.width).toBeCloseTo(short.control.width, 0);
    // The control is centred beside the lines of the label.
    const middle = (box) => (box.top + box.bottom) / 2;
    expect(Math.abs(middle(long.control) - middle(long.row))).toBeLessThan(1);
  });

  test('a row without a store shows a mark for its control and restores the control\'s default', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'changed' });
    const mark = page.locator('.helios-setting-mark');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('data-state', 'changed');
    // It says which setting changed, so that the marks of one panel are told apart.
    await expect(mark).toHaveAccessibleName('Diffuse intensity: changed from the default');
    // A press opens the menu; its item restores the control's default.
    await mark.click();
    expect(await page.evaluate(() => window.__ui.element.controlElement.value)).toBe(1.2);
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset to default' }).click();
    expect(await page.evaluate(() => window.__ui.element.controlElement.value)).toBe(0.5);
    await expect(mark).toBeHidden();
    // Changing the control shows the mark again.
    await page.getByRole('spinbutton', { name: 'Diffuse intensity', exact: true }).fill('0.9');
    await page.keyboard.press('Enter');
    await expect(mark).toBeVisible();
  });

  test('a row with a bound control marks the control\'s key', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'bound' });
    const mark = page.locator('.helios-setting-mark');
    await expect(mark).toHaveAttribute('key', 'demo.blend');
    await expect(mark).toBeVisible();
    await resetByMark(mark);
    expect(await store(page, 'demo.blend')).toBe(false);
    await expect(mark).toBeHidden();
  });

  test('the label of a row with a disabled control is dimmed', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'disabled' });
    const opacity = await page.evaluate(() => Number(getComputedStyle(window.__ui.element.querySelector('.helios-setting-row__label')).opacity));
    expect(opacity).toBeLessThan(0.6);
    await openGallery(page, { component: 'setting-row', state: 'columns' });
    expect(await page.evaluate(() => Number(getComputedStyle(window.__ui.element.querySelector('.helios-setting-row__label')).opacity))).toBe(1);
  });

  test('the layouts: spread, stacked and bare', async ({ page }) => {
    await openGallery(page, { component: 'setting-row', state: 'spread' });
    const spread = await rowPlaces(page, 'Enable shading');
    expect(spread.label.left).toBeCloseTo(spread.row.left, 0);
    expect(spread.control.right).toBeCloseTo(spread.row.right, 0);
    expect(spread.text.left).toBeCloseTo(spread.row.left, 0);

    await openGallery(page, { component: 'setting-row', state: 'stacked' });
    const stacked = await rowPlaces(page, 'Description');
    expect(stacked.control.top).toBeGreaterThanOrEqual(stacked.label.bottom);
    expect(stacked.control.width).toBeCloseTo(stacked.row.width, 0);

    await openGallery(page, { component: 'setting-row', state: 'bare' });
    const bare = await rowPlaces(page, 'Restore the camera');
    expect(bare.label.width).toBe(0);
    expect(bare.control.width).toBeCloseTo(bare.row.width, 0);
    // The hidden label still names the control.
    await expect(page.getByRole('button', { name: 'Restore the camera' })).toBeVisible();
  });

  test('content given after the row was built goes to the control cell, in markup too', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const scope = new lib.HeliosScope();
      stage.append(scope);
      const rowTag = lib.HeliosSettingRow.definedTag;
      const sliderTag = lib.HeliosSlider.definedTag;
      scope.innerHTML = `<${rowTag} label="Opacity"><${sliderTag} min="0" max="1" value="0.4"></${sliderTag}></${rowTag}>`;
      const row = scope.firstElementChild;
      await new Promise((resolve) => setTimeout(resolve, 30));
      const first = row.querySelector('.helios-setting-row__control').children.length;
      const late = document.createElement('span');
      late.textContent = 'px';
      row.append(late);
      await new Promise((resolve) => setTimeout(resolve, 30));
      return {
        first,
        // The first class is the part's; the label cell also carries a name kept from 0.12.
        parts: [...row.children].map((child) => child.classList[0]),
        lateParent: late.parentElement.className,
      };
    });
    expect(result.first).toBe(1);
    expect(result.parts).toEqual(['helios-setting-row__label', 'helios-setting-row__control']);
    expect(result.lateParent).toBe('helios-setting-row__control');
    await expect(page.getByRole('slider', { name: 'Opacity' })).toBeVisible();
  });
});

test.describe('settings: setting', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-setting-01: a key with a range renders a value control with the entry\'s range, step and label', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'value' });
    const shown = await page.evaluate(() => {
      const { element, lib } = window.__ui;
      const control = element.controlElement;
      return {
        kind: element.kind,
        isValue: control instanceof lib.HeliosValueControl,
        min: control.min, max: control.max, step: control.step,
        label: element.querySelector('.helios-setting-row__text').textContent,
      };
    });
    expect(shown).toEqual({ kind: 'value', isValue: true, min: 0.25, max: 8, step: 0.05, label: 'Font Size' });
    await expect(page.getByRole('slider', { name: 'Font Size slider' })).toBeVisible();
  });

  test('settings-setting-02: an alias renders the same row and writes the canonical key', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const { HeliosStateManager } = await import('/src/state/HeliosStateManager.js');
      const states = new HeliosStateManager();
      states.register(null, 'behaviors.labels', {
        fontSizeScale: { type: 'number', default: 1, aliases: ['labels.fontSizeScale'], ui: { label: 'Font Size', controller: 'slider', min: 0.25, max: 8, step: 0.05 } },
      });
      const scope = new lib.HeliosScope();
      scope.settings = new lib.HeliosStatesStore(states);
      const row = lib.createElement(document, lib.HeliosSetting, { key: 'labels.fontSizeScale' });
      scope.append(row);
      stage.append(scope);
      await row.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const control = row.controlElement;
      control.commit(2);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return {
        kind: row.kind,
        label: row.querySelector('.helios-setting-row__text').textContent,
        canonical: states.get('behaviors.labels.fontSizeScale'),
        overrides: [...states.overrides.keys()],
        mark: row.markElement.state,
      };
    });
    expect(result).toEqual({ kind: 'value', label: 'Font Size', canonical: 2, overrides: ['behaviors.labels.fontSizeScale'], mark: 'changed' });
  });

  test('settings-setting-03: control="number" on a key with a range renders a number field', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'kind' });
    expect(await page.evaluate(() => window.__ui.element.controlElement instanceof window.__ui.lib.HeliosNumberField)).toBe(true);
    await expect(page.getByRole('slider')).toHaveCount(0);
    await expect(page.getByRole('spinbutton', { name: 'Font Size' })).toBeVisible();
  });

  test('settings-setting-04: a key a view must draw, and an unknown key, render nothing and warn once', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'custom' });
    await page.evaluate(async () => {
      const { lib, scope } = window.__ui;
      // A second row for each key: the warning is not repeated.
      for (const key of ['demo.mappers.node', 'demo.nothing', 'demo.nothing']) {
        const row = lib.createElement(document, lib.HeliosSetting, { key });
        scope.append(row);
        await row.updateComplete;
      }
    });
    const rows = await page.evaluate(() => [...window.__ui.scope.querySelectorAll('.helios-setting')].map((row) => ({
      hidden: row.hidden, height: row.getBoundingClientRect().height, kind: row.kind, controls: row.querySelectorAll('.helios-control').length,
    })));
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row).toEqual({ hidden: true, height: 0, kind: 'none', controls: 0 });
    expect(watch.warnings.filter((text) => text.includes('demo.mappers.node'))).toHaveLength(1);
    expect(watch.warnings.filter((text) => text.includes('demo.mappers.node'))[0]).toContain('A view must draw it');
    expect(watch.warnings.filter((text) => text.includes('demo.nothing'))).toHaveLength(1);
  });

  test('settings-setting-05: when hides the row while its condition is false and shows it when the key changes', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'hidden' });
    const row = page.locator('.helios-setting');
    await expect(row).toBeHidden();
    expect(await page.evaluate(() => window.__ui.element.getBoundingClientRect().height)).toBe(0);
    // Within a frame of the key changing.
    const shownInAFrame = await page.evaluate(async () => {
      window.__ui.settings.set('demo.appearance.shadedEnabled', true);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return !window.__ui.element.hidden;
    });
    expect(shownInAFrame).toBe(true);
    await expect(row).toBeVisible();
    // The value is kept while the row is hidden, and a leading "!" inverts.
    await page.evaluate(() => {
      window.__ui.settings.set('demo.appearance.shadedLightColor', '#ff0000');
      window.__ui.settings.set('demo.appearance.shadedEnabled', false);
    });
    await expect(row).toBeHidden();
    expect(await store(page, 'demo.appearance.shadedLightColor')).toBe('#ff0000');
    await page.evaluate(() => { window.__ui.element.when = '!demo.appearance.shadedEnabled'; });
    await expect(row).toBeVisible();
    // A function names the keys it reads by reading them.
    await page.evaluate(() => { window.__ui.element.when = (get) => get('demo.labels.fontSizeScale') > 2; });
    await expect(row).toBeHidden();
    await page.evaluate(() => window.__ui.settings.set('demo.labels.fontSizeScale', 3));
    await expect(row).toBeVisible();
  });

  test('a label comes from the key when the entry has none', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'humanized' });
    await expect(page.locator('.helios-setting-row__text')).toHaveText('SSAO Radius');
    await page.evaluate(() => { window.__ui.element.label = 'Occlusion radius'; });
    await expect(page.locator('.helios-setting-row__text')).toHaveText('Occlusion radius');
    await expect(page.getByRole('spinbutton', { name: 'Occlusion radius' })).toBeVisible();
  });

  test('attributes of the row that the control declares go to the control, also when they change', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'ranged' });
    const read = () => page.evaluate(() => {
      const control = window.__ui.element.controlElement;
      return { kind: window.__ui.element.kind, min: control.min, max: control.max, softMin: control.softMin, softMax: control.softMax, step: control.step };
    });
    // A range on the row makes a number a value control.
    expect(await read()).toEqual({ kind: 'value', min: 0, max: 100, softMin: 0.25, softMax: 3, step: 0.01 });
    await page.evaluate(() => window.__ui.element.setAttribute('soft-max', '5'));
    expect((await read()).softMax).toBe(5);
    await page.evaluate(() => window.__ui.element.setAttribute('disabled', ''));
    await expect(page.getByRole('spinbutton', { name: 'Node Size Scale' })).toBeDisabled();
  });

  test('props go to the control, and a new key keeps the row and rebinds its control', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosSetting, { key: 'demo.render.nodeScale', props: { softMax: 2 } }), { settings: PANEL_SETTINGS, width: 295 });
    const before = await page.evaluate(() => {
      const row = window.__ui.element;
      window.firstControl = row.controlElement;
      return { softMax: row.controlElement.softMax, label: row.querySelector('.helios-setting-row__text').textContent };
    });
    expect(before).toEqual({ softMax: 2, label: 'Node size' });
    const after = await page.evaluate(async () => {
      const row = window.__ui.element;
      window.__ui.settings.set('demo.render.edgeScale', 3);
      row.key = 'demo.render.edgeScale';
      await row.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      return {
        same: row.controlElement === window.firstControl,
        value: row.controlElement.value,
        label: row.querySelector('.helios-setting-row__text').textContent,
        mark: row.markElement.key,
        state: row.markElement.state,
      };
    });
    expect(after).toEqual({ same: true, value: 3, label: 'Edge width', mark: 'demo.render.edgeScale', state: 'changed' });
  });

  test('the entry\'s description is the hint of the control and of the label', async ({ page }) => {
    await openGallery(page, { component: 'setting', state: 'text' });
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveAttribute('aria-description', 'Shown in exported figures.');
    expect(await page.evaluate(() => window.__ui.element.hintText)).toBe('Shown in exported figures.');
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

  test('settings-mark-08 (states): a scope mark is partial when some keys are changed and changed when all are', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'partial' });
    const mark = page.locator('.helios-setting-mark');
    await expect(mark).toHaveAttribute('data-state', 'partial');
    await expect(mark).toHaveAccessibleName('Shading: changed from the defaults');
    const ring = await mark.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(ring).toBe('rgba(0, 0, 0, 0)');
    await page.evaluate(() => {
      window.__ui.settings.set('demo.shading.enabled', true);
      window.__ui.settings.set('demo.shading.specular', 0.9);
    });
    await expect(mark).toHaveAttribute('data-state', 'changed');
    expect(await mark.evaluate((node) => node.changedKeys())).toEqual(['demo.shading.enabled', 'demo.shading.diffuse', 'demo.shading.specular']);
    // With one changed key the item says so in the singular.
    await page.evaluate(() => {
      window.__ui.settings.reset('demo.shading.enabled');
      window.__ui.settings.reset('demo.shading.specular');
    });
    await expect(mark).toHaveAttribute('data-state', 'partial');
    await mark.click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset 1 setting of Shading to its default' }).click();
    await expect(mark).toBeHidden();
    expect(await store(page, 'demo.shading.diffuse')).toBe(0.5);
  });

  test('settings-mark-08: the item of a scope mark names the scope and the count, and resets them with no further question', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'partial' });
    const mark = page.locator('.helios-setting-mark');
    await page.evaluate(() => window.__ui.settings.set('demo.shading.specular', 0.9));
    await expect(mark).toHaveAttribute('data-state', 'partial');
    await mark.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Shading: changed from the defaults' });
    const item = menu.getByRole('menuitem', { name: 'Reset 2 settings of Shading to defaults' });
    await expect(item).toBeFocused();
    await expect(menu.getByRole('menuitem')).toHaveCount(1);
    // Nothing changed while the menu is open.
    expect(await store(page, 'demo.shading.specular')).toBe(0.9);
    await page.evaluate(() => {
      window.events = [];
      for (const type of ['helios-before-reset', 'helios-reset']) window.__ui.scope.addEventListener(type, (event) => window.events.push([type, event.detail.keys]));
    });
    await page.keyboard.press('Enter');
    // No dialog follows: the menu was the question.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(mark).toBeHidden();
    expect(await store(page, 'demo.shading.diffuse')).toBe(0.5);
    expect(await store(page, 'demo.shading.specular')).toBe(0.2);
    const keys = ['demo.shading.diffuse', 'demo.shading.specular'];
    expect(await page.evaluate(() => window.events)).toEqual([['helios-before-reset', keys], ['helios-reset', keys]]);
  });

  test('settings-mark-09: typing the default back by hand leaves the mark shown; pressing it hides it', async ({ page }) => {
    await mountPanel(page);
    const exponent = page.getByRole('spinbutton', { name: 'Semantic zoom exponent' });
    await exponent.fill('0.6');
    await exponent.press('Enter');
    await exponent.fill('0.5');
    await exponent.press('Enter');
    expect(await store(page, 'demo.render.exponent')).toBe(0.5);
    await expect(markOf(page, 'Semantic zoom exponent')).toBeVisible();
    await resetByMark(markOf(page, 'Semantic zoom exponent'));
    await expect(markOf(page, 'Semantic zoom exponent')).toBeHidden();
  });

  test('settings-mark-10: in touch mode the mark\'s target is 36 pixels wide and does not reach the control', async ({ page }) => {
    await mountPanel(page, { size: 'touch' });
    await page.getByRole('switch', { name: 'Blend nodes' }).click();
    const places = await rowPlaces(page, 'Blend nodes');
    const middle = (places.mark.top + places.mark.bottom) / 2;
    const isMark = (x, y) => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('helios-setting-mark') ?? false, { x, y });
    // Across the gap: the target ends where the control starts.
    expect(await isMark(places.control.left - 1.5, middle)).toBe(true);
    expect(await isMark(places.control.left + 1.5, middle)).toBe(false);
    // It reaches 36 pixels back from there, over the end of the label, and 18 up and down.
    expect(await isMark(places.control.left - 34.5, middle)).toBe(true);
    expect(await isMark(places.control.left - 37.5, middle)).toBe(false);
    expect(await isMark(places.mark.left + 3, middle - 16)).toBe(true);
    expect(await isMark(places.mark.left + 3, middle + 16)).toBe(true);
    // A press in the target, away from the dot, opens the menu, whose item restores the default.
    await page.mouse.click(places.control.left - 30, middle);
    expect(await store(page, 'demo.render.blend')).toBe(true);
    await page.getByRole('menuitem', { name: 'Reset to default' }).click();
    expect(await store(page, 'demo.render.blend')).toBe(false);
  });

  test('a mark without a store shows the state it is given and reports the press', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'unbound' });
    const mark = page.locator('.helios-setting-mark');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('role', 'button');
    await expect(mark).toHaveAccessibleName('Changed from the default');
    await expect(mark).toHaveAttribute('aria-haspopup', 'menu');
    await expect(mark).toHaveAttribute('aria-expanded', 'false');
    await page.evaluate(() => {
      window.resets = [];
      window.__ui.scope.addEventListener('helios-reset', (event) => window.resets.push(event.detail));
    });
    await mark.click();
    expect(await page.evaluate(() => window.resets)).toEqual([]);
    await page.getByRole('menuitem', { name: 'Reset to default' }).click();
    expect(await page.evaluate(() => window.resets)).toEqual([{ key: '', scope: false, keys: [] }]);
    await page.evaluate(() => { window.__ui.scope.querySelector('.helios-setting-mark').state = 'default'; });
    await expect(mark).toBeHidden();
    await expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(await mark.evaluate((node) => [node.hasAttribute('tabindex'), node.hasAttribute('aria-haspopup'), node.hasAttribute('aria-expanded')])).toEqual([false, false, false]);
    // At its default, activate() opens nothing and restore() resets nothing.
    expect(await mark.evaluate((node) => [node.activate(), node.restore()])).toEqual([null, false]);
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

  test('the menu of a mark comes from the context menus, and a subclass adds items to it', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'changed' });
    const result = await page.evaluate(async () => {
      const { lib, scope } = window.__ui;
      class KeyframeMark extends lib.HeliosSettingMark {
        static tag = 'test-keyframe-mark';

        menuItems() {
          return [...super.menuItems(), { id: 'keyframe', label: 'Set a keyframe', run: () => { window.keyframe = this.key; } }];
        }
      }
      const mark = lib.createElement(document, KeyframeMark, { key: 'demo.shading.diffuse' });
      scope.append(mark);
      await mark.updateComplete;
      const menu = mark.activate();
      await menu.updateComplete;
      const labels = menu.itemElements.map((item) => item.label);
      menu.choose('keyframe');
      // Without a menu component in the context, a press says what is missing.
      const bare = lib.createElement(document, lib.HeliosSettingMark, { state: 'changed' });
      const box = document.createElement('div');
      scope.append(box);
      lib.provide(box, 'menus', null);
      box.append(bare);
      await bare.updateComplete;
      let error = '';
      try { bare.activate(); } catch (thrown) { error = thrown.message; }
      return { labels, keyframe: window.keyframe, value: window.__ui.settings.get('demo.shading.diffuse'), error };
    });
    expect(result).toEqual({
      labels: ['Reset to default', 'Set a keyframe'],
      keyframe: 'demo.shading.diffuse',
      value: 1.2,
      error: 'Helios UI: a setting mark opens a menu, and no menu is available. Call defineHeliosUI() or registerBuiltins(), or provide the context "menus".',
    });
  });

  test('cancelling helios-before-reset prevents the reset', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'changed' });
    await page.evaluate(() => {
      window.block = true;
      window.__ui.scope.addEventListener('helios-before-reset', (event) => { if (window.block) event.preventDefault(); });
    });
    const mark = page.locator('.helios-setting-mark');
    await resetByMark(mark);
    expect(await store(page, 'demo.shading.diffuse')).toBe(1.2);
    await expect(mark).toBeVisible();
    await page.evaluate(() => { window.block = false; });
    await mark.press('Space');
    await page.keyboard.press('Enter');
    expect(await store(page, 'demo.shading.diffuse')).toBe(0.5);
    await expect(mark).toBeHidden();
  });

  test('the mark takes no room: the text around it stays where it is', async ({ page }) => {
    await openGallery(page, { component: 'setting-mark', state: 'default' });
    const width = () => page.evaluate(() => window.__ui.element.getBoundingClientRect().width);
    const before = await width();
    await page.evaluate(() => window.__ui.settings.set('demo.shading.diffuse', 1.2));
    await expect(page.locator('.helios-setting-mark')).toBeVisible();
    expect(await width()).toBe(before);
  });
});

test.describe('settings: group', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-group-01, -06: the heading bar is 25 pixels high with 12 pixel text, the group has padding 8 and 1, and the group is named', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'plain' });
    const measures = await page.evaluate(() => {
      const group = window.__ui.element;
      const heading = group.querySelector('.helios-setting-group__heading');
      const title = heading.querySelector('.helios-setting-group__title');
      const style = getComputedStyle(heading);
      const own = getComputedStyle(title);
      return {
        tag: heading.tagName,
        height: heading.getBoundingClientRect().height,
        width: heading.getBoundingClientRect().width,
        font: style.fontSize,
        weight: style.fontWeight,
        padding: getComputedStyle(group).padding,
        // The heading itself: an h3 with the text of the bar, and the title alone in it.
        title: [title.tagName, title.textContent, title.childElementCount, own.fontSize, own.fontWeight, own.letterSpacing === style.letterSpacing, own.margin],
        role: [group.getAttribute('role'), group.getAttribute('aria-labelledby') === title.id],
      };
    });
    expect(measures).toEqual({
      tag: 'DIV', height: 25, width: 295, font: '12px', weight: '670', padding: '8px 1px',
      title: ['H3', 'Shading', 0, '12px', '670', true, '0px'],
      role: ['group', true],
    });
    await expect(page.getByRole('group', { name: 'Shading' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Shading', level: 3 })).toBeVisible();

    // The mark and the button that opens the group as a panel stand beside the heading, not in it: the heading
    // reads "Shading" whatever the bar holds.
    const beside = await page.evaluate(async () => {
      const { lib, scope, settings } = window.__ui;
      const group = lib.createElement(document, lib.HeliosSettingGroup, { heading: 'Lighting', section: 'lighting' },
        [lib.createElement(document, lib.HeliosSetting, { key: 'demo.shading.diffuse' })]);
      scope.append(group);
      settings.set('demo.shading.diffuse', 1.4);
      await group.updateComplete;
      await group.markElement.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const title = group.querySelector('.helios-setting-group__title');
      const mark = group.markElement;
      const detach = group.querySelector('.helios-setting-group__detach');
      return {
        heading: [title.tagName, title.textContent, title.querySelectorAll('*').length],
        parents: [mark.parentElement === group.headingElement, detach.parentElement === group.headingElement, title.parentElement === group.headingElement],
        order: [...group.headingElement.children].map((child) => child.className.split(' ')[0]),
        mark: [mark.getAttribute('role'), mark.getAttribute('aria-label'), mark.closest('h1, h2, h3, h4, h5, h6, [role="heading"]')],
      };
    });
    expect(beside).toEqual({
      heading: ['H3', 'Lighting', 0],
      parents: [true, true, true],
      order: ['helios-setting-group__title', 'helios-setting-mark', 'helios-setting-group__detach'],
      mark: ['button', 'Lighting: changed from the defaults', null],
    });
    await expect(page.getByRole('heading', { name: 'Lighting', exact: true, level: 3 })).toBeVisible();

    // A group has a name: without a heading nothing names the rows, and the element is no group. The role comes
    // and goes with the heading.
    await openGallery(page, { component: 'setting-group', state: 'untitled' });
    const untitled = page.locator('.helios-setting-group');
    expect(await untitled.evaluate((group) => [group.getAttribute('role'), group.getAttribute('aria-labelledby')])).toEqual([null, null]);
    await expect(page.getByRole('group')).toHaveCount(0);
    expect(await untitled.evaluate(async (group) => {
      group.heading = 'Quality';
      await group.updateComplete;
      const named = [group.getAttribute('role'), group.getAttribute('aria-labelledby') === group.querySelector('.helios-setting-group__title').id];
      group.heading = '';
      await group.updateComplete;
      const plain = [group.getAttribute('role'), group.getAttribute('aria-labelledby')];
      // A name that is not drawn makes it a group too: the attribute, or the property.
      group.setAttribute('aria-label', 'Rendering');
      await group.updateComplete;
      const labelled = [group.getAttribute('role'), group.label];
      group.removeAttribute('aria-label');
      await group.updateComplete;
      const bare = [group.getAttribute('role'), group.label];
      group.label = 'Quality';
      await group.updateComplete;
      return [named, plain, labelled, bare, [group.getAttribute('role'), group.getAttribute('aria-label')]];
    })).toEqual([['group', true], [null, null], ['group', 'Rendering'], [null, ''], ['group', 'Quality']]);
    await expect(page.getByRole('group', { name: 'Quality' })).toBeVisible();
  });

  test('settings-group-02: the switch of a group hides the body, says Off, and controls the body', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'power' });
    const toggle = page.getByRole('switch', { name: 'Enable shading' });
    const body = page.locator('.helios-setting-group__body');
    const state = page.locator('.helios-setting-group__state');
    await expect(body).toBeVisible();
    await expect(state).toHaveText('On');
    expect(await toggle.getAttribute('aria-controls')).toBe(await body.getAttribute('id'));
    await toggle.click();
    await expect(body).toBeHidden();
    await expect(state).toHaveText('Off');
    expect(await store(page, 'demo.shading.enabled')).toBe(false);
    // The values of the rows are kept, and the key is followed when it changes elsewhere.
    await page.evaluate(() => window.__ui.settings.set('demo.shading.enabled', true));
    await expect(body).toBeVisible();
    await expect(state).toHaveText('On');
    // The row with the switch is 34 pixels high and its label toggles the switch.
    expect(await page.evaluate(() => window.__ui.element.querySelector('.helios-setting-group__power').getBoundingClientRect().height)).toBeCloseTo(34, 0);
    await page.locator('.helios-setting-group__power .helios-setting-row__text').click();
    await expect(body).toBeHidden();
  });

  test('settings-group-03: the detach button is named after the heading and dispatches helios-section-detach', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'detachable' });
    await page.evaluate(() => {
      window.detached = [];
      window.__ui.scope.addEventListener('helios-section-detach', (event) => window.detached.push(event.detail));
    });
    const button = page.getByRole('button', { name: 'Open Shading as a separate panel' });
    await expect(button).toBeVisible();
    await button.click();
    expect(await page.evaluate(() => window.detached)).toEqual([{ section: 'shading' }]);
    // The bar keeps its height with the button in it.
    expect(await page.evaluate(() => window.__ui.element.querySelector('.helios-setting-group__heading').getBoundingClientRect().height)).toBe(25);
  });

  test('settings-group-04: a group shown alone has no visible heading and no detach button, and keeps its name', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'alone' });
    await expect(page.locator('.helios-setting-group__heading')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Open Shading as a separate panel' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Shading' })).toBeVisible();
  });

  test('settings-group-05: the rule below a group is transparent before a group with a heading, and the last group has none', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'two' });
    const rules = await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-setting-group')].map((group) => {
      const style = getComputedStyle(group);
      return { width: style.borderBottomWidth, color: style.borderBottomColor };
    }));
    expect(rules[0]).toEqual({ width: '1px', color: 'rgba(0, 0, 0, 0)' });
    expect(rules[1].width).toBe('0px');
    // Before a group without a heading the rule is drawn.
    await page.evaluate(async () => {
      const groups = window.__ui.element.querySelectorAll('.helios-setting-group');
      groups[1].heading = '';
      await groups[1].updateComplete;
    });
    const drawn = await page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-setting-group')).borderBottomColor);
    expect(drawn).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('the mark of a group covers the settings inside, the switch included', async ({ page }) => {
    await mountPanel(page);
    const group = page.getByRole('group', { name: 'Shading' });
    const mark = group.locator('.helios-setting-group__heading .helios-setting-mark');
    await expect(mark).toBeHidden();
    expect(await mark.evaluate((node) => node.keys)).toEqual(['demo.shading.enabled', 'demo.shading.diffuse', 'demo.shading.specular', 'demo.shading.shininess']);
    await page.evaluate(() => window.__ui.settings.set('demo.shading.specular', 0.8));
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAttribute('data-state', 'partial');
    await expect(mark).toHaveAccessibleName('Shading: changed from the defaults');
    // The other group's mark stays hidden.
    await expect(page.getByRole('group', { name: 'Rendering' }).locator('.helios-setting-group__heading .helios-setting-mark')).toBeHidden();
    await mark.click();
    await page.getByRole('menuitem', { name: 'Reset 1 setting of Shading to its default' }).click();
    expect(await store(page, 'demo.shading.specular')).toBe(0.2);
    await expect(mark).toBeHidden();
    // Rows added later are covered too.
    await page.evaluate(async () => {
      const { lib, element } = window.__ui;
      const group = element.querySelectorAll('.helios-setting-group')[1];
      group.append(lib.createElement(document, lib.HeliosSetting, { key: 'demo.render.opacity' }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(await mark.evaluate((node) => node.keys)).toContain('demo.render.opacity');
    expect(await page.evaluate(() => window.__ui.element.querySelectorAll('.helios-setting-group')[1].lastElementChild.className)).toContain('helios-setting-group__body');
  });

  test('the item of a group\'s mark names the group and the count, and resets them in one choice', async ({ page }) => {
    await openGallery(page, { component: 'setting-group', state: 'power' });
    await page.evaluate(() => {
      const keys = window.__ui.element.markElement.keys;
      window.changedKeys = keys.slice(0, 2);
      const settings = window.__ui.settings;
      for (const key of window.changedKeys) {
        const entry = settings.entry(key);
        settings.set(key, entry.type === 'boolean' ? !entry.default : entry.default + 0.25);
      }
    });
    await page.locator('.helios-setting-group__heading .helios-setting-mark').click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset 2 settings of Shading to defaults' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await page.evaluate(() => window.changedKeys.map((key) => window.__ui.settings.status(key).state))).toEqual(['default', 'default']);
  });

  test('a group\'s id is its section, else its heading in kebab case', async ({ page }) => {
    await mountPanel(page);
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-setting-group')].map((group) => group.getAttribute('data-group')))).toEqual(['rendering', 'shading']);
  });
});

test.describe('settings: disclosure', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('settings-disclosure-01: the summary is 27 pixels high, 36 in touch mode, and the box 16 by 16', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'closed' });
    const measure = () => page.evaluate(() => {
      const summary = window.__ui.element.querySelector('.helios-disclosure__summary').getBoundingClientRect();
      const box = window.__ui.element.querySelector('.helios-disclosure__box').getBoundingClientRect();
      return { summary: summary.height, box: [box.width, box.height] };
    });
    expect(await measure()).toEqual({ summary: 27, box: [16, 16] });
    await openGallery(page, { component: 'disclosure', state: 'closed', size: 'touch' });
    expect(await measure()).toEqual({ summary: 36, box: [16, 16] });
  });

  test('settings-disclosure-02: opening does not move the summary, and the content starts 8 pixels further in', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'closed' });
    const left = (selector) => page.evaluate((selector) => window.__ui.element.querySelector(selector).getBoundingClientRect().left, selector);
    // The line is what a `<summary>` was: the row with the box, the title and the mark. Its button starts 2 pixels in.
    const closed = await left('.helios-disclosure__line');
    const button = await left('.helios-disclosure__summary');
    expect(button).toBe(closed + 2);
    await page.locator('.helios-disclosure__summary').click();
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    expect(await left('.helios-disclosure__line')).toBe(closed);
    expect(await left('.helios-disclosure__summary')).toBe(button);
    expect(await left('.helios-disclosure__content')).toBe(closed + 8);
    // `isOpen` says at once what is shown; `open` follows when the browser reports the press (its `toggle` event),
    // which Chrome 158 delivers later than Chromium 149 did.
    expect(await page.evaluate(() => window.__ui.element.isOpen)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__ui.element.open)).toBe(true);
    await expect(page.locator('.helios-disclosure')).toHaveAttribute('open', '');
  });

  test('settings-disclosure-03: a closed disclosure with a changed setting inside shows a mark that restores it', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'changed' });
    const mark = page.locator('.helios-disclosure__line > .helios-setting-mark');
    await expect(page.locator('.helios-disclosure__content')).toBeHidden();
    await expect(mark).toBeVisible();
    await expect(mark).toHaveAccessibleName('Material & targets: changed from the defaults');
    // The mark is a sibling of the line's button, not inside it: the button is named by its title alone, says that
    // the content is hidden and names it; no button stands in a button.
    const button = page.locator('.helios-disclosure__summary');
    await expect(button).toHaveAccessibleName('Material & targets');
    expect(await button.evaluate((node) => [node.localName, node.getAttribute('aria-expanded'), node.getAttribute('aria-controls') === node.closest('.helios-disclosure').querySelector('.helios-disclosure__content').id,
      node.querySelectorAll('button, [role="button"], [tabindex]').length, node.nextElementSibling.localName])).toEqual(['button', 'false', true, 0, 'helios-setting-mark']);
    // The native summary of the details is not shown: the line stands for it.
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('summary')].map((summary) => [summary.hidden, summary.getClientRects().length, summary.textContent]))).toEqual([[true, 0, '']]);
    // Tab leads from the button to the mark.
    await button.focus();
    await page.keyboard.press('Tab');
    await expect(mark).toBeFocused();
    await resetByMark(mark);
    expect(await store(page, 'demo.material.rim')).toBe(0.1);
    await expect(mark).toBeHidden();
    // The press was the mark's: the disclosure stayed closed.
    expect(await page.evaluate(() => window.__ui.element.open)).toBe(false);
  });

  test('settings-disclosure-04: a named disclosure remembers that it is open', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'named' });
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    await page.locator('.helios-disclosure__summary').click();
    await expect(page.locator('.helios-disclosure__content')).toBeHidden();
    // The browser reports a toggle in a task of its own.
    await expect.poll(() => store(page, 'ui.disclosures')).toEqual({ 'demo.material': false });
    await page.locator('.helios-disclosure__summary').click();
    await expect.poll(() => store(page, 'ui.disclosures')).toEqual({ 'demo.material': true });
    // The view is drawn again: a new element with the same name opens by itself.
    const reopened = await page.evaluate(async () => {
      const { lib, scope, element } = window.__ui;
      element.remove();
      const again = lib.createElement(document, lib.HeliosDisclosure, { heading: 'Material & targets', name: 'demo.material' });
      scope.append(again);
      await again.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const other = lib.createElement(document, lib.HeliosDisclosure, { heading: 'Other', name: 'demo.other' });
      scope.append(other);
      await other.updateComplete;
      return { again: again.open, other: other.open };
    });
    expect(reopened).toEqual({ again: true, other: false });
  });

  test('a disclosure opens with the keyboard and reports it', async ({ page }) => {
    await openGallery(page, { component: 'disclosure', state: 'closed' });
    await page.evaluate(() => {
      window.toggles = [];
      window.__ui.scope.addEventListener('helios-toggle', (event) => window.toggles.push(event.detail.open));
    });
    const toggles = () => page.evaluate(() => window.toggles);
    const button = page.locator('.helios-disclosure__summary');
    await button.focus();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    // The button says at once that the content is shown.
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    // The browser reports a toggle in a task of its own, and merges toggles that come faster.
    await expect.poll(toggles).toEqual([true]);
    await page.keyboard.press('Space');
    await expect(page.locator('.helios-disclosure__content')).toBeHidden();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(toggles).toEqual([true, false]);
    // A press on the line beside the title is a press on the button, as it was on the row of a summary; the ring of
    // the button is drawn around the line.
    const ring = await page.evaluate(() => {
      const line = window.__ui.element.lineElement;
      const style = getComputedStyle(line);
      return [document.activeElement === window.__ui.element.summaryElement, style.outlineStyle, style.outlineWidth, getComputedStyle(document.activeElement).outlineStyle];
    });
    expect(ring).toEqual([true, 'solid', '2px', 'none']);
    const line = await page.locator('.helios-disclosure__line').boundingBox();
    await page.mouse.click(line.x + line.width - 12, line.y + line.height / 2);
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(toggles).toEqual([true, false, true]);
    await page.mouse.click(line.x + line.width - 12, line.y + line.height / 2);
    await expect(page.locator('.helios-disclosure__content')).toBeHidden();
    await expect.poll(toggles).toEqual([true, false, true, false]);
    await page.evaluate(async () => {
      window.__ui.element.open = true;
      await window.__ui.element.updateComplete;
    });
    await expect(page.locator('.helios-disclosure__content')).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(toggles).toEqual([true, false, true, false, true]);
  });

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

test.describe('settings: label column', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  const labelEnds = (page) => page.evaluate(() => [...window.__ui.element.querySelectorAll(':scope > .helios-setting-group > .helios-setting-group__body > .helios-setting-row > .helios-setting-row__label')]
    .filter((label) => label.offsetParent !== null)
    .map((label) => label.getBoundingClientRect()).map((box) => ({ right: box.right, width: box.width })));

  test('settings-labelcol-01, -02: the labels of a body end at one x; the column is 113 wide in a 322 panel and 141 in a 390 panel', async ({ page }) => {
    // A panel 322 wide has a body of 297 and rows of 295.
    await mountPanel(page);
    const narrow = await labelEnds(page);
    expect(narrow.length).toBeGreaterThan(6);
    for (const label of narrow) {
      expect(Math.abs(label.right - narrow[0].right)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(label.width - 113)).toBeLessThanOrEqual(1);
    }
    // A panel 390 wide has rows of 363.
    await mountPanel(page, { width: 365 });
    for (const label of await labelEnds(page)) expect(Math.abs(label.width - 141)).toBeLessThanOrEqual(1);
  });

  test('settings-labelcol-03: a fixed label column on an ancestor is used by every row', async ({ page }) => {
    await mountPanel(page);
    await page.evaluate(() => window.__ui.frame.style.setProperty('--helios-ui-label-col', '160px'));
    const widths = (await labelEnds(page)).map((label) => label.width);
    expect(widths.length).toBeGreaterThan(6);
    for (const width of widths) expect(width).toBe(160);
  });

  test('settings-labelcol-04: in a group 140 pixels wide the control goes below the label', async ({ page }) => {
    await mountPanel(page, { width: 142 });
    const stacked = await rowPlaces(page, 'Node size');
    expect(stacked.control.top).toBeGreaterThanOrEqual(stacked.label.bottom);
    expect(stacked.control.width).toBeCloseTo(stacked.row.width, 0);
    // At 152 the row has two columns again, with the label at its least width.
    await page.evaluate(() => { window.__ui.frame.style.inlineSize = '154px'; });
    const columns = await rowPlaces(page, 'Node size');
    expect(columns.control.top).toBeLessThan(columns.label.bottom);
    expect(columns.label.width).toBe(90);
  });
});
