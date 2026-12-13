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
    expect(await groups(page)).toEqual(['summary', 'details', 'editing']);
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
    await panel.getByText('Details').click();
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
      await panel.getByText('Details').click();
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
});
