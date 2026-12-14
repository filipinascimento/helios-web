// The palette picker: docs/ui/spec/10_editors.md, section 1.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';

const picker = (page) => page.locator('.helios-palette-picker').first();
const trigger = (page) => page.locator('.helios-palette-picker__trigger').first();
const search = (page) => page.getByRole('combobox', { name: 'Find a palette' });
const rows = (page) => page.locator('.helios-palette-picker__item');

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

  test('edit-palette-01: the trigger shows the strip and the name of the value, and is named "Choose palette, Viridis"', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    await expect(page.getByRole('button', { name: 'Choose palette, Viridis', exact: true })).toBeVisible();
    const parts = await page.evaluate(() => {
      const element = window.__ui.element;
      const button = element.triggerElement;
      const strip = button.querySelector('.helios-palette-picker__strip');
      const panel = element.querySelector('.helios-palette-picker__panel');
      return {
        name: button.querySelector('.helios-palette-picker__name').textContent,
        background: strip.style.background,
        stripHidden: strip.getAttribute('aria-hidden'),
        stripHeight: strip.getBoundingClientRect().height,
        popup: button.getAttribute('aria-haspopup'),
        expanded: button.getAttribute('aria-expanded'),
        controls: button.getAttribute('aria-controls') === panel.id,
        panelRole: panel.getAttribute('role'),
        panelName: panel.getAttribute('aria-label'),
        panelHidden: panel.hidden,
        rows: element.listElement.children.length,
        height: button.getBoundingClientRect().height,
        padding: getComputedStyle(button).padding,
        columns: getComputedStyle(button).gridTemplateColumns.split(' ').length,
      };
    });
    expect(parts.background).toMatch(/^linear-gradient\(90deg, rgb/);
    // A colormap is a smooth gradient: no hard stops.
    expect(parts.background).not.toMatch(/%/);
    expect(parts).toMatchObject({
      name: 'Viridis', stripHidden: 'true', stripHeight: 12, popup: 'dialog', expanded: 'false', controls: true,
      panelRole: 'dialog', panelName: 'Choose palette', panelHidden: true, rows: 0, padding: '3px 7px', columns: 3,
    });
    expect(parts.height).toBeGreaterThanOrEqual(25);
  });

  test('edit-palette-02: opening lists at most 28 rows, scrolling to the end adds more, and aria-setsize is the number of matches throughout', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'categorical' });
    await trigger(page).click();
    await expect(search(page)).toBeFocused();
    let state = await listState(page);
    expect(state.matches).toBeGreaterThan(100);
    expect(state.built).toBe(28);
    expect(state.sizes).toEqual([String(state.matches)]);
    expect(state.positions).toEqual(Array.from({ length: 28 }, (unused, index) => index + 1));
    const total = state.matches;

    await page.evaluate(() => {
      const list = window.__ui.element.listElement;
      list.scrollTop = list.scrollHeight;
    });
    await expect.poll(async () => (await listState(page)).built).toBe(56);
    state = await listState(page);
    expect(state.sizes).toEqual([String(total)]);
    expect(state.positions.at(-1)).toBe(56);

    // The keyboard builds what it moves to.
    await search(page).press('End');
    state = await listState(page);
    expect(state.built).toBe(total);
    expect(state.sizes).toEqual([String(total)]);
    expect(state.activeRows).toHaveLength(1);
    expect(state.active).toBe(state.activeRows[0]);
    expect(state.active.endsWith(`-${total - 1}`)).toBe(true);
    await search(page).press('Home');
    state = await listState(page);
    expect(state.active.endsWith('-0')).toBe(true);
    expect(await page.evaluate(() => window.__ui.element.listElement.scrollTop)).toBe(0);
    // The list scrolls inside 185 pixels, and the rows are gone when it closes.
    expect(await page.evaluate(() => window.__ui.element.listElement.getBoundingClientRect().height)).toBeLessThanOrEqual(185);
    await page.keyboard.press('Escape');
    expect((await listState(page)).built).toBe(0);
  });

  test('edit-palette-03: two words list the entries that contain both, and a text that matches nothing says so', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'categorical' });
    await trigger(page).click();
    await search(page).fill('  RD  bu ');
    const found = await page.evaluate(() => {
      const element = window.__ui.element;
      const expected = element.entries
        .filter((entry) => ['rd', 'bu'].every((word) => `${entry.label} ${entry.key} ${entry.family}`.toLowerCase().includes(word)))
        .map((entry) => entry.label);
      return {
        expected: expected.sort(),
        shown: [...element.listElement.children].map((row) => row.querySelector('.helios-palette-picker__item-name').textContent).sort(),
        size: element.listElement.children[0].getAttribute('aria-setsize'),
      };
    });
    expect(found.expected.length).toBeGreaterThan(1);
    expect(found.expected).toContain('RdBu');
    expect(found.shown).toEqual(found.expected);
    expect(found.size).toBe(String(found.expected.length));
    await expect(page.locator('.helios-palette-picker__empty')).toBeHidden();

    // The family is searched too.
    await search(page).fill('cmasher fusion');
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('fusion');

    await search(page).fill('no such palette anywhere');
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByRole('status')).toHaveText('No matching palettes');
    expect((await listState(page)).active).toBeNull();
    // Enter with nothing to choose does nothing.
    await search(page).press('Enter');
    expect((await listState(page)).open).toBe(true);
  });

  test('edit-palette-04: the chosen entry is the first row of an unfiltered list', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'row' });
    await trigger(page).click();
    const state = await listState(page);
    expect(state.first).toBe('Magma');
    expect(state.selected).toEqual(['0']);
    await expect(page.getByRole('option', { name: 'Magma' })).toHaveAttribute('aria-selected', 'true');
    // The bar of the chosen row is the accent colour.
    const bar = await page.evaluate(() => {
      const [first, second] = window.picker?.listElement.children ?? document.querySelector('.helios-palette-picker').listElement.children;
      const accent = getComputedStyle(first).getPropertyValue('--helios-ui-accent').trim();
      const probe = document.createElement('i');
      probe.style.color = accent;
      first.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      return { first: getComputedStyle(first).borderInlineStartColor, second: getComputedStyle(second).borderInlineStartColor, resolved, width: getComputedStyle(first).borderInlineStartWidth };
    });
    expect(bar.first).toBe(bar.resolved);
    expect(bar.second).not.toBe(bar.resolved);
    expect(bar.width).toBe('2px');
    // It is not listed twice.
    expect(await rows(page).filter({ hasText: /^Magma/ }).count()).toBe(1);
    // A search that does not match it leaves it out.
    await search(page).fill('blues');
    expect((await listState(page)).selected).toEqual([]);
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

  test('a mouse press on a row leaves the focus in the search field, and the click chooses', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    await record(page);
    await trigger(page).click();
    const third = rows(page).nth(2);
    const name = await third.locator('.helios-palette-picker__item-name').textContent();
    const box = await third.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(search(page)).toBeFocused();
    expect(await page.evaluate(() => window.picker.open)).toBe(true);
    await page.mouse.up();
    await expect(page.locator('.helios-palette-picker__name')).toHaveText(name);
    await expect(trigger(page)).toBeFocused();
    expect(await page.evaluate(() => window.seen.filter(([type]) => type === 'change').length)).toBe(1);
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

  for (const dir of ['ltr', 'rtl']) {
    test(`edit-palette-09: in a 285 pixel panel the open list spans its row and stays inside (${dir})`, async ({ page }) => {
      await openGallery(page);
      await page.evaluate(async (dir) => {
        const ui = window.__ui;
        const mounted = ui.mountState(ui.stage, 'palette-picker', 'row', { dir });
        const frame = mounted.scope.querySelector('.gallery-frame');
        frame.style.inlineSize = '285px';
        Object.assign(ui, mounted, { frame });
        await mounted.element.updateComplete;
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      }, dir);
      const boxes = () => page.evaluate(() => {
        const { frame } = window.__ui;
        const box = (node) => { const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width }; };
        const row = frame.querySelector('.helios-setting-row');
        return {
          frame: box(frame),
          row: box(row),
          panel: box(frame.querySelector('.helios-palette-picker__panel')),
          trigger: box(frame.querySelector('.helios-palette-picker__trigger')),
          label: box(row.querySelector('.helios-setting-row__label')),
          next: box(frame.querySelectorAll('.helios-setting-row')[1]),
          scroll: frame.scrollWidth - frame.clientWidth,
        };
      });
      const closed = await boxes();
      await trigger(page).click();
      await expect(search(page)).toBeFocused();
      let open = await boxes();
      expect(open.panel.left).toBeCloseTo(open.row.left, 0);
      expect(open.panel.right).toBeCloseTo(open.row.right, 0);
      expect(open.panel.left).toBeGreaterThanOrEqual(open.frame.left - 0.5);
      expect(open.panel.right).toBeLessThanOrEqual(open.frame.right + 0.5);
      expect(open.scroll).toBe(0);
      // The trigger stays where it was, beside the label, and the list is below both.
      expect(open.trigger.left).toBeCloseTo(closed.trigger.left, 0);
      expect(open.trigger.top).toBeCloseTo(closed.trigger.top, 0);
      expect(open.label.top).toBeCloseTo(closed.label.top, 0);
      expect(open.panel.top).toBeGreaterThanOrEqual(open.trigger.bottom);
      // The list is in the flow: the next row is pushed below it.
      expect(open.next.top).toBeGreaterThanOrEqual(open.panel.bottom);
      expect(open.next.top).toBeGreaterThan(closed.next.top + 100);
      // The list follows the width of its container.
      await page.evaluate(() => { window.__ui.frame.style.inlineSize = '390px'; });
      await expect.poll(async () => (await boxes()).panel.width).toBeGreaterThan(380);
      open = await boxes();
      expect(open.panel.left).toBeCloseTo(open.row.left, 0);
      expect(open.panel.right).toBeCloseTo(open.row.right, 0);
    });
  }

  test('outside a settings row the list is as wide as the picker', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    await trigger(page).click();
    const boxes = await page.evaluate(() => {
      const element = window.__ui.element;
      const own = element.getBoundingClientRect();
      const panel = element.querySelector('.helios-palette-picker__panel').getBoundingClientRect();
      return { own: [own.left, own.right], panel: [panel.left, panel.right] };
    });
    expect(boxes.panel).toEqual(boxes.own);
  });

  test('the colours of the workspace are the first choice and the starting value, drawn in steps', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'current' });
    await record(page);
    await expect(page.getByRole('button', { name: 'Choose palette, Workspace colors', exact: true })).toBeVisible();
    const before = await page.evaluate(() => ({
      value: window.picker.value,
      background: window.picker.triggerElement.querySelector('.helios-palette-picker__strip').style.background,
      first: window.picker.entries[0].key,
    }));
    expect(before.value).toBe('current');
    expect(before.first).toBe('current');
    // Five colours in five hard steps.
    expect(before.background.match(/%/g)).toHaveLength(10);
    await trigger(page).click();
    const state = await listState(page);
    expect(state.first).toBe('Workspace colors');
    expect(state.selected).toEqual(['0']);
    // Every strip of a categorical picker is in steps.
    expect(await page.evaluate(() => [...window.picker.listElement.children].slice(0, 6).every((row) => /%/.test(row.querySelector('.helios-palette-picker__strip').style.background)))).toBe(true);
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

  test('a setting whose controller is "palette" is drawn with the picker', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosSetting, { key: 'demo.palette' }), {
      settings: { 'demo.palette': { type: 'string', default: 'interpolateRdBu', ui: { label: 'Node palette', controller: 'palette' } } },
      width: 295,
    });
    await expect(page.getByRole('button', { name: 'Node palette: choose palette, RdBu', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.kind)).toBe('palette');
  });

  test('palettes that are registered later appear, and a scope can offer its own', async ({ page }) => {
    await openGallery(page);
    await page.evaluate(async () => {
      const ui = window.__ui;
      const { lib } = ui;
      const registry = new lib.UIRegistry();
      lib.registerBuiltins(registry);
      const scope = new lib.HeliosScope();
      scope.registry = registry;
      scope.theme = 'dark';
      const element = lib.createElement(document, lib.HeliosPalettePicker, { kind: 'sequential' });
      scope.append(element);
      ui.stage.append(scope);
      Object.assign(ui, { scope, element, registry });
      await element.updateComplete;
    });
    expect(await page.evaluate(() => ({ entries: window.__ui.element.entries.length, value: window.__ui.element.value ?? null }))).toEqual({ entries: 0, value: null });
    await trigger(page).click();
    await expect(page.getByRole('status')).toHaveText('No matching palettes');
    await page.evaluate(async () => {
      const { lib, registry, element } = window.__ui;
      const { colormaps } = await import('/src/colors/colormaps.js');
      lib.registerPalettes(colormaps, registry);
      registry.palettes.set('lab', lib.colorListPalette('lab', 'Lab ramp', ['#000000', '#ffffff'], { family: 'lab', kind: 'sequential' }));
      await element.updateComplete;
    });
    // The open list is filled, and the picker takes the default of its kind.
    await expect(page.locator('.helios-palette-picker__name')).toHaveText('Viridis');
    await expect(rows(page)).toHaveCount(28);
    await search(page).fill('lab ramp');
    await expect(rows(page)).toHaveCount(1);
    await search(page).press('Enter');
    expect(await page.evaluate(() => window.__ui.element.value)).toBe('lab');
    await expect(page.getByRole('button', { name: 'Choose palette, Lab ramp', exact: true })).toBeVisible();
  });

  test('the open property opens the list without moving the focus, and a value that is not offered is kept', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    await record(page);
    const state = await page.evaluate(async () => {
      const element = window.picker;
      const nodes = [element.triggerElement, element.triggerElement.firstElementChild];
      element.open = true;
      await element.updateComplete;
      const opened = { shown: !element.querySelector('.helios-palette-picker__panel').hidden, attribute: element.hasAttribute('open'), focus: element.matches(':focus-within'), rows: element.listElement.children.length };
      element.value = 'not-a-palette';
      await element.updateComplete;
      const unknown = { name: element.triggerElement.textContent, background: getComputedStyle(element.triggerElement.firstElementChild).backgroundImage, selected: element.listElement.querySelectorAll('[aria-selected="true"]').length, value: element.value };
      element.removeAttribute('open');
      await element.updateComplete;
      return {
        opened,
        unknown,
        closed: element.querySelector('.helios-palette-picker__panel').hidden,
        // The trigger is built once.
        same: nodes[0] === element.triggerElement && nodes[1] === element.triggerElement.firstElementChild,
        seen: window.seen,
      };
    });
    expect(state.opened).toEqual({ shown: true, attribute: true, focus: false, rows: 28 });
    // No colours: the strip is empty.
    expect(state.unknown).toEqual({ name: 'not-a-palette', background: 'none', selected: 0, value: 'not-a-palette' });
    expect(state.closed).toBe(true);
    expect(state.same).toBe(true);
    expect(state.seen).toEqual([['helios-toggle', true], ['helios-toggle', false]]);
  });

  test('a subclass draws its own rows and replaces the search rule', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      class LabPalettePicker extends lib.HeliosPalettePicker {
        static tag = 'lab-palette-picker';

        renderItem(entry, index) {
          const row = super.renderItem(entry, index);
          row.append(this.el('em', { class: 'lab-count', text: String(entry.colors().length) }));
          return row;
        }

        // Only the start of the label counts.
        matchesSearch(entry, words) {
          return words.every((word) => entry.label.toLowerCase().startsWith(word));
        }
      }
      return el(LabPalettePicker, { kind: 'sequential', value: 'interpolateViridis' });
    }, { width: 295 });
    await trigger(page).click();
    await expect(page.locator('.lab-count').first()).toHaveText('12');
    await search(page).fill('bu');
    const labels = await rows(page).locator('.helios-palette-picker__item-name').allTextContents();
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((label) => label.toLowerCase().startsWith('bu'))).toBe(true);
    expect(await page.evaluate(() => window.__ui.element.className)).toContain('helios-palette-picker');
  });

  test('the family is the tooltip of the trigger, and a disabled picker does not open', async ({ page }) => {
    await openGallery(page, { component: 'palette-picker', state: 'default' });
    expect(await page.evaluate(() => window.__ui.element.hintText)).toBe('Viridis · d3');
    await trigger(page).hover();
    await expect(page.getByRole('tooltip')).toHaveText('Viridis · d3');
    await openGallery(page, { component: 'palette-picker', state: 'disabled' });
    await expect(trigger(page)).toBeDisabled();
    await page.evaluate(async () => {
      window.__ui.element.open = true;
      await window.__ui.element.updateComplete;
    });
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
  });
});

