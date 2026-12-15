// The attribute picker and the attribute list over a real network:
// docs/ui/spec/09_data_and_charts.md, sections 5 to 7 (data-picker-01..03, data-list-01..04, data-attr-04).
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { expectForcedBoundaries, openGallery, watchPage } from './ui-helpers.js';

// A Helios instance whose network has attributes of several types in the three scopes.
async function engine(page) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async () => {
    const ui = window.__ui;
    await ui.create({}, { width: 320, height: 240 });
    ui.lib.defineHeliosUI();
    const { AttributeType } = ui;
    const network = ui.helios.network;
    network.defineNodeAttribute('degree', AttributeType.UnsignedInteger, 1);
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('pair', AttributeType.Float, 2);
    network.defineNodeAttribute('kind', AttributeType.String, 1);
    network.defineNodeAttribute('object', AttributeType.Javascript, 1);
    network.defineNodeAttribute('_hidden', AttributeType.Float, 1);
    network.defineEdgeAttribute('weight', AttributeType.Float, 1);
    network.defineNetworkAttribute('version', AttributeType.UnsignedInteger, 1);
    const nodes = Array.from(network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true }));
    ['west', 'east', 'west', 'north'].forEach((kind, index) => network.setNodeStringAttribute('kind', nodes[index], kind));
    network.categorizeNodeAttribute('kind');
    network.withBufferAccess(() => {
      const degree = network.getNodeAttributeBuffer('degree').view;
      const pair = network.getNodeAttributeBuffer('pair').view;
      nodes.forEach((id, index) => {
        degree[id] = index + 1;
        pair[id * 2] = 2 * index + 1;
        pair[id * 2 + 1] = 2 * index + 2;
      });
      network.getNetworkAttributeBuffer('version').view[0] = 7;
    });
    network.withBufferAccess(() => network.getNodeAttributeBuffer('object').set(nodes[0], { a: 1 }));
  });
}

// Mounts an element inside a scope of the instance. `build` runs in the page with `{ lib, el, helios }` and returns the element.
async function mount(page, build, { settings = null, theme = 'dark' } = {}) {
  await page.evaluate(async ({ build, settings, theme }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    const store = settings ? new lib.MemorySettings(settings) : null;
    // eslint-disable-next-line no-new-func
    const element = await new Function('context', `return (${build})(context);`)({ lib, el, helios: ui.helios });
    const scope = el(lib.HeliosScope, { helios: ui.helios, settings: store, theme });
    const frame = el('div', { style: { inlineSize: '380px' } }, element);
    scope.append(frame);
    document.body.append(scope);
    Object.assign(ui, { scope, element, settings: store });
    await element.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }, { build: build.toString(), settings, theme });
}

// The options of the mounted picker: value and label of each.
const pickerOptions = (page) => page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-select__input option')].map((option) => option.textContent));

// The computed colour of the dot before an element's text.
const dotColor = (page, selector) => page.evaluate((selector) => {
  const element = document.querySelector(selector);
  return element ? getComputedStyle(element, '::before').backgroundColor : null;
}, selector);

