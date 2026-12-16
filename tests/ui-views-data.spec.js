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

  test('only the rows scroll in a short dock and opaque headings stay over them', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { width: 1400, height: 890, open: { place: 'bottom', pin: true, tab: 'nodes' } });
    const rows = panel.locator('.helios-data-table__viewport, .helios-attribute-list');
    await page.evaluate(() => window.__shell.arrangement.resizeRow('bottom', 96));
    await frames(page);
    expect(await rows.evaluate((el) => el.clientHeight - el.querySelector('th').offsetHeight)).toBeGreaterThanOrEqual(28);
    await page.evaluate(() => window.__shell.arrangement.resizeRow('bottom', 240));
    for (const tab of ['Nodes', 'Edges', 'Attributes']) {
      await panel.getByRole('tab', { name: tab, exact: true }).click();
      if (tab === 'Attributes') await panel.getByRole('button', { name: 'Show internal attributes' }).click();
      await frames(page);
      await rows.evaluate((el) => { el.scrollTop = 47; });
      await frames(page);
      const result = await panel.evaluate((el) => {
        const outer = el.contentElement.scroller;
        const table = el.querySelector('.helios-data-table__viewport, .helios-attribute-list');
        const top = table.getBoundingClientRect().top + table.clientTop;
        const foot = el.querySelector('.helios-data-table__foot') ?? table;
        const heads = [...table.querySelectorAll('th')];
        return {
          overflow: outer.scrollHeight - outer.clientHeight,
          hints: el.contentElement.hintedEdges,
          scroll: table.scrollTop,
          covered: heads.length > 0 && heads.every((head) => Math.abs(head.getBoundingClientRect().top - top) < 1
            && getComputedStyle(head).backgroundColor.startsWith('rgb(')),
          gap: el.getBoundingClientRect().bottom - foot.getBoundingClientRect().bottom,
        };
      });
      expect(result.overflow, tab).toBeLessThanOrEqual(1);
      expect(result.hints, tab).toEqual([]);
      expect(result.scroll, tab).toBeGreaterThan(0);
      expect(result.covered, tab).toBe(true);
      expect(result.gap, tab).toBeGreaterThanOrEqual(0);
    }
    watch.assertClean();
  });

  test('Attributes uses one full-width list and an eye beside Scope in a bottom dock', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { width: 1400, open: { place: 'bottom', pin: true, tab: 'fields' } });
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineNodeAttribute('_private', AttributeType.Float, 1);
    });
    const table = panel.getByRole('table', { name: 'Attributes', exact: true });
    const scope = panel.getByRole('combobox', { name: 'Scope' });
    const eye = panel.getByRole('button', { name: 'Show internal attributes' });
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await expect(table).not.toContainText('_private');
    const box = await scope.boundingBox();
    const icon = await eye.boundingBox();
    expect(Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2)).toBeLessThan(2);
    expect(icon.x - box.x - box.width).toBeLessThan(10);
    expect((await table.boundingBox()).width).toBeGreaterThan((await panel.boundingBox()).width * 0.9);
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(table).toContainText('_private');
    await scope.selectOption({ label: 'Edge' });
    await expect(table).not.toContainText('_private');
    await panel.getByRole('tab', { name: 'Nodes' }).click();
    await panel.getByRole('tab', { name: 'Attributes' }).click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    await expect(scope).toHaveValue('Edge');
    await scope.selectOption({ label: 'Node' });
    await expect(table).toContainText('_private');
    await eye.press('Space');
    await expect(table).not.toContainText('_private');
    expect(await state(page, 'data.fields.hidden')).toBe(false);
    watch.assertClean();
  });

  test('Attributes expands a single optional description beneath the chosen row and respects editing', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'fields' } });
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineEdgeAttribute('score', AttributeType.Integer, 2);
      helios.network.defineNodeAttribute('coords', AttributeType.Float, 3);
    });
    const table = panel.getByRole('table', { name: 'Attributes', exact: true });
    const node = table.locator('tr[data-key="node.score"]');
    const edge = table.locator('tr[data-key="edge.score"]');
    await expect(node.locator('td').last()).toHaveText('Float');
    await expect(edge.locator('td').last()).toHaveText('2D Integer');
    await expect(table.locator('tr[data-key="node.coords"] td').last()).toHaveText('3D Float');
    await expect(table.locator('tr[data-key="node.group"] td').last()).toHaveText('Category');
    await expect(panel.locator('.helios-attribute-list__details, .helios-attribute-list__sample')).toHaveCount(0);
    await expect(table.locator('[aria-expanded="true"]')).toHaveCount(0);
    await node.getByRole('button').press('Enter');
    const editor = table.getByRole('textbox', { name: 'Description of score' });
    const map = panel.getByRole('button', { name: /^Map to (node|edge) color$/ });
    await expect(map).toHaveCount(0);
    await expect(table.locator('textarea')).toHaveCount(0);
    await expect(table.locator('.helios-attribute-list__annotation')).toBeHidden();
    await expect(node).toHaveAttribute('data-active', '');
    const editing = (value) => page.evaluate((value) => { window.__ui.helios.editing(value); }, value);
    await editing(true);
    await expect(editor).toHaveValue('');
    await expect(map).toHaveCount(0);
    await editor.click();
    await expect(node).toHaveAttribute('data-active', '');
    const note = 'Unit: µg\n<x> and "y"';
    await editor.fill(note);
    await expect(table).not.toContainText('_helios_attribute_descriptions');
    await table.getByRole('columnheader', { name: 'Type' }).click();
    await expect(editor).toBeHidden();
    await expect(table.locator('[data-active]')).toHaveCount(0);
    expect(await state(page, 'data.fields.active')).toBe('');
    await node.click();
    await expect(editor).toHaveValue(note);
    await edge.click();
    await expect(map).toHaveCount(0);
    await expect(editor).toHaveValue('');
    await editor.fill('Source and target');
    await expect(table.locator('.helios-attribute-list__annotation')).toHaveCount(1);
    await editing(false);
    await expect(editor).toBeHidden();
    await expect(table.locator('tr[data-key="edge.score"] + tr')).toContainText('Source and target');
    await node.click();
    const description = table.locator('tr[data-key="node.score"] + tr .helios-attribute-list__description');
    await expect(description).toHaveText(note);
    await expect(description.locator('x')).toHaveCount(0);
    await description.click();
    await expect(description).toBeVisible();
    await panel.getByRole('heading', { name: 'Network data' }).click();
    await expect(table.locator('[data-active]')).toHaveCount(0);
    await node.click();
    await expect(description).toBeVisible();
    await node.click();
    expect(await state(page, 'data.fields.active')).toBe('');
    await expect(table.locator('.helios-attribute-list__annotation')).toHaveCount(0);
    await page.evaluate(() => window.__shell.inspectField('node', 'score'));
    await expect(description).toHaveText(note);
    await editing(true);
    await editor.fill('');
    await edge.click();
    await expect(editor).toHaveValue('Source and target');
    await editor.fill('');
    expect(await page.evaluate(() => window.__ui.helios.network.hasNetworkAttribute('_helios_attribute_descriptions'))).toBe(false);
    watch.assertClean();
  });

  test('views-data-06: the programmatic mapToColor method maps a Category and opens Mapping & style', async ({ page }) => {
    const watch = watchPage(page);
    await openData(page, { open: { tab: 'fields' } });
    expect(await page.evaluate(() => window.__shell.panel('data').viewInstance.mapToColor({ scope: 'node', name: 'group' }))).toBe(true);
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

test.describe('Attributes on touch screens', () => {
  test.use({ hasTouch: true });

  test('tapping a plain table heading clears the selection, tapping the editor keeps it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openData(page, { open: { tab: 'fields' } });
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    const table = panel.getByRole('table', { name: 'Attributes', exact: true });
    await table.locator('tr[data-key="node.score"]').tap();
    const editor = table.getByRole('textbox', { name: 'Description of score' });
    await editor.tap();
    await expect(editor).toBeVisible();
    await table.getByRole('columnheader', { name: 'Type' }).tap();
    await expect(editor).toBeHidden();
    await expect(table.locator('[data-active]')).toHaveCount(0);
    watch.assertClean();
  });
});
