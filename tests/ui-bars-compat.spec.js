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

test.describe('the quickControls option of the engine', () => {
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