test.describe('attribute picker and attribute list', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await engine(page);
  });
  test.afterEach(() => watch.assertClean());

  test('data-picker-01: the picker lists the visible attributes of its scope, then the extra options', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributePicker, { label: 'Attribute', extra: [['', 'None'], ['query', 'Query']] }));
    const expected = await page.evaluate(() => window.__ui.lib.listAttributes(window.__ui.helios.network, 'node').map((attribute) => attribute.name));
    expect(expected).toEqual(expect.arrayContaining(['degree', 'score', 'pair', 'kind', 'object']));
    expect(expected.some((name) => name.startsWith('_'))).toBe(false);
    expect(await pickerOptions(page)).toEqual([...expected, 'None', 'Query']);
    // The first attribute is the value, and the select is named by its label.
    expect(await page.evaluate(() => window.__ui.element.value)).toBe(expected[0]);
    await expect(page.getByRole('combobox', { name: 'Attribute' })).toBeEnabled();

    // Other scopes, internal names, and a filter.
    await page.evaluate(async () => {
      const picker = window.__ui.element;
      picker.extra = null;
      picker.scope = 'edge';
      await picker.updateComplete;
    });
    expect(await pickerOptions(page)).toEqual(['weight']);
    await page.evaluate(async () => {
      const picker = window.__ui.element;
      picker.scope = 'node';
      picker.internal = true;
      picker.accept = (attribute) => attribute.dimension === 1 && attribute.type !== 'Javascript';
      await picker.updateComplete;
    });
    const filtered = await pickerOptions(page);
    expect(filtered).toContain('_hidden');
    expect(filtered).toContain('degree');
    expect(filtered).not.toContain('pair');
    expect(filtered).not.toContain('object');

    // Nothing to offer and no extra option: disabled, and it says so.
    await page.evaluate(async () => {
      const picker = window.__ui.element;
      picker.accept = () => false;
      await picker.updateComplete;
    });
    expect(await pickerOptions(page)).toEqual(['No attributes']);
    await expect(page.getByRole('combobox', { name: 'Attribute' })).toBeDisabled();
  });

  test('data-picker-02: defining an attribute adds its option; removing the chosen one moves the value and fires the event', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributePicker, { label: 'Attribute', extra: [['', 'None']] }));
    await page.evaluate(() => {
      const ui = window.__ui;
      ui.events = [];
      ui.marker = ui.element.querySelector('.helios-select__input');
      for (const type of ['change', 'helios-change']) ui.element.addEventListener(type, (event) => ui.events.push({ type, ...event.detail }));
      ui.helios.network.defineNodeAttribute('rank', ui.AttributeType.Integer, 1);
    });
    await page.evaluate(() => window.__ui.element.updateComplete);
    const options = await pickerOptions(page);
    expect(options.slice(-2)).toEqual(['rank', 'None']);
    // An attribute of another scope adds nothing here.
    await page.evaluate(async () => {
      window.__ui.helios.network.defineEdgeAttribute('capacity', window.__ui.AttributeType.Float, 1);
      await window.__ui.element.updateComplete;
    });
    expect(await pickerOptions(page)).toEqual(options);

    await page.getByRole('combobox', { name: 'Attribute' }).selectOption({ label: 'rank' });
    expect(await page.evaluate(() => window.__ui.element.value)).toBe('rank');
    expect(await dotColor(page, '.helios-attribute-picker__mark')).not.toBeNull();

    await page.evaluate(async () => {
      window.__ui.helios.network.removeNodeAttribute('rank');
      await window.__ui.element.updateComplete;
    });
    const first = options[0];
    const state = await page.evaluate(() => ({
      value: window.__ui.element.value,
      events: window.__ui.events,
      // The control was patched, not rebuilt.
      same: window.__ui.marker === window.__ui.element.querySelector('.helios-select__input'),
      shown: window.__ui.element.querySelector('.helios-select__input').selectedOptions[0]?.textContent,
    }));
    expect(state.value).toBe(first);
    expect(state.shown).toBe(first);
    expect(state.same).toBe(true);
    expect(state.events).toEqual([
      { type: 'change', value: 'rank', previous: first },
      { type: 'helios-change', value: first, previous: 'rank', reason: 'removed' },
    ]);
    expect(await pickerOptions(page)).not.toContain('rank');

    // Removing an attribute that is not chosen tells nothing.
    await page.evaluate(async () => {
      window.__ui.helios.network.removeNodeAttribute('score');
      await window.__ui.element.updateComplete;
    });
    expect(await page.evaluate(() => window.__ui.events.length)).toBe(2);
    expect(await pickerOptions(page)).not.toContain('score');
  });

  test('data-picker-02: a bound picker stores the chosen name, and the store follows a removal', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributePicker, { key: 'demo.source' }), {
      settings: { 'demo.source': { type: 'string', default: 'score', ui: { label: 'Color by' } } },
    });
    expect(await page.evaluate(() => window.__ui.element.value)).toBe('score');
    await page.getByRole('combobox', { name: 'Color by' }).selectOption({ label: 'pair' });
    expect(await page.evaluate(() => window.__ui.settings.get('demo.source'))).toBe('pair');
    await page.evaluate(async () => {
      window.__ui.helios.network.removeNodeAttribute('pair');
      await window.__ui.element.updateComplete;
    });
    const first = await page.evaluate(() => window.__ui.lib.listAttributes(window.__ui.helios.network, 'node')[0].name);
    expect(await page.evaluate(() => [window.__ui.element.value, window.__ui.settings.get('demo.source')])).toEqual([first, first]);
  });

  test('data-picker-03: the dot of the picker has the colour of the dot of the same attribute in the table head', async ({ page }) => {
    await mount(page, ({ lib, el }) => {
      const box = el('div');
      box.append(el(lib.HeliosAttributePicker, { label: 'Attribute', value: 'pair', class: 'picker' }), el(lib.HeliosDataTable, { scope: 'node', columns: ['degree', 'pair'] }));
      return box;
    });
    await page.waitForFunction(() => document.querySelector('.helios-data-table__column[data-column="attribute:pair"]'));
    const marked = await page.evaluate(() => [...document.querySelectorAll('.helios-attribute-picker__mark')].map((mark) => !mark.hidden));
    expect(marked).toEqual([true]);
    const picker = await dotColor(page, '.helios-attribute-picker__mark');
    const head = await dotColor(page, '.helios-data-table__column[data-column="attribute:pair"]');
    expect(picker).toMatch(/^rgb/);
    expect(picker).toBe(head);
    // Another attribute, another colour where the hash differs; the table's head again agrees.
    await page.getByRole('combobox', { name: 'Attribute' }).selectOption({ label: 'degree' });
    expect(await dotColor(page, '.helios-attribute-picker__mark')).toBe(await dotColor(page, '.helios-data-table__column[data-column="attribute:degree"]'));
    // An extra option has no dot.
    await page.evaluate(async () => {
      const picker = document.querySelector('.helios-attribute-picker');
      picker.extra = [['', 'None']];
      await picker.updateComplete;
    });
    await page.getByRole('combobox', { name: 'Attribute' }).selectOption({ label: 'None' });
    expect(await page.evaluate(() => document.querySelector('.helios-attribute-picker__mark').hidden)).toBe(true);
  });

  test('data-attr-04: changing the theme changes the computed colour of the dot', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributeList), { theme: 'dark' });
    const selector = '.helios-attribute-list__row[data-key="node.degree"] .helios-attribute-list__name';
    const dark = await dotColor(page, selector);
    await page.evaluate(async () => {
      window.__ui.scope.theme = 'light';
      await window.__ui.scope.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    });
    const light = await dotColor(page, selector);
    expect(dark).toMatch(/^rgb/);
    expect(light).toMatch(/^rgb/);
    expect(light).not.toBe(dark);
  });

  test('data-list-01: the list shows every visible attribute of the three scopes with its caption; internal adds the underscore names', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributeList));
    const rows = () => page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-attribute-list__row[data-key]')]
      .map((row) => [...row.cells].map((cell) => cell.textContent)));
    const expected = await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      return ['node', 'edge', 'network'].flatMap((scope) => lib.listAttributes(helios.network, scope))
        .map((attribute) => [attribute.name, attribute.scope[0].toUpperCase() + attribute.scope.slice(1), lib.attributeTypeLabel(attribute.type)]);
    });
    const shown = await rows();
    expect(shown).toEqual(expected);
    expect(shown).toEqual(expect.arrayContaining([
      ['degree', 'Node', 'U. Integer'], ['object', 'Node', 'JavaScript'], ['weight', 'Edge', 'Float'], ['version', 'Network', 'U. Integer'],
    ]));
    expect(await page.getByRole('columnheader').allTextContents()).toEqual(expect.arrayContaining(['Attribute', 'Scope', 'Type']));
    // Each name is a toggle button with the field mark; the first is chosen.
    const buttons = page.locator('.helios-attribute-list__name');
    await expect(buttons.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => [...document.querySelectorAll('.helios-attribute-list__name')].every((button) => button.classList.contains('helios-field')))).toBe(true);

    // The rows of attributes that stay are kept when the attributes change.
    await page.evaluate(async () => {
      const ui = window.__ui;
      ui.kept = ui.element.querySelector('.helios-attribute-list__row[data-key="node.degree"]');
      ui.element.internal = true;
      await ui.element.updateComplete;
    });
    const all = await rows();
    expect(all.map((row) => row[0])).toContain('_hidden');
    expect(all.length).toBeGreaterThan(shown.length);
    expect(await page.evaluate(() => window.__ui.kept === window.__ui.element.querySelector('.helios-attribute-list__row[data-key="node.degree"]'))).toBe(true);

    // A scope of its own, and a scope with nothing in it.
    await page.evaluate(async () => {
      const list = window.__ui.element;
      list.internal = false;
      list.scope = 'edge';
      await list.updateComplete;
    });
    expect((await rows()).map((row) => row[0])).toEqual(['weight']);
    await page.evaluate(async () => {
      window.__ui.helios.network.removeEdgeAttribute('weight');
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    });
    await expect(page.getByText('No attributes in this scope.')).toBeVisible();
    await expect(page.locator('.helios-attribute-list__table').first()).toBeHidden();
  });

  test('data-list-02: an unsigned integer reads "U. Integer" in the list and in its details; a vector shows its dimensions and both components', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributeList));
    const list = page.locator('.helios-attribute-list');
    const row = list.getByRole('row').filter({ has: page.getByRole('button', { name: 'degree', exact: true }) });
    await expect(row.locator('td').nth(2)).toHaveText('U. Integer');
    await page.evaluate(() => {
      window.__ui.events = [];
      window.__ui.element.addEventListener('helios-attribute-change', (event) => window.__ui.events.push(event.detail));
    });
    await row.getByRole('button').click();
    const fact = (label) => page.locator('.helios-attribute-list__fact-row').filter({ hasText: label }).locator('.helios-attribute-list__fact');
    await expect(fact('Type')).toHaveText('U. Integer');
    await expect(fact('Scope')).toHaveText('Node');
    await expect(fact('Dimensions')).toHaveText('1');
    await expect(page.locator('.helios-attribute-list__details').getByRole('heading')).toHaveText(/degree/);
    expect(await page.evaluate(() => window.__ui.events)).toEqual([{ scope: 'node', name: 'degree' }]);
    expect(await page.evaluate(() => [window.__ui.element.active, window.__ui.element.activeAttribute])).toEqual(['node.degree', { name: 'degree', type: 'UnsignedInteger', dimension: 1, scope: 'node' }]);
    const sample = () => page.evaluate(() => [...document.querySelectorAll('.helios-attribute-list__sample .helios-attribute-list__row')].map((line) => [...line.cells].map((cell) => cell.textContent)));
    expect(await sample()).toEqual([['Node 0', '1'], ['Node 1', '2'], ['Node 2', '3'], ['Node 3', '4']]);

    // A click elsewhere on a row chooses it too: the vector.
    await list.getByRole('row').filter({ has: page.getByRole('button', { name: 'pair', exact: true }) }).locator('td').nth(2).click();
    await expect(fact('Dimensions')).toHaveText('2');
    await expect(fact('Type')).toHaveText('Float');
    expect(await sample()).toEqual([['Node 0', '1, 2'], ['Node 1', '3, 4'], ['Node 2', '5, 6'], ['Node 3', '7, 8']]);
    await expect(page.getByRole('button', { name: 'pair', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'degree', exact: true })).toHaveAttribute('aria-pressed', 'false');

    // The sample follows the values of the chosen attribute.
    await page.evaluate(() => {
      const network = window.__ui.helios.network;
      network.withBufferAccess(() => { network.getNodeAttributeBuffer('pair').view[0] = 9; });
      network.markNodeAttributeDirty?.('pair');
      window.__ui.element.refresh();
    });
    expect((await sample())[0]).toEqual(['Node 0', '9, 2']);

    // The sample is the first elements by id (data-source-08): node 0 stays in it when the network draws it last, as
    // the engine does for a node under the pointer, and a removed node gives its place to the next.
    const order = await page.evaluate(() => {
      const network = window.__ui.helios.network;
      network.promoteActiveNodesToRenderEnd([0]);
      window.__ui.element.refresh();
      return network.withBufferAccess(() => [network.nodeIndices[0], network.nodeIndices.at(-1)], { nodeIndices: true });
    });
    expect(order).toEqual([1, 0]);
    expect((await sample()).map((line) => line[0])).toEqual(['Node 0', 'Node 1', 'Node 2', 'Node 3']);

    // A category reads its label, a missing string the missing mark, an object its kind, the network attribute "Graph".
    await page.getByRole('button', { name: 'kind', exact: true }).click();
    await expect(fact('Type')).toHaveText('Category');
    expect((await sample()).map((line) => line[1])).toEqual(['west', 'east', 'west', 'north']);
    await page.getByRole('button', { name: 'object', exact: true }).click();
    expect((await sample()).map((line) => line[1])).toEqual(['Object', '—', '—', '—']);
    await page.getByRole('button', { name: 'version', exact: true }).click();
    expect(await sample()).toEqual([['Graph', '7']]);
  });

  test('data-list-02: a scope without elements shows "No values"', async ({ page }) => {
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributeList, { active: 'edge.weight' }));
    await page.evaluate(async () => {
      const network = window.__ui.helios.network;
      const edges = network.withBufferAccess(() => Array.from(network.edgeIndices), { edgeIndices: true });
      network.removeEdges(edges);
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    });
    await expect(page.getByText('No values', { exact: true })).toBeVisible();
    await expect(page.locator('.helios-attribute-list__sample')).toBeHidden();
  });

  test('data-list-03: the chosen attribute survives a redraw and a reload, through the bound key', async ({ page }) => {
    const settings = { 'data.fields.active': { type: 'string', default: '' } };
    await mount(page, ({ lib, el }) => el(lib.HeliosAttributeList, { key: 'data.fields.active' }), { settings });
    await page.getByRole('button', { name: 'weight', exact: true }).click();
    expect(await page.evaluate(() => window.__ui.settings.get('data.fields.active'))).toBe('edge.weight');
    const chosen = () => page.evaluate(() => window.__ui.element.querySelector('[aria-pressed="true"]')?.textContent);
    expect(await chosen()).toBe('weight');

    // A redraw: the attributes change, and the list draws again.
    await page.evaluate(async () => {
      window.__ui.helios.network.defineNodeAttribute('added', window.__ui.AttributeType.Float, 1);
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      window.__ui.element.refresh();
    });
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-attribute-list__name')].map((button) => button.textContent))).toContain('added');
    expect(await chosen()).toBe('weight');

    // A reload: a new list over the same store.
    await page.evaluate(async () => {
      const ui = window.__ui;
      const parent = ui.element.parentElement;
      ui.element.remove();
      ui.element = ui.lib.createElement(document, ui.lib.HeliosAttributeList, { key: 'data.fields.active' });
      parent.append(ui.element);
      await ui.element.updateComplete;
    });
    expect(await chosen()).toBe('weight');
    expect(await page.evaluate(() => window.__ui.element.active)).toBe('edge.weight');

    // A value written elsewhere moves the list.
    await page.evaluate(async () => {
      window.__ui.settings.set('data.fields.active', 'network.version');
      await window.__ui.element.updateComplete;
    });
    expect(await chosen()).toBe('version');
  });

  test('data-list-04: for a network attribute the map action is disabled and has the tooltip', async ({ page }) => {
    await mount(page, ({ lib, el }) => {
      const button = el(lib.HeliosButton, { slot: 'actions', label: 'Map to node color' });
      const list = el(lib.HeliosAttributeList, {}, button);
      // What the Network data view does with what the list exposes.
      const sync = () => {
        const attribute = list.activeAttribute;
        const mappable = lib.isMappable(attribute);
        button.label = `Map to ${attribute?.scope === 'edge' ? 'edge' : 'node'} color`;
        button.disabled = !mappable;
        if (mappable) button.removeAttribute('data-helios-tooltip');
        else button.setAttribute('data-helios-tooltip', 'Color mapping requires a compatible node or edge attribute');
      };
      list.addEventListener('helios-attribute-change', () => list.updateComplete.then(sync));
      list.updateComplete.then(sync);
      return list;
    });
    const button = page.getByRole('button', { name: /^Map to/ });
    // The action stands in the details.
    expect(await page.evaluate(() => {
      const list = window.__ui.element;
      const action = list.querySelector('.helios-button[slot="actions"]');
      return Boolean(action) && action.parentElement === list.actionsElement;
    })).toBe(true);
    await page.getByRole('button', { name: 'degree', exact: true }).click();
    await expect(button).toBeEnabled();
    await expect(button).not.toHaveAttribute('data-helios-tooltip');
    await page.getByRole('button', { name: 'version', exact: true }).click();
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('data-helios-tooltip', 'Color mapping requires a compatible node or edge attribute');
    expect(await page.evaluate(() => window.__ui.element.activeAttribute)).toEqual({ name: 'version', type: 'UnsignedInteger', dimension: 1, scope: 'network' });
    // A child given after the list was built goes to the actions too.
    await page.evaluate(async () => {
      const ui = window.__ui;
      ui.element.append(ui.lib.createElement(document, ui.lib.HeliosButton, { slot: 'actions', label: 'Inspect' }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await page.evaluate(() => window.__ui.element.actionsElement.children.length)).toBe(2);
  });

  test('both stop following the network when they leave the page', async ({ page }) => {
    await mount(page, ({ lib, el }) => {
      const box = el('div');
      box.append(el(lib.HeliosAttributePicker, { label: 'Attribute' }), el(lib.HeliosAttributeList));
      return box;
    });
    await page.evaluate(async () => {
      const ui = window.__ui;
      const picker = ui.element.querySelector('.helios-attribute-picker');
      const list = ui.element.querySelector('.helios-attribute-list');
      ui.scope.remove();
      ui.helios.network.defineNodeAttribute('late', ui.AttributeType.Float, 1);
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      ui.left = {
        picker: [...picker.querySelectorAll('option')].some((option) => option.textContent === 'late'),
        list: Boolean(list.querySelector('[data-key="node.late"]')),
      };
    });
    expect(await page.evaluate(() => window.__ui.left)).toEqual({ picker: false, list: false });
  });
});

test.describe('attribute list under forced colours', () => {
  test('theme-14: the name of an attribute has a boundary in ButtonBorder, with room after the name, and the focus ring takes its place', async ({ page }) => {
    await openGallery(page, { component: 'attribute-list', state: 'default' });
    const { before, forced } = await expectForcedBoundaries(page, '.helios-attribute-list__name', { offset: -2, sameBox: false, least: 4 });
    // The button is 3 pixels longer at its end and starts where it did; the name did not move, and is 3 pixels
    // from the line, which is one pixel inside the edge.
    forced.items.forEach((item, index) => {
      const [left, top, width, height] = before.items[index].box;
      expect(item.box).toEqual([left, top, width + 3, height].map((value) => Math.round(value * 100) / 100));
      expect(item.text).toEqual(before.items[index].text);
      expect(item.box[0] + item.box[2] - (item.text[0] + item.text[1])).toBeGreaterThanOrEqual(4.99);
    });
    // The line is 3 pixels or more from the lines of its row, above and below.
    const clear = await page.evaluate(() => [...document.querySelectorAll('.helios-attribute-list__name')].map((button) => {
      const [box, cell] = [button.getBoundingClientRect(), button.closest('td, th').getBoundingClientRect()];
      return Math.min(box.top - cell.top, cell.bottom - 1 - box.bottom) + 1;
    }));
    expect(Math.min(...clear)).toBeGreaterThanOrEqual(3);
    // A long name is cut where it was: the button ends 3 pixels into the padding of its cell, not further.
    const widest = await page.evaluate(async () => {
      const name = document.querySelector('.helios-attribute-list__name');
      const cell = name.closest('td, th');
      name.append(' with a name that is far too long for the column it is shown in');
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const [box, around] = [name.getBoundingClientRect(), cell.getBoundingClientRect()];
      return { end: around.right - box.right, padding: parseFloat(getComputedStyle(cell).paddingInlineEnd), cut: name.scrollWidth > name.clientWidth };
    });
    expect(widest.cut).toBe(true);
    expect(widest.end).toBeCloseTo(widest.padding - 3, 1);
  });

  test('theme-14: the dot before the name of an attribute keeps the colour of the attribute', async ({ page }) => {
    await openGallery(page, { component: 'attribute-list', state: 'default' });
    const names = '.helios-attribute-list__name.helios-field';
    const dots = () => page.evaluate((names) => [...document.querySelectorAll(names)].map((name) => getComputedStyle(name, '::before').backgroundColor), names);
    // How many pixels of the start of the first name have exactly the colour of its dot.
    const drawn = async (color) => {
      const [r, g, b] = color.match(/\d+/g).map(Number);
      const box = await page.locator(names).first().boundingBox();
      const png = PNG.sync.read(await page.screenshot({ clip: { x: box.x, y: box.y, width: 16, height: box.height }, scale: 'css' }));
      let count = 0;
      for (let i = 0; i < png.data.length; i += 4) if (png.data[i] === r && png.data[i + 1] === g && png.data[i + 2] === b) count += 1;
      return count;
    };
    const before = await dots();
    expect(new Set(before).size).toBeGreaterThan(1);
    expect(await drawn(before[0])).toBeGreaterThanOrEqual(9);
    await page.emulateMedia({ forcedColors: 'active' });
    expect(await dots()).toEqual(before);
    expect(await drawn(before[0])).toBeGreaterThanOrEqual(9);
  });
});
