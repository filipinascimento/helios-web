// Open checks of docs/ui/spec/05_panels.md that run in a browser.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A workspace over a settings store and a registry of its own, in a box: `window.__ws`. `saved` is what an earlier visit
// saved (the values of its store); `extension` installs the two extension panels before the workspace is made. In the
// page: `window.__install()` installs them into the registry of the workspace that is shown.
async function visit(page, { saved = {}, extension = false } = {}) {
  if (!(await page.evaluate(() => Boolean(window.__ui?.lib && window.__ui.stage)).catch(() => false))) await openGallery(page);
  await page.evaluate(({ saved, extension }) => {
    const { lib, stage } = window.__ui;
    window.__box?.remove();
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    const settings = new lib.MemorySettings({}, saved);
    // The extension: a panel with two tabs and a field kept in the store, and a panel with one view.
    window.__install = () => {
      settings.register('lab.insights.sample', { type: 'number', default: 10, ui: { label: 'Sample size' } });
      registry.panels.register({
        id: 'lab.insights',
        name: 'Custom insights',
        group: 'Data',
        tabs: { summary: 'Summary', parameters: 'Parameters' },
        render({ body, tab }) {
          if (tab === 'parameters') body.append(lib.createElement(document, lib.HeliosNumberField, { key: 'lab.insights.sample', label: 'Sample size', min: 1, max: 100 }));
          else body.append(Object.assign(document.createElement('p'), { textContent: 'Insights' }));
        },
      });
      registry.panels.register({
        id: 'lab.readout',
        name: 'Custom readout',
        group: 'Data',
        render({ body }) { body.append(Object.assign(document.createElement('output'), { textContent: 'Readout' })); },
      });
    };
    if (extension) window.__install();
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'relative', flex: 'none', inlineSize: '1300px', blockSize: '800px', overflow: 'hidden' });
    const workspace = lib.createElement(document, lib.HeliosWorkspace, { registry, settings, theme: 'dark' });
    box.append(workspace);
    stage.append(box);
    Object.assign(window, { __box: box, __ws: workspace, __settings: settings });
  }, { saved, extension });
  await frames(page, 4);
}

// Where each panel is: its dock, its tab, whether it is pinned, and the value of the field.
const placements = (page) => page.evaluate(() => {
  const ws = window.__ws;
  const read = (id) => {
    const panel = ws.panel(id);
    if (!panel) return null;
    const tab = panel.querySelector('[role="tab"][aria-selected="true"]');
    return { dock: ws.arrangement.dockOf(id), tab: tab ? tab.textContent.trim() : null, pinned: ws.arrangement.panel(id)?.pinned ?? null, shown: panel.checkVisibility() };
  };
  const field = ws.panel('lab.insights')?.querySelector('input');
  return { insights: read('lab.insights'), readout: read('lab.readout'), sample: field && field.checkVisibility() ? field.value : null };
});

const save = (page) => page.evaluate(() => structuredClone(window.__settings.snapshot()));

// A Helios instance of the engine fixture and the interface over it: `window.__shell`.
async function studio(page, { width = 1300, height = 800, options = {} } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async (options) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'studio', layout: 'desktop', shortcuts: false, ...options });
    await window.__shell.ready;
  }, options);
  await frames(page);
}

