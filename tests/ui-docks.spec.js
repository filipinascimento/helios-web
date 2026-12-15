// Docks, rows, dividers and row ends: docs/ui/spec/07_docks_and_arrangement.md, sections 1 to 6.
import { test, expect } from '@playwright/test';
import { expectForcedBoundaries, openGallery, watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf, resizeBox } from './ui-docks-helpers.js';

const near = (actual, expected, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} is near ${expected}`).toBeLessThanOrEqual(tolerance);

test.describe('the arrangement in the page', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 1600 });
  });
  test.afterEach(() => watch.assertClean());

  test('a panel is one element: it opens in a dock, follows the model, and what the user does is written to the model', async ({ page }) => {
    await mountWorkspace(page);
    const out = await page.evaluate(async () => {
      const ws = window.__ws;
      const result = {};
      const scene = ws.open('scene');
      result.created = [scene?.localName, scene.panelId, ws.panel('scene') === scene, ws.isOpen('scene')];
      await scene.updateComplete;
      result.inDock = [scene.dock, scene.parentElement.parentElement === ws.frame.docks.right, scene.hasAttribute('data-focus')];
      // panels-registry-03: a second panel closes an unpinned first one; a pinned one stays.
      const layout = ws.open('layout');
      result.replaced = [ws.isOpen('scene'), scene.isConnected, ws.panel('scene') === undefined, layout.isConnected];
      window.__model.setPinned('layout', true);
      const again = ws.open('scene', { tab: 'camera' });
      await again.updateComplete;
      result.second = [ws.isOpen('layout'), again !== scene, again.tab, layout.pinned, [...ws.frame.docks.right.panels].map((panel) => panel.panelId)];
      result.focus = [layout.hasAttribute('data-focus'), again.hasAttribute('data-focus'), window.__model.focus];
      // panels-registry-06: an earlier id opens the panel it became.
      const mapping = ws.open('style', { place: 'left', pin: true });
      result.alias = [mapping.panelId, ws.isOpen('style'), ws.panel('style') === mapping, mapping.parentElement.parentElement === ws.frame.docks.left];
      // The unpinned Scene panel closed for it. It opens again where it was, with the tab it had.
      result.back = [ws.isOpen('scene'), ws.open('scene').tab, window.__model.dockOf('scene')];
      return result;
    });
    expect(out.created).toEqual(['helios-panel', 'scene', true, true]);
    expect(out.inDock).toEqual(['right', true, true]);
    expect(out.replaced).toEqual([false, false, true, true]);
    expect(out.second).toEqual([true, true, 'camera', true, ['layout', 'scene']]);
    expect(out.focus).toEqual([false, true, 'scene']);
    expect(out.alias).toEqual(['mapping', true, true, true]);
    expect(out.back).toEqual([false, 'camera', 'right']);

    // The buttons of the header write to the model.
    const scene = panelOf(page, 'scene');
    await scene.getByRole('button', { name: 'Keep Scene & effects open' }).click();
    expect(await page.evaluate(() => window.__model.panel('scene').pinned)).toBe(true);
    await scene.getByRole('tab', { name: 'Rendering' }).click();
    await expect.poll(() => page.evaluate(() => window.__model.panel('scene').tab)).toBe('advanced');
    // A press in another panel makes it the focused one.
    await panelOf(page, 'layout').locator('.block').click();
    expect(await page.evaluate(() => [window.__model.focus, window.__ws.panel('layout').hasAttribute('data-focus'), window.__ws.panel('scene').hasAttribute('data-focus')]))
      .toEqual(['layout', true, false]);
    // Closing with the button closes it in the model, and the element leaves the page. The focus goes to the panel that was opened last.
    await scene.getByRole('button', { name: 'Close Scene & effects' }).click();
    await expect(scene).toHaveCount(0);
    expect(await page.evaluate(() => [window.__model.isOpen('scene'), window.__model.panel('scene').tab, window.__model.focus])).toEqual([false, 'advanced', 'mapping']);

    // A move keeps the element and what it drew: the view is not built again.
    const moved = await page.evaluate(async () => {
      const ws = window.__ws;
      const layout = ws.panel('layout');
      const block = layout.querySelector('.block');
      const before = { ...window.__renders };
      window.__model.move('layout', 'left');
      await layout.updateComplete;
      const afterLeft = [layout.dock, layout.parentElement.parentElement === ws.frame.docks.left, layout.querySelector('.block') === block];
      window.__model.move('layout', 'bottom');
      await layout.updateComplete;
      const afterRow = [layout.dock, layout.parentElement.parentElement === ws.frame.docks.bottom, layout.querySelector('.block') === block];
      window.__model.move('layout', 'right', { before: null });
      return { afterLeft, afterRow, same: ws.panel('layout') === layout, renders: [before['layout:main'], window.__renders['layout:main']] };
    });
    expect(moved.afterLeft).toEqual(['left', true, true]);
    expect(moved.afterRow).toEqual(['bottom', true, true]);
    expect(moved.same).toBe(true);
    expect(moved.renders).toEqual([1, 1]);
  });

  test('a floating panel is a window: its place and size are the model\'s, and it goes back into a dock', async ({ page }) => {
    await mountWorkspace(page);
    const opened = await page.evaluate(async () => {
      const ws = window.__ws;
      const panel = ws.open('export', { place: 'float', x: 300, y: 120, pin: true });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const made = panel.closest('helios-window');
      const box = made.getBoundingClientRect();
      const origin = window.__box.getBoundingClientRect();
      return { dock: panel.dock, window: Boolean(made), at: [Math.round(box.left - origin.left), Math.round(box.top - origin.top), Math.round(box.width)] };
    });
    expect(opened).toEqual({ dock: 'float', window: true, at: [300, 120, 322] });

    // Dragging the window by the header of its panel writes the new place.
    const header = panelOf(page, 'export').locator('helios-panel-header').first();
    const grab = await header.boundingBox();
    await page.mouse.move(grab.x + 120, grab.y + 10);
    await page.mouse.down();
    await page.mouse.move(grab.x + 126, grab.y + 12);
    await frames(page, 1);
    await page.mouse.move(grab.x + 120 + 200, grab.y + 10 + 90, { steps: 4 });
    await frames(page, 1);
    await page.mouse.up();
    expect(await page.evaluate(() => { const state = window.__model.panel('export'); return [state.x, state.y]; })).toEqual([500, 210]);

    const after = await page.evaluate(async () => {
      const ws = window.__ws;
      const model = window.__model;
      const panel = ws.panel('export');
      const result = {};
      // The model moves and sizes the window.
      model.moveWindow('export', 40, 60);
      model.resizeWindow('export', { width: 400, height: 260 });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const made = panel.closest('helios-window');
      const box = made.getBoundingClientRect();
      const origin = window.__box.getBoundingClientRect();
      result.frame = [Math.round(box.left - origin.left), Math.round(box.top - origin.top), Math.round(box.width), Math.round(box.height)];
      // A second window: the one that is focused is on top.
      const second = ws.open('analyze', { place: 'float', x: 80, y: 100, pin: true });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      result.order = model.keys('float');
      result.front = made.manager.front === second.closest('helios-window');
      model.setFocus('export');
      result.raised = [model.keys('float'), made.manager.front === made];
      // Back into a dock: the same element, and the window is gone.
      model.move('export', 'right');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      result.docked = [ws.panel('export') === panel, panel.dock, panel.closest('helios-window') === null, made.isConnected, window.__box.querySelectorAll('helios-window').length];
      return result;
    });
    expect(after.frame).toEqual([40, 60, 400, 260]);
    expect(after.order).toEqual(['export', 'analyze']);
    expect(after.front).toBe(true);
    expect(after.raised).toEqual([['analyze', 'export'], true]);
    expect(after.docked).toEqual([true, 'right', true, false, 1]);
    // A press on a window makes its panel the focused one.
    await panelOf(page, 'analyze').locator('.block').click();
    expect(await page.evaluate(() => window.__model.focus)).toBe('analyze');
  });

  test('the arrangement is kept in ui.arrangement and is there again in a new workspace', async ({ page }) => {
    await mountWorkspace(page);
    const saved = await page.evaluate(async () => {
      const ws = window.__ws;
      ws.open('workspace', { place: 'left', pin: true });
      ws.open('mapping', { place: 'left', pin: true });
      ws.open('scene', { pin: true, tab: 'camera' });
      ws.open('data', { place: 'bottom', pin: true, tab: 'nodes' });
      ws.open('layout', { place: 'top', pin: true });
      ws.open('export', { place: 'float', x: 420, y: 200, pin: true });
      window.__model.resizeSide('right', 360);
      window.__model.resizeRow('bottom', 250);
      window.__model.setRowEnd('top', 'left', false);
      window.__model.setRowEnd('bottom', 'right', false);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return { stored: window.__settings.get('ui.arrangement'), snapshot: window.__model.snapshot() };
    });
    expect(saved.stored).toEqual(saved.snapshot);
    expect(saved.stored.docks).toEqual({ left: ['workspace', 'mapping'], right: ['scene'], top: ['layout'], bottom: ['data'], float: ['export'], external: [] });
    // Opening a panel brought it into view; where a column is scrolled to is not part of the arrangement.
    await page.evaluate(() => { window.__ws.frame.docks.left.scroller.scrollTop = 0; });
    const before = await boxes(page);

    // A new workspace over the same store: as a page that was loaded again with its session.
    await page.evaluate(async () => {
      const { lib } = window.__ui;
      window.__ws.remove();
      const workspace = lib.createElement(document, lib.HeliosWorkspace, { registry: window.__registry, settings: window.__settings, theme: 'dark' });
      window.__box.append(workspace);
      Object.assign(window, { __ws: workspace, __model: workspace.arrangement });
    });
    await frames(page, 4);
    const again = await page.evaluate(() => ({
      snapshot: window.__model.snapshot(),
      tabs: [window.__ws.panel('scene').tab, window.__ws.panel('data').tab],
      ends: [...window.__box.querySelectorAll('.helios-row-ends__grip')].filter((grip) => !grip.hidden).map((grip) => `${grip.closest('helios-row-ends').row}:${grip.dataset.side}:${grip.getAttribute('aria-pressed')}`),
    }));
    expect(again.snapshot).toEqual(saved.snapshot);
    expect(again.tabs).toEqual(['camera', 'nodes']);
    // docks-ends-06: the four values are in force again.
    expect(again.ends).toEqual(['top:left:false', 'top:right:true', 'bottom:left:true', 'bottom:right:false']);
    const after = await boxes(page);
    for (const part of ['left', 'right', 'top', 'bottom']) expect(after[part], part).toEqual(before[part]);
    expect(after.panels).toEqual(before.panels);

    // A session that is loaded writes the key: the page follows.
    await page.evaluate(() => {
      const next = structuredClone(window.__settings.get('ui.arrangement'));
      next.docks.left = ['mapping'];
      next.docks.right = ['scene', 'workspace'];
      next.panels.workspace.dock = 'right';
      window.__settings.set('ui.arrangement', next, { source: 'restore' });
    });
    await frames(page, 2);
    expect(await page.evaluate(() => [...window.__ws.frame.docks.right.panels].map((panel) => panel.panelId))).toEqual(['scene', 'workspace']);
  });
});

test.describe('docks, rows, dividers and row ends', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 1600 });
  });
  test.afterEach(() => watch.assertClean());

  const open = (page, list) => page.evaluate((list) => {
    for (const [id, place, tab] of list) window.__ws.open(id, { place, pin: true, tab });
  }, list);
  const resizer = (page, side) => page.getByRole('separator', { name: `Resize ${side} dock`, exact: true });
  const grip = (page, row, side) => page.getByRole('button', { name: `Give ${row} row priority over ${side} dock`, exact: true });
  const scroll = (page, side) => page.evaluate((side) => {
    const column = window.__ws.frame.docks[side].scroller;
    return { top: column.scrollTop, reach: column.scrollHeight - column.clientHeight };
  }, side);
  const ownScroll = (page, id) => page.evaluate((id) => {
    const viewport = window.__ws.panel(id).contentElement.scroller;
    return viewport.scrollHeight - viewport.clientHeight;
  }, id);
  const headerTops = (page, side) => page.evaluate((side) => window.__ws.frame.docks[side].panels
    .map((panel) => Math.round(panel.getBoundingClientRect().top * 100) / 100), side);

  test('docks-row-01, docks-resizer-01: a panel below the graph spans the canvas area, the right dock ends at it, and the divider resizes the row', async ({ page }) => {
    await mountWorkspace(page);
    await open(page, [['data', 'bottom', 'nodes'], ['inspect', 'right']]);
    await frames(page);
    const geometry = async () => {
      const b = await boxes(page);
      expect(b.panels.data.left).toBe(b.area.left);
      expect(b.panels.data.width).toBe(b.area.width);
      near(b.panels.data.top, b.area.bottom, 0.05);
      near(b.panels.data.bottom, 815, 0.05);
      expect(b.panels.inspect.right).toBe(1300);
      expect(b.panels.inspect.top).toBe(0);
      expect(b.right.bottom).toBeLessThanOrEqual(b.panels.data.top + 0.05);
      return b.panels.data.height;
    };
    const before = await geometry();
    const handle = resizer(page, 'bottom');
    await expect(handle).toHaveAttribute('aria-orientation', 'horizontal');
    await handle.press('ArrowDown');
    await frames(page);
    expect(await geometry()).toBe(Math.round(before) - 16);
    await expect(handle).toHaveAttribute('aria-valuenow', String(Math.round(before) - 16));
    // docks-row-03: switching the tab changes neither the box of the row nor the size of the workspace.
    const row = (await boxes(page)).bottom;
    for (const name of ['Attributes', 'Network', 'Nodes']) {
      await panelOf(page, 'data').getByRole('tab', { name }).click();
      await frames(page);
      const now = await boxes(page);
      expect(now.bottom, name).toEqual(row);
      expect([now.workspace.width, now.workspace.height]).toEqual([1300, 815]);
    }
    // The height is the model's, and with it in the store: it survives a reload (see the storage test).
    expect(await page.evaluate(() => [window.__model.state.rowHeights.bottom, window.__settings.get('ui.arrangement').rowHeights.bottom]))
      .toEqual([Math.round(before) - 16, Math.round(before) - 16]);
    // Shift moves it by one pixel; Home and End give the limits.
    await handle.press('Shift+ArrowUp');
    await frames(page);
    expect(await geometry()).toBe(Math.round(before) - 15);
    await handle.press('Home');
    await frames(page);
    expect(await geometry()).toBe(96);
    await handle.press('End');
    await frames(page);
    expect(await geometry()).toBe(Math.floor(815 * 0.5));
    await expect(handle).toHaveAttribute('aria-valuemin', '96');
    await expect(handle).toHaveAttribute('aria-valuemax', String(Math.floor(815 * 0.5)));
  });

  test('docks-row-02, docks-resizer-02, -05, -06: two panels share a row, two panels share a dock, and the divider of the dock resizes both', async ({ page }) => {
    await mountWorkspace(page);
    await open(page, [['data', 'bottom', 'nodes'], ['inspect', 'bottom']]);
    await frames(page);
    let b = await boxes(page);
    expect(b.panels.data.left).toBe(b.area.left);
    near(b.panels.data.right, b.panels.inspect.left, 0.05);
    expect(b.panels.inspect.right).toBe(b.area.right);
    expect(b.panels.data.height).toBe(b.panels.inspect.height);
    near(b.panels.data.width, b.panels.inspect.width, 0.05);
    // One divider serves the row, and none is inside a panel.
    await expect(resizer(page, 'bottom')).toHaveCount(1);
    await expect(panelOf(page, 'data').getByRole('separator')).toHaveCount(0);

    // The same two panels at the right, with a third: stacked, one width.
    await page.evaluate(() => {
      window.__model.move('inspect', 'right');
      window.__ws.open('scene', { pin: true, tab: 'camera' });
    });
    await frames(page);
    b = await boxes(page);
    expect(b.panels.scene.top).toBe(b.panels.inspect.bottom);
    expect(b.panels.scene.left).toBe(b.panels.inspect.left);
    const width = b.panels.scene.width;
    expect(width).toBe(322);
    const right = resizer(page, 'right');
    await expect(right).toHaveCount(1);
    await expect(page.getByRole('separator')).toHaveCount(2);
    // The divider starts at the top of its dock and has its height.
    const handle = await right.boundingBox();
    const origin = await page.locator('#box').boundingBox();
    near(handle.y - origin.y, b.right.top);
    near(handle.height, b.right.height);
    near(handle.x - origin.x, b.right.left);
    await expect(right).toHaveAttribute('aria-orientation', 'vertical');
    await expect(right).toHaveAttribute('aria-controls', await page.evaluate(() => window.__ws.frame.docks.right.id));

    // ArrowLeft moves the divider to the left: the dock is wider.
    await right.press('ArrowLeft');
    await frames(page);
    b = await boxes(page);
    expect([b.panels.scene.width, b.panels.inspect.width]).toEqual([width + 16, width + 16]);
    // A drag of 31 pixels to the left widens them by 31 more; Escape returns the width from before the drag.
    const from = await right.boundingBox();
    const startX = from.x + from.width / 2;
    const startY = from.y + from.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX - 3, startY);
    await frames(page, 1);
    await page.mouse.move(startX - 31, startY, { steps: 4 });
    await frames(page, 2);
    b = await boxes(page);
    expect([b.panels.scene.width, b.panels.inspect.width]).toEqual([width + 47, width + 47]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await frames(page);
    b = await boxes(page);
    expect([b.panels.scene.width, b.panels.inspect.width]).toEqual([width + 16, width + 16]);
    expect(await page.evaluate(() => window.__model.state.sideWidths.right)).toBe(width + 16);
    // A press without a move changes nothing.
    await page.mouse.move(startX - 16, startY);
    await page.mouse.down();
    await page.mouse.up();
    expect(await page.evaluate(() => window.__model.state.sideWidths.right)).toBe(width + 16);
    // After a drag that ends with a release, the announced value is the measured width.
    const again = await right.boundingBox();
    await page.mouse.move(again.x + 4, again.y + 40);
    await page.mouse.down();
    await page.mouse.move(again.x + 7, again.y + 40);
    await frames(page, 1);
    await page.mouse.move(again.x + 4 + 20, again.y + 40, { steps: 3 });
    await frames(page, 1);
    await page.mouse.up();
    await frames(page);
    b = await boxes(page);
    expect(b.right.width).toBe(width + 16 - 20);
    await expect(right).toHaveAttribute('aria-valuenow', String(width - 4));
    await expect(right).toHaveAttribute('aria-valuemin', '240');
    await expect(right).toHaveAttribute('aria-valuemax', '650');
  });

  test('docks-resizer-03: a drag is stored once, when it is released; a drag that ends with Escape stores nothing', async ({ page }) => {
    await mountWorkspace(page);
    await open(page, [['scene', 'right']]);
    await frames(page);
    await page.evaluate(() => {
      window.__writes = [];
      window.__settings.subscribe('ui.arrangement', (change) => window.__writes.push(change.value.sideWidths.right));
    });
    const right = resizer(page, 'right');
    const from = await right.boundingBox();
    const x = from.x + 4;
    const y = from.y + 30;
    const drag = async (dx, end) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 3, y);
      await frames(page, 2);
      await page.mouse.move(x + dx / 2, y);
      await frames(page, 2);
      await page.mouse.move(x + dx, y);
      await frames(page, 2);
      await end();
      await frames(page, 3);
    };
    await drag(-40, () => page.keyboard.press('Escape'));
    await page.mouse.up();
    expect(await page.evaluate(() => [window.__writes, window.__model.state.sideWidths.right, window.__model.held])).toEqual([[], 322, false]);
    await drag(-40, () => page.mouse.up());
    expect(await page.evaluate(() => [window.__writes, window.__model.state.sideWidths.right, window.__model.held])).toEqual([[362], 362, false]);
  });

  test('docks-resizer-04: no divider for an empty dock or in the phone layout', async ({ page }) => {
    await mountWorkspace(page);
    await expect(page.getByRole('separator')).toHaveCount(0);
    await open(page, [['scene', 'right'], ['data', 'top']]);
    await frames(page);
    await expect(page.getByRole('separator')).toHaveCount(2);
    await expect(resizer(page, 'right')).toBeVisible();
    await expect(resizer(page, 'top')).toBeVisible();
    await resizeBox(page, 390, 700);
    await expect(page.locator('#box helios-dock-resizer:visible')).toHaveCount(0);
    await resizeBox(page, 1300, 815);
    await expect(page.getByRole('separator')).toHaveCount(2);
    await page.evaluate(() => { window.__model.close('scene'); });
    await frames(page);
    await expect(page.getByRole('separator')).toHaveCount(1);
  });

  test('docks-dock-01, -02: a panel keeps the height it needs above a row that has priority, and its column scrolls there', async ({ page }) => {
    await mountWorkspace(page, { width: 1300, height: 880 });
    await open(page, [['data', 'bottom', 'network'], ['inspect', 'right', 'inspect']]);
    await frames(page);
    const natural = (await boxes(page)).panels.inspect.height;
    expect(await scroll(page, 'right')).toEqual({ top: 0, reach: 0 });
    await resizeBox(page, 1220, 550);
    const b = await boxes(page);
    expect(b.bottom.right).toBe(1220);
    near(b.bottom.bottom, 550);
    // The panel keeps its full height above the row, and its column scrolls there.
    near(b.panels.inspect.height, natural);
    near(b.right.bottom, b.bottom.top);
    expect(await ownScroll(page, 'inspect')).toBe(0);
    const { reach } = await scroll(page, 'right');
    near(reach, natural - b.right.height);
    await panelOf(page, 'inspect').locator('.block').hover();
    await page.mouse.wheel(0, reach + 200);
    await expect.poll(async () => (await scroll(page, 'right')).top).toBeGreaterThanOrEqual(reach - 1);
    const last = await panelOf(page, 'inspect').locator('.last-control').boundingBox();
    const origin = await page.locator('#box').boundingBox();
    expect(last.y + last.height - origin.y).toBeLessThanOrEqual(b.bottom.top);
    near((await boxes(page)).panels.inspect.top, b.panels.inspect.top - reach);
    // Only the column moved: the page did not.
    expect(await page.evaluate(() => [window.scrollY, window.__ui.stage.scrollTop])).toEqual([0, 0]);
    await page.evaluate(() => { window.__ws.frame.docks.right.scroller.scrollTop = 0; });
    await resizeBox(page, 1300, 880);
    expect((await boxes(page)).panels.inspect.height).toBe(natural);
  });

  test('docks-dock-03, -04: stacked panels grow in place, and in a short workspace their column scrolls as one, with a hint that pages it', async ({ page }) => {
    await mountWorkspace(page, { width: 1300, height: 1100 });
    await open(page, [['inspect', 'right', 'inspect'], ['scene', 'right', 'camera']]);
    await frames(page);
    const initial = await headerTops(page, 'right');
    // A longer tab in the upper panel: it grows, and the panel above nothing moves.
    await panelOf(page, 'inspect').getByRole('tab', { name: 'Interaction styles' }).click();
    await frames(page);
    const expanded = await headerTops(page, 'right');
    expect(expanded[0]).toBe(initial[0]);
    expect(expanded[1]).toBeGreaterThan(initial[1] + 40);
    await panelOf(page, 'inspect').getByRole('tab', { name: 'Inspector' }).click();
    await frames(page);
    expect(await headerTops(page, 'right')).toEqual(initial);

    await panelOf(page, 'scene').getByRole('tab', { name: 'Rendering' }).click();
    await panelOf(page, 'inspect').getByRole('tab', { name: 'Interaction styles' }).click();
    await resizeBox(page, 1300, 540);
    // Neither panel scrolls on its own; the column does.
    for (const id of ['inspect', 'scene']) expect(await ownScroll(page, id), id).toBe(0);
    expect((await scroll(page, 'right')).reach).toBeGreaterThan(100);
    const anchors = await headerTops(page, 'right');
    const more = (edge) => page.locator(`#box helios-dock[data-side="right"] > .helios-scroll-hint[data-edge="${edge}"]:not([hidden])`);
    await expect(more('down')).toHaveCount(1);
    await expect(more('up')).toHaveCount(0);
    await panelOf(page, 'inspect').locator('.block').hover();
    await page.mouse.wheel(0, 120);
    await expect.poll(async () => (await scroll(page, 'right')).top).toBeGreaterThan(0);
    await frames(page);
    const moved = (await scroll(page, 'right')).top;
    for (const [index, top] of (await headerTops(page, 'right')).entries()) near(top, anchors[index] - moved);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(more('up')).toHaveCount(1);
    // The hint below pages the column.
    await more('down').click();
    await expect.poll(async () => (await scroll(page, 'right')).top).toBeGreaterThan(moved + 40);
    // Opening the first panel again brings it back into view.
    await page.evaluate(() => new Promise((resolve) => {
      const column = window.__ws.frame.docks.right.scroller;
      let last = -1;
      let still = 0;
      const tick = () => {
        still = column.scrollTop === last ? still + 1 : 0;
        last = column.scrollTop;
        if (still > 8) resolve();
        else requestAnimationFrame(tick);
      };
      tick();
    }));
    await page.evaluate(() => { window.__ws.open('inspect'); });
    await expect.poll(async () => (await scroll(page, 'right')).top).toBe(0);
    for (const [index, top] of (await headerTops(page, 'right')).entries()) near(top, anchors[index]);
  });

  test('docks-dock-05, docks-layout-03: a side dock is never wider than 42% of the canvas area, and narrower in a workspace that is not wide', async ({ page }) => {
    await mountWorkspace(page, { width: 1300, height: 815 });
    await open(page, [['scene', 'right'], ['data', 'left']]);
    await page.evaluate(() => { window.__model.resizeSide('right', 650); window.__model.resizeSide('left', 650); });
    await frames(page);
    let b = await boxes(page);
    near(b.right.width, 1300 * 0.42);
    near(b.left.width, 1300 * 0.42);
    expect(b.panels.scene.width).toBe(b.right.width);
    await resizeBox(page, 1500, 815);
    b = await boxes(page);
    near(b.right.width, 1500 * 0.42);
    // 1100 wide: at most 29% of the width of the workspace. The model keeps the width that was chosen.
    await resizeBox(page, 1100, 815);
    b = await boxes(page);
    near(b.right.width, 1100 * 0.29);
    near(b.left.width, 1100 * 0.29);
    expect(await page.evaluate(() => window.__model.state.sideWidths)).toEqual({ left: 650, right: 650 });
    // The workspace tells its parts how wide the docks really are.
    expect(await page.evaluate(() => ['left', 'right'].map((side) => window.__ws.style.getPropertyValue(`--helios-ui-${side}-dock-width`)))).toEqual(['319px', '319px']);
    await resizeBox(page, 2200, 815);
    b = await boxes(page);
    expect([b.left.width, b.right.width]).toEqual([650, 650]);
  });

  test('docks-row-04, -05: two panels above share the width; with a row above and one below the graph keeps its room', async ({ page }) => {
    await mountWorkspace(page, { width: 1380, height: 900 });
    await open(page, [['data', 'top', 'fields'], ['layout', 'top'], ['inspect', 'bottom', 'states'], ['workspace', 'left'], ['scene', 'right']]);
    await frames(page);
    const b = await boxes(page);
    near(b.panels.data.width, b.panels.layout.width, 0.05);
    near(b.panels.data.right, b.panels.layout.left, 0.05);
    expect(b.area.height).toBeGreaterThanOrEqual(240);
    expect(b.top.height).toBeLessThanOrEqual(900 * 0.36 + 0.5);
    expect(b.bottom.height).toBeLessThanOrEqual(900 * 0.36 + 0.5);
    expect(await page.evaluate(() => window.__ws.getAttribute('data-rows'))).toBe('both');
    // The workspace is as large as its box with all four docks in use: nothing was pushed out of it.
    expect([b.workspace.width, b.workspace.height]).toEqual([1380, 900]);
    expect(await page.evaluate(() => [window.__box.scrollWidth, window.__box.scrollHeight])).toEqual([1380, 900]);
    // One row alone may take half.
    await page.evaluate(() => { window.__model.close('inspect'); window.__model.resizeRow('top', 2000); });
    await frames(page);
    expect(await page.evaluate(() => window.__ws.hasAttribute('data-rows'))).toBe(false);
    near((await boxes(page)).top.height, 450);
  });

  test('docks-ends-02, -03, -04: who has a corner, by a press, by a drag, and only while the dock reaches the row', async ({ page }) => {
    await mountWorkspace(page, { width: 1380, height: 900 });
    await open(page, [['workspace', 'left'], ['inspect', 'right', 'inspect'], ['data', 'top', 'network']]);
    await frames(page);
    let b = await boxes(page);
    // By default the row has both corners.
    near(b.top.left, b.area.left);
    near(b.top.right, 1380);
    near(b.area.top, b.top.bottom);
    near(b.left.top, b.top.bottom);
    for (const side of ['left', 'right']) await expect(grip(page, 'top', side)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#box .helios-row-ends__grip:visible')).toHaveCount(2);

    // A drag of the left grip to the inner side of the left dock gives the dock the corner.
    const start = await grip(page, 'top', 'left').boundingBox();
    const origin = await page.locator('#box').boundingBox();
    const y = start.y + start.height / 2;
    await page.mouse.move(start.x + 4, y);
    await page.mouse.down();
    await page.mouse.move(start.x + 10, y);
    await frames(page, 1);
    await page.mouse.move(origin.x + b.left.right - 4, y, { steps: 14 });
    await frames(page, 2);
    await page.mouse.up();
    await expect(grip(page, 'top', 'left')).toHaveAttribute('aria-pressed', 'false');
    // Enter on the right grip does the same at the right.
    await grip(page, 'top', 'right').press('Enter');
    await frames(page);
    b = await boxes(page);
    near(b.top.left, b.left.right);
    near(b.top.right, b.right.left);
    near(b.left.top, 0);
    near(b.right.top, 0);
    expect(await page.evaluate(() => window.__model.state.rowEnds.top)).toEqual({ left: false, right: false });
    // A drag back out, and Escape during it: the corner stays with the dock.
    const again = await grip(page, 'top', 'left').boundingBox();
    await page.mouse.move(again.x + 4, y);
    await page.mouse.down();
    await page.mouse.move(again.x - 4, y);
    await frames(page, 1);
    await page.mouse.move(origin.x + 20, y, { steps: 6 });
    await frames(page, 2);
    await expect(grip(page, 'top', 'left')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(grip(page, 'top', 'left')).toHaveAttribute('aria-pressed', 'false');

    // The bottom row: a press on its left grip shortens it only when the left dock reaches down to it.
    await open(page, [['scene', 'bottom', 'camera']]);
    await frames(page);
    await grip(page, 'bottom', 'left').click();
    await frames(page);
    b = await boxes(page);
    near(b.bottom.left, b.left.bottom > b.bottom.top + 0.5 ? b.left.right : b.area.left);
    near(b.bottom.right, 1380);
    near(b.bottom.top, b.area.bottom);
    // The left dock is short here: the row uses the corner it leaves.
    near(b.bottom.left, 0);
    // The right grip stores who wins a collision. The row still occupies a corner that is not used.
    await grip(page, 'bottom', 'right').click();
    await frames(page);
    await expect(grip(page, 'bottom', 'right')).toHaveAttribute('aria-pressed', 'false');
    await resizeBox(page, 1380, 1450);
    b = await boxes(page);
    expect(b.right.bottom).toBeLessThanOrEqual(b.bottom.top + 0.5);
    near(b.bottom.right, 1380);
    // docks-ends-04: the wide row shows the whole title.
    expect(await panelOf(page, 'scene').locator('.helios-panel-header__title').first().evaluate((title) => [title.textContent, title.scrollWidth <= title.clientWidth + 1]))
      .toEqual(['Scene & effects', true]);
    // In a short workspace the right dock reaches the row: the row ends at the dock.
    await page.evaluate(() => { window.__ws.panel('inspect').tab = 'states'; });
    await resizeBox(page, 1380, 620);
    b = await boxes(page);
    expect(b.right.bottom).toBeGreaterThan(b.bottom.top);
    near(b.bottom.right, b.right.left, 0.5);
    // Giving the corner back to the row: the row spans, and the dock ends at it.
    await grip(page, 'bottom', 'right').click();
    await frames(page, 4);
    b = await boxes(page);
    near(b.bottom.right, 1380);
    expect(b.right.bottom).toBeLessThanOrEqual(b.bottom.top + 1);
    // A grip is shown only where both the row and the side dock have panels.
    await page.evaluate(() => { window.__model.close('workspace'); });
    await frames(page);
    await expect(page.locator('#box .helios-row-ends__grip:visible')).toHaveCount(2);
    await expect(grip(page, 'top', 'left')).toHaveCount(0);
  });
});

