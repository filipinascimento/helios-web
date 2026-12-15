// The Network data view: docs/ui/spec/11_views_project_and_data.md, section 3.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with attributes of every kind, the interface over it, a stand-in for the panel `inspect`
// (written elsewhere), and the Network data panel open. The interface is `window.__shell`.
async function openData(page, { width = 1000, height = 720, layout = 'desktop', open = {}, touch = false } = {}) {
  await page.setViewportSize({ width, height });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([layout, open]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('group', AttributeType.String, 1);
    network.defineNodeAttribute('object', AttributeType.Javascript, 1);
    network.defineEdgeAttribute('weight', AttributeType.Float, 1);
    network.defineNetworkAttribute('version', AttributeType.UnsignedInteger, 1);
    const nodes = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
    nodes.forEach((id, index) => network.setNodeStringAttribute('group', id, ['red', 'green', 'blue'][index % 3]));
    network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });
    network.withBufferAccess(() => {
      const score = network.getNodeAttributeBuffer('score').view;
      nodes.forEach((id, index) => { score[id] = index / 2; });
    });
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout, shortcuts: false });
    await window.__shell.ready;
    // The panel `inspect` is written elsewhere: a stand-in that records the tabs it was asked for.
    window.__inspected = [];
    window.__shell.panels.register({
      id: 'inspect',
      name: 'Inspect & select',
      tabs: { inspect: 'Inspector', select: 'Selection' },
      render: ({ body, tab }) => {
        window.__inspected.push(tab);
        body.append(Object.assign(document.createElement('p'), { textContent: 'Inspector stand-in' }));
      },
    });
    window.__shell.open('data', open);
    await window.__shell.panel('data').updateComplete;
  }, [layout, open]);
  void touch;
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Network data' }) });
}

// The ids of the groups the shown tab draws.
const groups = (page) => page.evaluate(() => [...window.__shell.panel('data').querySelectorAll('.helios-setting-group')]
  .filter((group) => group.getClientRects().length).map((group) => group.resolvedGroupId));

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);

// Runs a built-in method on the network through the workspace's analysis book, as the Analyze panel does, with the
// method's initial parameters and `params` over them.
const runMethod = (page, id, params = {}) => page.evaluate(async ([id, params]) => {
  const { lib, helios } = window.__ui;
  const method = window.__shell.registry.analysis.get(id);
  const initial = Object.fromEntries(method.parameters.map((parameter) => [parameter.key, parameter.initial]));
  const book = window.__shell.analysis.book(helios.network);
  const report = await lib.runAnalysis({ helios, book, method, params: { ...initial, ...params } });
  return Boolean(report);
}, [id, params]);

// The rows of the Metrics group: [label, attribute, value, note, state].
const metricRows = (page) => page.evaluate(() => [...window.__shell.panel('data').querySelectorAll('.helios-data-view__metric')].map((row) => [
  row.querySelector('.helios-data-view__metric-label')?.textContent ?? '',
  row.querySelector('.helios-data-view__metric-attribute:not([hidden])')?.textContent ?? '',
  row.querySelector('.helios-data-view__metric-value')?.textContent ?? '',
  row.querySelector('.helios-data-view__metric-note:not([hidden])')?.textContent ?? '',
  row.dataset.state ?? '',
]));

const selectedTab = (panel) => panel.getByRole('tab', { selected: true });