test.describe('editors: palette picker, touch', () => {
  test.use({ hasTouch: true });

  test('edit-palette-07: a swipe over the rows scrolls and chooses nothing, and a tap chooses', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox has no touch emulation in Playwright');
    const watch = watchPage(page);
    await openGallery(page, { component: 'palette-picker', state: 'default', size: 'touch' });
    await record(page);
    await trigger(page).tap();
    await expect(rows(page)).toHaveCount(28);
    // Rows are touch targets.
    expect(await page.evaluate(() => window.picker.listElement.children[1].getBoundingClientRect().height)).toBeGreaterThanOrEqual(36);
    // A swipe: the finger goes down on a row and moves; the browser scrolls and sends no click.
    await page.evaluate(() => {
      const list = window.picker.listElement;
      const row = list.children[2];
      const rect = row.getBoundingClientRect();
      const at = (type, y) => row.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, bubbles: true, cancelable: true, clientX: rect.left + 20, clientY: y }));
      at('pointerdown', rect.top + 10);
      at('pointermove', rect.top - 30);
      list.scrollTop += 60;
      at('pointercancel', rect.top - 60);
    });
    const swiped = await listState(page);
    expect(swiped.open).toBe(true);
    expect(swiped.value).toBe('interpolateViridis');
    expect(await page.evaluate(() => window.picker.listElement.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.seen.filter(([type]) => type === 'change'))).toEqual([]);
    // A tap chooses.
    const row = rows(page).nth(3);
    const name = await row.locator('.helios-palette-picker__item-name').textContent();
    await row.tap();
    await expect(page.locator('.helios-palette-picker__name')).toHaveText(name);
    expect(await page.evaluate(() => window.seen.filter(([type]) => type === 'change').length)).toBe(1);
    await expect(page.locator('.helios-palette-picker__panel')).toBeHidden();
    watch.assertClean();
  });
});
