// The attribute picker and the attribute list over a real network:
// docs/ui/spec/09_data_and_charts.md, sections 5 to 7 (data-picker-01..03, data-list-01..04, data-attr-04).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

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
