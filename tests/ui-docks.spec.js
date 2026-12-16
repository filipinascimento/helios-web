// Docks, rows, dividers and row ends: docs/ui/spec/07_docks_and_arrangement.md, sections 1 to 6.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf, resizeBox } from './ui-docks-helpers.js';

const near = (actual, expected, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} is near ${expected}`).toBeLessThanOrEqual(tolerance);

test.describe('the arrangement in the page', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 1600 });
  });
  test.afterEach(() => watch.assertClean());

  for (const place of ['right', 'top', 'bottom', 'float', 'sheet']) {
    test(`minimizing a ${place} panel leaves the header and restores the same view and size`, async ({ page }) => {
      await mountWorkspace(page, place === 'sheet' ? { width: 390, height: 760, props: { layoutMode: 'phone' } } : {});
      await page.evaluate((place) => {
        const ws = window.__ws;
        const scene = ws.open('scene', { place: place === 'sheet' ? 'right' : place, tab: 'camera', pin: true });
        if (place === 'float') window.__model.resizeWindow('scene', { height: 360 });
        if (place === 'top' || place === 'bottom') window.__model.resizeRow(place, 250);
        if (place === 'sheet') ws.frame.sheet.setSize('tall');
        window.__sceneBody = scene.bodyElement;
      }, place);
      await frames(page, 5);
      const panel = panelOf(page, 'scene');
      await expect(panel).toHaveAttribute('data-dock', place);
      const toggle = panel.locator('[data-action-id="collapse"]');
      const expectPlainIcon = async (icon) => {
        await expect(toggle).toHaveJSProperty('icon', icon);
        await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(toggle).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
      };
      await expect(toggle).toHaveAccessibleName('Collapse Scene & effects');
      await expectPlainIcon('minus');
      const sizes = () => panel.evaluate((el) => {
        const outer = el.closest('helios-window, helios-dock-row, helios-sheet, helios-dock');
        return [el.headerElement.offsetHeight, el.offsetHeight, outer.offsetHeight];
      });
      const before = await sizes();
      expect(before[1]).toBeGreaterThan(150);
      await toggle.click();
      await page.mouse.move(0, 0);
      await expect(toggle).toHaveAccessibleName('Expand Scene & effects');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expectPlainIcon('plus');
      await expect(panel.locator('.block')).toBeHidden();
      await expect(panel.getByRole('tab')).toHaveCount(0);
      await frames(page);
      const [header, inner, outer] = await sizes();
      near(inner, header, 2);
      near(outer, header, 3);
      expect(await page.evaluate(() => window.__model.panel('scene'))).toMatchObject({ collapsed: true, pinned: true, tab: 'camera' });
      await toggle.press('Enter');
      await expect(panel.getByRole('tab', { name: 'Camera' })).toHaveAttribute('aria-selected', 'true');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expectPlainIcon('minus');
      await frames(page);
      expect(await sizes()).toEqual(before);
      expect(await page.evaluate(() => window.__ws.panel('scene').bodyElement === window.__sceneBody)).toBe(true);
      if (place === 'sheet') {
        await page.evaluate(() => window.__ws.frame.sheet.setSize('peek'));
        await expect(toggle).toHaveAccessibleName('Expand Scene & effects');
        await toggle.click();
        await expect(panel.locator('.block')).toBeVisible();
      }
    });
  }

  test('a scrolled stack releases empty space when a panel is minimized', async ({ page }) => {
    await mountWorkspace(page, { height: 540 });
    await page.evaluate(() => {
      window.__ws.open('layout', { pin: true });
      window.__ws.open('scene', { pin: true });
    });
    await frames(page);
    const column = page.locator('#box helios-dock[data-side="right"] .helios-dock__column');
    await column.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await frames(page);
    expect(await column.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await panelOf(page, 'scene').getByRole('button', { name: 'Collapse Scene & effects' }).click();
    await frames(page);
    expect(await column.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
    const area = await boxes(page);
    near(area.panels.layout.bottom, area.panels.scene.top);
    near(area.right.bottom, area.panels.scene.bottom);
    await page.evaluate(() => window.__ws.commands.run('panel.open', { id: 'scene', focus: true }));
    await expect(panelOf(page, 'scene').locator('.block')).toBeVisible();
    expect(await page.evaluate(() => window.__model.panel('scene').collapsed ?? false)).toBe(false);
  });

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
});