test.describe('panels', () => {
  test.describe.configure({ timeout: 90000 });

  test('panels-surface-02: with the material glass, a panel, a window, the drawer and a menu have the same background-color and backdrop-filter', async ({ page }) => {
    const watch = watchPage(page);
    await studio(page);
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const ui = window.__shell;
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      ui.settings.set('ui.surface', 'glass');
      ui.open('scene');
      await ui.panel('scene').updateComplete;
      // A window, and a trigger with its drawer and its menu, in the workspace.
      const note = Object.assign(document.createElement('p'), { textContent: 'Loose' });
      const win = lib.HeliosWindow.open(ui.element, note, { heading: 'Loose', x: 360, y: 60 });
      const corner = document.createElement('div');
      Object.assign(corner.style, { position: 'absolute', insetBlockStart: '300px', insetInlineStart: '420px', pointerEvents: 'auto' });
      const trigger = Object.assign(document.createElement('button'), { type: 'button', id: 'drawer-trigger', textContent: 'Documents' });
      const drawer = lib.createElement(document, lib.HeliosDrawer, { trigger: 'drawer-trigger', heading: 'Documents' });
      corner.append(trigger, drawer);
      ui.element.append(corner);
      await settle();
      // What carries the material of each: the element, or the first box around it that blurs what lies behind.
      const material = (element) => {
        for (let node = element; node && node !== ui.element; node = node.parentElement) {
          const style = getComputedStyle(node);
          const filter = style.backdropFilter ?? style.webkitBackdropFilter;
          if (filter && filter !== 'none') return { background: style.backgroundColor, filter, open: element.checkVisibility() };
        }
        return { background: getComputedStyle(element).backgroundColor, filter: 'none', open: element.checkVisibility() };
      };
      const out = { surface: ui.element.getAttribute('data-surface'), panel: material(ui.panel('scene')), window: material(win) };
      // One popup at a time: the drawer, then the menu.
      drawer.toggle();
      await settle();
      await settle();
      out.drawer = material(drawer);
      drawer.toggle();
      await settle();
      const menu = lib.HeliosMenu.open(trigger, [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }], { label: 'Choices' });
      await settle();
      await settle();
      out.menu = material(menu);
      menu.close?.();
      return out;
    });
    expect(result.surface).toBe('glass');
    expect(result.panel.filter).toContain('blur');
    for (const name of ['panel', 'window', 'drawer', 'menu']) expect(result[name].open, name).toBe(true);
    expect({ window: result.window, drawer: result.drawer, menu: result.menu }).toEqual({ window: result.panel, drawer: result.panel, menu: result.panel });
    watch.assertClean();
  });

  test('panels-columns-05: a data table in a row dock fills the width of the panel', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await studio(page, { width: 1366, height: 860 });
    await page.evaluate(async () => {
      window.__shell.open('data', { place: 'bottom', pin: true, tab: 'nodes' });
      await window.__shell.panel('data').updateComplete;
    });
    await frames(page, 4);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Network data', exact: true }) });
    // The room is the content box of the panel's body: the panel's width less the padding of its body. (Section 6,
    // rule 8: the table is not held to the 38rem of a single child or the 36rem of rows.)
    const measure = () => page.evaluate(() => {
      const element = window.__shell.panel('data');
      const table = [...element.querySelectorAll('.helios-data-table__viewport')].find((viewport) => viewport.checkVisibility());
      const body = element.bodyElement;
      const style = getComputedStyle(body);
      return {
        dock: element.dock ?? element.getAttribute('data-dock'),
        panel: Math.round(element.getBoundingClientRect().width),
        table: table ? Math.round(table.getBoundingClientRect().width) : 0,
        room: Math.round(body.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
      };
    });
    const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    for (const name of ['Nodes', 'Edges']) {
      await panel.getByRole('tab', { name, exact: true }).click();
      await frames(page, 3);
      await expect.poll(async () => (await measure()).table).toBeGreaterThan(0);
      const sizes = await measure();
      expect(sizes.dock, name).toBe('bottom');
      expect(sizes.panel, name).toBeGreaterThan(1200);
      expect(sizes.table, `${name}: the table fills the panel`).toBeGreaterThanOrEqual(sizes.room - 3);
      expect(sizes.table, `${name}: wider than a single child may be`).toBeGreaterThan(38 * rem);
    }
    watch.assertClean();
  });

  test('panels-registry-04: a panel registered before the workspace restores its arrangement opens with its saved tab and field values', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => { window.__ws.open('lab.insights', { place: 'left', tab: 'parameters', pin: true }); });
    await frames(page, 3);
    const field = page.getByRole('spinbutton', { name: 'Sample size' });
    await field.fill('37');
    await field.press('Enter');
    expect(await page.evaluate(() => window.__settings.get('lab.insights.sample'))).toBe(37);
    const saved = await save(page);

    // The next visit installs the extension first, then the workspace restores what was saved.
    await visit(page, { saved, extension: true });
    expect(await placements(page)).toEqual({ insights: { dock: 'left', tab: 'Parameters', pinned: true, shown: true }, readout: null, sample: '37' });
    watch.assertClean();
  });

  test('panels-registry-05: two extension panels in different docks keep their places, pin and values through a visit without the extension', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => {
      window.__ws.open('lab.insights', { place: 'left', tab: 'parameters', pin: true });
      window.__ws.open('lab.readout', { place: 'right' });
    });
    await frames(page, 3);
    const field = page.getByRole('spinbutton', { name: 'Sample size' });
    await field.fill('83');
    await field.press('Enter');
    const before = await placements(page);
    expect(before).toEqual({
      insights: { dock: 'left', tab: 'Parameters', pinned: true, shown: true },
      readout: { dock: 'right', tab: null, pinned: false, shown: true },
      sample: '83',
    });
    const first = await save(page);

    // A visit without the extension shows neither, and what it saves keeps them.
    await visit(page, { saved: first });
    expect(await placements(page)).toEqual({ insights: null, readout: null, sample: null });
    const second = await save(page);
    await visit(page, { saved: second });
    expect(await placements(page)).toEqual({ insights: null, readout: null, sample: null });

    // The extension is installed while the workspace is shown: both panels come back as they were.
    await page.evaluate(() => window.__install());
    await frames(page, 4);
    expect(await placements(page)).toEqual(before);
    watch.assertClean();
  });

  test('panels-state-01: a panel closed on its second tab in the left dock opens again in the left dock, on its second tab', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => { window.__ws.open('lab.insights', { place: 'left' }); });
    await frames(page, 3);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Custom insights', exact: true }) });
    await panel.getByRole('tab', { name: 'Parameters', exact: true }).click();
    expect(await placements(page)).toMatchObject({ insights: { dock: 'left', tab: 'Parameters' } });
    await panel.getByRole('button', { name: 'Close Custom insights' }).click();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.__ws.isOpen('lab.insights'))).toBe(false);
    // Without a place or a tab: where it was, as it was.
    await page.evaluate(() => { window.__ws.open('lab.insights'); });
    await frames(page, 3);
    expect(await placements(page)).toMatchObject({ insights: { dock: 'left', tab: 'Parameters', shown: true } });
    watch.assertClean();
  });

  test('panels-state-03: a window position saved while a narrow workspace held the window in is the chosen position', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => { window.__ws.open('lab.readout', { place: 'float', x: 1000, y: 140, pin: true }); });
    await frames(page, 3);
    // Where the window lies in the workspace, and the position the arrangement keeps.
    const where = () => page.evaluate(() => {
      const box = window.__box.getBoundingClientRect();
      const frame = window.__ws.panel('lab.readout').closest('helios-window') ?? window.__ws.panel('lab.readout');
      const rect = frame.getBoundingClientRect();
      const kept = window.__ws.arrangement.panel('lab.readout');
      return { dock: window.__ws.arrangement.dockOf('lab.readout'), left: Math.round(rect.left - box.left), top: Math.round(rect.top - box.top), right: Math.round(rect.right - box.left), kept: [kept.x, kept.y] };
    });
    const wide = await where();
    expect(wide).toMatchObject({ dock: 'float', kept: [1000, 140] });
    expect(wide.right).toBeLessThanOrEqual(1300);

    // A narrower workspace moves it left; the arrangement keeps the place that was chosen.
    await page.evaluate(() => { window.__box.style.inlineSize = '900px'; });
    await expect.poll(async () => (await where()).right).toBeLessThanOrEqual(900);
    const narrow = await where();
    expect(narrow.left).toBeLessThan(wide.left);
    expect(narrow.top).toBe(wide.top);
    expect(narrow.kept).toEqual([1000, 140]);

    // Saved now, and shown again in a wide workspace: at the chosen place.
    const saved = await save(page);
    await visit(page, { saved, extension: true });
    expect(await where()).toEqual(wide);
    // And the narrow one gives it back when it grows.
    await page.evaluate(() => { window.__box.style.inlineSize = '900px'; });
    await expect.poll(async () => (await where()).right).toBeLessThanOrEqual(900);
    await page.evaluate(() => { window.__box.style.inlineSize = '1300px'; });
    await expect.poll(where).toEqual(wide);
    watch.assertClean();
  });
});
