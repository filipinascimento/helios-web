import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The `quickControls` option of the engine makes the canvas toolbar of the interface library (08, section 9.1).
// The toolbar itself is tested in tests/ui-bars-canvas.spec.js; here it is the engine that mounts it, over a real
// graph, under its 0.12 names.

const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function open(page, options = {}, size = undefined) {
  if (!page.url().includes('/tests/fixtures/ui-engine.html')) {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
  }
  await page.evaluate(async ([given, box]) => { await window.__ui.create(given, box); }, [options, size]);
  await frames(page);
}

// The tools that show, by their 0.12 name (a tool 0.12 did not have: by its id).
const shown = (page) => page.evaluate(() => [...document.querySelectorAll('.helios-quick-controls [data-bar-item]')]
  .filter((item) => item.getClientRects().length)
  .map((item) => item.dataset.heliosQuickControl ?? item.dataset.itemId));

// Where the parts stand, measured from the edges of the canvas.
const place = (page) => page.evaluate(() => {
  const canvas = document.getElementById('canvas').getBoundingClientRect();
  const bar = document.querySelector('.helios-quick-controls');
  const column = bar.querySelector('.helios-canvas-toolbar__column').getBoundingClientRect();
  const joint = bar.querySelector('.helios-canvas-toolbar__joint').getBoundingClientRect();
  const tool = bar.querySelector('[data-helios-quick-control="auto-fit"]').getBoundingClientRect();
  return {
    top: joint.top - canvas.top,
    right: canvas.right - joint.right,
    column: column.width,
    tool: [tool.width, tool.height],
  };
});

const COLUMN = ['view.dimension', 'auto-fit', 'layout', 'zoom-in', 'zoom-out'];

