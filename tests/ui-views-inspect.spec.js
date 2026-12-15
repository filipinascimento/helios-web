// The Inspect & select view: docs/ui/spec/11_views_project_and_data.md, section 4 (checks views-inspect-01 to -09),
// with the port of heliosweb-dev/tests/selection-filters.mjs (section 6).
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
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

// The ids of the groups the shown tab draws.
const groups = (page, id = 'inspect') => page.evaluate((id) => [...window.__shell.panel(id).querySelectorAll('.helios-setting-group')]
  .filter((group) => group.getClientRects().length).map((group) => group.resolvedGroupId), id);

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
const picker = (scope) => scope.locator('.helios-attribute-picker select');
const minimum = (scope) => scope.getByRole('spinbutton', { name: 'Minimum', exact: true });
const maximum = (scope) => scope.getByRole('spinbutton', { name: 'Maximum', exact: true });
const fillNumber = async (field, value) => {
  await field.fill(String(value));
  await field.press('Enter');
};

test.describe('inspect view', () => {
  test('the panel has the title, the tabs, the groups and the keys of the specification', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page);
    await expect(panel.getByRole('tab')).toHaveText(['Inspector', 'Selection', 'Filters', 'Interaction styles']);
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('inspect');
      const panel = window.__shell.panel('inspect');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.width, Object.keys(spec.tabs), spec.requires, spec.sections, spec.view === lib.HeliosInspectView],
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        builtin: lib.BUILTIN_VIEWS.indexOf(lib.HeliosInspectView) === lib.BUILTIN_VIEWS.indexOf(lib.HeliosDataView) + 1,
        tabRequires: lib.HeliosInspectView.tabRequires,
      };
    })).toEqual({
      spec: ['Inspect & select', 'Inspector', 'Data', 322, ['inspect', 'select', 'filter', 'states'], ['network'], { filters: { name: 'Filters', tab: 'filter' } }, true],
      view: ['helios-inspect-view', true],
      builtin: true,
      tabRequires: { select: ['selection'] },
    });
    expect(await groups(page)).toEqual(['grid', 'empty']);
    await select(page, [1], [2]);
    await expect.poll(() => groups(page)).toEqual(['scope', 'grid']);
    await tab(panel, 'Selection');
    expect(await groups(page)).toEqual(['current', 'match', 'saved']);
    await tab(panel, 'Filters');
    expect(await groups(page)).toEqual(['filters']);
    await tab(panel, 'Interaction styles');
    expect(await groups(page)).toEqual(['picking', 'emphasis', 'connected', 'hover']);
    // The view's own state is registered for the session, and not saved.
    expect(await page.evaluate(() => ['inspect.scope', 'selection.auto', 'selection.name', 'filter.scope', 'inspect.emphasis.state', 'inspect.emphasis.kind']
      .map((key) => { const entry = window.__ui.helios.states.entry(key); return [key, entry?.default, entry?.scope, entry?.persist]; }))).toEqual([
      ['inspect.scope', 'node', 'session', false],
      ['selection.auto', false, 'session', false],
      ['selection.name', 'selection', 'session', false],
      ['filter.scope', 'node', 'session', false],
      ['inspect.emphasis.state', 'selected', 'session', false],
      ['inspect.emphasis.kind', 'node', 'session', false],
    ]);
    // Every key the view names is registered.
    expect(await page.evaluate(() => window.__ui.lib.HeliosInspectView.keys.filter((key) => {
      const states = window.__ui.helios.states;
      return !states.entry(key) && !states.entriesFor(key).length;
    }))).toEqual([]);
    // The mockup's panel id opens the panel.
    await page.evaluate(() => { window.__shell.close('inspect'); window.__shell.open('explore', { tab: 'filter' }); });
    await expect.poll(() => page.evaluate(() => [window.__shell.isOpen('inspect'), window.__shell.panel('inspect')?.tab])).toEqual([true, 'filter']);
    watch.assertClean();
  });

  test('the Inspector: the empty state browses the tables, the grid follows the selection, Deselect clears it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page);
    await expect(panel.getByText('Select a node or edge to inspect its attributes.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Deselect' })).toBeHidden();
    await panel.getByRole('button', { name: 'Browse edges' }).click();
    await expect.poll(() => page.evaluate(() => [window.__shell.isOpen('data'), window.__shell.panel('data')?.tab])).toEqual([true, 'edges']);
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect' }));
    await panel.getByRole('button', { name: 'Browse nodes' }).click();
    await expect.poll(() => page.evaluate(() => window.__shell.panel('data')?.tab)).toBe('nodes');
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect' }));
    await page.evaluate(() => { window.__grid = window.__shell.panel('inspect').querySelector('.helios-inspector-grid'); });

    await select(page, [3]);
    await expect(panel.getByRole('heading', { name: 'Node 3' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Deselect' })).toBeVisible();
    // Nodes and edges: Nodes or Edges is chosen, and the grid shows that kind; nothing is drawn again.
    await expect(panel.getByRole('radio', { name: 'Edges' })).toBeHidden();
    await select(page, [3, 4], [5]);
    await expect(panel.getByRole('radio', { name: 'Edges' })).toBeVisible();
    await expect(panel.getByRole('heading', { name: '2 selected nodes' })).toBeVisible();
    await panel.getByRole('radio', { name: 'Edges' }).click();
    await expect(panel.getByRole('heading', { name: 'Edge 5' })).toBeVisible();
    expect(await state(page, 'inspect.scope')).toBe('edge');
    expect(await page.evaluate(() => window.__grid === window.__shell.panel('inspect').querySelector('.helios-inspector-grid'))).toBe(true);

    // An attribute's name opens it in the Attributes tab of Network data.
    await panel.getByRole('button', { name: 'Weight', exact: true }).click();
    await expect.poll(() => page.evaluate(() => [window.__shell.panel('data')?.tab, window.__shell.panel('data')?.querySelector('.helios-attribute-list')?.activeAttribute?.name])).toEqual(['fields', 'Weight']);

    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect' }));
    await panel.getByRole('button', { name: 'Deselect' }).click();
    expect(await selected(page)).toEqual({ nodes: [], edges: [] });
    await expect(panel.getByRole('button', { name: 'Browse nodes' })).toBeVisible();
    watch.assertClean();
  });

  test('the Network data view\'s row activation opens this Inspector with that element', async ({ page }) => {
    const watch = watchPage(page);
    await openInspect(page, { open: { tab: 'states' } });
    await page.evaluate(() => { window.__shell.close('inspect'); window.__shell.open('data', { tab: 'nodes' }); });
    const data = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Network data' }) });
    const rows = data.locator('.helios-data-table__row');
    await expect(rows.first()).toBeVisible();
    const id = Number(await rows.nth(4).getAttribute('data-id'));
    await rows.nth(4).dblclick();
    await expect.poll(() => page.evaluate(() => [window.__shell.isOpen('inspect'), window.__shell.panel('inspect')?.tab])).toEqual([true, 'inspect']);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Inspect & select' }) });
    await expect(panel.getByRole('heading', { name: `Node ${id}` })).toBeVisible();
    await expect(panel.locator('.helios-inspector-grid')).toContainText('Degree');
    watch.assertClean();
  });

  test('views-inspect-01, -02: the count, the range of Degree, and "Replace" selects the nodes of the greatest degree', async ({ page }) => {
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

    await picker(panel).selectOption({ label: 'Degree' });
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
    // An incomplete rule cannot be applied.
    await picker(panel).selectOption({ label: 'Name' });
    await expect(replace).toHaveAttribute('aria-disabled', 'true');
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    watch.assertClean();
  });

  test('"Replace on change" applies the rule as a replacement on each change inside the builder', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    await picker(panel).selectOption({ label: 'Degree' });
    await panel.getByText('Selection updates').click();
    await panel.getByRole('switch', { name: 'Replace on change' }).click();
    expect(await state(page, 'selection.auto')).toBe(true);
    await fillNumber(minimum(panel), 4);
    await expect(panel.getByText('3 nodes · 0 edges', { exact: true })).toBeVisible();
    await fillNumber(minimum(panel), 2);
    await expect(panel.getByText('9 nodes · 0 edges', { exact: true })).toBeVisible();
    watch.assertClean();
  });

  test('views-inspect-03, -04, -05: filters of nodes and edges, remembered builders, and Filters as a separate panel', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    // Selection: Degree, minimum the greatest degree.
    await picker(panel).selectOption({ label: 'Degree' });
    await fillNumber(minimum(panel), SAMPLE.max);

    await tab(panel, 'Filters');
    await picker(panel).selectOption({ label: 'Degree' });
    await fillNumber(minimum(panel), SAMPLE.max);
    await panel.getByRole('button', { name: 'Add filter' }).click();
    await expect(panel.getByText('Degree from 4 to 4', { exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Remove' }).click();
    await expect(panel.getByText('Degree from 4 to 4', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.rules)).toEqual([]);
    await panel.getByRole('radio', { name: 'Edges' }).click();
    await expect(picker(panel)).toHaveValue('Weight');
    expect(Number(await maximum(panel).inputValue())).toBeGreaterThan(Number(await minimum(panel).inputValue()));

    // Reopening constructs both editors when the remembered attribute is numeric.
    await tab(panel, 'Selection');
    await expect(picker(panel)).toHaveValue('Degree');
    await expect(minimum(panel)).toHaveValue(String(SAMPLE.max));
    await tab(panel, 'Filters');
    await expect(picker(panel)).toHaveValue('Weight');

    await panel.getByRole('button', { name: 'Open Filters as a separate panel' }).click();
    const detached = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Filters', exact: true }) }).last();
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('filters'))).toBe(true);
    await fillNumber(minimum(detached), await maximum(detached).inputValue());
    await detached.getByRole('button', { name: 'Add filter' }).click();
    await expect(detached.getByText('Weight from 3.25 to 3.25', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.rules.map((rule) => rule.id))).toEqual(['edge-Weight']);
    await detached.getByRole('button', { name: 'Remove' }).click();
    await expect(detached.getByText('Weight from 3.25 to 3.25', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.rules)).toEqual([]);
    watch.assertClean();
  });

  test('views-inspect-06: a rule added in the view is in the filter behavior, hides elements, and turns Enabled on', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'filter' } });
    const enabled = panel.getByRole('switch', { name: 'Enabled' });
    await expect(enabled).toHaveAttribute('aria-checked', 'false');
    await picker(panel).selectOption({ label: 'Degree' });
    await fillNumber(minimum(panel), 3);
    await page.evaluate(() => { window.__list = window.__shell.panel('inspect').querySelector('.helios-inspect-view__rules'); });
    await panel.getByRole('button', { name: 'Add filter' }).click();
    await expect(panel.getByText('Degree from 3 to 4', { exact: true })).toBeVisible();
    const filter = await page.evaluate(() => {
      const { helios } = window.__ui;
      return { rules: helios.behavior.filters.serialize().filter.rules, state: helios.behavior.filters.state };
    });
    expect(filter.rules).toHaveLength(1);
    expect(filter.rules[0]).toMatchObject({ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 3, max: 4 });
    expect(filter.state.enabled).toBe(true);
    expect(filter.state.nodeCount).toBe(6);
    await expect(enabled).toHaveAttribute('aria-checked', 'true');
    // A second rule on the same attribute replaces the first.
    await fillNumber(minimum(panel), 4);
    await panel.getByRole('button', { name: 'Add filter' }).click();
    await expect(panel.getByText('Degree from 4 to 4', { exact: true })).toBeVisible();
    await expect(panel.locator('.helios-inspect-view__rule')).toHaveCount(1);
    // A rule set from code appears, with a text that says more than its attribute; the list is patched, not drawn again.
    await page.evaluate(() => {
      const filters = window.__ui.helios.behavior.filters;
      const rules = filters.serialize().filter.rules;
      filters.replaceRules({
        nodeRules: [...rules, { scope: 'node', attribute: 'Name', id: 'node-Name', type: 'string', operator: 'contains', value: 'node 1' },
          { scope: 'node', attribute: 'Field', id: 'node-Field', type: 'categorical', values: ['Networks', 'Design'] }],
      });
    });
    await expect(panel.getByText('Name contains node 1', { exact: true })).toBeVisible();
    await expect(panel.getByText('Field in Networks, Design', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__list === window.__shell.panel('inspect').querySelector('.helios-inspect-view__rules'))).toBe(true);
    // The fold: Apply to and Minimum component size are the filter behavior's.
    await panel.getByText('Filter scope & components').click();
    await panel.getByRole('combobox', { name: 'Apply to' }).selectOption({ label: 'Drawing and layout' });
    expect(await state(page, 'behaviors.filters.scope')).toBe('render+layout');
    expect(await page.evaluate(() => window.__ui.helios.behavior.filters.serialize().filter.scope)).toBe('render+layout');
    watch.assertClean();
  });

  test('views-inspect-11: a status under the switch says what the filter leaves, once for each result, and that everything is shown when it is off', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'filter' } });
    const enabled = panel.getByRole('switch', { name: 'Enabled' });
    const status = panel.locator('.helios-inspect-view__filter-result');
    // A polite live region that is drawn: what it says can be read too.
    expect(await status.evaluate((element) => [element.localName, element.getAttribute('role'), element.getAttribute('aria-live')])).toEqual(['p', 'status', null]);
    await expect(status).toBeVisible();
    await expect(status).toHaveText('Filter off: everything shown');
    // Every text the status is given, in order.
    await page.evaluate(() => {
      const status = window.__shell.panel('inspect').querySelector('.helios-inspect-view__filter-result');
      window.__status = status;
      window.__said = [];
      new MutationObserver(() => { window.__said.push(status.textContent); }).observe(status, { childList: true, characterData: true, subtree: true });
    });
    const said = async () => {
      await frames(page);
      return page.evaluate(() => window.__said.splice(0));
    };

    // The rule builder changes no result: nothing is said while a rule is written.
    await picker(panel).selectOption({ label: 'Degree' });
    await fillNumber(minimum(panel), 3);
    expect(await said()).toEqual([]);
    // "Add filter" turns the filter on and gives it a rule: one result, said once.
    await panel.getByRole('button', { name: 'Add filter' }).click();
    await expect(status).toHaveText('Filter on: 6 of 12 nodes and 3 of 12 edges shown');
    expect(await said()).toEqual(['Filter on: 6 of 12 nodes and 3 of 12 edges shown']);
    // The numbers are the filter behavior's: nothing is counted by the view.
    expect(await page.evaluate(() => {
      const { nodeCount, edgeCount, baseNodeCount, baseEdgeCount } = window.__ui.helios.behavior.filters.state;
      return [nodeCount, baseNodeCount, edgeCount, baseEdgeCount];
    })).toEqual([6, 12, 3, 12]);
    // Another result, another line.
    await fillNumber(minimum(panel), 4);
    expect(await said()).toEqual([]);
    await panel.getByRole('button', { name: 'Add filter' }).click();
    await expect(status).toHaveText('Filter on: 3 of 12 nodes and 0 of 12 edges shown');
    expect(await said()).toEqual(['Filter on: 3 of 12 nodes and 0 of 12 edges shown']);

    // Rules set from code, many in one frame: the result they end in is said, once. A rule that changes
    // nothing of the result says nothing.
    await page.evaluate(() => {
      const filters = window.__ui.helios.behavior.filters;
      for (const min of [1, 2, 3, 4, 2]) filters.replaceRules({ nodeRules: [{ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min, max: 4 }] });
    });
    await expect(status).toHaveText('Filter on: 9 of 12 nodes and 6 of 12 edges shown');
    expect(await said()).toEqual(['Filter on: 9 of 12 nodes and 6 of 12 edges shown']);
    await page.evaluate(() => {
      const filters = window.__ui.helios.behavior.filters;
      filters.replaceRules({ nodeRules: [{ scope: 'node', attribute: 'Degree', id: 'node-Degree', type: 'numeric', min: 2, max: 9 }] });
    });
    expect(await said()).toEqual([]);

    // The switch: off says that everything is shown; on without a rule leaves everything, and the numbers say so.
    await enabled.click();
    await expect(enabled).toHaveAttribute('aria-checked', 'false');
    await expect(status).toHaveText('Filter off: everything shown');
    expect(await said()).toEqual(['Filter off: everything shown']);
    await enabled.click();
    await expect(enabled).toHaveAttribute('aria-checked', 'true');
    await expect(status).toHaveText('Filter on: 12 of 12 nodes and 12 of 12 edges shown');
    expect(await said()).toEqual(['Filter on: 12 of 12 nodes and 12 of 12 edges shown']);
    // The status is patched: the element of the start, in the group that was drawn once.
    expect(await page.evaluate(() => window.__status === window.__shell.panel('inspect').querySelector('.helios-inspect-view__filter-result'))).toBe(true);

    // One node, one edge: the nouns follow the size of the network.
    expect(await page.evaluate(() => {
      const view = window.__shell.panel('inspect').querySelector('helios-inspect-view');
      return [
        view.t('view.inspect.filterResult.nodes', { count: 1, shown: 0, number: 1 }),
        view.t('view.inspect.filterResult.edges', { count: 1, shown: 1, number: 1 }),
        view.t('view.inspect.filterResult.nodes', { count: 1200, shown: 3, number: (1200).toLocaleString() }),
      ];
    })).toEqual(['0 of 1 node', '1 of 1 edge', `3 of ${(1200).toLocaleString()} nodes`]);

    // The section as a panel of its own has the same status, and follows the same filter.
    await panel.getByRole('button', { name: 'Open Filters as a separate panel' }).click();
    const detached = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Filters', exact: true }) }).last();
    await expect(detached.getByRole('status').filter({ hasText: 'Filter on' })).toHaveText('Filter on: 12 of 12 nodes and 12 of 12 edges shown');
    await detached.getByRole('switch', { name: 'Enabled' }).click();
    await expect(detached.getByRole('status').filter({ hasText: 'Filter' })).toHaveText('Filter off: everything shown');
    watch.assertClean();
  });

  test('views-inspect-07: each of the ten styles reaches the engine, and Size 2 doubles the drawn radius of a selected node', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'states' } });
    const stateSelect = panel.getByRole('combobox', { name: 'State' });
    const keys = {
      Selected: ['behaviors.selection.selectedNodeStyle', 'behaviors.selection.selectedEdgeStyle'],
      Hover: ['behaviors.hover.nodeStyle', 'behaviors.hover.edgeStyle'],
      Highlighted: ['behaviors.hover.highlightedNodeStyle', 'behaviors.hover.highlightedEdgeStyle'],
      'Other when selected': ['behaviors.selection.otherSelectedNodeStyle', 'behaviors.selection.otherSelectedEdgeStyle'],
      'Other when highlighted': ['behaviors.hover.otherHighlightNodeStyle', 'behaviors.hover.otherHighlightEdgeStyle'],
    };
    const sizeField = (name) => panel.locator('.helios-setting-row[data-field="size"]').getByRole('spinbutton', { name });
    for (const [label, [nodeKey, edgeKey]] of Object.entries(keys)) {
      await stateSelect.selectOption({ label });
      await panel.getByRole('radio', { name: 'Nodes' }).click();
      await fillNumber(sizeField('Size'), 1.5);
      await expect.poll(() => state(page, nodeKey).then((style) => style.sizeMul)).toBe(1.5);
      await panel.getByRole('radio', { name: 'Edges' }).click();
      await expect(panel.locator('.helios-setting-row[data-field="outline"]')).toBeHidden();
      await fillNumber(sizeField('Width'), 2.5);
      await expect.poll(() => state(page, edgeKey).then((style) => style.widthMul)).toBe(2.5);
    }
    // What the engine keeps is what it draws from: the hover style through its accessor.
    expect(await page.evaluate(() => [window.__ui.helios.nodeHoverStyle().sizeMul, window.__ui.helios.edgeStateStyle('SELECTED').widthMul])).toEqual([1.5, 2.5]);
    // A tint fixes the colours of a style that took them from the background; the tone of an "Other" state is its own key.
    await stateSelect.selectOption({ label: 'Selected' });
    await panel.getByRole('radio', { name: 'Nodes' }).click();
    await panel.getByText('Color & visibility').click();
    await fillNumber(panel.locator('.helios-setting-row[data-field="tintAlpha"]').getByRole('spinbutton'), 0.5);
    await expect.poll(() => state(page, 'behaviors.selection.selectedNodeStyle').then((style) => [style.colorMul, style.colorAdd, 'autoContrast' in style])).toEqual([[1, 1, 1, 0.5], [0, 0, 0, 0], false]);
    await stateSelect.selectOption({ label: 'Other when selected' });
    await expect(panel.locator('.helios-setting-row[data-field="boost"]')).toBeHidden();
    await fillNumber(panel.locator('.helios-setting-row[data-field="autoMix"]').getByRole('spinbutton'), 0.25);
    await expect.poll(() => state(page, 'behaviors.selection.otherSelectedNodeTone')).toEqual({ enabled: true, amount: 0.25 });

    // The drawn radius of a selected node, without edges and outline, at Size 1 and at Size 2.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.network.removeEdges(helios.network.withBufferAccess(() => Array.from(helios.network.edgeIndices), { edgeIndices: true }));
      helios.states.set('behaviors.selection.selectedNodeStyle', { sizeMul: 1, opacityMul: 1, outlineMul: 0, discard: false, forceMaxAlpha: true, autoContrast: 0.44 }, { source: 'ui' });
      helios.behavior.selection.selectNodes([0], { mode: 'replace' });
    });
    await stateSelect.selectOption({ label: 'Selected' });
    // The panel is closed while the canvas is measured, so that it covers nothing.
    const width = async () => {
      await page.evaluate(() => window.__shell.close('inspect'));
      await frames(page, 6);
      const png = PNG.sync.read(await page.locator('#canvas canvas').first().screenshot());
      // Node 0 is the ring's node on the middle line, right of the centre, and nothing else is on that line between
      // the centre and it: its width is the first run of lit pixels to the right of the centre.
      const at = (x, y) => { const index = (y * png.width + x) * 4; return [png.data[index], png.data[index + 1], png.data[index + 2]]; };
      const background = at(5, png.height - 5);
      const lit = (x, y) => at(x, y).some((value, channel) => Math.abs(value - background[channel]) > 24);
      const middle = Math.round(png.height / 2);
      let best = 0;
      for (let y = middle - 3; y <= middle + 3; y += 1) {
        let left = Math.round(png.width / 2);
        while (left < png.width - 1 && !lit(left, y)) left += 1;
        let right = left;
        while (right < png.width - 1 && lit(right + 1, y)) right += 1;
        if (lit(left, y)) best = Math.max(best, right - left + 1);
      }
      await page.evaluate(() => window.__shell.open('inspect', { tab: 'states' }));
      await frames(page, 2);
      return best;
    };
    await fillNumber(sizeField('Size'), 1);
    const one = await width();
    await fillNumber(sizeField('Size'), 2);
    await expect.poll(() => state(page, 'behaviors.selection.selectedNodeStyle').then((style) => style.sizeMul)).toBe(2);
    const two = await width();
    expect(one).toBeGreaterThan(3);
    expect(two / one).toBeGreaterThan(1.75);
    expect(two / one).toBeLessThan(2.25);
    watch.assertClean();
  });

  test('a style that follows the background shows the colours the engine draws with, and a colour edit fixes them', async ({ page, browserName }) => {
    test.fixme(browserName === 'webkit', 'WebKit crashes on helios.background(...) in the engine fixture, also without an interface: an engine issue.');
    test.slow();
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'states' } });
    await panel.getByRole('combobox', { name: 'State' }).selectOption({ label: 'Selected' });
    await panel.getByRole('radio', { name: 'Nodes' }).click();
    await panel.getByText('Color & visibility').click();
    const blend = panel.locator('[data-field="blend"] input[type="color"]');
    const tint = panel.locator('[data-field="tint"] input[type="color"]');
    const hex = (parts) => `#${parts.slice(0, 3).map((part) => Math.round(part * 255).toString(16).padStart(2, '0')).join('')}`;
    const drawn = () => page.evaluate(() => window.__ui.helios.nodeStateStyle('SELECTED'));
    expect('autoContrast' in await state(page, 'behaviors.selection.selectedNodeStyle')).toBe(true);
    await page.evaluate(() => window.__ui.helios.background('#ffffff'));
    await expect.poll(async () => hex((await drawn()).colorAdd)).toBe('#000000');
    await expect(blend).toHaveValue('#000000');
    await expect(tint).toHaveValue(hex((await drawn()).colorMul));
    // A dark background: the engine adds a light tone, and the rows follow.
    await page.evaluate(() => window.__ui.helios.background('#202020'));
    await expect.poll(async () => hex((await drawn()).colorAdd)).not.toBe('#000000');
    const dark = await drawn();
    await expect(blend).toHaveValue(hex(dark.colorAdd));
    await expect(tint).toHaveValue(hex(dark.colorMul));
    // Editing Blend fixes both colours (the other one at its neutral value, as views-inspect-07 asserts for Tint alpha).
    await blend.fill('#994422');
    await blend.dispatchEvent('change');
    await expect.poll(() => state(page, 'behaviors.selection.selectedNodeStyle').then((style) => [hex(style.colorAdd), hex(style.colorMul), 'autoContrast' in style]))
      .toEqual(['#994422', '#ffffff', false]);
    await page.evaluate(() => window.__ui.helios.background('#ffffff'));
    await expect(blend).toHaveValue('#994422');
    watch.assertClean();
  });

  test('views-inspect-08: with "Use highlight style" on, the Hover rows are read-only and the note is shown', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'states' } });
    const copy = panel.getByRole('switch', { name: 'Use highlight style' });
    const note = panel.getByText('Hover is using the Highlighted style.');
    await expect(copy).toBeHidden();
    await panel.getByRole('combobox', { name: 'State' }).selectOption({ label: 'Hover' });
    await expect(copy).toBeVisible();
    await expect(note).toBeHidden();
    const size = panel.locator('.helios-setting-row[data-field="size"] .helios-control').first();
    await expect(size).not.toHaveAttribute('aria-readonly', 'true');
    await copy.click();
    expect(await state(page, 'behaviors.hover.hoverStyleFromHighlight')).toBe(true);
    await expect(note).toBeVisible();
    await expect(size).toHaveAttribute('aria-readonly', 'true');
    // The rows show the Highlighted style the canvas draws.
    await expect(panel.locator('.helios-setting-row[data-field="size"]').getByRole('spinbutton')).toHaveValue('1.1');
    await copy.click();
    await expect(note).toBeHidden();
    await expect(size).not.toHaveAttribute('aria-readonly', 'true');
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
    await panel.getByRole('button', { name: 'Save selection' }).click();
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

  test('Recall is bound to behaviors.selection.savedSelectionAttribute: a choice writes the key and restores, the key moves it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'select' } });
    const key = 'behaviors.selection.savedSelectionAttribute';
    await page.evaluate(() => {
      const selection = window.__ui.helios.behavior.selection;
      selection.selectNodes([4, 6], { mode: 'replace' });
      selection.saveSelectionToAttribute('kept');
    });
    await select(page, []);
    await panel.getByText('Saved selections').click();
    const recall = panel.getByRole('combobox', { name: 'Recall' });
    expect(await page.evaluate(() => window.__shell.panel('inspect').querySelector('[data-group="saved"] .helios-select')?.key)).toBe(key);
    await expect(recall.locator('option:checked')).toHaveText('Current selection');
    await recall.selectOption({ label: 'kept' });
    expect(await state(page, key)).toBe('kept');
    expect(await selected(page)).toEqual({ nodes: [4, 6], edges: [] });
    // The key set from code moves the select.
    await page.evaluate((key) => window.__ui.helios.states.set(key, '__current_selection__', { source: 'api' }), key);
    await expect(recall.locator('option:checked')).toHaveText('Current selection');
    watch.assertClean();
  });

  test('the Interaction styles rows are bound to the engine\'s keys and follow them', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page, { open: { tab: 'states' } });
    const edgeClick = panel.getByRole('switch', { name: 'Select edges on click' });
    await expect(edgeClick).toHaveAttribute('aria-checked', 'false');
    await edgeClick.click();
    expect(await page.evaluate(() => window.__ui.helios.behavior.selection.state.edgeClick)).toBe(true);
    await expect(panel.getByRole('switch', { name: 'Hover nodes' })).toHaveAttribute('aria-checked', 'true');
    await panel.getByRole('switch', { name: 'Hover edges' }).click();
    expect(await page.evaluate(() => window.__ui.helios.behavior.hover.state.edgeHover)).toBe(true);
    await panel.getByText('Connected edges').click();
    await panel.getByRole('combobox', { name: 'Direction' }).selectOption({ label: 'Outgoing' });
    expect(await page.evaluate(() => window.__ui.helios.behavior.selection.state.selectedEdgeDirection)).toBe('outgoing');
    await panel.getByText('Hover labels & draw order').click();
    const source = panel.getByRole('combobox', { name: 'Label source' });
    // Field was made into categories: it is no String attribute any more.
    expect(await source.locator('option').allInnerTexts()).toEqual(['Auto', 'Name']);
    // A String attribute defined later is offered, in place.
    await page.evaluate(() => { window.__ui.helios.network.defineNodeAttribute('Title', window.__ui.AttributeType.String, 1); });
    await expect.poll(() => source.locator('option').allInnerTexts()).toEqual(['Auto', 'Name', 'Title']);
    await source.selectOption({ label: 'Name' });
    expect(await page.evaluate(() => window.__ui.helios.behavior.hover.state.hoverLabelSource)).toBe('Name');
    const onTop = panel.getByRole('switch', { name: 'Draw active items on top' });
    await onTop.click();
    expect(await page.evaluate(() => window.__ui.helios.interactionRenderOrder())).toBe(false);
    // A change from code moves the switch.
    await page.evaluate(() => { window.__ui.helios.behavior.selection.update({ nodeClick: false }); });
    await expect(panel.getByRole('switch', { name: 'Select nodes on click' })).toHaveAttribute('aria-checked', 'false');
    watch.assertClean();
  });

  test('a phone layout (390 pixels) does not scroll sideways in any tab', async ({ page }) => {
    const watch = watchPage(page);
    await openInspect(page, { width: 390, height: 844, layout: 'auto' });
    await select(page, [1, 2], [3]);
    for (const tabId of ['inspect', 'select', 'filter', 'states']) {
      await page.evaluate((tab) => window.__shell.open('inspect', { tab }), tabId);
      await frames(page, 4);
      // Every fold open, so that every row is measured.
      await page.evaluate(() => { for (const fold of window.__shell.panel('inspect').querySelectorAll('.helios-disclosure')) fold.open = true; });
      await frames(page, 4);
      const sizes = await page.evaluate(() => {
        const panel = window.__shell.panel('inspect');
        const scroller = panel.contentElement.scroller ?? panel.contentElement;
        return [scroller.scrollWidth, scroller.clientWidth, panel.bodyElement.scrollWidth, panel.bodyElement.clientWidth, panel.closest('[data-layout]')?.getAttribute('data-layout')];
      });
      expect(sizes[0], `${tabId}: the content`).toBeLessThanOrEqual(sizes[1] + 1);
      expect(sizes[2], `${tabId}: the body`).toBeLessThanOrEqual(sizes[3] + 1);
      expect(sizes[4]).toBe('phone');
    }
    watch.assertClean();
  });

  test('a subclass that replaces one group method changes that group only', async ({ page }) => {
    const watch = watchPage(page);
    await openInspect(page, { open: { tab: 'states' } });
    const ids = await page.evaluate(async () => {
      const { lib } = window.__ui;
      class LabInspectView extends lib.HeliosInspectView {
        static tag = 'lab-inspect-view';
        renderPickingGroup(ui, context) {
          const group = super.renderPickingGroup(ui, context);
          group.append(ui.note('Lab note'));
          return group;
        }
      }
      lib.defineHeliosUI();
      customElements.define('lab-inspect-view', LabInspectView);
      window.__shell.panels.set(LabInspectView);
      window.__shell.close('inspect');
      window.__shell.open('inspect', { tab: 'states' });
      await window.__shell.panel('inspect').updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const panel = window.__shell.panel('inspect');
      return [panel.viewInstance.localName, [...panel.querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId), panel.querySelector('[data-group="picking"]').textContent.includes('Lab note')];
    });
    expect(ids).toEqual(['lab-inspect-view', ['picking', 'emphasis', 'connected', 'hover'], true]);
    watch.assertClean();
  });
  test('editable: the option of the view sets whether the Inspector grid edits values, and a change patches the grid', async ({ page }) => {
    const watch = watchPage(page);
    // Given with the params of open, before the first draw.
    const panel = await openInspect(page, { open: { tab: 'inspect', params: { editable: true } } });
    await select(page, [3]);
    await expect(panel.getByRole('heading', { name: 'Node 3' })).toBeVisible();
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('node 3');
    expect(await page.evaluate(() => {
      window.__grid = window.__shell.panel('inspect').querySelector('.helios-inspector-grid');
      return [window.__shell.panel('inspect').viewInstance.editable, window.__grid.editable, window.__ui.helios.editing()];
    })).toEqual([true, true, false]);
    // A property of the view: the same grid shows values as text.
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = false; });
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    await expect(panel.locator('.helios-inspector-grid')).toContainText('node 3');
    // null hands the choice back to the grid, which follows the instance's editing state (off here).
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = null; });
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__grid.editable)).toBe(null);
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = true; });
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('node 3');
    await page.evaluate(() => { window.__shell.panel('inspect').viewInstance.editable = null; });
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    // The property changes patched the grid: nothing was drawn again.
    expect(await page.evaluate(() => window.__grid === window.__shell.panel('inspect').querySelector('.helios-inspector-grid'))).toBe(true);
    // Params of a later open (which draw the tab with them) that do not name the option leave it; params that name it set it.
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect', params: { focus: 'nothing' } }));
    await frames(page);
    expect(await page.evaluate(() => window.__shell.panel('inspect').viewInstance.editable)).toBe(null);
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect', params: { editable: true } }));
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('node 3');
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspect', params: { editable: false } }));
    await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.__shell.panel('inspect').querySelector('.helios-inspector-grid').editable)).toBe(false);
    watch.assertClean();
  });

  test('the 0.12 tokens --helios-inspector-pressed-bg and -fg colour the pressed option of the Inspector\'s scope switch', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openInspect(page);
    await select(page, [3, 4], [5]);
    const pressed = panel.getByRole('radio', { name: 'Nodes' });
    await expect(pressed).toHaveAttribute('aria-checked', 'true');
    const colors = (locator) => locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color];
    });
    const theme = await colors(pressed);
    await page.evaluate(() => {
      const root = window.__shell.element;
      root.style.setProperty('--helios-inspector-pressed-bg', 'rgb(200, 10, 20)');
      root.style.setProperty('--helios-inspector-pressed-fg', 'rgb(1, 2, 3)');
    });
    await expect.poll(() => colors(pressed)).toEqual(['rgb(200, 10, 20)', 'rgb(1, 2, 3)']);
    // The option that is not pressed, and the switch of another tab, keep the theme's colours.
    expect((await colors(panel.getByRole('radio', { name: 'Edges' })))[0]).not.toBe('rgb(200, 10, 20)');
    await tab(panel, 'Filters');
    expect(await colors(panel.getByRole('radio', { name: 'Nodes' }))).toEqual(theme);
    watch.assertClean();
  });

  test('the 0.12 names: selection and inspector open this panel at the tabs Selection and Inspector', async ({ page }) => {
    const watch = watchPage(page);
    await openInspect(page, { open: { tab: 'states' } });
    const shown = () => page.evaluate(() => [window.__shell.isOpen('inspect'), window.__shell.panel('inspect')?.tab]);
    // As tab ids of the view.
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'selection' }));
    await expect.poll(shown).toEqual([true, 'select']);
    await page.evaluate(() => window.__shell.open('inspect', { tab: 'inspector' }));
    await expect.poll(shown).toEqual([true, 'inspect']);
    // As panel names and 0.12 panel ids, through the workspace and its aliases.
    for (const [name, tab] of [['selection', 'select'], ['inspector', 'inspect'], ['helios-ui-selection', 'select'], ['helios-ui-inspector', 'inspect']]) {
      await page.evaluate(() => window.__shell.open('inspect', { tab: 'states' }));
      await expect.poll(shown).toEqual([true, 'states']);
      await page.evaluate((name) => window.__shell.element.open(name), name);
      await expect.poll(shown, name).toEqual([true, tab]);
    }
    expect(await page.evaluate(() => window.__shell.arrangement.openKeys())).toEqual(['inspect']);
    watch.assertClean();
  });
});
