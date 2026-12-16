import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The canvas toolbar of a workspace over a real graph (08, section 5): the new `HeliosUI` over a Helios instance.
// The parts of the toolbar are tested in tests/ui-bars-canvas.spec.js, its tools in tests/ui-bars-builtin.spec.js.

const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

// A Helios instance, and an interface over it. `make` runs in the page before the interface is made and returns
// more options for it.
async function open(page, { engine = {}, options = {}, size = { width: 1300, height: 520 } } = {}) {
  // Wide enough for a dock of 322 pixels: in a narrower workspace a dock takes less.
  await page.setViewportSize({ width: 1400, height: 640 });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ([given, box, more]) => {
    await window.__ui.create(given, box);
    const { lib, helios } = window.__ui;
    window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', shortcuts: 'document', theme: 'dark', layout: 'desktop', ...more });
    await window.__ui.ui.element.updateComplete;
  }, [engine, size, options]);
  await frames(page);
}

test.describe('the canvas toolbar of a workspace over a real graph', () => {
  test('Move nodes respects cursor overrides and opt-out from initialization', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { engine: { interactionCursors: false } });
    const surface = page.locator('[data-helios-move-tool]');
    const node = await page.evaluate(() => {
      const h = window.__ui.helios;
      h.cameraControls({ autoFit: false, followTarget: false });
      h.stopCameraTransition();
      h.disableNodePicking();
      h.disableEdgePicking();
      h.editingTool('move-nodes');
      // The first node in the fixture ring is at (60, 0, 0).
      const m = h.renderer.camera.getUniforms().viewProjection;
      const rect = h.layers.canvas.getBoundingClientRect();
      const clip = i => 60 * m[i] + m[i + 12];
      return [rect.left + (1 + clip(0) / clip(3)) * rect.width / 2,
        rect.top + (1 - clip(1) / clip(3)) * rect.height / 2];
    });
    await page.mouse.move(...node);
    await frames(page);
    expect(await surface.evaluate(el => el.style.cursor)).toBe('');
    expect(await page.evaluate(() => window.__ui.helios._inspectorTracker == null)).toBe(true);
    await page.evaluate(() => { window.__ui.helios.interactionCursors(true); });
    await expect(surface).toHaveCSS('cursor', 'grab');
    await page.mouse.move(100, 100);
    await expect(surface).toHaveCSS('cursor', 'default');
    await page.evaluate(() => { window.__ui.helios.interactionCursors({ moveNodes: 'cell', hoverMoveNode: 'move' }); });
    await expect(surface).toHaveCSS('cursor', 'cell');
    await page.mouse.move(...node);
    await expect(surface).toHaveCSS('cursor', 'move');
    await page.evaluate(() => { window.__ui.helios.interactionCursors({ hoverMoveNode: false }); });
    expect(await surface.evaluate(el => el.style.cursor)).toBe('');
    watch.assertClean();
  });

  test('selecting nodes leaves the area below the pointer tool clear by default', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    await page.evaluate(() => window.__ui.helios.behavior.selection.selectNodes([0, 1, 2]));
    await frames(page);
    await expect(page.locator('helios-workspace .helios-canvas-toolbar__chip')).toBeHidden();
    expect(await page.evaluate(() => window.__ui.ui.canvasToolbar.chip)).toBe(false);
    watch.assertClean();
  });

  test('bars-canvas-08: the optional selection chip opens the Inspector and hides on clear', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { options: { toolbar: { chip: true } } });
    // The chip asks for the panel `inspect`: the built-in Inspector.
    const chip = page.locator('helios-workspace .helios-canvas-toolbar__chip');
    await expect(chip).toBeHidden();
    expect(await page.evaluate(() => window.__ui.ui.isOpen('inspect'))).toBe(false);

    await page.evaluate(() => {
      const selection = window.__ui.helios.behavior.selection;
      for (const index of [0, 1, 2]) selection.setNodeSelected(index, true);
    });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('Inspect 3');
    await expect(page.getByRole('button', { name: 'Inspect 3' })).toBeVisible();

    await chip.click();
    await expect.poll(() => page.evaluate(() => window.__ui.ui.isOpen('inspect'))).toBe(true);
    await expect(page.locator('helios-panel[panel-id="inspect"]')).toBeVisible();

    await page.evaluate(() => { window.__ui.helios.behavior.selection.clearSelection(); });
    await expect(chip).toBeHidden();
    watch.assertClean();
  });

  test('bars-canvas-03: choosing 3D in the toolbar turns the Scene panel\'s switch on, marks it changed and leaves a change to keep; the switch returns the button, and the mark forgets the choice', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 760 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(async () => {
      await window.__ui.create({}, { width: 1300, height: 640 });
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({
        helios, preset: 'studio', layout: 'desktop', documents: { catalog: new lib.MemoryCatalog(), draftDelay: 60, confirmLeave: false },
      });
      window.__ui.ui = ui;
      await ui.ready;
      ui.open('scene');
      await ui.panel('scene').updateComplete;
    });
    await frames(page);
    // The open panel is a change of the arrangement: saved, so that what follows is the change of the dimension.
    await page.evaluate(() => window.__ui.ui.documents.save());
    await expect.poll(() => page.evaluate(() => window.__ui.ui.documents.changed)).toBe(false);
    const bar = page.locator('helios-workspace helios-canvas-toolbar');
    const panel = page.locator('helios-panel[panel-id="scene"]');
    const dimension = panel.getByRole('switch', { name: /^Dimension/ });
    // [the engine, the mark of the row, whether the document has a change to keep]
    const read = () => page.evaluate(() => {
      const { helios, ui } = window.__ui;
      const row = document.querySelector('helios-panel[panel-id="scene"] .helios-mode-switch').closest('helios-setting-row');
      return [helios.mode(), row.markElement.state, ui.documents.changed];
    });
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    expect(await read()).toEqual(['2d', 'default', false]);

    await bar.getByRole('button', { name: 'Dimension: 2D', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '3D', exact: true }).click();
    await expect(bar.getByRole('button', { name: 'Dimension: 3D', exact: true })).toBeVisible();
    await expect(dimension).toHaveAttribute('aria-checked', 'true');
    await expect.poll(read).toEqual(['3d', 'changed', true]);
    await expect(dimension).not.toHaveAttribute('aria-busy', 'true');

    // Back in the panel: the button follows. The mark stays, since a mark shows a choice and not a difference
    // (04, section 5, rule 1): 2D was chosen. The reset of the mark (its menu item) forgets the choice and leaves the view as it is.
    await dimension.click();
    await expect(bar.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    await expect(dimension).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await read()).slice(0, 2)).toEqual(['2d', 'changed']);
    await page.evaluate(() => {
      document.querySelector('helios-panel[panel-id="scene"] .helios-mode-switch').closest('helios-setting-row').markElement.restore();
    });
    await expect.poll(async () => (await read()).slice(0, 2)).toEqual(['2d', 'default']);
    await expect(bar.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    watch.assertClean();
  });
});