test.describe('the layout mode and panels a host places', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 1600 });
  });
  test.afterEach(() => watch.assertClean());

  const visiblePanels = (page) => page.evaluate(() => [...window.__box.querySelectorAll('helios-panel')]
    .filter((panel) => panel.getClientRects().length).map((panel) => panel.panelId));

  test('docks-layout-01, -02, docks-ends-05: a phone shows the focused panel in a sheet, the arrangement is untouched, and the four docks are back when the window grows', async ({ page }) => {
    await mountWorkspace(page, { width: 1380, height: 900 });
    await page.evaluate(() => {
      const ws = window.__ws;
      ws.open('workspace', { place: 'left', pin: true });
      ws.open('inspect', { place: 'right', pin: true });
      ws.open('scene', { place: 'right', pin: true, tab: 'camera' });
      ws.open('layout', { place: 'bottom', pin: true });
      ws.open('export', { place: 'float', pin: true, x: 500, y: 300 });
      ws.open('data', { place: 'top', pin: true, tab: 'nodes' });
      window.__model.resizeSide('right', 360);
      window.__model.resizeRow('top', 210);
      window.__model.setRowEnd('top', 'left', false);
    });
    await frames(page, 4);
    await page.evaluate(() => { for (const side of ['left', 'right']) window.__ws.frame.docks[side].scroller.scrollTop = 0; });
    const desktop = await boxes(page);
    const snapshot = await page.evaluate(() => {
      window.__elements = Object.fromEntries(window.__model.openKeys().map((key) => [key, window.__ws.panel(key)]));
      window.__writes = 0;
      window.__settings.subscribe('ui.arrangement', () => { window.__writes += 1; });
      window.__before = { ...window.__renders };
      return window.__model.snapshot();
    });
    expect(Object.keys(desktop.panels).sort()).toEqual(['data', 'export', 'inspect', 'layout', 'scene', 'workspace']);

    await resizeBox(page, 390, 844);
    // One panel is in view: the focused one, in the sheet at the bottom. No grip of a row, no divider, no window.
    expect(await page.evaluate(() => window.__ws.getAttribute('data-layout'))).toBe('phone');
    expect(await visiblePanels(page)).toEqual(['data']);
    const phone = await boxes(page);
    near(phone.sheet.bottom, 844);
    expect([phone.sheet.left, phone.sheet.width]).toEqual([0, 390]);
    expect(phone.panels.data.width).toBe(390);
    near(phone.area.bottom, phone.sheet.top);
    for (const part of ['left', 'right', 'top', 'bottom']) expect(phone[part], part).toBeNull();
    await expect(page.locator('#box .helios-row-ends__grip:visible')).toHaveCount(0);
    await expect(page.locator('#box helios-dock-resizer:visible')).toHaveCount(0);
    await expect(page.locator('#box helios-window')).toHaveCount(0);
    expect(await page.evaluate(() => [window.__box.scrollWidth, window.__ws.scrollWidth])).toEqual([390, 390]);
    await expect(panelOf(page, 'data').getByRole('tab', { name: 'Nodes' })).toHaveAttribute('aria-selected', 'true');

    // The sheet at each of its sizes, and another panel in it: the arrangement says what it said.
    const sizes = await page.evaluate(async () => {
      const sheet = window.__ws.frame.sheet;
      const seen = [];
      for (const size of ['peek', 'tall', 'half']) {
        sheet.size = size;
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        seen.push([size, Math.round(sheet.getBoundingClientRect().height)]);
      }
      sheet.setSize('custom', 300);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      seen.push(['custom', Math.round(sheet.getBoundingClientRect().height)]);
      return seen;
    });
    expect(sizes[1][1]).toBeGreaterThan(sizes[0][1] + 200);
    expect(sizes[3]).toEqual(['custom', 300]);
    expect(await page.evaluate(() => window.__model.snapshot())).toEqual(snapshot);
    expect(await page.evaluate(() => window.__writes)).toBe(0);
    // Opening an open panel shows it: only the focus is another one.
    await page.evaluate(() => { window.__ws.open('scene'); });
    await frames(page);
    expect(await visiblePanels(page)).toEqual(['scene']);
    const focused = await page.evaluate(() => window.__model.snapshot());
    expect(focused).toEqual({ ...snapshot, focus: 'scene' });
    // A press on the close button closes that panel only; the sheet shows the panel that has the focus then.
    await panelOf(page, 'scene').getByRole('button', { name: 'Close Scene & effects' }).click();
    await frames(page);
    expect(await page.evaluate(() => [window.__model.isOpen('scene'), window.__model.keys('right')])).toEqual([false, ['inspect']]);
    expect(await visiblePanels(page)).toEqual([await page.evaluate(() => window.__model.focus)]);
    await page.evaluate(() => { window.__ws.open('scene', { pin: true }); window.__model.setFocus('data'); });

    // A shallow landscape phone: the focused panel stands beside the graph at full height, without a grip or a size button.
    await resizeBox(page, 750, 342);
    expect(await page.evaluate(() => [window.__ws.getAttribute('data-layout'), window.__ws.hasAttribute('data-landscape')])).toEqual(['phone', true]);
    const side = await boxes(page);
    expect(await visiblePanels(page)).toEqual(['data']);
    near(side.sheet.width, Math.min(750 * 0.4, 340));
    expect([side.sheet.top, side.sheet.right]).toEqual([0, 750]);
    near(side.sheet.height, 342);
    near(side.panels.data.height, 342);
    near(side.area.right, side.sheet.left);
    near(side.area.height, 342);
    await expect(page.locator('#box .helios-sheet__grip:visible')).toHaveCount(0);
    await expect(panelOf(page, 'data').getByRole('button', { name: /Change sheet height/ })).toHaveCount(0);
    await resizeBox(page, 390, 844);
    await expect(page.locator('#box .helios-sheet__grip:visible')).toHaveCount(1);
    await expect(panelOf(page, 'data').getByRole('button', { name: /Change sheet height/ })).toHaveCount(1);
    expect((await boxes(page)).sheet.height).toBe(300);

    // The window grows: the four docks, their sizes and their orders, and the same elements with what they drew.
    await resizeBox(page, 1380, 900);
    await page.evaluate(() => { for (const side of ['left', 'right']) window.__ws.frame.docks[side].scroller.scrollTop = 0; });
    await frames(page, 2);
    const again = await boxes(page);
    for (const part of ['left', 'right', 'top', 'bottom', 'area']) expect(again[part], part).toEqual(desktop[part]);
    expect(again.panels).toEqual(desktop.panels);
    expect(again.sheet).toBeNull();
    const kept = await page.evaluate(() => ({
      changed: Object.entries(window.__elements).filter(([key, element]) => window.__ws.panel(key) !== element).map(([key]) => key),
      drawn: Object.keys(window.__before).filter((key) => window.__renders[key] !== window.__before[key]),
      windows: window.__box.querySelectorAll('helios-window').length,
      snapshot: window.__model.snapshot(),
    }));
    // Only the panel that was closed and opened again is another element and drew again.
    expect(kept.changed).toEqual(['scene']);
    expect(kept.drawn).toEqual(['scene:camera']);
    expect(kept.windows).toBe(1);
    expect(kept.snapshot).toEqual({ ...snapshot, focus: 'data' });
  });

  test('docks-external-01, -02: without a frame the workspace has no docks; a panel floats, or stands where the host mounts it', async ({ page }) => {
    await mountWorkspace(page, { width: 900, height: 600, props: { preset: 'none' } });
    await page.evaluate(() => {
      const target = document.createElement('div');
      target.id = 'sidebar';
      Object.assign(target.style, { inlineSize: '340px', blockSize: '480px', display: 'flex', flexDirection: 'column' });
      window.__ui.stage.append(target);
    });
    await expect(page.locator('#box').locator('helios-dock, helios-dock-row, helios-dock-resizer, helios-row-ends, helios-sheet, helios-rail')).toHaveCount(0);
    expect(await page.evaluate(() => window.__ws.frame)).toBeNull();

    const out = await page.evaluate(async () => {
      const ws = window.__ws;
      const result = {};
      // A panel that is opened floats in a window, also when a dock is asked for: there is none.
      const layout = ws.open('layout', { place: 'right' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      result.floats = [window.__model.dockOf('layout'), layout.dock, Boolean(layout.closest('helios-window')), window.__box.contains(layout)];
      // An arrangement that was made with docks is shown in windows, and a window that is moved is remembered.
      window.__model.move('layout', 'bottom');
      window.__model.moveWindow('layout', 44, 55);
      result.moved = [window.__model.dockOf('layout'), window.__model.panel('layout').x, window.__model.panel('layout').y];
      // A mounted panel is in the element of the host, with the store, the registry and the theme of the workspace.
      const target = document.querySelector('#sidebar');
      const scene = ws.mount('scene', target, { tab: 'camera' });
      await scene.updateComplete;
      // It stands in a scope that has no box: the panel is laid out by the element of the host.
      const scope = scene.parentElement;
      result.scope = [scope.localName, scope.parentElement === target, getComputedStyle(scope).display];
      result.mounted = [target.contains(scene), scene.dock, scene.tab, window.__model.keys('external'), ws.isOpen('scene'), ws.panel('scene') === scene];
      result.box = [Math.round(scene.getBoundingClientRect().width), Math.round(target.getBoundingClientRect().width)];
      result.drawn = scene.querySelector('.block')?.dataset.block;
      result.themed = getComputedStyle(scene).getPropertyValue('--helios-ui-border').trim() !== '';
      // The panel that was open stays: a mounted panel is not one of the panels that opening replaces.
      result.both = [ws.isOpen('layout'), ws.isOpen('scene')];
      const state = window.__model.panel('scene');
      result.state = Object.keys(state).sort();
      return result;
    });
    expect(out.floats).toEqual(['float', 'float', true, true]);
    expect(out.moved).toEqual(['float', 44, 55]);
    expect(out.scope).toEqual(['helios-scope', true, 'contents']);
    expect(out.mounted).toEqual([true, 'external', 'camera', ['scene'], true, true]);
    expect(out.box).toEqual([340, 340]);
    expect(out.drawn).toBe('scene:camera');
    expect(out.themed).toBe(true);
    expect(out.both).toEqual([true, true]);
    // Rule 5: no close, pin or arrange button unless the host asks.
    const scene = page.locator('#sidebar helios-panel');
    await expect(scene.getByRole('button', { name: 'Close Scene & effects' })).toHaveCount(0);
    await expect(scene.getByRole('button', { name: 'Keep Scene & effects open' })).toHaveCount(0);
    // The user chooses another tab: the model keeps it, and with it the store.
    await scene.getByRole('tab', { name: 'Rendering' }).click();
    await frames(page, 3);
    const stored = await page.evaluate(() => window.__settings.get('ui.arrangement'));
    expect(stored.docks.external).toEqual(['scene']);
    expect(stored.panels.scene.tab).toBe('advanced');
    // Nothing of where it is or how large: that is the host's layout. (`width` is the panel's own width, for a side dock.)
    for (const field of ['x', 'y', 'height']) expect(stored.panels.scene).not.toHaveProperty(field);

    // A new workspace over the same store, as after a reload: the host mounts the panel again and it shows the tab it had.
    const again = await page.evaluate(async () => {
      const { lib } = window.__ui;
      window.__ws.remove();
      const before = document.querySelectorAll('#sidebar helios-panel').length;
      const workspace = lib.createElement(document, lib.HeliosWorkspace, { registry: window.__registry, settings: window.__settings, theme: 'dark', preset: 'none' });
      window.__box.append(workspace);
      Object.assign(window, { __ws: workspace, __model: workspace.arrangement });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // Until the host gives a place, the panel is in the model and not in the page.
      const waiting = [workspace.arrangement.keys('external'), workspace.panel('scene') === undefined];
      const scene = workspace.mount('scene', document.querySelector('#sidebar'));
      await scene.updateComplete;
      return { before, waiting, tab: scene.tab, count: document.querySelectorAll('#sidebar helios-panel').length, scopes: document.querySelectorAll('#sidebar helios-scope').length };
    });
    expect(again.before).toBe(0);
    expect(again.scopes).toBe(1);
    expect(again.waiting).toEqual([['scene'], true]);
    expect(again.tab).toBe('advanced');
    expect(again.count).toBe(1);
    await expect(page.locator('#sidebar helios-panel').getByRole('tab', { name: 'Rendering' })).toHaveAttribute('aria-selected', 'true');
  });

  test('docks-external-03: mounting a docked panel moves the one element; unmounting closes it and keeps its tab', async ({ page }) => {
    await mountWorkspace(page, { width: 1300, height: 815 });
    await page.evaluate(() => {
      const target = document.createElement('div');
      target.id = 'sidebar';
      Object.assign(target.style, { inlineSize: '340px', blockSize: '480px', display: 'flex', flexDirection: 'column' });
      window.__ui.stage.append(target);
    });
    const out = await page.evaluate(async () => {
      const ws = window.__ws;
      const target = document.querySelector('#sidebar');
      const result = {};
      const scene = ws.open('scene', { pin: true, tab: 'camera' });
      ws.open('inspect', { pin: true });
      await scene.updateComplete;
      const block = scene.querySelector('.block');
      const mounted = ws.mount('scene', target, { actions: ['close', 'pin'] });
      await mounted.updateComplete;
      result.moved = [mounted === scene, target.contains(scene), scene.dock, scene.querySelector('.block') === block, document.querySelectorAll('helios-panel[panel-id="scene"]').length];
      result.model = [window.__model.dockOf('scene'), window.__model.keys('right'), window.__model.keys('external'), window.__model.state.sideWidths.right];
      result.renders = window.__renders['scene:camera'];
      return result;
    });
    expect(out.moved).toEqual([true, true, 'external', true, 1]);
    expect(out.model).toEqual(['external', ['inspect'], ['scene'], 322]);
    expect(out.renders).toBe(1);
    // The actions the host asked for are there; the arrange action is not.
    const mounted = page.locator('#sidebar helios-panel');
    await expect(mounted.getByRole('button', { name: 'Keep Scene & effects open' })).toHaveCount(1);
    await expect(mounted.getByRole('button', { name: 'Close Scene & effects' })).toHaveCount(1);
    // Rule 7: a mounted panel never moves to the sheet of a phone.
    await resizeBox(page, 390, 700);
    expect(await page.evaluate(() => [window.__ws.panel('scene').closest('#sidebar') !== null, window.__ws.panel('scene').dock, window.__ws.panel('inspect').dock])).toEqual([true, 'external', 'sheet']);
    await resizeBox(page, 1300, 815);
    // Opening another panel does not close it, and opening it does not move it.
    expect(await page.evaluate(() => {
      window.__ws.open('layout');
      window.__ws.open('scene', { tab: 'advanced' });
      return [window.__ws.isOpen('scene'), window.__model.dockOf('scene'), window.__ws.panel('scene').closest('#sidebar') !== null, window.__ws.panel('scene').tab];
    })).toEqual([true, 'external', true, 'advanced']);

    // Unmounting closes the panel in the model and keeps its tab for the next mount.
    const after = await page.evaluate(async () => {
      const ws = window.__ws;
      const target = document.querySelector('#sidebar');
      const result = { unmounted: ws.unmount('scene'), again: ws.unmount('scene') };
      result.closed = [ws.isOpen('scene'), target.childElementCount, window.__model.keys('external'), window.__model.panel('scene').tab];
      const next = ws.mount('scene', target);
      await next.updateComplete;
      result.next = [next.tab, target.contains(next)];
      return result;
    });
    expect(after.unmounted).toBe(true);
    expect(after.again).toBe(false);
    expect(after.closed).toEqual([false, 0, [], 'advanced']);
    expect(after.next).toEqual(['advanced', true]);
    // The close button of a mounted panel that has one closes it in the model, and its place is free again.
    await page.evaluate(() => { window.__ws.mount('scene', document.querySelector('#sidebar'), { actions: ['close'] }); });
    await page.locator('#sidebar helios-panel').getByRole('button', { name: 'Close Scene & effects' }).click();
    await frames(page);
    expect(await page.evaluate(() => [window.__ws.isOpen('scene'), document.querySelectorAll('#sidebar helios-panel').length, window.__ws.unmount('scene')])).toEqual([false, 0, false]);
    // Without a container there is nothing to mount in.
    expect(await page.evaluate(() => {
      try { window.__ws.mount('layout', null); return 'mounted'; } catch (error) { return error.constructor.name; }
    })).toBe('TypeError');
  });
});