test.describe('data view', () => {
  test('the panel has the title, the tabs, the groups and the keys of the specification', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    await expect(panel.getByRole('tab')).toHaveText(['Network', 'Nodes', 'Edges', 'Attributes']);
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('data');
      const panel = window.__shell.panel('data');
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.tabs), spec.requires, spec.keys, spec.view === lib.HeliosDataView],
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        builtin: lib.BUILTIN_VIEWS.includes(lib.HeliosDataView),
      };
    })).toEqual({
      spec: ['Network data', 'Data', 'Data', 'data', 390, ['network', 'nodes', 'edges', 'fields'], ['network'], ['data', 'editing.enabled'], true],
      view: ['helios-data-view', true],
      builtin: true,
    });
    expect(await groups(page)).toEqual(['summary', 'metrics']);
    await expect(panel.getByRole('group', { name: 'Network summary' })).toBeVisible();
    await panel.getByRole('tab', { name: 'Nodes' }).click();
    await expect(panel.locator('.helios-data-table')).toHaveCount(1);
    expect(await groups(page)).toEqual([]);
    await panel.getByRole('tab', { name: 'Edges' }).click();
    await expect(panel.getByRole('region', { name: 'Scrollable edge rows' })).toBeVisible();
    expect(await groups(page)).toEqual([]);
    await panel.getByRole('tab', { name: 'Attributes' }).click();
    await expect(panel.getByRole('combobox', { name: 'Scope' }).or(panel.getByRole('button', { name: /Scope/ })).first()).toBeVisible();
    expect(await groups(page)).toEqual(['attributes', 'field', 'internal']);
    // The view's own state is registered for the session, and not saved.
    expect(await page.evaluate(() => ['data.node.query', 'data.edge.selectedOnly', 'data.fields.scope', 'data.fields.active', 'data.fields.hidden']
      .map((key) => { const entry = window.__ui.helios.states.entry(key); return [key, entry?.scope, entry?.persist]; }))).toEqual([
      ['data.node.query', 'session', false],
      ['data.edge.selectedOnly', 'session', false],
      ['data.fields.scope', 'session', false],
      ['data.fields.active', 'session', false],
      ['data.fields.hidden', 'session', false],
    ]);
    watch.assertClean();
  });

  for (const [width, height, layout] of [[1440, 900, 'desktop'], [390, 844, 'phone']]) {
    test(`views-data-01: the summary shows the type and the two counts on one line, at ${width} pixels`, async ({ page }) => {
      const watch = watchPage(page);
      const panel = await openData(page, { width, height, layout: 'auto' });
      const summary = panel.getByRole('group', { name: 'Network summary' });
      await expect(summary).toBeVisible();
      const nodes = summary.getByRole('button', { name: 'Browse 12 nodes' });
      const edges = summary.getByRole('button', { name: 'Browse 12 edges' });
      await expect(nodes).toBeVisible();
      await expect(summary.getByText('Undirected')).toBeVisible();
      const [type, node, edge] = await Promise.all([summary.getByText('Undirected'), nodes, edges].map((locator) => locator.boundingBox()));
      expect(type.x < node.x && node.x < edge.x).toBe(true);
      // One line, one baseline: the three values share their middle.
      expect(Math.abs((type.y + type.height / 2) - (node.y + node.height / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(node.y - edge.y)).toBeLessThanOrEqual(0.5);
      for (const box of [node, edge]) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeLessThan(85);
      }
      expect(await nodes.evaluate((button) => getComputedStyle(button).borderTopWidth)).toBe('0px');
      expect(await page.evaluate(() => window.__shell.panel('data').closest('[data-layout]')?.getAttribute('data-layout'))).toBe(layout);
      if (layout === 'phone') {
        for (const box of [node, edge]) expect(box.height).toBeGreaterThanOrEqual(36);
      }
      watch.assertClean();
    });
  }

  test('views-data-02: Enter on a count shows its table', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    for (const [name, tab] of [['Browse 12 nodes', 'Nodes'], ['Browse 12 edges', 'Edges']]) {
      const button = panel.getByRole('group', { name: 'Network summary' }).getByRole('button', { name });
      await button.focus();
      await button.press('Enter');
      await expect(selectedTab(panel)).toHaveText(tab);
      await panel.getByRole('tab', { name: 'Network', exact: true }).click();
      await expect(selectedTab(panel)).toHaveText('Network');
    }
    watch.assertClean();
  });

  test('views-data-03: "Editable network" is off by default; on, the edit tools appear; off again, they go', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    const editable = panel.getByRole('switch', { name: 'Editable network' });
    const addNode = page.locator('.helios-canvas-toolbar').getByRole('button', { name: 'Add node', exact: true });
    await expect(editable).not.toBeChecked();
    expect(await page.evaluate(() => window.__ui.helios.editing())).toBe(false);
    await expect(addNode).toBeHidden();
    await editable.click();
    await expect(editable).toBeChecked();
    expect(await page.evaluate(() => window.__ui.helios.editing())).toBe(true);
    expect(await state(page, 'editing.enabled')).toBe(true);
    await expect(addNode).toBeVisible();
    await editable.click();
    await expect(editable).not.toBeChecked();
    expect(await page.evaluate(() => window.__ui.helios.editing())).toBe(false);
    await expect(addNode).toBeHidden();
    // The switch follows the engine.
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    await expect(editable).toBeChecked();
    watch.assertClean();
  });

  test('views-data-04 (this view\'s part): a double click or Enter on a row selects the element and opens the Inspector', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'nodes' } });
    const rows = panel.locator('.helios-data-table__row');
    await expect(rows.first()).toBeVisible();
    const id = await rows.nth(2).getAttribute('data-id');
    await rows.nth(2).dblclick();
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('inspect'))).toBe(true);
    expect(await page.evaluate(() => [...window.__ui.helios.behavior.selection.state.selectedNodes])).toEqual([Number(id)]);
    expect(await page.evaluate(() => [window.__shell.panel('inspect').tab, window.__inspected.at(-1)])).toEqual(['inspect', 'inspect']);

    // Enter on an edge row: the edge is the selection.
    await page.evaluate(() => { window.__shell.close('inspect'); window.__shell.open('data', { tab: 'edges' }); });
    const edgeRows = panel.locator('.helios-data-table__row');
    await expect(edgeRows.first()).toBeVisible();
    const edge = await edgeRows.nth(1).getAttribute('data-id');
    await edgeRows.nth(1).click();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('inspect'))).toBe(true);
    expect(await page.evaluate(() => [...window.__ui.helios.behavior.selection.state.selectedEdges])).toEqual([Number(edge)]);
    watch.assertClean();
  });

  test('data-source-07 (with the engine): a row that is selected stays where its id puts it: the rows do not follow the order the engine draws in', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'nodes' } });
    const rows = panel.locator('.helios-data-table__row');
    const ids = () => rows.evaluateAll((list) => list.map((row) => Number(row.dataset.id)));
    // The order the network is drawn in: the engine draws a selected element last.
    const drawn = (key) => page.evaluate((key) => {
      const network = window.__ui.helios.network;
      return network.withBufferAccess(() => Array.from(network[key]), { [key]: true });
    }, key);
    const redraw = () => page.evaluate(() => {
      for (const table of window.__shell.panel('data').querySelectorAll('helios-data-table')) table.refresh();
    });
    await expect(rows.first()).toBeVisible();
    const before = await ids();
    expect(before.length).toBeGreaterThan(5);
    expect(before).toEqual(before.map((id, index) => index));
    expect(await drawn('nodeIndices')).toEqual(before);

    await rows.nth(1).click();
    await rows.nth(3).click({ modifiers: ['Shift'] });
    await expect.poll(async () => (await drawn('nodeIndices')).slice(-2)).toEqual([1, 3]);
    await redraw();
    expect(await ids()).toEqual(before);
    expect(await rows.evaluateAll((list) => list.filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => Number(row.dataset.id)))).toEqual([1, 3]);
    // Enter opens the Inspector; the table that is shown again has the same rows.
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('inspect'))).toBe(true);
    await page.evaluate(() => { window.__shell.close('inspect'); window.__shell.open('data', { tab: 'network' }); window.__shell.open('data', { tab: 'nodes' }); });
    await frames(page);
    await expect(rows.first()).toBeVisible();
    expect(await ids()).toEqual(before);

    // The edges too.
    await page.evaluate(() => window.__shell.open('data', { tab: 'edges' }));
    await expect(rows.first()).toBeVisible();
    const edges = await ids();
    expect(edges).toEqual(edges.map((id, index) => index));
    await rows.nth(0).click();
    await expect.poll(async () => (await drawn('edgeIndices')).at(-1)).toBe(0);
    await redraw();
    expect(await ids()).toEqual(edges);
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'true');
    watch.assertClean();
  });

  test('"Inspect selection" is disabled with no selection, follows the selection in place, and opens the Inspector', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'nodes' } });
    const inspect = panel.getByRole('button', { name: 'Inspect selection' });
    await expect(inspect).toHaveAttribute('aria-disabled', 'true');
    await page.evaluate(() => { window.__button = window.__shell.panel('data').querySelector('.helios-data-table__actions .helios-button'); });
    await page.evaluate(() => { window.__ui.helios.behavior.selection.selectNodes([3], { mode: 'replace' }); });
    await expect(inspect).toHaveAttribute('aria-disabled', 'false');
    expect(await page.evaluate(() => window.__shell.panel('data').querySelector('.helios-data-table__actions .helios-button') === window.__button)).toBe(true);
    await inspect.click();
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('inspect'))).toBe(true);
    expect(await page.evaluate(() => window.__shell.panel('inspect').tab)).toBe('inspect');
    await page.evaluate(() => { window.__ui.helios.behavior.selection.clear?.() ?? window.__ui.helios.behavior.selection.selectNodes([], { mode: 'replace' }); });
    await page.evaluate(() => window.__shell.open('data', { tab: 'nodes' }));
    await expect(inspect).toHaveAttribute('aria-disabled', 'true');
    watch.assertClean();
  });

  test('the counts and the mean degree follow the network in place', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    const summary = panel.getByRole('group', { name: 'Network summary' });
    const mean = panel.locator('.helios-data-view__value');
    await expect(mean).toHaveText('2.00');
    await page.evaluate(() => {
      const panel = window.__shell.panel('data');
      window.__kept = [panel.querySelector('.helios-data-view__summary'), ...panel.querySelectorAll('.helios-stat-list__action'), panel.querySelector('.helios-data-view__value')];
    });
    await page.evaluate(() => { window.__ui.helios.network.addNodes(4); });
    await expect(summary.getByRole('button', { name: 'Browse 16 nodes' })).toBeVisible();
    await expect(mean).toHaveText('1.50');
    await page.evaluate(() => { window.__ui.helios.network.addEdges([[0, 5], [1, 7]]); });
    await expect(summary.getByRole('button', { name: 'Browse 14 edges' })).toBeVisible();
    await expect(mean).toHaveText('1.75');
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('data');
      const now = [panel.querySelector('.helios-data-view__summary'), ...panel.querySelectorAll('.helios-stat-list__action'), panel.querySelector('.helios-data-view__value')];
      return now.length === window.__kept.length && now.every((element, index) => element === window.__kept[index]);
    })).toBe(true);
    watch.assertClean();
  });

  test('views-data-05: the Network tab does not scroll sideways at 1440, 390 and 320 pixels', async ({ page }) => {
    const watch = watchPage(page);
    for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
      const panel = await openData(page, { width, height, layout: 'auto' });
      await expect(panel.getByRole('group', { name: 'Network summary' })).toBeVisible();
      await frames(page);
      const sizes = await page.evaluate(() => {
        const panel = window.__shell.panel('data');
        const scroller = panel.contentElement.scroller ?? panel.contentElement;
        return [scroller.scrollWidth, scroller.clientWidth, panel.bodyElement.scrollWidth, panel.bodyElement.clientWidth];
      });
      expect(sizes[0], `${width}: the content`).toBeLessThanOrEqual(sizes[1] + 1);
      expect(sizes[2], `${width}: the body`).toBeLessThanOrEqual(sizes[3] + 1);
    }
    watch.assertClean();
  });

  test('views-data-06: "Map to node color" on a Category attribute sets the node colour channel and opens Mapping & style', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'fields' } });
    const map = panel.getByRole('button', { name: /^Map to (node|edge) color$/ });
    const list = panel.locator('.helios-attribute-list');
    const choose = async (name) => {
      await list.getByRole('button', { name, exact: true }).click();
      await frames(page, 2);
    };
    // A network attribute and an attribute of objects cannot drive a colour: the button says why.
    await choose('version');
    await expect(map).toHaveAttribute('aria-disabled', 'true');
    await expect(map).toHaveAttribute('aria-description', 'Network attributes cannot drive a color.');
    await choose('object');
    await expect(map).toHaveAttribute('aria-disabled', 'true');
    await expect(map).toHaveAttribute('aria-description', 'Color mapping needs a numeric, text or category attribute of nodes or edges.');
    await choose('weight');
    await expect(map).toHaveText('Map to edge color');
    await expect(map).toHaveAttribute('aria-disabled', 'false');
    await expect(map).not.toHaveAttribute('aria-description', /./);
    await choose('group');
    await expect(map).toHaveText('Map to node color');
    await expect(map).toHaveAttribute('aria-disabled', 'false');
    expect(await page.evaluate(() => window.__ui.helios.behavior.mappers.getChannelConfig('node', 'color')?.attribute ?? null)).not.toBe('group');
    await map.click();
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('mapping'))).toBe(true);
    const config = await page.evaluate(() => JSON.parse(JSON.stringify(window.__ui.helios.behavior.mappers.getSerializedChannelConfig?.('node', 'color') ?? window.__ui.helios.behavior.mappers.getChannelConfig('node', 'color'))));
    expect(JSON.stringify(config)).toContain('group');
    // The channel model reads the engine's config back as a connection of the attribute.
    expect(await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      const draft = lib.draftFromConfig(helios, 'node', 'color', helios.behavior.mappers.getChannelConfig('node', 'color'));
      return [draft.source, draft.method];
    })).toEqual(['attribute:group', 'categories']);
    // Each category has a colour of the palette, as numbers the engine reads, and no two categories share one.
    const colours = await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      const draft = lib.draftFromConfig(helios, 'node', 'color', helios.behavior.mappers.getChannelConfig('node', 'color'));
      const palette = window.__shell.registry.palettes.get('category18').values(18);
      return { values: draft.categories.entries.map((entry) => entry.value), first: palette[0] };
    });
    expect(colours.values.length).toBeGreaterThan(1);
    for (const value of colours.values) expect(Array.isArray(value) && value.length === 4 && value.every((part) => typeof part === 'number')).toBe(true);
    expect(new Set(colours.values.map((value) => value.join(','))).size).toBe(colours.values.length);
    expect(colours.values[0]).toEqual(colours.first);
    watch.assertClean();
  });

  test('a text attribute that has no categories yet is not mapped, and a notice says what to do first', async ({ page }) => {
    const watch = watchPage(page);
    await openData(page);
    // A text attribute of nodes that nobody made into categories.
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      network.defineNodeAttribute('note', AttributeType.String, 1);
      const nodes = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
      nodes.forEach((id, index) => network.setNodeStringAttribute('note', id, ['a', 'b'][index % 2]));
      window.__shell.open('data', { tab: 'fields' });
    });
    await frames(page, 3);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Network data' }) });
    const before = await page.evaluate(() => JSON.stringify(window.__ui.helios.behavior.mappers.getSerializedChannelConfig?.('node', 'color') ?? null));
    await panel.locator('.helios-attribute-list').getByRole('button', { name: 'note', exact: true }).click();
    await frames(page, 2);
    const map = panel.getByRole('button', { name: 'Map to node color' });
    await expect(map).toHaveAttribute('aria-disabled', 'false');
    await map.click();
    await expect(page.locator('helios-notice')).toContainText('Create categories from this text attribute first.');
    expect(await page.evaluate(() => JSON.stringify(window.__ui.helios.behavior.mappers.getSerializedChannelConfig?.('node', 'color') ?? null))).toBe(before);
    expect(await page.evaluate(() => window.__shell.isOpen('mapping'))).toBe(false);
    watch.assertClean();
  });

  test('views-data-07: a table heading opens the Attributes tab with that attribute chosen and every scope listed', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'fields' } });
    await page.evaluate(() => { window.__ui.helios.states.set('data.fields.scope', 'edge', { source: 'ui' }); });
    await panel.getByRole('tab', { name: 'Nodes' }).click();
    const heading = panel.locator('.helios-data-table__column', { hasText: 'score' });
    await expect(heading).toBeVisible();
    await heading.click();
    await expect(selectedTab(panel)).toHaveText('Attributes');
    await frames(page);
    expect(await page.evaluate(() => {
      const list = window.__shell.panel('data').querySelector('.helios-attribute-list');
      return [list.activeAttribute?.scope, list.activeAttribute?.name, list.scope, window.__ui.helios.states.get('data.fields.scope')];
    })).toEqual(['node', 'score', 'all', 'all']);
    await expect(panel.locator('.helios-attribute-list__name[aria-pressed="true"]')).toHaveText('score');

    // The same from the workspace.
    await page.evaluate(() => { window.__shell.inspectField('edge', 'weight'); });
    await expect.poll(() => page.evaluate(() => window.__shell.panel('data').querySelector('.helios-attribute-list')?.activeAttribute?.name)).toBe('weight');
    await panel.getByRole('tab', { name: 'Network', exact: true }).click();
    await page.evaluate(() => { window.__shell.inspectField('node', 'group'); });
    await expect(selectedTab(panel)).toHaveText('Attributes');
    await expect.poll(() => page.evaluate(() => window.__shell.panel('data').querySelector('.helios-attribute-list')?.activeAttribute?.name)).toBe('group');
    watch.assertClean();
  });

  test('views-data-08: the search of a table is still there after visiting another tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'nodes' } });
    const search = panel.getByRole('searchbox');
    await search.fill('3');
    await panel.getByRole('checkbox', { name: 'Selected rows' }).check();
    await expect.poll(() => state(page, 'data.node.query')).toBe('3');
    await expect.poll(() => state(page, 'data.node.selectedOnly')).toBe(true);
    await panel.getByRole('tab', { name: 'Edges' }).click();
    await expect(panel.getByRole('searchbox')).toHaveValue('');
    await panel.getByRole('tab', { name: 'Attributes' }).click();
    await panel.getByRole('tab', { name: 'Nodes' }).click();
    await expect(panel.getByRole('searchbox')).toHaveValue('3');
    await expect(panel.getByRole('checkbox', { name: 'Selected rows' })).toBeChecked();
    watch.assertClean();
  });

  test('a table is the whole panel: in a side dock its rows take what they need, in a window with a chosen height it fills it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'nodes' } });
    await expect(panel.locator('.helios-data-table__row').first()).toBeVisible();
    const boxes = () => page.evaluate(() => {
      const panel = window.__shell.panel('data');
      const box = (element) => { const rect = element.getBoundingClientRect(); return { bottom: rect.bottom, height: rect.height }; };
      return { content: box(panel.contentElement), table: box(panel.querySelector('.helios-data-table')), viewport: box(panel.querySelector('.helios-data-table__viewport')), rows: panel.querySelector('.helios-data-table__viewport').scrollHeight };
    });
    const side = await boxes();
    expect(side.table.height).toBeGreaterThan(side.content.height - 16);
    expect(side.table.bottom).toBeLessThanOrEqual(side.content.bottom + 1);
    // The viewport is as tall as the rows need, up to half the window.
    expect(side.viewport.height).toBeGreaterThanOrEqual(Math.min(side.rows, 720 / 2, 430) - 1);

    await openData(page, { open: { tab: 'nodes', place: 'float' } });
    await expect(panel.locator('.helios-data-table__row').first()).toBeVisible();
    await page.evaluate(() => window.__shell.panel('data').closest('helios-window').resizeTo(390, 660));
    await frames(page, 4);
    const sized = await boxes();
    expect(sized.content.height).toBeGreaterThan(side.content.height + 80);
    expect(sized.table.height).toBeGreaterThan(sized.content.height - 16);
    expect(sized.table.bottom).toBeLessThanOrEqual(sized.content.bottom + 1);
    watch.assertClean();
  });
  test('views-data-09: the Metrics group lists the mean degree, then a metric calculated in the Analyze panel, whose attribute opens the Attributes tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    const metrics = panel.getByRole('group', { name: 'Metrics' });
    await expect(metrics.getByRole('heading', { name: 'Metrics' })).toBeVisible();
    expect(await metricRows(page)).toEqual([['Mean degree', '', '2.00', '', '']]);
    // Calculated in the Analyze panel, with its Calculate button.
    await page.evaluate(() => window.__shell.open('analyze'));
    const analyze = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Analyze', exact: true }) });
    await analyze.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(analyze.locator('.helios-analyze-view__feedback')).toHaveText(/^Wrote degree · \d+ ms$/);
    await page.evaluate(() => window.__shell.open('data', { tab: 'network' }));
    await expect.poll(() => metricRows(page)).toEqual([
      ['Mean degree', '', '2.00', '', ''],
      ['Degree', 'degree', 'Mean 2 · max 2', '', 'current'],
    ]);
    // A current metric has no button to recalculate it.
    await expect(metrics.getByRole('button', { name: /^Recalculate/ })).toHaveCount(0);
    // Its attribute is a button that shows it in the Attributes tab.
    await metrics.getByRole('button', { name: 'Show degree in Attributes' }).click();
    await expect(selectedTab(panel)).toHaveText('Attributes');
    await expect.poll(() => page.evaluate(() => window.__shell.panel('data').querySelector('.helios-attribute-list')?.activeAttribute?.name)).toBe('degree');
    watch.assertClean();
  });

  test('views-data-10: adding a node or an edge marks a metric out of date in words; its button calculates it again, and cancels while it runs', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    const metrics = panel.getByRole('group', { name: 'Metrics' });
    expect(await runMethod(page, 'degree')).toBe(true);
    expect(await runMethod(page, 'community')).toBe(true);
    await expect.poll(() => metricRows(page)).toEqual([
      ['Mean degree', '', '2.00', '', ''],
      ['Degree', 'degree', 'Mean 2 · max 2', '', 'current'],
      ['Leiden', 'community', expect.stringMatching(/^\d+ communities · modularity 0\.\d+$/), '', 'current'],
    ]);
    // A node more: every metric is out of date, says so, and has a button to recalculate it.
    await page.evaluate(() => { window.__ui.helios.network.addNodes(1); });
    await expect.poll(() => metricRows(page)).toEqual([
      ['Mean degree', '', '1.85', '', ''],
      ['Degree', 'degree', 'Mean 2 · max 2', 'Network changed · recalculate', 'network'],
      ['Leiden', 'community', expect.stringMatching(/communities/), 'Network changed · recalculate', 'network'],
    ]);
    const recalculate = metrics.getByRole('button', { name: 'Recalculate Degree', exact: true });
    await expect(recalculate).toBeVisible();
    await recalculate.hover();
    await expect(page.locator('.helios-tooltip, [role="tooltip"]').filter({ hasText: 'Recalculate Degree' }).first()).toBeVisible();
    await recalculate.click();
    // Twelve nodes of degree 2 and one of degree 0: the value is replaced, and the row is current again.
    await expect.poll(async () => (await metricRows(page))[1]).toEqual(['Degree', 'degree', 'Mean 1.846 · max 2', '', 'current']);
    await expect(recalculate).toHaveCount(0);
    expect((await metricRows(page))[2][4]).toBe('network');
    // An edge more: out of date again; an output written under another name is a row of its own.
    await page.evaluate(() => { window.__ui.helios.network.addEdges([[0, 12]]); });
    await expect.poll(async () => (await metricRows(page))[1][3]).toBe('Network changed · recalculate');
    expect(await runMethod(page, 'degree', { output: 'degree_2' })).toBe(true);
    await expect.poll(async () => (await metricRows(page)).slice(1).map((row) => [row[1], row[4]])).toEqual([['degree', 'network'], ['community', 'network'], ['degree_2', 'current']]);
    await expect(metrics.getByRole('button', { name: 'Recalculate Degree · degree', exact: true })).toHaveCount(0);
    await expect(metrics.getByRole('button', { name: 'Recalculate Degree', exact: true })).toBeVisible();

    // A method in steps: while it runs its row says how far it is, and the button cancels it.
    expect(await runMethod(page, 'betweenness', { sourceChunk: 1, yieldMs: 40 })).toBe(true);
    await page.evaluate(() => { window.__ui.helios.network.addNodes(1); });
    const betweenness = metrics.getByRole('button', { name: 'Recalculate Betweenness centrality · betweenness_centrality', exact: true });
    await betweenness.click();
    const cancel = metrics.getByRole('button', { name: 'Cancel Betweenness centrality · betweenness_centrality', exact: true });
    await expect(cancel).toBeVisible();
    const row = panel.locator('.helios-data-view__metric[data-method="betweenness"]');
    await expect(row).toHaveAttribute('data-state', 'running');
    await expect(row.locator('.helios-data-view__metric-note')).toHaveText(/^(Calculating…|\d+ \/ 14 sources)$/);
    await cancel.click();
    await expect(row.locator('.helios-data-view__metric-note')).toHaveText('Canceled');
    await expect(row).toHaveAttribute('data-state', 'network');
    await expect(betweenness).toBeVisible();
    watch.assertClean();
  });

  test('views-data-11: the metrics are patched in place: the group and the other rows keep their elements', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    expect(await runMethod(page, 'degree')).toBe(true);
    expect(await runMethod(page, 'clustering')).toBe(true);
    await expect.poll(async () => (await metricRows(page)).length).toBe(3);
    await page.evaluate(() => {
      const panel = window.__shell.panel('data');
      window.__drawn = 0;
      const view = panel.viewInstance;
      const render = view.renderNetworkTab.bind(view);
      view.renderNetworkTab = (...args) => { window.__drawn += 1; return render(...args); };
      window.__kept = [panel.querySelector('.helios-setting-group[data-group="metrics"]'), ...panel.querySelectorAll('.helios-data-view__metric')];
    });
    const same = () => page.evaluate(() => {
      const panel = window.__shell.panel('data');
      const now = [panel.querySelector('.helios-setting-group[data-group="metrics"]'), ...panel.querySelectorAll('.helios-data-view__metric')];
      return now.length === window.__kept.length && now.every((element, index) => element === window.__kept[index]);
    });
    await page.evaluate(() => { window.__ui.helios.network.addNodes(1); });
    await expect.poll(async () => (await metricRows(page))[1][4]).toBe('network');
    expect(await same()).toBe(true);
    await panel.getByRole('button', { name: 'Recalculate Degree', exact: true }).click();
    await expect.poll(async () => (await metricRows(page))[1][4]).toBe('current');
    expect(await same()).toBe(true);
    // Another attribute defined and removed: the rows are patched, not drawn again.
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineNodeAttribute('extra', AttributeType.Float, 1);
      helios.network.removeNodeAttribute('extra');
    });
    await frames(page);
    expect(await same()).toBe(true);
    expect(await page.evaluate(() => window.__drawn)).toBe(0);
    watch.assertClean();
  });

  test('views-data-12: with nothing calculated the Metrics group offers to open the Analyze panel, and not without one', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page);
    const open = panel.getByRole('group', { name: 'Metrics' }).getByRole('button', { name: 'Calculate metrics in Analyze' });
    await expect(open).toBeVisible();
    await open.click();
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('analyze'))).toBe(true);
    // Once a metric is listed, the action goes.
    await page.evaluate(() => window.__shell.open('data', { tab: 'network' }));
    expect(await runMethod(page, 'degree')).toBe(true);
    await expect(open).toBeHidden();
    // A scope without the Analyze panel has no such action.
    await openData(page);
    await page.evaluate(async () => {
      window.__shell.registry.panels.unregister('analyze');
      window.__shell.close('data');
      window.__shell.open('data');
      await window.__shell.panel('data').updateComplete;
    });
    await frames(page);
    await expect(panel.getByRole('group', { name: 'Metrics' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Calculate metrics in Analyze' })).toBeHidden();
    watch.assertClean();
  });

  test('views-data-13: "Editable network" ends the summary line in a wide panel, goes to the right end of the next line in a narrow one, and the tab never scrolls sideways', async ({ page }) => {
    const watch = watchPage(page);
    const place = () => page.evaluate(() => {
      const panel = window.__shell.panel('data');
      const box = (element) => element.getBoundingClientRect();
      const group = panel.querySelector('.helios-data-view__summary-group');
      const body = group.querySelector('.helios-setting-group__body');
      const editing = panel.querySelector('.helios-data-view__editing');
      const counts = box(panel.querySelector('.helios-data-view__summary .helios-stat-list__action'));
      const control = box(editing.querySelector('[role="switch"]'));
      const scroller = panel.contentElement.scroller ?? panel.contentElement;
      return {
        inSummary: editing.parentElement === body && body.lastElementChild === editing,
        line: Math.abs((control.top + control.height / 2) - (counts.top + counts.height / 2)),
        below: control.top >= counts.bottom - 1,
        right: Math.abs(box(body).right - box(editing).right),
        height: box(editing).height,
        sideways: [scroller.scrollWidth - scroller.clientWidth, panel.bodyElement.scrollWidth - panel.bodyElement.clientWidth],
      };
    });
    for (const [width, line] of [[640, true], [300, false]]) {
      const panel = await openData(page, { width: 1200, height: 800, open: { place: 'float' } });
      await page.evaluate((width) => window.__shell.panel('data').closest('helios-window').resizeTo(width, 520), width);
      await frames(page, 4);
      await expect(panel.getByRole('group', { name: 'Network summary' }).getByRole('switch', { name: 'Editable network' })).toBeVisible();
      const at = await place();
      expect(at.inSummary, `${width}`).toBe(true);
      if (line) expect(at.line, `${width}: on the line of the counts`).toBeLessThanOrEqual(4);
      else expect(at.below, `${width}: under the counts`).toBe(true);
      expect(at.right, `${width}: at the right end`).toBeLessThanOrEqual(1);
      for (const extra of at.sideways) expect(extra, `${width}: no sideways scroll`).toBeLessThanOrEqual(1);
    }
    // On a phone the switch keeps a touch height, and the tab stays inside the screen.
    const phone = await openData(page, { width: 390, height: 844, layout: 'auto' });
    await expect(phone.getByRole('switch', { name: 'Editable network' })).toBeVisible();
    const at = await place();
    expect(at.inSummary).toBe(true);
    expect(at.height).toBeGreaterThanOrEqual(36);
    expect(at.right).toBeLessThanOrEqual(1);
    for (const extra of at.sideways) expect(extra).toBeLessThanOrEqual(1);
    // The switch is a setting of the store: its mark shows while it differs from its default.
    await phone.getByRole('switch', { name: 'Editable network' }).click();
    await expect(phone.locator('.helios-data-view__editing .helios-setting-mark')).toBeVisible();
    expect(await state(page, 'editing.enabled')).toBe(true);
    watch.assertClean();
  });
});
