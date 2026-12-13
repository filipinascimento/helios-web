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

  test('bars-builtin-06: with Shift held the add tools show the minus badge where the plus was', async ({ page }) => {
    await openTools(page);
    await page.evaluate(() => { window.__ui.helios.editing(true); });
    await frames(page, 3);
    const row = page.locator('#tools helios-toolbar').first();
    // The badge of a tool's icon: what is drawn after the glyph. Its horizontal stroke is the anchor.
    const badge = (id) => page.evaluate((id) => {
      const data = window.__ui.row.toolElement(id).querySelector('svg path').getAttribute('d');
      const at = data.lastIndexOf('M14.5 18h7');
      return { glyph: data.slice(0, at), badge: data.slice(at) };
    }, id);
    for (const [id, add, remove] of [['edit.add-node', 'Add node', 'Remove node'], ['edit.add-edge', 'Add edge', 'Remove edge']]) {
      await row.getByRole('button', { name: add, exact: true }).click();
      await frames(page);
      const plus = await badge(id);
      const canvas = await page.locator('#canvas canvas').first().boundingBox();
      await page.mouse.move(canvas.x + 40, canvas.y + 40);
      await page.keyboard.down('Shift');
      await expect(row.getByRole('button', { name: remove, exact: true })).toHaveAttribute('aria-pressed', 'true');
      expect((await engine(page)).removes).toBe(true);
      const minus = await badge(id);
      // The same glyph, and a badge that starts at the same place: the plus without its vertical stroke.
      expect(plus.badge).toBe('M14.5 18h7M18 14.5v7');
      expect(minus).toEqual({ glyph: plus.glyph, badge: 'M14.5 18h7' });
      // The other add tool keeps its plus.
      const other = id === 'edit.add-node' ? 'Add edge' : 'Add node';
      await expect(row.getByRole('button', { name: other, exact: true })).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.up('Shift');
      await expect(row.getByRole('button', { name: add, exact: true })).toHaveAttribute('aria-pressed', 'true');
      // The button is the same element through it all.
      expect(await page.evaluate((id) => window.__ui.row.toolElement(id).isConnected, id)).toBe(true);
    }
    // The tooltip of the chosen edge tool says how to draw one.
    expect(await page.evaluate(() => window.__ui.row.toolElement('edit.add-edge').hint)).toBe('Drag from the source node to the target (hold Shift and click to remove an edge)');
    expect(await page.evaluate(() => window.__ui.row.toolElement('edit.add-node').hint)).toBe('Add node (hold Shift to remove)');
    expect(await page.evaluate(() => window.__ui.row.toolElement('select.move').hint)).toBe('Move nodes (hold Alt or Option when releasing to pin)');
  });

  for (const mode of ['2d', '3d']) {
    test(`bars-builtin-04: zoom in then zoom out returns to the same pose in ${mode}; fit follows the instance`, async ({ page }) => {
      await openTools(page, `renderer=webgl&mode=${mode}`);
      const column = page.locator('#tools helios-toolbar').nth(1);
      const fit = column.getByRole('button', { name: 'Fit network', exact: true });
      await expect(fit).toHaveAttribute('aria-pressed', 'true');
      // A panned view, so that the centre is not the origin.
      await page.evaluate((mode) => {
        const { helios } = window.__ui;
        helios.cameraControls({ autoFit: false });
        if (mode === '2d') {
          const pose = helios.cameraPose();
          helios.setCameraPose({ pan2D: [pose.pan2D[0] + 30, pose.pan2D[1] - 20, pose.pan2D[2]] }, { source: 'ui' });
        }
      }, mode);
      await expect(fit).toHaveAttribute('aria-pressed', 'false');
      const pose = () => page.evaluate(() => {
        const value = window.__ui.helios.cameraPose();
        return { zoom: value.zoom, distance: value.distance, pan: Array.from(value.pan2D ?? []) };
      });
      const start = await pose();
      await column.getByRole('button', { name: 'Zoom in', exact: true }).click();
      const closer = await pose();
      if (mode === '2d') {
        expect(closer.zoom / start.zoom).toBeCloseTo(1.25, 6);
        // The point at the centre stays there: the pan grows with the zoom.
        expect(closer.pan[0] / start.pan[0]).toBeCloseTo(1.25, 6);
        expect(closer.pan[1] / start.pan[1]).toBeCloseTo(1.25, 6);
      } else {
        expect(start.distance / closer.distance).toBeCloseTo(1.25, 6);
      }
      await column.getByRole('button', { name: 'Zoom out', exact: true }).click();
      const back = await pose();
      if (mode === '2d') {
        expect(back.zoom).toBeCloseTo(start.zoom, 6);
        expect(back.pan[0]).toBeCloseTo(start.pan[0], 4);
        expect(back.pan[1]).toBeCloseTo(start.pan[1], 4);
      } else {
        expect(back.distance).toBeCloseTo(start.distance, 6);
      }
      // Fit: a press turns automatic fit on (and frames the network); zooming turns it off again.
      await fit.click();
      await expect(fit).toHaveAttribute('aria-pressed', 'true');
      expect(await page.evaluate(() => window.__ui.helios.cameraControls().autoFit)).toBe(true);
      await column.getByRole('button', { name: 'Zoom in', exact: true }).click();
      await expect(fit).toHaveAttribute('aria-pressed', 'false');
      expect(await page.evaluate(() => window.__ui.helios.cameraControls().autoFit)).toBe(false);
      await fit.click();
      await fit.click();
      await expect(fit).toHaveAttribute('aria-pressed', 'false');
      // The view column in order.
      expect(await shown(page, 'column')).toEqual([`Dimension: ${mode.toUpperCase()}`, 'Fit network', await page.evaluate(() => window.__ui.column.toolElement('view.layout').label), 'Zoom in', 'Zoom out']);
    });
  }

  test('bars-builtin-05: the layout button says what a press does, and stays the same element', async ({ page }) => {
    await openTools(page);
    const state = () => page.evaluate(() => {
      const { helios, column } = window.__ui;
      const element = column.toolElement('view.layout');
      return { running: helios.scheduler.getLayoutState() !== 'stopped', label: element.label, icon: element.icon };
    });
    const first = await state();
    expect(first).toEqual(first.running ? { running: true, label: 'Pause layout', icon: 'pause' } : { running: false, label: 'Run layout', icon: 'play' });
    await page.evaluate(() => { window.__layout = window.__ui.column.toolElement('view.layout'); });
    const column = page.locator('#tools helios-toolbar').nth(1);
    await column.getByRole('button', { name: first.label, exact: true }).click();
    await frames(page, 3);
    const second = await state();
    expect(second).toEqual(first.running ? { running: false, label: 'Run layout', icon: 'play' } : { running: true, label: 'Pause layout', icon: 'pause' });
    // The instance changes the layout itself: the button follows.
    await page.evaluate((running) => { const { helios } = window.__ui; if (running) helios.stopLayout(); else helios.startLayout(); }, second.running);
    await frames(page, 3);
    expect(await state()).toEqual(first);
    expect(await page.evaluate(() => window.__ui.column.toolElement('view.layout') === window.__layout)).toBe(true);
  });

  test('bars-canvas-01, -02, -03: the dimension button names the dimension, opens the two choices beside the column, and switches', async ({ page }) => {
    await openTools(page);
    const column = page.locator('#tools helios-toolbar').nth(1);
    const button = column.getByRole('button', { name: 'Dimension: 2D', exact: true });
    // The first item of the view column, with a text face.
    expect(await page.evaluate(() => window.__ui.column.querySelector('[data-bar-item]').dataset.itemId)).toBe('view.dimension');
    await expect(button.locator('.helios-icon-button__text')).toHaveText('2D');
    await expect(button).toHaveAttribute('aria-haspopup', 'menu');
    await button.click();
    const menu = page.getByRole('menu', { name: 'Dimension: 2D', exact: true });
    await expect(menu).toBeVisible();
    const choices = page.getByRole('menuitemradio');
    await expect(choices).toHaveCount(2);
    await expect(page.getByRole('menuitemradio', { name: '2D', exact: true })).toHaveAttribute('aria-checked', 'true');
    // The checked choice has focus; an arrow moves to the other; Escape closes and changes nothing.
    await expect(page.getByRole('menuitemradio', { name: '2D', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menuitemradio', { name: '3D', exact: true })).toBeFocused();
    // The choices lie beside the column, level with the button.
    const place = await page.evaluate(() => {
      const anchor = window.__ui.column.toolElement('view.dimension').getBoundingClientRect();
      const bar = window.__ui.column.getBoundingClientRect();
      const items = [...document.querySelectorAll('[role="menuitemradio"]')].map((item) => item.getBoundingClientRect());
      return {
        beside: items.every((item) => item.right <= bar.left + 1),
        level: Math.abs((items[0].top + items[0].bottom) / 2 - (anchor.top + anchor.bottom) / 2),
        row: Math.abs(items[0].top - items[1].top),
      };
    });
    expect(place.beside).toBe(true);
    expect(place.level).toBeLessThanOrEqual(4);
    expect(place.row).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => [window.__ui.helios.mode(), window.__ui.settings.status('scene.dimension').state])).toEqual(['2d', 'default']);
    // Choosing 3D: the button says so at once, the view switches, and the setting counts as changed.
    await button.click();
    await page.getByRole('menuitemradio', { name: '3D', exact: true }).click();
    const now = column.getByRole('button', { name: 'Dimension: 3D', exact: true });
    await expect(now).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe('3d');
    await expect(now).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => window.__ui.settings.status('scene.dimension'))).toMatchObject({ value: '3d' });
    expect(await page.evaluate(() => window.__ui.settings.status('scene.dimension').state)).not.toBe('default');
    // The setting changes elsewhere (the Scene panel's switch): the button follows.
    await page.evaluate(() => window.__ui.settings.set('scene.dimension', '2d'));
    await expect(column.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    await page.evaluate(() => window.__ui.settings.reset('scene.dimension'));
    expect(await page.evaluate(() => window.__ui.settings.status('scene.dimension').state)).toBe('default');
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
