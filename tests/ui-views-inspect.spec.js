// The Inspect & select view: docs/ui/spec/11_views_project_and_data.md, section 4 (checks views-inspect-01 to -09),
// with the port of heliosweb-dev/tests/selection-filters.mjs (section 6).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The degree of each node of the fixture's ring, as an attribute: the greatest, 4, is had by three nodes.
const DEGREE = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4];
const SAMPLE = { min: 1, max: 4, matches: 3 };

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with node and edge attributes, the interface over it with every built-in view, and the
// Inspect & select panel open. The interface is `window.__shell`.
async function openInspect(page, { width = 1000, height = 720, layout = 'desktop', open = {} } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width: Math.min(width, 640), height: Math.min(height, 420) }), [width, height]);
  await page.evaluate(async ([layout, open, DEGREE]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('weight', AttributeType.Float, 1);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('weight').view.set([0.00007631, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99900025]);
    });
    network.defineNodeAttribute('Degree', AttributeType.Integer, 1);
    network.defineNodeAttribute('Name', AttributeType.String, 1);
    network.defineNodeAttribute('Field', AttributeType.String, 1);
    network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
    const nodes = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
    const fields = ['Networks', 'Design', 'Learning'];
    nodes.forEach((id, index) => {
      network.setNodeStringAttribute('Name', id, `node ${index}`);
      network.setNodeStringAttribute('Field', id, fields[index % 3]);
    });
    network.categorizeNodeAttribute('Field', { sortOrder: 'alphabetical' });
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer('Degree').view.set(DEGREE);
      const weight = network.getEdgeAttributeBuffer('Weight').view;
      for (let id = 0; id < 12; id += 1) weight[id] = 0.5 + id * 0.25;
    });
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout, shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('inspect', open);
    await window.__shell.panel('inspect').updateComplete;
  }, [layout, open, DEGREE]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Inspect & select' }) });
}

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);
const selected = (page) => page.evaluate(() => {
  const state = window.__ui.helios.behavior.selection.state;
  return { nodes: [...state.selectedNodes].sort((a, b) => a - b), edges: [...state.selectedEdges].sort((a, b) => a - b) };
});
const select = (page, nodes = [], edges = []) => page.evaluate(([nodes, edges]) => {
  const selection = window.__ui.helios.behavior.selection;
  selection.clearSelection();
  if (nodes.length) selection.selectNodes(nodes, { mode: 'replace' });
  if (edges.length) selection.selectEdges(edges, { mode: 'replace' });
}, [nodes, edges]);

const tab = (panel, name) => panel.getByRole('tab', { name, exact: true }).click();
// The rule cards: the list that adds one (the one of the shown scope), the cards, and the card of an attribute.
const adder = (scope, name) => scope.getByRole('combobox', { name, exact: true });
const cards = (scope) => scope.locator('.helios-rule-list__card:visible');
// "No filters." of the shown scope (the list of the other scope is in the page too, hidden).
const noFilters = (scope) => scope.getByText('No filters.', { exact: true }).filter({ visible: true });
const card = (scope, attribute) => scope.locator(`.helios-rule-list__card[data-attribute="${attribute}"]`);
const minimum = (scope) => scope.getByRole('spinbutton', { name: 'Minimum', exact: true });
const maximum = (scope) => scope.getByRole('spinbutton', { name: 'Maximum', exact: true });
const fillNumber = async (field, value) => {
  await field.fill(String(value));
  await field.press('Enter');
};

