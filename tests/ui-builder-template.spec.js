// The first small host on the new panel: the standalone template of
// helios-web-builder-skill, with only its imports changed
// (docs/ui/spec/17_phases_and_tasks.md, Phase 3, "Done when").
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

test.describe('the builder template on the new panel', () => {
  test('the template starts, and its panel is a new panel over the canvas', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1200, height: 760 });
    await page.goto('/tests/fixtures/ui-builder-template.html');
    await page.waitForFunction(() => ['Ready', 'Failed to load'].includes(document.querySelector('#viewer')?.dataset.status), null, { timeout: 60000 });
    expect(await page.locator('#viewer').getAttribute('data-status')).toBe('Ready');

    const panel = page.locator('helios-panel[data-panel-id="app-overview"]');
    await expect(panel).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(panel.locator('.app-stat strong')).toHaveText(['36', '48']);
    await expect(panel.locator('.app-panel__intro')).toContainText('uses a small generated network');

    const built = await page.evaluate(() => {
      const ui = window.heliosUI;
      const facade = window.heliosPanel;
      const workspace = ui.element;
      const root = window.helios.layers.root;
      const canvas = window.helios.layers.canvas;
      const box = (element) => {
        const rect = element.getBoundingClientRect();
        return [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)];
      };
      // The panel stands in the dock at the right.
      const frame = facade.element;
      const dock = frame.parentNode.parentNode;
      return {
        workspace: [workspace.localName, workspace.parentNode === root, ui.container === root, window.helios.layers.layers.get('standalone-ui') === workspace],
        fills: [box(workspace), box(root)],
        canvas: box(canvas),
        theme: [ui.theme, workspace.getAttribute('data-helios-theme')],
        layout: workspace.getAttribute('data-layout'),
        settings: ui.settings !== null && typeof ui.settings.get === 'function',
        frame: [dock.localName, dock === workspace.frame.docks.right, box(frame).slice(0, 3)],
        insets: window.helios._baseOverlayInsets,
        // One canvas toolbar: the workspace's. The one the engine made for `quickControls` gave way to it.
        toolbars: [document.querySelectorAll('.helios-quick-controls').length, ui.canvasToolbar === document.querySelector('.helios-quick-controls'), window.helios.quickControlsElement()],
        controlsBesidePanel: [...document.querySelectorAll('.helios-quick-controls [data-bar-item]')].filter((button) => button.getClientRects().length)
          .every((button) => button.getBoundingClientRect().right <= frame.getBoundingClientRect().left),
        // The class name `helios-ui-panel` of 0.12 is kept, on the new element: the one panel of the page has it.
        newPanel: [facade.element.localName, facade.element.constructor.name,
          [...document.querySelectorAll('.helios-ui-panel')].map((panel) => panel === facade.element)],
        engineKeepsItsOwn: window.helios.ui ?? null,
      };
    });
    expect(built).toEqual({
      workspace: ['helios-workspace', true, true, true],
      fills: [[0, 0, 1200, 760], [0, 0, 1200, 760]],
      canvas: [0, 0, 1200, 760],
      theme: ['dark', 'dark'],
      layout: 'desktop',
      settings: true,
      // In the dock at the right, 312 pixels wide.
      frame: ['helios-dock', true, [1200 - 312, 0, 312]],
      // The engine keeps its legend clear of the dock and of the column of the toolbar beside it: their widths, and 8 pixels.
      insets: { top: 8, right: 312 + 40 + 8, bottom: 0, left: 0 },
      toolbars: [1, true, null],
      controlsBesidePanel: true,
      newPanel: ['helios-panel', 'HeliosPanel', [true]],
      engineKeepsItsOwn: null,
    });

    if (process.env.UI_TEMPLATE_SHOT) await page.screenshot({ path: process.env.UI_TEMPLATE_SHOT });

    // Every part of the panel can be pressed where it starts.
    await page.getByRole('button', { name: 'Collapse Overview' }).click();
    await expect(panel.locator('.app-stats')).toBeHidden();
    await page.getByRole('button', { name: 'Expand Overview' }).click();
    await expect(panel.locator('.app-stats')).toBeVisible();

    // The panel is moved by its header: it is a floating one then, and the engine has its room back.
    const header = panel.locator('helios-panel-header');
    const at = await header.boundingBox();
    const frames = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.mouse.move(at.x + 80, at.y + at.height / 2);
    await page.mouse.down();
    await page.mouse.move(at.x + 72, at.y + at.height / 2 + 8, { steps: 3 });
    await frames();
    await page.mouse.move(at.x - 220, at.y + at.height / 2 + 120, { steps: 5 });
    await frames();
    await page.mouse.up();
    await frames();
    const moved = await header.boundingBox();
    expect(Math.round(moved.x - at.x)).toBe(-300);
    expect(Math.round(moved.y - at.y)).toBe(120);
    expect(await page.evaluate(() => [window.heliosUI.arrangement.dockOf('app-overview'), window.heliosPanel.element.parentNode.localName])).toEqual(['float', 'helios-window']);
    // The dock is empty: the engine has its room back, but for the column of the toolbar and the 8 pixels it keeps from the edge.
    await frames();
    expect(await page.evaluate(() => window.helios._baseOverlayInsets)).toEqual({ top: 8, right: 40 + 8, bottom: 0, left: 0 });

    // The canvas has the size it had.
    expect(await page.evaluate(() => {
      const rect = window.helios.layers.canvas.getBoundingClientRect();
      return [Math.round(rect.width), Math.round(rect.height)];
    })).toEqual([1200, 760]);

    // The template names two 0.12 options: each is read under its new name (`draggable`, `marks`) and says so once.
    expect(watch.warnings.filter((text) => text.includes('allowDrag'))).toHaveLength(1);
    expect(watch.warnings.filter((text) => text.includes('The option persistenceIndicators of HeliosUI'))).toHaveLength(1);
    watch.assertClean();
  });
});