test.describe('the quickControls option of the engine', () => {
  test('bars-compat-01: quickControls: false gives no toolbar and keeps no room for one', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { quickControls: false });
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      return {
        toolbars: document.querySelectorAll('.helios-quick-controls, helios-canvas-toolbar').length,
        canvasToolbar: helios.quickControlsElement(),
        enabled: helios.quickControls().enabled,
        insets: helios.overlayInsets(),
      };
    })).toEqual({ toolbars: 0, canvasToolbar: null, enabled: false, insets: { top: 0, right: 0, bottom: 0, left: 0 } });

    // With every group off there is no toolbar either, as in 0.12.
    await open(page, { quickControls: { autoFit: false, layout: false, zoom: false } });
    expect(await page.locator('.helios-quick-controls').count()).toBe(0);
    expect(await page.evaluate(() => window.__ui.helios.quickControls().enabled)).toBe(false);
    watch.assertClean();
  });

  test('bars-compat-02: the parts of the option say which tools the toolbar has', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    expect(await shown(page)).toEqual(['move-nodes', 'pointer', 'helios', ...COLUMN]);
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      const bar = document.querySelector('.helios-quick-controls');
      return [bar.localName, bar === helios.quickControlsElement(), bar.closest('.helios-root') === helios.layers.root];
    })).toEqual(['helios-canvas-toolbar', true, true]);

    await open(page, { quickControls: { zoom: false } });
    expect(await shown(page)).toEqual(['move-nodes', 'pointer', 'helios', 'view.dimension', 'auto-fit', 'layout']);

    await open(page, { quickControls: { autoFit: false } });
    expect(await shown(page)).toEqual(['move-nodes', 'pointer', 'helios', 'view.dimension', 'layout', 'zoom-in', 'zoom-out']);

    // `fit` is the same part under its other name.
    await open(page, { quickControls: { fit: false, layout: false } });
    expect(await shown(page)).toEqual(['move-nodes', 'pointer', 'helios', 'view.dimension', 'zoom-in', 'zoom-out']);

    await open(page, { quickControls: { areaSelection: true } });
    expect(await shown(page)).toEqual(['lasso', 'rectangle', 'move-nodes', 'pointer', 'helios', ...COLUMN]);

    // The edit tools come with editing, and the removal with a selection.
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    await expect.poll(() => shown(page)).toEqual(['add-node', 'add-edge', 'lasso', 'rectangle', 'move-nodes', 'pointer', 'helios', ...COLUMN]);
    await page.evaluate(() => { window.__ui.helios.behavior.selection.setNodeSelected(0, true); });
    await expect.poll(() => shown(page)).toEqual(['delete-selection', 'add-node', 'add-edge', 'lasso', 'rectangle', 'move-nodes', 'pointer', 'helios', ...COLUMN]);
    watch.assertClean();
  });

  test('bars-compat-03: --helios-quick-size, buttonSize and margin size and place the toolbar', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    // The tools of the theme, in a frame as wide as the corner, 8 pixels from the edges.
    expect(await place(page)).toEqual({ top: 8, right: 8, column: 40, tool: [35, 35] });

    await page.addStyleTag({ content: '#canvas { --helios-quick-size: 44px; }' });
    await expect.poll(() => place(page)).toEqual({ top: 8, right: 8, column: 48, tool: [44, 44] });
    // The engine keeps as much room as the column takes.
    await expect.poll(() => page.evaluate(() => window.__ui.helios.overlayInsets().right)).toBe(48 + 8);
    await page.evaluate(() => { document.querySelector('style:last-of-type').remove(); });

    await open(page, { quickControls: { buttonSize: 40 } });
    expect(await place(page)).toEqual({ top: 8, right: 8, column: 44, tool: [40, 40] });

    await open(page, { quickControls: { margin: 16 } });
    expect(await place(page)).toEqual({ top: 16, right: 16, column: 40, tool: [35, 35] });
    expect(await page.evaluate(() => window.__ui.helios.overlayInsets().right)).toBe(40 + 16);

    // The distance between the tools is the toolbar's own: `gap` says so once, and changes nothing.
    expect(watch.warnings.filter((text) => text.includes('quickControls.gap'))).toEqual([]);
    await open(page, { quickControls: { gap: 12 } });
    await open(page, { quickControls: { gap: 2 } });
    expect(await place(page)).toEqual({ top: 8, right: 8, column: 40, tool: [35, 35] });
    expect(watch.warnings.filter((text) => text.includes('quickControls.gap'))).toHaveLength(1);
    watch.assertClean();
  });

  test('the 0.12 names reach the toolbar: its class, its theme and its tools', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { quickControls: { theme: 'light', zoomFactor: 2 } });
    const bar = page.locator('.helios-quick-controls');
    const read = () => page.evaluate(() => {
      const root = document.querySelector('.helios-quick-controls');
      // The frame of the column carries the material of the toolbar.
      const [r, g, b] = getComputedStyle(root.querySelector('.helios-canvas-toolbar__joint')).backgroundColor.match(/[\d.]+/g).map(Number);
      return { theme: root.dataset.theme, scope: root.closest('[data-helios-theme]').dataset.heliosTheme, lightMaterial: (r + g + b) / 3 > 128 };
    });
    expect(await read()).toEqual({ theme: 'light', scope: 'light', lightMaterial: true });

    // A press of a tool under its 0.12 name does what the tool does.
    const zoom = () => page.evaluate(() => window.__ui.helios.renderer.camera.zoom);
    const before = await zoom();
    await bar.locator('[data-helios-quick-control="zoom-in"]').click();
    await expect.poll(zoom).toBeCloseTo(before * 2, 4);
    await bar.locator('[data-helios-quick-control="zoom-out"]').click();
    await expect.poll(zoom).toBeCloseTo(before, 4);

    // The pointer tools are one choice.
    await bar.locator('[data-helios-quick-control="move-nodes"]').click();
    await expect(bar.locator('[data-helios-quick-control="move-nodes"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(bar.locator('[data-helios-quick-control="pointer"]')).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => window.__ui.helios.editingTool())).toBe('move-nodes');

    // The corner opens the links of the project.
    await bar.locator('[data-helios-quick-control="helios"]').click();
    const links = page.getByRole('navigation', { name: 'Helios Web links' });
    await expect(links).toBeVisible();
    expect(await links.locator('a').evaluateAll((all) => all.every((link) => link.target === '_blank' && link.rel.includes('noopener') && link.href.startsWith('https://')))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(links).toHaveCount(0);

    await open(page, { quickControls: { theme: 'dark' } });
    expect(await read()).toEqual({ theme: 'dark', scope: 'dark', lightMaterial: false });
    // Without the option the toolbar has the theme the instance starts with.
    await open(page, { theme: 'dark' });
    expect(await read()).toEqual({ theme: 'dark', scope: 'dark', lightMaterial: false });
    watch.assertClean();
  });

  test('the toolbar of the engine asks before every removal, as 0.12 did', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const asked = [];
    let answer = false;
    page.on('dialog', (dialog) => {
      asked.push([dialog.type(), dialog.message()]);
      if (answer) dialog.accept(); else dialog.dismiss();
    });
    const nodes = () => page.evaluate(() => window.__ui.helios.network.nodeCount);
    const before = await nodes();
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.editing(true);
      helios.behavior.selection.setNodeSelected(0, true);
    });
    const remove = page.locator('.helios-quick-controls [data-helios-quick-control="delete-selection"]');
    await expect(remove).toBeVisible();
    await remove.click();
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0][0]).toBe('confirm');
    expect(asked[0][1]).toContain('1 node');
    expect(await nodes()).toBe(before);

    answer = true;
    await remove.click();
    await expect.poll(nodes).toBe(before - 1);
    expect(asked).toHaveLength(2);
    // Nothing is selected: the tool leaves.
    await expect(remove).toBeHidden();
    watch.assertClean();
  });

  test('the engine keeps its labels clear of the column, and the toolbar clear of what the host puts over the canvas', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const insets = () => page.evaluate(() => window.__ui.helios.overlayInsets());
    // The column, and the 8 pixels it keeps from the edge.
    expect(await insets()).toEqual({ top: 0, right: 48, bottom: 0, left: 0 });

    // What a host covers at the edges moves the toolbar.
    await page.evaluate(() => { window.__ui.helios.overlayInsets({ top: 20, right: 100 }); });
    await expect.poll(() => place(page)).toEqual({ top: 28, right: 108, column: 40, tool: [35, 35] });
    await page.evaluate(() => { window.__ui.helios.overlayInsets({ top: 0, right: 0 }); });
    await expect.poll(() => place(page)).toEqual({ top: 8, right: 8, column: 40, tool: [35, 35] });

    // The canvas toolbar is the host's to set.
    await page.evaluate(async () => {
      const bar = window.__ui.helios.quickControlsElement();
      bar.corner = false;
      await bar.updateComplete;
    });
    expect(await shown(page)).toEqual(['move-nodes', 'pointer', ...COLUMN]);

    await open(page, { quickControls: { legendOffset: 10 } });
    expect(await insets()).toEqual({ top: 0, right: 58, bottom: 0, left: 0 });

    await open(page, { quickControls: { reserveLegendSpace: false } });
    expect(await insets()).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(await place(page)).toEqual({ top: 8, right: 8, column: 40, tool: [35, 35] });
    watch.assertClean();
  });

  test('one toolbar over a canvas: that of an interface takes the place of the engine\'s, and gives it back', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { quickControls: { zoom: false, zoomFactor: 2 } });
    const state = () => page.evaluate(() => {
      const { helios } = window.__ui;
      const bars = [...document.querySelectorAll('.helios-quick-controls')];
      return {
        count: bars.length,
        inWorkspace: bars.map((bar) => Boolean(bar.closest('helios-workspace'))),
        engine: helios.quickControlsElement() === null ? null : 'engine',
        layer: helios.layers.layers.has('quick-controls'),
      };
    });
    expect(await state()).toEqual({ count: 1, inWorkspace: [false], engine: 'engine', layer: true });

    // The interface reads the option of the engine: no zoom tools, and its factor.
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop' });
      await window.__ui.ui.element.updateComplete;
    });
    await frames(page);
    expect(await state()).toEqual({ count: 1, inWorkspace: [true], engine: null, layer: false });
    expect(await page.evaluate(() => {
      const bar = window.__ui.ui.canvasToolbar;
      return [bar === document.querySelector('.helios-quick-controls'), bar.zoomFactor, bar.reserveLegendSpace];
    })).toEqual([true, 2, true]);
    expect((await shown(page)).filter((name) => name.startsWith('zoom'))).toEqual([]);
    expect(await shown(page)).toContain('auto-fit');

    // The interface leaves: the engine has its toolbar again.
    await page.evaluate(() => { window.__ui.ui.destroy(); });
    await frames(page);
    expect(await state()).toEqual({ count: 1, inWorkspace: [false], engine: 'engine', layer: true });
    expect((await shown(page)).filter((name) => name.startsWith('zoom'))).toEqual([]);

    // An interface without a toolbar leaves the engine's where it is.
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop', toolbar: false });
      await window.__ui.ui.element.updateComplete;
    });
    await frames(page);
    expect(await state()).toEqual({ count: 1, inWorkspace: [false], engine: 'engine', layer: true });
    expect(await page.evaluate(() => window.__ui.ui.canvasToolbar)).toBe(null);
    await page.evaluate(() => { window.__ui.ui.destroy(); });

    // A host that draws its own tools takes the toolbar away, and has it back when everyone released it.
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      const count = () => document.querySelectorAll('.helios-quick-controls').length;
      const first = helios.suspendQuickControls();
      const second = helios.suspendQuickControls();
      const taken = [count(), helios.quickControlsElement(), helios.overlayInsets().right];
      first();
      const stillTaken = count();
      second();
      second();
      return { taken, stillTaken, back: count(), layer: helios.layers.layers.has('quick-controls') };
    })).toEqual({ taken: [0, null, 0], stillTaken: 0, back: 1, layer: true });

    // No toolbar in the option: the interface has none either.
    await open(page, { quickControls: false });
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop' });
      await window.__ui.ui.element.updateComplete;
    });
    await frames(page);
    expect(await state()).toEqual({ count: 0, inWorkspace: [], engine: null, layer: false });
    expect(await page.evaluate(() => window.__ui.ui.canvasToolbar)).toBe(null);
    // The host asks for one all the same.
    await page.evaluate(() => { window.__ui.ui.destroy(); });
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop', toolbar: { corner: false } });
      await window.__ui.ui.element.updateComplete;
    });
    await frames(page);
    expect(await state()).toEqual({ count: 1, inWorkspace: [true], engine: null, layer: false });
    expect(await shown(page)).not.toContain('helios');
    await page.evaluate(() => { window.__ui.ui.destroy(); });
    watch.assertClean();
  });
});