test.describe('row ends under forced colours', () => {
  test('theme-14: the grip of a row has a boundary in ButtonBorder that joins its two lines into one closed shape', async ({ page }) => {
    await openGallery(page, { component: 'dock-row', state: 'corners' });
    const { forced } = await expectForcedBoundaries(page, '.helios-row-ends__grip', { offset: -4, least: 2 });
    // The outline is drawn in the fourth pixel from each side of the grip: where its two lines are, and in their colour.
    const lines = await page.evaluate(() => [...document.querySelectorAll('.helios-row-ends__grip')].filter((grip) => grip.checkVisibility()).map((grip) => {
      const [outer, inner] = [grip.getBoundingClientRect(), grip.querySelector('.helios-row-ends__lines').getBoundingClientRect()];
      const style = getComputedStyle(grip.querySelector('.helios-row-ends__lines'));
      return { left: inner.left - outer.left, right: outer.right - inner.right, top: inner.top - outer.top, bottom: outer.bottom - inner.bottom, width: style.borderLeftWidth, colors: [style.borderLeftColor, style.borderRightColor] };
    }));
    for (const one of lines) {
      expect([one.left, one.right, one.width]).toEqual([3, 3, '1px']);
      expect(one.colors).toEqual([forced.system.ButtonBorder, forced.system.ButtonBorder]);
      // The lines lie inside the shape, which is longer than they are.
      expect(Math.min(one.top, one.bottom)).toBeGreaterThanOrEqual(4);
    }
  });
});
