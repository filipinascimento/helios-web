// The deprecated standalone controls and classes of 0.12, as adapters over the new components:
// docs/ui/spec/14_compatibility.md, sections 3 and 9 (checks compat-api-06, compat-layer-02).
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// Mounts an empty frame in a scope with a settings store, loads the deprecated modules as window.__compat, and
// keeps the notices quiet (the notices have a test of their own).
async function open(page, settings = {}) {
  await mountCustom(page, ({ el }) => el('div', { class: 'compat-host' }), { settings, width: 360 });
  await page.evaluate(async () => {
    const [controls, schema, setup, attributes, icons] = await Promise.all([
      import('/src/ui/compat/controls.js'),
      import('/src/ui/compat/schema.js'),
      import('/src/ui/compat/setup.js'),
      import('/src/ui/compat/UIAttribute.js'),
      import('/src/ui/compat/panelIcons.js'),
    ]);
    window.__compat = { ...controls, ...schema, ...setup, ...attributes, ...icons };
    window.__ui.lib.HeliosUI.deprecations = 'silent';
    // A number attribute with a domain, a recommended range and a step.
    window.__number = (value = 2) => {
      let current = value;
      return window.__compat.UIAttribute.number({
        id: 'size', label: 'Size', get: () => current, set: (next) => { current = next; },
        domain: [0, 10], recommendedRange: [0, 5], step: 0.5,
      });
    };
  });
}

