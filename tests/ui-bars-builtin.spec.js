// The built-in tools with a real Helios instance: docs/ui/spec/08_bars_and_tools.md, section 4.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// The states fixture has a Helios instance and a settings store over its states. A scope beside it holds two
// toolbars as the canvas has them: the row of the edit and pointer tools, and the column of the view.
async function openTools(page, query = 'renderer=webgl') {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`/tests/fixtures/ui-states.html?${query}`);
  await page.waitForFunction(() => window.__ui?.error || window.__ui?.view, null, { timeout: 30000 });
  expect(await page.evaluate(() => window.__ui.error ?? null)).toBeNull();
  await page.evaluate(async () => {
    const { lib, helios, settings } = window.__ui;
    const scope = new lib.HeliosScope();
    Object.assign(scope, { helios, settings, theme: 'dark' });
    scope.id = 'tools';
    // As over a canvas: the row to the left, the column at the right end.
    Object.assign(scope.style, { display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', inlineSize: '600px' });
    const row = lib.createElement(document, lib.HeliosToolbar, { tools: 'edit select', label: 'Edit and select', material: 'solid' });
    const column = lib.createElement(document, lib.HeliosToolbar, { tools: 'view', label: 'View', orientation: 'vertical', material: 'solid' });
    scope.append(row, column);
    document.getElementById('stage').prepend(scope);
    Object.assign(window.__ui, { tools: scope, row, column });
    await row.updateComplete;
    await column.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

// The names of the buttons a toolbar shows, and the pressed one of the pointer set.
const shown = (page, bar) => page.evaluate((bar) => [...window.__ui[bar].querySelectorAll('[data-bar-item]')]
  .filter((item) => !item.hidden && !item.hasAttribute('data-bar-more')).map((item) => item.getAttribute('aria-label')), bar);
const pressed = (page) => page.evaluate(() => [...window.__ui.row.querySelectorAll('[data-bar-item][aria-pressed="true"]')].map((item) => item.dataset.itemId));
const engine = (page) => page.evaluate(() => {
  const { helios } = window.__ui;
  return { tool: helios.editingTool(), area: helios.behavior.selection.areaTool(), removes: helios.editingToolRemoves() };
});

// In these tests no function given to page.evaluate returns the Helios instance: its methods are chainable, and
// sending the instance back to the test overflows the protocol of WebKit.
test.describe('the built-in tools with a Helios instance', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1100, height: 800 });
  });
  test.afterEach(() => watch.assertClean());

  test('bars-builtin-02, -03: the pointer set follows the instance; the edit tools appear with editing, Delete selection with a selection', async ({ page }) => {
    await openTools(page);
    const row = page.locator('#tools helios-toolbar').first();
    // Editing is off: the row has the pointer set without the add tools.
    expect(await shown(page, 'row')).toEqual(['Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
    expect(await pressed(page)).toEqual(['select.pointer']);
    await row.getByRole('button', { name: 'Lasso', exact: true }).click();
    expect(await engine(page)).toEqual({ tool: 'pointer', area: 'lasso', removes: false });
    await frames(page);
    expect(await pressed(page)).toEqual(['select.lasso']);
    await row.getByRole('button', { name: 'Move nodes', exact: true }).click();
    expect(await engine(page)).toEqual({ tool: 'move-nodes', area: 'off', removes: false });
    await frames(page);
    expect(await pressed(page)).toEqual(['select.move']);
    // Editing is turned on: the add tools appear, and the buttons that were there are the same elements.
    const kept = await page.evaluate(async () => {
      const { helios, row } = window.__ui;
      const before = row.toolElement('select.pointer');
      helios.editing(true);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return row.toolElement('select.pointer') === before;
    });
    expect(kept).toBe(true);
    expect(await shown(page, 'row')).toEqual(['Add node', 'Add edge', 'Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
    await row.getByRole('button', { name: 'Rectangle', exact: true }).click();
    await row.getByRole('button', { name: 'Add node', exact: true }).click();
    expect(await engine(page)).toEqual({ tool: 'add-node', area: 'off', removes: false });
    await frames(page);
    expect(await pressed(page)).toEqual(['edit.add-node']);
    // The tool the old quick controls show is the same one.
    expect(await page.evaluate(() => document.querySelector('[data-helios-quick-control="add-node"]')?.getAttribute('aria-pressed') ?? null)).toBe('true');
    // A tool that is hidden now has its 0.12 name too: "Delete selection" shows itself with a selection.
    expect(await page.evaluate(() => {
      const remove = document.querySelector('[data-helios-quick-control="delete-selection"]');
      return remove ? [remove.dataset.itemId, remove.hidden] : null;
    })).toEqual(['edit.delete', true]);
    // Escape returns to the pointer, and the set follows the instance.
    await page.keyboard.press('Escape');
    expect(await engine(page)).toEqual({ tool: 'pointer', area: 'off', removes: false });
    await frames(page);
    expect(await pressed(page)).toEqual(['select.pointer']);
    // A tool chosen in code, and one chosen with the old quick controls.
    await page.evaluate(() => { window.__ui.helios.editingTool('add-edge'); });
    await frames(page);
    expect(await pressed(page)).toEqual(['edit.add-edge']);
    await expect(row.getByRole('button', { name: 'Add edge', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // Editing is turned off while an add tool is chosen: the instance returns to the pointer and the add tools go.
    await page.evaluate(() => { window.__ui.helios.editing(false); });
    await frames(page, 3);
    expect(await engine(page)).toEqual({ tool: 'pointer', area: 'off', removes: false });
    expect(await shown(page, 'row')).toEqual(['Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
    expect(await pressed(page)).toEqual(['select.pointer']);
    // Delete selection: only with editing and a selection.
    await page.evaluate(() => { const { helios } = window.__ui; helios.editing(true); helios.behavior.selection.selectNodes([0, 1]); });
    await frames(page, 3);
    expect(await shown(page, 'row')).toEqual(['Delete selection', 'Add node', 'Add edge', 'Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
    const before = await page.evaluate(() => window.__ui.helios.network.nodeCount);
    await row.getByRole('button', { name: 'Delete selection', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.network.nodeCount)).toBe(before - 2);
    await frames(page, 3);
    expect(await shown(page, 'row')).toEqual(['Add node', 'Add edge', 'Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
  });

  test('in a workspace the tools run its commands, and Escape and Delete act on the graph', async ({ page }) => {
    await openTools(page);
    // An interface over the instance, heard in the whole page; the two toolbars stand in a scope that has what the
    // workspace has, as tools mounted outside it do.
    await page.evaluate(async () => {
      const { lib, helios, tools } = window.__ui;
      // The only interface of the page: the fixture's instance is made without one, so no other hears the keys.
      const ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', shortcuts: 'document', theme: 'dark' });
      const seen = [];
      for (const id of ['view.fit', 'view.zoom-in', 'view.layout-toggle', 'view.dimension', 'selection.delete', 'selection.clear']) {
        const builtin = ui.commands.get(id);
        ui.commands.set({ ...builtin, run: (argument) => {
          seen.push([id, typeof argument === 'string' ? argument : (argument?.source?.localName ?? argument?.type ?? null), argument?.options?.zoomFactor ?? null]);
          return builtin.run(argument);
        } });
      }
      Object.assign(tools, { commands: ui.commands, shortcuts: ui.shortcuts, capabilities: ui.capabilities, settings: ui.element.store });
      Object.assign(window.__ui, { interface: ui, seen });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const seen = () => page.evaluate(() => window.__ui.seen.splice(0));
    const column = page.locator('#tools helios-toolbar').nth(1);
    const row = page.locator('#tools helios-toolbar').first();
    expect(await page.evaluate(() => window.__ui.lib.contextOf(window.__ui.column, 'commands') === window.__ui.interface.commands)).toBe(true);

    // Fit, zoom and the layout: the tools run the commands, with the options of their toolbar.
    const fit = column.getByRole('button', { name: 'Fit network', exact: true });
    const before = await page.evaluate(() => window.__ui.helios.cameraControls().autoFit);
    await fit.click();
    expect(await page.evaluate(() => window.__ui.helios.cameraControls().autoFit)).toBe(!before);
    await page.evaluate(() => { window.__ui.column.options = { zoomFactor: 2 }; });
    await frames(page);
    const zoom = () => page.evaluate(() => window.__ui.helios.cameraPose().zoom);
    const start = await zoom();
    await column.getByRole('button', { name: 'Zoom in', exact: true }).click();
    expect((await zoom()) / start).toBeCloseTo(2, 6);
    await column.getByRole('button', { name: 'Pause layout', exact: true }).click();
    await expect(column.getByRole('button', { name: 'Run layout', exact: true })).toBeVisible();
    expect(await seen()).toEqual([['view.fit', 'helios-toolbar', null], ['view.zoom-in', 'helios-toolbar', 2], ['view.layout-toggle', 'helios-toolbar', 2]]);
    // From code: the default factor, and the layout again.
    expect(await page.evaluate(() => window.__ui.interface.commands.run('view.zoom-out', { factor: 2 }))).toBe(true);
    expect((await zoom()) / start).toBeCloseTo(1, 6);
    await page.evaluate(() => window.__ui.interface.commands.run('view.layout-toggle'));
    await expect(column.getByRole('button', { name: 'Pause layout', exact: true })).toBeVisible();
    await seen();

    // The dimension: the tool's choice goes through the command, and a switch from code shows on the tool.
    await column.getByRole('button', { name: 'Dimension: 2D', exact: true }).click();
    await page.getByRole('menuitemradio', { name: '3D', exact: true }).click();
    const three = column.getByRole('button', { name: 'Dimension: 3D', exact: true });
    await expect(three).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe('3d');
    await expect(three).not.toHaveAttribute('aria-busy', 'true');
    expect(await seen()).toEqual([['view.dimension', '3d', null]]);
    expect(await page.evaluate(() => window.__ui.settings.status('scene.dimension').state)).not.toBe('default');
    expect(await page.evaluate(() => window.__ui.interface.commands.run('view.dimension', '2d'))).toBe(true);
    await expect(column.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.__ui.helios.mode())).toBe('2d');
    await seen();

    // Escape clears the selection with the focus on the graph; with nothing selected the key is left alone.
    const selection = () => page.evaluate(() => {
      const { state } = window.__ui.helios.behavior.selection;
      return [state.selectedNodes.size, state.selectedEdges.size, window.__ui.helios.network.nodeCount];
    });
    // (The pointer leaves the tools first: Escape would hide a tooltip that is shown before anything else.)
    await page.mouse.move(2, 2);
    await page.evaluate(() => {
      window.__ui.keys = [];
      document.addEventListener('keydown', (event) => window.__ui.keys.push([event.key, event.defaultPrevented, document.activeElement?.localName ?? null]));
      document.activeElement?.blur();
      window.__ui.helios.behavior.selection.selectNodes([0, 1, 2]);
    });
    const count = (await selection())[2];
    expect(await selection()).toEqual([3, 0, count]);
    await frames(page, 3);
    // Delete needs editing: without it the key is left alone, and nothing is removed.
    expect(await page.evaluate(() => [window.__ui.interface.commands.enabled('selection.clear'), window.__ui.interface.commands.enabled('selection.delete')])).toEqual([true, false]);
    await page.keyboard.press('Delete');
    await frames(page);
    expect(await selection()).toEqual([3, 0, count]);
    await page.keyboard.press('Escape');
    await frames(page);
    expect(await selection()).toEqual([0, 0, count]);
    await page.keyboard.press('Escape');
    await frames(page);
    expect(await page.evaluate(() => window.__ui.keys.splice(0))).toEqual([['Delete', false, 'body'], ['Escape', true, 'body'], ['Escape', false, 'body']]);
    expect(await seen()).toEqual([['selection.clear', 'keydown', null]]);

    // With editing on, Delete removes the selection; the tool Delete selection runs the same command.
    await page.evaluate(() => { window.__ui.helios.editing(true); window.__ui.helios.behavior.selection.selectNodes([0, 1]); });
    await frames(page, 3);
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await selection())[2]).toBe(count - 2);
    await page.evaluate(() => { window.__ui.helios.behavior.selection.selectNodes([5]); });
    await row.getByRole('button', { name: 'Delete selection', exact: true }).click();
    await expect.poll(async () => (await selection())[2]).toBe(count - 3);
    expect(await seen()).toEqual([['selection.delete', 'keydown', null], ['selection.delete', 'helios-toolbar', null]]);

    // Above 50 elements the workspace asks first, in a dialog of its own.
    const many = await page.evaluate(() => {
      const { helios } = window.__ui;
      const ids = [];
      for (let index = 0; index < 60; index += 1) ids.push(helios.addNode({ position: [index * 4, 0] }));
      helios.behavior.selection.selectNodes(ids);
      return helios.network.nodeCount;
    });
    await frames(page, 3);
    await page.evaluate(() => { document.activeElement?.blur(); });
    await page.keyboard.press('Delete');
    const dialog = page.locator('helios-workspace helios-dialog');
    await expect(dialog.getByRole('heading', { name: 'Delete selection', exact: true })).toBeVisible();
    await expect(dialog).toContainText('Delete the selected 60 nodes?');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect((await selection())[2]).toBe(many);
    await page.evaluate(() => { document.activeElement?.blur(); });
    await page.keyboard.press('Delete');
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(async () => (await selection())[2]).toBe(many - 60);
  });
});