test.describe('inspect view', () => {

  test('the Inspector: the empty state is one line, the grid follows the selection, Deselect clears it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page);
    // Nothing selected: the tab is the line "No nodes selected." and nothing else, no button and no switch.
    const body = panel.getByRole('tabpanel');
    const shown = () => body.evaluate((element) => ({
      text: element.innerText.trim(),
      controls: [...element.querySelectorAll('button, input, select, [role="switch"], [tabindex="0"]')].filter((control) => control.checkVisibility()).length,
    }));
    await expect(panel.getByText('No nodes selected.')).toBeVisible();
    expect(await shown()).toEqual({ text: 'No nodes selected.', controls: 0 });
    await page.evaluate(() => { window.__grid = window.__shell.panel('inspect').querySelector('.helios-inspector-grid'); });

    await select(page, [3]);
    await expect(panel.getByRole('heading', { name: 'Node 3' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Deselect' })).toBeVisible();
    // "Edit network" comes with the element it makes editable.
    await expect(panel.getByRole('switch', { name: 'Edit network' })).toBeVisible();
    // Nodes and edges: Nodes or Edges is chosen, and the grid shows that kind; nothing is drawn again.
    await expect(panel.getByRole('radio', { name: 'Edges' })).toBeHidden();
    await select(page, [3, 4], [5]);
    await expect(panel.getByRole('radio', { name: 'Edges' })).toBeVisible();
    const heading = panel.getByRole('heading', { name: '2 selected nodes' });
    await expect(heading).toBeVisible();
    const table = panel.getByRole('table', { name: '2 selected nodes', exact: true });
    const bounds = async (locator) => {
      const { x, y, width, height } = await locator.boundingBox();
      return { left: x, right: x + width, center: y + height / 2 };
    };
    const grid = await bounds(table);
    const title = await bounds(heading);
    const deselect = await bounds(panel.getByRole('button', { name: 'Deselect' }));
    const label = await bounds(panel.getByText('Edit network', { exact: true }));
    const toggle = await bounds(panel.getByRole('switch', { name: 'Edit network' }));
    expect(Math.abs(label.center - toggle.center)).toBeLessThan(2);
    expect(Math.abs(title.center - deselect.center)).toBeLessThan(2);
    expect(label.left).toBeCloseTo(grid.left, 0);
    expect(title.left).toBeCloseTo(grid.left, 0);
    expect(toggle.right).toBeCloseTo(grid.right, 0);
    expect(deselect.right).toBeCloseTo(grid.right, 0);
    await panel.getByRole('radio', { name: 'Edges' }).click();
    await expect(panel.getByRole('heading', { name: 'Edge 5' })).toBeVisible();
    expect(await state(page, 'inspect.scope')).toBe('edge');
    expect(await page.evaluate(() => window.__grid === window.__shell.panel('inspect').querySelector('.helios-inspector-grid'))).toBe(true);

    // An attribute's name opens it in the Attributes tab of Network data.
    await panel.getByRole('button', { name: 'Weight', exact: true }).click();
    await expect.poll(() => page.evaluate(() => [window.__shell.panel('data')?.tab, window.__shell.panel('data')?.querySelector('.helios-attribute-list')?.activeAttribute?.name])).toEqual(['fields', 'Weight']);
    // A link keeps the panel it is in (the owner, 2026-12-15): Inspect & select is still open, and Network data is
    // outlined for a moment where it opened.
    expect(await page.evaluate(() => {
      const panels = [...document.querySelectorAll('helios-panel')].filter((panel) => panel.checkVisibility());
      return [panels.map((panel) => panel.panelId).sort(), window.__shell.panel('data').hasAttribute('data-flash')];
    })).toEqual([['data', 'inspect'], true]);

    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect' }));
    await panel.getByRole('button', { name: 'Deselect' }).click();
    expect(await selected(page)).toEqual({ nodes: [], edges: [] });
    await expect.poll(shown).toEqual({ text: 'No nodes selected.', controls: 0 });
    watch.assertClean();
  });

  test('Replace on change is available directly and applies edits to matching rules', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    const auto = panel.getByRole('switch', { name: 'Replace on change' });
    await expect(auto).toHaveAttribute('aria-checked', 'false');
    await expect(panel.getByText('Selection updates', { exact: true })).toHaveCount(0);
    await auto.click();
    await adder(panel, 'Add rule…').selectOption({ label: 'Degree' });
    await fillNumber(minimum(panel), SAMPLE.max);
    await expect.poll(async () => (await selected(page)).nodes).toEqual([3, 7, 11]);
    watch.assertClean();
  });

  test('views-inspect-01, -02: no rule at first; a card for Degree selects the nodes of the greatest degree with "Replace"', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    const count = panel.getByText('0 nodes · 0 edges', { exact: true });
    await expect(count).toBeVisible();
    const replace = panel.getByRole('button', { name: 'Replace', exact: true });
    const add = panel.getByRole('button', { name: 'Add matches', exact: true });
    // Nothing selected: Clear and Expand neighbors wait; Center centres the network.
    await expect(panel.getByRole('button', { name: 'Clear', exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(panel.getByRole('button', { name: 'Expand neighbors' })).toHaveAttribute('aria-disabled', 'true');
    await expect(panel.getByRole('button', { name: 'Center' })).toHaveAttribute('aria-disabled', 'false');

    // The group starts with no rule, and says so: nothing can be applied.
    await expect(panel.getByText('No rules.', { exact: true })).toBeVisible();
    await expect(cards(panel)).toHaveCount(0);
    await expect(replace).toHaveAttribute('aria-disabled', 'true');

    await adder(panel, 'Add rule…').selectOption({ label: 'Degree' });
    await expect(card(panel, 'Degree').locator('.helios-interval__plot')).toBeVisible();
    await expect(card(panel, 'Degree')).toContainText('Degree (Numeric)');
    await expect(panel.getByText('No rules.', { exact: true })).toBeHidden();
    await expect(minimum(panel)).toHaveValue(String(SAMPLE.min));
    await expect(maximum(panel)).toHaveValue(String(SAMPLE.max));
    await expect(replace).toHaveAttribute('aria-disabled', 'false');
    await page.evaluate(() => { window.__count = window.__shell.panel('inspect').querySelector('.helios-inspect-view__count'); });
    await fillNumber(minimum(panel), SAMPLE.max);
    await replace.click();
    await expect(panel.getByText(`${SAMPLE.matches} nodes · 0 edges`, { exact: true })).toBeVisible();
    expect((await selected(page)).nodes).toEqual([3, 7, 11]);
    // The count follows the selection in place.
    expect(await page.evaluate(() => window.__count === window.__shell.panel('inspect').querySelector('.helios-inspect-view__count'))).toBe(true);
    await expect(panel.getByRole('button', { name: 'Clear', exact: true })).toHaveAttribute('aria-disabled', 'false');

    // "Add matches" adds; "Expand neighbors" adds the neighbours; Clear clears.
    await fillNumber(minimum(panel), 3);
    await fillNumber(maximum(panel), 3);
    await add.click();
    expect((await selected(page)).nodes).toEqual([2, 3, 6, 7, 10, 11]);
    await panel.getByRole('button', { name: 'Expand neighbors' }).click();
    await expect(panel.getByText('12 nodes · 0 edges', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(count).toBeVisible();
    // With its card removed there is no rule again, and nothing to apply.
    await card(panel, 'Degree').getByRole('button', { name: 'Remove the rule on Degree' }).click();
    await expect(panel.getByText('No rules.', { exact: true })).toBeVisible();
    await expect(replace).toHaveAttribute('aria-disabled', 'true');
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    watch.assertClean();
  });

  test('filter histogram shares its axis with the slider and preserves bounds when rebinned', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'filter' } });
    await adder(panel, 'Add filter…').selectOption({ label: 'weight' });
    const item = card(panel, 'weight');
    const plot = item.locator('.helios-interval__plot');
    const bounds = () => item.locator('helios-interval').evaluate((control) => control.value);
    await expect(minimum(item)).toHaveValue('7.631e-5');
    const [min, max] = await bounds();
    expect([min, max]).toEqual([Math.fround(0.00007631), Math.fround(0.99900025)]);
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.filters.state.nodeCount)).toBe(12);
    const { x, y, width, height } = await plot.boundingBox();
    const rail = await item.locator('.helios-interval__line').boundingBox();
    expect(rail.x).toBeCloseTo(x, 0);
    expect(rail.width).toBeCloseTo(width, 0);
    const fields = item.locator('.helios-interval__field');
    expect((await fields.first().boundingBox()).width).toBeLessThanOrEqual(100);
    const drag = async (start, end, top = y + height / 2) => {
      await page.mouse.move(x + start * width, top);
      await page.mouse.down();
      await page.mouse.move(x + end * width, top, { steps: 5 });
      await page.mouse.up();
      await frames(page);
    };
    await drag(0.8, 0.2);
    const [low, high] = await bounds();
    expect(low).toBeCloseTo(0.2, 1);
    expect(high).toBeCloseTo(0.8, 1);
    await drag(0.2, 0.35);
    const [adjusted, fixed] = await bounds();
    expect(adjusted).toBeCloseTo(0.35, 1);
    expect(fixed).toBe(high);
    await drag(0.5, 0.6, rail.y + rail.height / 2);
    const [a, b] = await bounds();
    expect(a).toBeCloseTo(0.45, 1);
    expect(b - a).toBeCloseTo(high - adjusted, 6);
    const options = item.getByRole('button', { name: 'Histogram options' });
    const menu = page.locator('helios-menu').last();
    await options.click();
    await menu.getByText('32', { exact: true }).click();
    await expect(plot.locator('rect')).toHaveCount(32);
    await options.click();
    await menu.getByText('Square root', { exact: true }).click();
    await frames(page);
    expect(await bounds()).toEqual([a, b]);
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.rules[0])).toMatchObject({ min: a, max: b });
    for (const [index, value] of [a, b].entries()) {
      const thumb = await item.locator('.helios-interval__thumb').nth(index).boundingBox();
      const fraction = (Math.sqrt(value) - Math.sqrt(min)) / (Math.sqrt(max) - Math.sqrt(min));
      expect(Math.abs(thumb.x + thumb.width / 2 - x - fraction * width)).toBeLessThan(1);
    }
    await options.click();
    await menu.getByText('Square (x²)', { exact: true }).click();
    await frames(page);
    expect(await bounds()).toEqual([a, b]);
    await expect(plot.locator('helios-histogram')).toHaveJSProperty('scale', 'square');
    for (const [index, value] of [a, b].entries()) {
      const thumb = await item.locator('.helios-interval__thumb').nth(index).boundingBox();
      const fraction = (value ** 2 - min ** 2) / (max ** 2 - min ** 2);
      expect(Math.abs(thumb.x + thumb.width / 2 - x - fraction * width)).toBeLessThan(1);
    }
    await options.click();
    await menu.getByText('Log', { exact: true }).click();
    await frames(page);
    expect(await bounds()).toEqual([a, b]);
    const chart = await plot.locator('helios-histogram').evaluate((h) => ({
      scale: h.scale, counts: h.summary.bins, heights: h.bars.map((bar) => Number(bar.getAttribute('height'))),
    }));
    expect(chart.scale).toBe('log');
    expect(chart.counts).toHaveLength(32);
    const ratio = (max / min) ** (1 / 32);
    const densities = chart.counts.map((n, i) => n / ratio ** i);
    densities.forEach((d, i) => expect(chart.heights[i] / Math.max(...chart.heights)).toBeCloseTo(d / Math.max(...densities), 5));
    watch.assertClean();
  });

  test('views-inspect-06: no filter at first; a card is as wide as the panel, applies as it changes, follows a filter set from code, and is removed with its card', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'filter' } });
    await expect(noFilters(panel)).toBeVisible();
    await expect(cards(panel)).toHaveCount(0);
    await expect(panel.getByText('Filter off: everything shown', { exact: true })).toBeVisible();

    await adder(panel, 'Add filter…').selectOption({ label: 'Degree' });
    await expect(card(panel, 'Degree')).toContainText('Degree (Numeric)');
    // An attribute with a card is no longer offered.
    await expect(adder(panel, 'Add filter…').locator('option', { hasText: 'Degree' })).toHaveCount(0);
    // The card and its range take the width of the panel: the track is not squeezed between two fields.
    await expect(minimum(panel)).toHaveValue(String(SAMPLE.min));
    const widths = await page.evaluate(() => {
      const item = window.__shell.panel('inspect').querySelector('.helios-rule-list__card[data-attribute="Degree"]');
      const width = (element) => element.getBoundingClientRect().width;
      return { list: width(item.closest('helios-rule-list')), card: width(item), track: width(item.querySelector('.helios-interval__track')), histogram: item.querySelector('helios-histogram')?.checkVisibility() ?? false };
    });
    expect(widths.card).toBe(widths.list);
    expect(widths.track).toBeGreaterThan(widths.card - 40);
    expect(widths.histogram).toBe(true);

    await fillNumber(minimum(panel), 3);
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.filters.state.nodeCount)).toBe(6);
    const filter = await page.evaluate(() => {
      const { helios } = window.__ui;
      return { rules: helios.behavior.filters.serialize().filter.rules, state: helios.behavior.filters.state };
    });
    expect(filter.rules).toHaveLength(1);
    expect(filter.rules[0]).toMatchObject({ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 3, max: 4 });
    expect(filter.state.enabled).toBe(true);
    await expect(panel.getByText(/^Filter on: 6 of 12 nodes/)).toBeVisible();

    // A filter set from code gets its cards; the card that is there is kept, not built again.
    await page.evaluate(() => { window.__card = window.__shell.panel('inspect').querySelector('.helios-rule-list__card[data-attribute="Degree"]'); });
    await page.evaluate(() => {
      const filters = window.__ui.helios.behavior.filters;
      const rules = filters.serialize().filter.rules;
      filters.replaceRules({ nodeRules: [...rules, { scope: 'node', attribute: 'Field', id: 'node-Field', type: 'categorical', values: ['Networks', 'Design'] }] });
    });
    await expect(card(panel, 'Field')).toContainText('Field (Categorical)');
    await expect(card(panel, 'Field').getByText(/^2 of \d+ selected$/)).toBeVisible();
    expect(await page.evaluate(() => window.__card === window.__shell.panel('inspect').querySelector('.helios-rule-list__card[data-attribute="Degree"]'))).toBe(true);

    // "Apply to" is a choice of two and the component size a slider with a field; both are the filter behavior's.
    await panel.getByRole('radio', { name: 'Drawing and layout' }).click();
    expect(await state(page, 'behaviors.filters.scope')).toBe('render+layout');
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.scope)).toBe('render+layout');
    const size = panel.getByRole('slider', { name: 'Minimum component size slider' });
    await expect(size).toBeVisible();
    await size.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.minComponentSize)).toBe(2);

    // A filter goes with its card; "Clear filters" removes the rest.
    await card(panel, 'Field').getByRole('button', { name: 'Remove the rule on Field' }).click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.rules.map((rule) => rule.attribute))).toEqual(['Degree']);
    await panel.getByRole('button', { name: 'Clear filters' }).click();
    await expect(noFilters(panel)).toBeVisible();
    await expect(panel.getByText('Filter off: everything shown', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.state.enabled)).toBe(false);
    watch.assertClean();
  });

  test('views-inspect-09: "Save selection" creates a Boolean attribute, and Recall restores it after the selection was cleared', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    await select(page, [2, 5], [1]);
    await panel.getByText('Saved selections').click();
    const name = panel.getByRole('textbox', { name: 'Attribute name' });
    await expect(name).toHaveValue('selection');
    await name.fill('picked');
    await name.press('Enter');
    const save = panel.getByRole('button', { name: 'Save selection' });
    const fieldBox = await name.boundingBox();
    const saveBox = await save.boundingBox();
    expect(saveBox.x).toBeCloseTo(fieldBox.x, 0);
    expect(saveBox.width).toBeCloseTo(fieldBox.width, 0);
    await save.click();
    await expect.poll(() => page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      return [network.getNodeAttributeInfo('picked')?.type === AttributeType.Boolean, network.getEdgeAttributeInfo('picked')?.type === AttributeType.Boolean,
        helios.behavior.selection.state.savedSelectionAttribute];
    })).toEqual([true, true, 'picked']);
    const recall = panel.getByRole('combobox', { name: 'Recall' });
    await expect(recall).toHaveValue('picked');
    // A selection changed by hand: Recall goes back to the selection as it is.
    await select(page, []);
    await expect(recall.locator('option:checked')).toHaveText('Current selection');
    expect(await page.evaluate(() => window.__ui.helios.behavior.selection.state.savedSelectionAttribute)).toBe('__current_selection__');
    await recall.selectOption({ label: 'picked' });
    expect(await selected(page)).toEqual({ nodes: [2, 5], edges: [1] });

    // Saving under an existing name asks first; Cancel saves nothing.
    await select(page, [7]);
    await panel.getByRole('button', { name: 'Save selection' }).click();
    const dialog = page.getByRole('dialog', { name: 'Replace saved selection' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await select(page, []);
    await recall.selectOption({ label: 'picked' });
    expect(await selected(page)).toEqual({ nodes: [2, 5], edges: [1] });
    await select(page, [7]);
    await panel.getByRole('button', { name: 'Save selection' }).click();
    await page.getByRole('dialog', { name: 'Replace saved selection' }).getByRole('button', { name: 'Replace' }).click();
    await select(page, []);
    await recall.selectOption({ label: 'picked' });
    expect(await selected(page)).toEqual({ nodes: [7], edges: [] });
    watch.assertClean();
  });
});