test.describe('compat controls', () => {
  test('compat-api-06: createToggleControl keeps the On and Off text, checked, disabled, setLabels and the change event', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { createToggleControl } = window.__compat;
      const toggle = createToggleControl({ checked: false, ariaLabel: 'Labels' });
      window.__ui.element.append(toggle);
      await toggle.updateComplete;
      let changes = 0;
      toggle.addEventListener('change', () => { changes += 1; });
      const text = () => toggle.textContent.trim();
      const before = { tag: toggle.localName, role: toggle.getAttribute('role'), checked: toggle.checked, aria: toggle.getAttribute('aria-checked'), text: text() };
      toggle.click();
      await toggle.updateComplete;
      const clicked = { checked: toggle.checked, aria: toggle.getAttribute('aria-checked'), text: text(), changes };
      toggle.checked = false;
      await toggle.updateComplete;
      const set = { checked: toggle.checked, text: text(), changes };
      toggle.setLabels({ on: 'Shown', off: 'Hidden' });
      await toggle.updateComplete;
      const relabelled = text();
      toggle.disabled = true;
      await toggle.updateComplete;
      toggle.click();
      await toggle.updateComplete;
      return { before, clicked, set, relabelled, disabled: { checked: toggle.checked, changes }, label: toggle.label };
    });
    expect(result.before).toEqual({ tag: 'helios-switch', role: 'switch', checked: false, aria: 'false', text: 'Off' });
    expect(result.clicked).toEqual({ checked: true, aria: 'true', text: 'On', changes: 1 });
    expect(result.set).toEqual({ checked: false, text: 'Off', changes: 1 });
    expect(result.relabelled).toBe('Hidden');
    expect(result.disabled).toEqual({ checked: false, changes: 1 });
    expect(result.label).toBe('Labels');
    watch.assertClean();
  });

  test('compat-api-06: createSegmentedToggleControl shows both names, switches on a press, and is blocked while disabled', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { createSegmentedToggleControl } = window.__compat;
      const control = createSegmentedToggleControl({ checked: false, offLabel: '2D', onLabel: '3D', ariaLabel: 'Dimension' });
      window.__ui.element.append(control);
      await control.updateComplete;
      let changes = 0;
      control.addEventListener('change', () => { changes += 1; });
      const names = [...control.querySelectorAll('.helios-mode-switch__option')].map((name) => name.textContent);
      control.click();
      await control.updateComplete;
      const pressed = { checked: control.checked, aria: control.getAttribute('aria-checked'), changes };
      control.setLabels({ on: 'Dark', off: 'Light' });
      await control.updateComplete;
      const relabelled = [...control.querySelectorAll('.helios-mode-switch__option')].map((name) => name.textContent);
      control.disabled = true;
      await control.updateComplete;
      control.click();
      await control.updateComplete;
      return { tag: control.localName, names, pressed, relabelled, blocked: { checked: control.checked, changes }, name: control.getAttribute('aria-label') };
    });
    expect(result.tag).toBe('helios-mode-switch');
    expect(result.names).toEqual(['2D', '3D']);
    expect(result.pressed).toEqual({ checked: true, aria: 'true', changes: 1 });
    expect(result.relabelled).toEqual(['Light', 'Dark']);
    expect(result.blocked).toEqual({ checked: true, changes: 1 });
    expect(result.name).toBe('Dimension, Dark');
    watch.assertClean();
  });

  test('compat-api-06: createSelectControl keeps text values, setOptions and onChange', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    await page.evaluate(async () => {
      const { createSelectControl } = window.__compat;
      window.__chosen = [];
      const select = createSelectControl({ options: [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }], value: 2, ariaLabel: 'Count', onChange: (value) => window.__chosen.push(value) });
      window.__select = select;
      window.__ui.element.append(select);
      await select.updateComplete;
    });
    expect(await page.evaluate(() => window.__select.value)).toBe('2');
    await page.locator('.compat-host select').selectOption({ label: 'One' });
    expect(await page.evaluate(() => ({ value: window.__select.value, chosen: window.__chosen }))).toEqual({ value: '1', chosen: ['1'] });
    const replaced = await page.evaluate(async () => {
      window.__select.setOptions([{ value: 'a', label: 'A' }, { value: 'b', label: 'B', disabled: true }], 'a');
      await window.__select.updateComplete;
      return { value: window.__select.value, options: [...window.__select.querySelectorAll('option')].map((option) => [option.textContent, option.disabled]) };
    });
    expect(replaced).toEqual({ value: 'a', options: [['A', false], ['B', true]] });
    watch.assertClean();
  });

  test('compat-api-06: createSliderRow reads domain, recommendedRange and step, writes and follows its UIAttribute, and destroy stops it', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const built = await page.evaluate(async () => {
      const attribute = window.__number(2);
      window.__attribute = attribute;
      const row = window.__compat.createSliderRow(attribute, { title: 'Node size', hint: 'How large nodes are' });
      window.__row = row;
      window.__ui.element.append(row.element);
      await row.element.updateComplete;
      await row.control.updateComplete;
      const { control } = row;
      return {
        keys: Object.keys(row).sort(), row: row.element.localName, control: control.localName, label: row.element.labelText,
        min: control.min, max: control.max, softMin: control.softMin, softMax: control.softMax, step: control.step, value: control.value,
      };
    });
    expect(built).toEqual({
      keys: ['control', 'destroy', 'element'], row: 'helios-setting-row', control: 'helios-value-control', label: 'Node size',
      min: 0, max: 10, softMin: 0, softMax: 5, step: 0.5, value: 2,
    });
    const field = page.locator('.compat-host .helios-value-control__field input');
    await field.fill('7');
    await field.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__attribute.value())).toBe(7);
    const followed = await page.evaluate(async () => {
      window.__attribute.write(3);
      await window.__row.control.updateComplete;
      return window.__row.control.value;
    });
    expect(followed).toBe(3);
    const destroyed = await page.evaluate(async () => {
      window.__row.destroy();
      window.__attribute.write(4);
      return { listeners: window.__attribute._listeners.size, connected: window.__row.element.isConnected, value: window.__row.control.value };
    });
    expect(destroyed).toEqual({ listeners: 0, connected: false, value: 3 });
    watch.assertClean();
  });

  test('compat-api-06: SuggestedSliderControls and TwoHandleRange build a value control and an interval, commit what the user types, and destroy removes them', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const built = await page.evaluate(async () => {
      const { SuggestedSliderControls, TwoHandleRange } = window.__compat;
      window.__commits = { slider: [], range: [], ranging: [] };
      const slider = new SuggestedSliderControls({ value: 2, suggested: [0, 4], step: 0.1, inputMin: 0, inputMax: 100, onCommit: (value) => window.__commits.slider.push(value) });
      const range = new TwoHandleRange({ min: 0, max: 10, value: [8, 2], step: 1, onChange: (pair) => window.__commits.ranging.push(pair), onCommit: (pair) => window.__commits.range.push(pair) });
      Object.assign(window, { __slider: slider, __range: range });
      window.__ui.element.append(slider.element, range.element);
      await slider.element.updateComplete;
      await range.element.updateComplete;
      slider.set(3);
      range.setVisual(1, 9);
      await slider.element.updateComplete;
      await range.element.updateComplete;
      return {
        slider: { tag: slider.element.localName, min: slider.element.min, max: slider.element.max, softMin: slider.element.softMin, softMax: slider.element.softMax, value: slider.element.value },
        range: { tag: range.element.localName, min: range.element.min, max: range.element.max, value: range.element.value, rangeDrag: range.element.rangeDrag },
        commits: structuredClone(window.__commits),
      };
    });
    expect(built.slider).toEqual({ tag: 'helios-value-control', min: 0, max: 100, softMin: 0, softMax: 4, value: 3 });
    expect(built.range).toEqual({ tag: 'helios-interval', min: 0, max: 10, value: [1, 9], rangeDrag: true });
    expect(built.commits).toEqual({ slider: [], range: [], ranging: [] });

    const sliderField = page.locator('.compat-host .helios-value-control__field input');
    await sliderField.fill('42');
    await sliderField.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__commits.slider.at(-1))).toBe(42);

    const firstEnd = page.locator('.compat-host helios-interval input').first();
    await firstEnd.fill('4');
    await firstEnd.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__commits.range.at(-1))).toEqual([4, 9]);

    const gone = await page.evaluate(() => {
      window.__slider.destroy();
      window.__range.destroy();
      return [window.__slider.element.isConnected, window.__range.element.isConnected];
    });
    expect(gone).toEqual([false, false]);
    watch.assertClean();
  });

  test('compat-api-06: createAlignedRowEl, createDirtyIndicator and createPanelSchemaIndicator build a setting row and setting marks', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, {
      'lab.size': { type: 'number', default: 1, ui: { label: 'Size' } },
      'lab.color': { type: 'string', default: 'red', ui: { label: 'Color' } },
    });
    const result = await page.evaluate(async () => {
      const { createAlignedRowEl, createDirtyIndicator, createPanelSchemaIndicator } = window.__compat;
      const control = window.__ui.lib.createElement(document, window.__ui.lib.HeliosSwitch, {});
      const { row, titleEl, controlWrap } = createAlignedRowEl({ title: 'Shading', hint: 'Light the nodes', controls: control, rowClass: 'lab-row extra' });
      const mark = createDirtyIndicator({ path: 'lab.size' });
      const scopeMark = createDirtyIndicator({ path: 'lab.size', scope: 'lab', mode: 'scope' });
      const schema = createPanelSchemaIndicator({ schema: { id: 'lab', title: 'Lab', sections: [{ id: 'main', items: [{ key: 'lab.size' }, { key: 'lab.color' }] }] } });
      window.__ui.element.append(row, mark, scopeMark, schema);
      await row.updateComplete;
      await mark.updateComplete;
      const before = [mark.state, scopeMark.state, schema.state];
      window.__ui.settings.set('lab.size', 3);
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await mark.updateComplete;
      await scopeMark.updateComplete;
      await schema.updateComplete;
      const after = [mark.state, scopeMark.state, schema.state];
      mark.destroy();
      return {
        row: row.localName, classes: ['lab-row', 'extra'].every((name) => row.classList.contains(name)), label: row.labelText, hint: row.hint,
        titleIsLabel: titleEl === row.labelElement, controlInWrap: controlWrap.contains(control), wrapIsCell: controlWrap === row.contentRoot,
        marks: [mark.localName, scopeMark.localName, schema.localName], keys: [mark.key, scopeMark.key, scopeMark.scope, schema.keys],
        before, after, destroyed: mark.isConnected, members: [typeof scopeMark.destroy, scopeMark.mark === scopeMark],
      };
    });
    expect(result).toEqual({
      row: 'helios-setting-row', classes: true, label: 'Shading', hint: 'Light the nodes', titleIsLabel: true, controlInWrap: true, wrapIsCell: true,
      marks: ['helios-setting-mark', 'helios-setting-mark', 'helios-setting-mark'], keys: ['lab.size', 'lab', true, ['lab.size', 'lab.color']],
      before: ['default', 'default', 'default'], after: ['changed', 'partial', 'partial'], destroyed: false, members: ['function', true],
    });
    watch.assertClean();
  });

  test('compat-api-06: createTooltipManager attaches tooltips through the tooltip service, and destroy removes them', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.className = 'compat-anchor';
      button.textContent = 'Fit';
      window.__ui.element.append(button);
      window.__tips = window.__compat.createTooltipManager();
      window.__release = window.__tips.attachTooltip(button, 'Fit the network in the view');
    });
    await page.locator('.compat-anchor').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Fit the network in the view');
    await page.mouse.move(0, 0);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.evaluate(() => window.__tips.destroy());
    await page.locator('.compat-anchor').hover();
    await page.waitForTimeout(800);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    watch.assertClean();
  });

  test('compat-api-06: ColormapPickerControl and createLightDirectionControl build a palette picker and a direction globe', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { ColormapPickerControl, createLightDirectionControl, UIAttribute } = window.__compat;
      const chosen = [];
      const picker = new ColormapPickerControl({ value: 'interpolateViridis', onChange: (key) => chosen.push(key) });
      let direction = [0, 0, 1];
      const attribute = UIAttribute.number({ id: 'light', get: () => direction, set: (next) => { direction = next; } });
      const globe = createLightDirectionControl(attribute, { mode: 'axis', ariaLabel: 'Light' });
      Object.assign(window, { __picker: picker, __globe: globe, __light: attribute, __chosen: chosen });
      window.__ui.element.append(picker.element, globe.element);
      await picker.element.updateComplete;
      await globe.element.updateComplete;
      const first = { picker: picker.element.localName, kind: picker.element.kind, value: picker.value, globe: globe.element.localName, mode: globe.element.mode, direction: globe.element.value };
      picker.setValue('');
      const fallback = picker.value;
      picker.selectValue('interpolateMagma', { emit: true });
      picker.openPopover();
      const opened = picker.element.open;
      picker.closePopover();
      attribute.write([1, 0, 0]);
      await globe.element.updateComplete;
      return { first, fallback, chosen: [...chosen], value: picker.value, opened, closed: picker.element.open, followed: globe.element.value, keys: Object.keys(globe).sort() };
    });
    expect(result.first).toEqual({ picker: 'helios-palette-picker', kind: 'sequential', value: 'interpolateViridis', globe: 'helios-direction-globe', mode: 'axis', direction: [0, 0, 1] });
    expect(result.fallback).toBe('interpolateInferno');
    expect(result.chosen).toEqual(['interpolateMagma']);
    expect(result.value).toBe('interpolateMagma');
    expect(result.opened).toBe(true);
    expect(result.closed).toBe(false);
    expect(result.followed).toEqual([1, 0, 0]);
    expect(result.keys).toEqual(['destroy', 'element', 'set']);

    // Writing through the globe: a key aims it.
    await page.evaluate(() => window.__globe.element.focus());
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => page.evaluate(() => JSON.stringify(window.__light.value()))).not.toBe(JSON.stringify([1, 0, 0]));
    const destroyed = await page.evaluate(() => {
      window.__globe.destroy();
      window.__picker.destroy();
      return { listeners: window.__light._listeners.size, connected: [window.__globe.element.isConnected, window.__picker.element.isConnected] };
    });
    expect(destroyed).toEqual({ listeners: 0, connected: [false, false] });
    watch.assertClean();
  });

  test('compat-api-06: createCategoryAssignments and createRangeAssignments use the host controls and change range and bounds in place', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { createCategoryAssignments, createRangeAssignments } = window.__compat;
      const asked = [];
      const createSelect = (label, value, onChange) => {
        asked.push(label);
        const select = document.createElement('select');
        select.className = 'host-select';
        select.setAttribute('aria-label', label);
        for (const option of ['circle', 'square', 'small', 'large']) select.append(new Option(option, option));
        select.value = value;
        select.addEventListener('change', () => onChange(select.value));
        return select;
      };
      const counts = { categories: 0, ranges: 0 };
      const range = ['circle', 'square'];
      const categories = createCategoryAssignments({ entries: [{ label: 'Beta' }, { label: 'Alpha' }], range, title: 'Shape', createSelect, onChange: () => { counts.categories += 1; } });
      const bounds = [5];
      const sizes = ['small', 'large'];
      const ranges = createRangeAssignments({ bounds, range: sizes, title: 'Size', createSelect, onChange: () => { counts.ranges += 1; }, getExtent: () => [0, 10] });
      window.__ui.element.append(categories, ranges);
      await categories.updateComplete;
      await ranges.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      Object.assign(window, { __assign: { range, bounds, sizes, counts } });
      return { tags: [categories.localName, ranges.localName], listed: categories.listedIds, asked: [...asked] };
    });
    expect(result.tags).toEqual(['helios-assignment-table', 'helios-assignment-table']);
    expect(result.listed).toEqual([0, 1]);
    expect(result.asked.slice(0, 2)).toEqual(['Beta', 'Alpha']);
    expect(result.asked).toContain('Size for range 1');

    await page.locator('select[aria-label="Alpha"]').selectOption('circle');
    await expect.poll(() => page.evaluate(() => ({ range: window.__assign.range, count: window.__assign.counts.categories }))).toEqual({ range: ['circle', 'circle'], count: 1 });
    await page.locator('select[aria-label="Size for range 2"]').selectOption('small');
    await expect.poll(() => page.evaluate(() => ({ sizes: window.__assign.sizes, count: window.__assign.counts.ranges }))).toEqual({ sizes: ['small', 'small'], count: 1 });
    await page.evaluate(() => window.__ui.element.querySelectorAll('helios-assignment-table')[1].addBreak());
    await expect.poll(() => page.evaluate(() => ({ bounds: window.__assign.bounds, length: window.__assign.sizes.length, count: window.__assign.counts.ranges }))).toEqual({ bounds: [5, 7.5], length: 3, count: 2 });
    watch.assertClean();
  });

  test('compat-api-06: createAttributeRuleEditor builds a rule builder and keeps element, addSelect, refreshFromNetwork, collectRules and destroy', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const editor = window.__compat.createAttributeRuleEditor({ scope: 'edge' });
      window.__ui.element.append(editor.element);
      await editor.builder.updateComplete;
      const shape = {
        keys: Object.keys(editor).sort(), tag: editor.element.localName, scope: editor.builder.scope,
        picker: editor.addSelect === editor.builder.pickerElement, rules: editor.collectRules(),
      };
      editor.refreshFromNetwork();
      editor.destroy();
      return { ...shape, connected: editor.element.isConnected };
    });
    expect(result).toEqual({
      keys: ['addSelect', 'builder', 'collectRules', 'destroy', 'element', 'refreshFromNetwork'], tag: 'helios-rule-builder', scope: 'edge',
      picker: true, rules: [], connected: false,
    });
    watch.assertClean();
  });

  test('compat-api-06: TabbedPanel is a tab bar over contents: addTab, setActive, activeId, barRight, onActiveChanged, icons and destroy', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const built = await page.evaluate(async () => {
      const { TabbedPanel } = window.__compat;
      const content = (text) => Object.assign(document.createElement('p'), { textContent: text });
      window.__active = [];
      const end = Object.assign(document.createElement('button'), { textContent: 'More', className: 'compat-end' });
      const tabs = new TabbedPanel({
        tabs: [{ id: 'a', title: 'First', content: content('one') }, { id: 'b', title: 'Second', content: 'two', icon: window.__ui.lib.icon('camera') }],
        barRight: end,
        onActiveChanged: (id) => window.__active.push(id),
      });
      tabs.addTab({ id: 'c', title: 'Third', content: content('three') });
      window.__tabs = tabs;
      window.__ui.element.append(tabs.element);
      await tabs.bar.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const shown = () => [...tabs.content.children].filter((panel) => !panel.hidden).map((panel) => panel.textContent);
      let duplicate = '';
      try { tabs.addTab({ id: 'a' }); } catch (error) { duplicate = error.message; }
      return {
        bar: tabs.bar.localName, specs: tabs.bar.tabs, active: tabs.activeId(), shown: shown(), calls: [...window.__active],
        endInBar: tabs.barRight.contains(end), duplicate,
      };
    });
    expect(built.bar).toBe('helios-tab-bar');
    expect(built.specs).toEqual([{ id: 'a', label: 'First' }, { id: 'b', label: 'Second', icon: 'camera' }, { id: 'c', label: 'Third' }]);
    expect(built.active).toBe('a');
    expect(built.shown).toEqual(['one']);
    expect(built.calls).toEqual(['a']);
    expect(built.endInBar).toBe(true);
    expect(built.duplicate).toBe('Tab "a" already exists');

    await page.getByRole('tab', { name: 'Third' }).click();
    const clicked = await page.evaluate(() => ({ active: window.__tabs.activeId(), calls: [...window.__active], shown: [...window.__tabs.content.children].filter((panel) => !panel.hidden).map((panel) => panel.textContent) }));
    expect(clicked).toEqual({ active: 'c', calls: ['a', 'c'], shown: ['three'] });
    await expect(page.getByRole('tabpanel')).toHaveText('three');

    const set = await page.evaluate(async () => {
      window.__tabs.setActive('b');
      window.__tabs.setActive('missing');
      await window.__tabs.bar.updateComplete;
      const state = { active: window.__tabs.activeId(), value: window.__tabs.bar.value };
      window.__tabs.destroy();
      return { ...state, connected: window.__tabs.element.isConnected, after: window.__tabs.activeId() };
    });
    expect(set).toEqual({ active: 'b', value: 'b', connected: false, after: null });
    watch.assertClean();
  });

  test('compat-api-06: PanelStack is a column of disclosures: add, item, setStatus and destroy', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { PanelStack } = window.__compat;
      const stack = new PanelStack({ items: [{ id: 'shading', title: 'Shading', content: Object.assign(document.createElement('p'), { textContent: 'rows' }) }] });
      stack.add({ id: 'labels', content: 'text', collapsed: true });
      window.__ui.element.append(stack.element);
      await stack.item('labels').updateComplete;
      stack.setStatus('labels', 'running');
      const disclosures = [...stack.element.children].map((item) => ({ tag: item.localName, heading: item.heading, open: item.open, text: item.contentRoot.textContent }));
      let duplicate = '';
      try { stack.add({ id: 'labels' }); } catch (error) { duplicate = error.message; }
      stack.destroy();
      return { disclosures, duplicate, connected: stack.element.isConnected, item: stack.item('labels') };
    });
    expect(result).toEqual({
      disclosures: [
        { tag: 'helios-disclosure', heading: 'Shading', open: true, text: 'rows' },
        { tag: 'helios-disclosure', heading: 'labels', open: false, text: 'text' },
      ],
      duplicate: 'Stack item "labels" already exists',
      connected: false,
      item: null,
    });
    watch.assertClean();
  });

  test('defineHeliosWebComponents defines every element, ensureDefaultStyles adopts the sheets, createPanelIcon draws a registry icon', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(() => {
      const { defineHeliosWebComponents, ensureDefaultStyles, createPanelIcon } = window.__compat;
      const defined = defineHeliosWebComponents(document);
      const before = document.adoptedStyleSheets.length;
      ensureDefaultStyles(document);
      const icon = createPanelIcon(document, { id: 'helios-ui-metrics' });
      return {
        supported: defined.supported, panel: defined.defined.some((tag) => tag.startsWith('helios-panel')), many: defined.defined.length > 20,
        sheets: document.adoptedStyleSheets.length >= before && before > 0,
        icon: { name: icon.dataset.icon, classes: [...icon.classList].sort() },
      };
    });
    expect(result).toEqual({ supported: true, panel: true, many: true, sheets: true, icon: { name: 'analyze', classes: ['helios-icon', 'helios-ui-panel-icon'] } });
    watch.assertClean();
  });

  test('compat-layer-02: each deprecated control factory and class warns once naming its replacement, is silent with "silent", and throws with "throw"', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(() => {
      const compat = window.__compat;
      const HeliosUI = window.__ui.lib.HeliosUI;
      const attribute = () => window.__number(1);
      const noop = () => document.createElement('select');
      const uses = {
        'createToggleControl()': () => compat.createToggleControl(),
        'createSegmentedToggleControl()': () => compat.createSegmentedToggleControl(),
        'createSelectControl()': () => compat.createSelectControl(),
        'createSliderRow()': () => compat.createSliderRow(attribute()),
        LogSliderControls: () => new compat.LogSliderControls({ value: 0.1, minExp: -2, maxExp: 0 }),
        SuggestedSliderControls: () => new compat.SuggestedSliderControls({ value: 1, suggested: [0, 2], step: 0.1 }),
        TwoHandleRange: () => new compat.TwoHandleRange({ min: 0, max: 1, step: 0.1 }),
        'createAlignedRowEl()': () => compat.createAlignedRowEl({ title: 'Row' }),
        'createDirtyIndicator()': () => compat.createDirtyIndicator({ path: 'lab.size' }),
        'createTooltipManager()': () => compat.createTooltipManager(),
        ColormapPickerControl: () => new compat.ColormapPickerControl(),
        'createLightDirectionControl()': () => compat.createLightDirectionControl(null),
        'createCategoryAssignments()': () => compat.createCategoryAssignments({ entries: [], range: [], title: 'Shape', createSelect: noop }),
        'createRangeAssignments()': () => compat.createRangeAssignments({ bounds: [], range: [1], title: 'Size', createSelect: noop }),
        'createAttributeRuleEditor()': () => compat.createAttributeRuleEditor(),
        TabbedPanel: () => new compat.TabbedPanel(),
        PanelStack: () => new compat.PanelStack(),
        'createPanelSchemaIndicator()': () => compat.createPanelSchemaIndicator({ schema: { id: 'lab', sections: [] } }),
        'defineHeliosWebComponents()': () => compat.defineHeliosWebComponents(document),
        'ensureDefaultStyles()': () => compat.ensureDefaultStyles(document),
      };
      const warnings = [];
      const original = console.warn;
      console.warn = (...args) => warnings.push(args.join(' '));
      const report = { silent: 0, thrown: [], once: {}, unnamed: [] };
      try {
        HeliosUI.deprecations = 'silent';
        for (const use of Object.values(uses)) use();
        report.silent = warnings.length;
        HeliosUI.deprecations = 'throw';
        for (const [name, use] of Object.entries(uses)) {
          try { use(); } catch (error) { if (error.message.startsWith(`[helios-web] ${name} is deprecated and will be removed in 1.0. Use `)) report.thrown.push(name); }
        }
        HeliosUI.deprecations = 'warn';
        for (const use of Object.values(uses)) { use(); use(); }
        for (const name of Object.keys(uses)) {
          const matching = warnings.filter((message) => message.startsWith(`[helios-web] ${name} is deprecated`));
          report.once[name] = matching.length;
          if (!matching.every((message) => / Use \S.*\. See https:\/\/heliosweb\.io\/docs\/ui\/migrating$/.test(message))) report.unnamed.push(name);
        }
        report.total = warnings.length;
      } finally {
        console.warn = original;
        HeliosUI.deprecations = 'silent';
      }
      return { report, names: Object.keys(uses) };
    });
    expect(result.report.silent).toBe(0);
    expect(result.report.thrown).toEqual(result.names);
    expect(result.report.once).toEqual(Object.fromEntries(result.names.map((name) => [name, 1])));
    expect(result.report.unnamed).toEqual([]);
    expect(result.report.total).toBe(result.names.length);
    watch.assertClean();
  });
});
