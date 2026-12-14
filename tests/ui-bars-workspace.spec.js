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

// Boxes measured from the top left corner of the canvas.
const boxes = (page) => page.evaluate(() => {
  const origin = document.getElementById('canvas').getBoundingClientRect();
  const { ui } = window.__ui;
  const bar = ui.canvasToolbar;
  const box = (element) => {
    if (!element || !element.getClientRects().length) return null;
    const rect = element.getBoundingClientRect();
    return { left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top, width: rect.width, height: rect.height };
  };
  return {
    canvas: { width: origin.width, height: origin.height },
    column: box(bar?.columnElement),
    joint: box(bar?.querySelector('.helios-canvas-toolbar__joint')),
    row: box(bar?.rowElement),
    dock: box(ui.element.frame.docks.right),
  };
});

test.describe('the canvas toolbar of a workspace over a real graph', () => {
  test('bars-canvas-10: beside a panel in the right dock the toolbar stands 8 pixels left of the dock, and the engine keeps clear of both', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const insets = () => page.evaluate(() => [window.__ui.ui.insets, window.__ui.helios._baseOverlayInsets]);

    // No dock: 8 pixels from the edges of the canvas.
    let at = await boxes(page);
    expect([at.joint.top, at.canvas.width - at.joint.right, at.joint.width, at.column.width]).toEqual([8, 8, 40, 40]);
    // The engine keeps its labels clear of the column.
    let [told, engine] = await insets();
    expect(told.right).toBe(40 + 8);
    expect(engine).toEqual(told);

    await page.evaluate(() => { window.__ui.ui.createPanel({ id: 'side', title: 'Side', dock: 'right', width: 322 }); });
    await expect.poll(async () => (await boxes(page)).dock?.width ?? 0).toBe(322);
    await frames(page);
    at = await boxes(page);
    expect(at.dock.left).toBe(at.canvas.width - 322);
    expect(at.dock.left - at.joint.right).toBe(8);
    expect(at.dock.left - at.column.right).toBe(8);
    // The row ends at the corner and starts no nearer than 20 pixels to the left edge.
    expect(at.row.right).toBe(at.joint.left);
    expect(at.row.left).toBeGreaterThanOrEqual(20);
    [told, engine] = await insets();
    expect(told.right).toBe(322 + 40 + 8);
    expect(engine).toEqual(told);

    // The panel leaves the dock: the toolbar is back at the edge.
    await page.evaluate(() => { window.__ui.ui.close('side'); });
    await expect.poll(async () => { const now = await boxes(page); return now.canvas.width - now.joint.right; }).toBe(8);
    await expect.poll(async () => (await insets())[0].right).toBe(48);
    watch.assertClean();
  });

  test('with reserveLegendSpace: false the engine keeps clear of the dock only', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { options: { toolbar: { reserveLegendSpace: false } } });
    expect(await page.evaluate(() => [window.__ui.ui.canvasToolbar.reserveLegendSpace, window.__ui.ui.canvasToolbar.reservedWidth])).toEqual([false, 0]);
    const free = await page.evaluate(() => window.__ui.ui.insets.right);
    await page.evaluate(() => { window.__ui.ui.createPanel({ id: 'side', title: 'Side', dock: 'right', width: 322 }); });
    await expect.poll(() => page.evaluate(() => window.__ui.ui.insets.right)).toBe(free + 322);
    // The option of the engine says the same through the interface.
    await open(page, { engine: { quickControls: { reserveLegendSpace: false } } });
    expect(await page.evaluate(() => [window.__ui.ui.canvasToolbar.reserveLegendSpace, window.__ui.ui.insets.right])).toEqual([false, free]);
    watch.assertClean();
  });

  test('bars-canvas-08: selecting three nodes shows "Inspect 3"; pressing it opens the Inspector; clearing the selection hides it', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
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

  test('the toolbar option: no corner, another zoom factor, tools of the host in the row', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { options: { toolbar: { corner: false, zoomFactor: 3, label: 'Graph tools' } } });
    const bar = page.locator('helios-workspace helios-canvas-toolbar');
    await expect(bar.locator('.helios-canvas-toolbar__corner')).toBeHidden();
    await expect(page.getByRole('toolbar', { name: 'Graph tools' }).first()).toBeVisible();
    const zoom = () => page.evaluate(() => window.__ui.helios.cameraPose().zoom);
    const before = await zoom();
    await bar.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(async () => (await zoom()) / before).toBeCloseTo(3, 5);

    // A tool the host registers shows in the toolbar, and acts on the instance.
    await page.evaluate(async () => {
      const { ui } = window.__ui;
      window.__ui.ran = [];
      ui.tools.set({ id: 'host.mark', group: 'select', label: 'Mark', icon: 'pin', run: (helios, event, context) => { window.__ui.ran.push([helios === window.__ui.helios, event.type, context.options.zoomFactor]); } });
      await ui.canvasToolbar.updateComplete;
    });
    await frames(page);
    await bar.getByRole('button', { name: 'Mark', exact: true }).click();
    expect(await page.evaluate(() => window.__ui.ran)).toEqual([[true, 'click', 3]]);
    watch.assertClean();
  });

  test('mountTools places the view tools in the host\'s own layout, acting on the same graph', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    await page.evaluate(async () => {
      const host = document.createElement('div');
      host.id = 'host-tools';
      document.body.append(host);
      const { ui } = window.__ui;
      window.__ui.mounted = ui.mountTools(host, { groups: ['view'], label: 'View', options: { zoomFactor: 2 } });
      await window.__ui.mounted.updateComplete;
    });
    await frames(page);
    const mounted = page.locator('#host-tools helios-toolbar');
    await expect(page.locator('#host-tools').getByRole('toolbar', { name: 'View' })).toBeVisible();
    expect(await mounted.locator('[data-bar-item]').evaluateAll((items) => items.filter((item) => item.getClientRects().length).map((item) => item.dataset.itemId)))
      .toEqual(['view.dimension', 'view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out']);
    const zoom = () => page.evaluate(() => window.__ui.helios.cameraPose().zoom);
    const before = await zoom();
    await mounted.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(async () => (await zoom()) / before).toBeCloseTo(2, 5);
    // Both toolbars show what the instance does.
    await mounted.getByRole('button', { name: 'Fit network', exact: true }).click();
    const pressed = await mounted.getByRole('button', { name: 'Fit network', exact: true }).getAttribute('aria-pressed');
    await expect(page.locator('helios-workspace helios-canvas-toolbar').getByRole('button', { name: 'Fit network', exact: true })).toHaveAttribute('aria-pressed', pressed);
    // The engine has no toolbar of its own beside these.
    expect(await page.evaluate(() => [document.querySelectorAll('helios-canvas-toolbar').length, window.__ui.helios.quickControlsElement()])).toEqual([1, null]);
    watch.assertClean();
  });

  test('a subclass registered as "canvas-toolbar" is the toolbar the workspace makes', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    const made = await page.evaluate(async () => {
      await window.__ui.create({}, { width: 900, height: 520 });
      const { lib, helios } = window.__ui;
      // A toolbar of the host: no corner, and the view tools without the dimension.
      class HostCanvasToolbar extends lib.HeliosCanvasToolbar {
        static tag = 'host-canvas-toolbar';
        connected() {
          super.connected();
          this.dataset.host = 'yes';
        }
      }
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.components.set('canvas-toolbar', HostCanvasToolbar);
      const ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop', registry, toolbar: { corner: false } });
      window.__ui.ui = ui;
      await ui.element.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const bar = ui.canvasToolbar;
      return {
        tag: bar.localName,
        isSubclass: bar instanceof HostCanvasToolbar && bar instanceof lib.HeliosCanvasToolbar,
        host: bar.dataset.host,
        aliases: [bar.classList.contains('helios-quick-controls'), bar.classList.contains('helios-canvas-toolbar'), bar.dataset.theme],
        corner: bar.corner,
        builtin: document.querySelectorAll('helios-canvas-toolbar').length,
        engine: helios.quickControlsElement(),
        insets: ui.insets.right,
      };
    });
    expect(made).toEqual({
      tag: 'host-canvas-toolbar',
      isSubclass: true,
      host: 'yes',
      aliases: [true, true, 'dark'],
      corner: false,
      builtin: 0,
      engine: null,
      insets: 48,
    });
    await expect(page.locator('host-canvas-toolbar').getByRole('button', { name: 'Zoom in', exact: true })).toBeVisible();
    watch.assertClean();
  });
});
