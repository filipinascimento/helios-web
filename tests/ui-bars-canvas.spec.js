// The canvas toolbar: docs/ui/spec/08_bars_and_tools.md, section 5.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// A box as the canvas area of an application, with the toolbar at its top right, in a scope that gives it an
// instance as it reads one, tools of the test's own and commands that are recorded. Runs in the page.
// `window.__c` holds what a test needs: `bar`, `box`, `helios` (with `select(nodes, edges)`), `capabilities`,
// `registry`, `commands`, `calls` and `under` (what was pressed under the toolbar).
async function mountCanvas(page, { width = 420, height = 280, editing = true, props = {}, size = 'pointer', theme = 'dark' } = {}) {
  await openGallery(page, { theme });
  await page.evaluate(({ width, height, editing, props, size, theme }) => {
    const { lib, stage } = window.__ui;
    const handlers = new Map();
    const selection = { selectedNodes: new Set(), selectedEdges: new Set() };
    const helios = {
      network: {},
      behaviors: { has: (id) => id === 'selection', get: (id) => (id === 'selection' ? { state: selection } : null) },
      on(type, handler) {
        if (!handlers.has(type)) handlers.set(type, new Set());
        handlers.get(type).add(handler);
        return () => handlers.get(type).delete(handler);
      },
      select(nodes, edges = 0) {
        selection.selectedNodes = new Set(Array.from({ length: nodes }, (_, index) => index));
        selection.selectedEdges = new Set(Array.from({ length: edges }, (_, index) => index));
        for (const handler of [...(handlers.get('selection:changed') ?? [])]) handler({ type: 'selection:changed' });
      },
    };
    const calls = [];
    const state = { pointer: 'demo.pointer', fit: true };
    const pointer = (id, group, order, icon, label) => ({
      id, group, order, icon, label, exclusive: 'pointer', pressed: () => state.pointer === id, run: () => { state.pointer = id; calls.push(id); }, watch: [],
    });
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    for (const { id } of lib.BUILTIN_TOOLS) registry.tools.unregister(id);
    for (const tool of [
      ...(editing ? [
        { id: 'demo.delete', group: 'edit', order: 10, icon: 'delete-selection', label: 'Delete selection', run: () => { calls.push('demo.delete'); } },
        pointer('demo.add-node', 'edit', 20, 'add-node', 'Add node'),
        pointer('demo.add-edge', 'edit', 30, 'add-edge', 'Add edge'),
      ] : []),
      pointer('demo.lasso', 'select', 10, 'lasso', 'Lasso'),
      pointer('demo.rectangle', 'select', 20, 'rectangle', 'Rectangle'),
      pointer('demo.move', 'select', 30, 'move-nodes', 'Move nodes'),
      pointer('demo.pointer', 'select', 40, 'pointer', 'Pointer'),
      { id: 'demo.dimension', group: 'view', order: 10, label: 'Dimension: 2D', text: '2D', menuOrientation: 'horizontal', menu: () => [
        { id: '2d', type: 'radio', label: '2D', checked: true },
        { id: '3d', type: 'radio', label: '3D', checked: false },
      ] },
      { id: 'demo.fit', group: 'view', order: 20, icon: 'fit', label: 'Fit network', pressed: () => state.fit, run: () => { state.fit = !state.fit; calls.push('demo.fit'); }, watch: [] },
      { id: 'demo.layout', group: 'view', order: 30, icon: 'pause', label: 'Pause layout', run: () => { calls.push('demo.layout'); } },
      { id: 'demo.zoom-in', group: 'view', order: 40, icon: 'plus', label: 'Zoom in', run: (instance, event, context) => { calls.push(['demo.zoom-in', context.options.zoomFactor]); } },
      { id: 'demo.zoom-out', group: 'view', order: 50, icon: 'minus', label: 'Zoom out', run: () => { calls.push('demo.zoom-out'); } },
    ]) registry.tools.register(tool);
    const commands = new lib.CommandCollection();
    commands.register({ id: 'panel.open', label: 'Open panel', run: (argument) => { calls.push(['panel.open', argument?.id, argument?.tab]); } });

    const box = document.createElement('div');
    box.id = 'canvas';
    Object.assign(box.style, { position: 'relative', flex: 'none', inlineSize: `${width}px`, blockSize: `${height}px`, overflow: 'hidden' });
    // The graph under the toolbar: it records the presses that reach it.
    const under = [];
    const graph = document.createElement('div');
    graph.id = 'graph';
    Object.assign(graph.style, { position: 'absolute', inset: '0' });
    graph.addEventListener('pointerdown', (event) => under.push([Math.round(event.offsetX), Math.round(event.offsetY)]));
    const scope = new lib.HeliosScope();
    Object.assign(scope, { registry, helios, commands, theme, capabilities: { helios: true, network: true, selection: true, editing } });
    if (size === 'touch') scope.setAttribute('data-touch', '');
    const bar = lib.createElement(document, lib.HeliosCanvasToolbar, { chip: true, ...props });
    scope.append(bar);
    box.append(graph, scope);
    stage.append(box);
    window.__c = { bar, box, scope, helios, registry, commands, calls, under, capabilities: lib.contextOf(bar, 'capabilities') };
  }, { width, height, editing, props, size, theme });
  await frames(page, 3);
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

// The boxes of the parts, relative to the box the toolbar stands in.
const parts = (page) => page.evaluate(() => {
  const { bar, box } = window.__c;
  const origin = box.getBoundingClientRect();
  const round = (value) => Math.round(value * 100) / 100;
  const boxOf = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return { left: round(rect.left - origin.left), top: round(rect.top - origin.top), right: round(rect.right - origin.left), bottom: round(rect.bottom - origin.top), width: round(rect.width), height: round(rect.height) };
  };
  return {
    box: { width: round(origin.width), height: round(origin.height) },
    bar: boxOf(bar),
    row: boxOf(bar.rowElement),
    joint: boxOf(bar.querySelector('.helios-canvas-toolbar__joint')),
    corner: boxOf(bar.cornerElement),
    column: boxOf(bar.columnElement),
    chip: boxOf(bar.chipElement),
    rowTools: [...bar.rowElement.querySelectorAll('[data-bar-item]')].map(boxOf),
    columnTools: [...bar.columnElement.querySelectorAll('[data-bar-item]')].map(boxOf),
  };
});

// The name of the item that has focus.
const focused = (page) => page.evaluate(() => {
  const active = document.activeElement;
  return window.__c.bar.contains(active) ? active.getAttribute('aria-label') ?? active.textContent.trim() : null;
});

// The names of the items Tab stops at.
const tabStops = (page) => page.evaluate(() => [...window.__c.bar.querySelectorAll('[data-bar-item]')]
  .filter((item) => item.tabIndex === 0 && !item.hidden)
  .map((item) => item.getAttribute('aria-label') ?? item.textContent.trim()));

test.describe('the canvas toolbar', () => {
  test('the whole toolbar is one stop in the Tab order, and the arrow keys lead along each arm and around the corner', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    await page.evaluate(() => { window.__c.helios.select(3); });
    await frames(page);
    // Tab enters at the first tool, not at the chip, which comes and goes.
    expect(await tabStops(page)).toEqual(['Delete selection']);
    // A stop before the toolbar and one after it. (Safari stops at a button only when it is told to.)
    await page.evaluate(() => {
      const stop = (id) => {
        const button = document.createElement('button');
        button.id = id;
        button.textContent = id;
        button.tabIndex = 0;
        return button;
      };
      window.__c.box.before(stop('before'));
      window.__c.box.after(stop('after'));
      document.getElementById('before').focus();
    });
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('Delete selection');
    const walk = async (keys) => {
      const seen = [];
      for (const key of keys) {
        await page.keyboard.press(key);
        seen.push(await focused(page));
      }
      return seen;
    };
    // Along the row; the chip comes after its tools, and lies under them.
    expect(await walk(['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft'])).toEqual(['Add node', 'Add edge', 'Add node', 'Delete selection', 'Delete selection']);
    expect(await walk(['End', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home'])).toEqual(['Inspect 3', 'Pointer', 'Inspect 3', 'Pointer', 'Delete selection']);
    // Around the corner: the end of the row leads to it, and it leads back into the row and down the column.
    expect(await walk(['End', 'ArrowRight', 'ArrowRight', 'ArrowUp'])).toEqual(['Inspect 3', 'Helios Web links', 'Helios Web links', 'Helios Web links']);
    // The corner is of both arms: Home leads from it to the first tool of the row, End to the last of the column.
    expect(await walk(['Home', 'End', 'ArrowRight', 'End', 'ArrowUp', 'Home', 'ArrowUp'])).toEqual(['Delete selection', 'Inspect 3', 'Helios Web links', 'Zoom out', 'Zoom in', 'Dimension: 2D', 'Helios Web links']);
    expect(await walk(['ArrowLeft', 'ArrowRight', 'ArrowDown'])).toEqual(['Inspect 3', 'Helios Web links', 'Dimension: 2D']);
    // Along the column; its first tool leads back to the corner.
    expect(await walk(['ArrowDown', 'End', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'ArrowUp'])).toEqual(['Fit network', 'Zoom out', 'Zoom out', 'Zoom out', 'Zoom out', 'Dimension: 2D', 'Helios Web links']);
    // Tab leaves the toolbar from wherever focus is, and comes back to the same item.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await tabStops(page)).toEqual(['Fit network']);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('after');
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page)).toBe('Fit network');
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement.id)).toBe('before');
    // A tool is pressed with the keyboard as any button is.
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__c.calls)).toEqual(['demo.fit']);
    watch.assertClean();
  });

  test('bars-canvas-06: the corner is a button that shows a navigation named "Helios Web links" under itself, and promises no menu; Escape closes it', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const corner = page.getByRole('button', { name: 'Helios Web links' });
    // A button that shows and hides a list: it says whether the list is shown, and announces no popup.
    const says = () => corner.evaluate((button) => [button.getAttribute('aria-expanded'), button.getAttribute('aria-haspopup'), button.getAttribute('aria-controls')]);
    expect(await says()).toEqual(['false', null, null]);
    // The mark is drawn in the colour of the text: no picture is fetched.
    expect(await corner.evaluate((button) => [button.querySelector('svg').dataset.icon, button.querySelectorAll('img').length, getComputedStyle(button.querySelector('svg path:last-child')).fill === getComputedStyle(button).color]))
      .toEqual(['helios', 0, true]);
    await corner.click();
    const nav = page.getByRole('navigation', { name: 'Helios Web links' });
    await expect(nav).toBeVisible();
    await expect(corner).toHaveAttribute('aria-expanded', 'true');
    // While the list is shown the corner names it as what it controls.
    expect(await says()).toEqual(['true', null, await nav.getAttribute('id')]);
    expect(await nav.getByRole('link').evaluateAll((list) => list.map((link) => [link.textContent.trim(), link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')]))).toEqual([
      ['Helios Web website', 'https://heliosweb.io/', '_blank', 'noopener'],
      ['Open the app', 'https://heliosweb.io/app/', '_blank', 'noopener'],
      ['Documentation', 'https://heliosweb.io/docs/', '_blank', 'noopener'],
      ['Report a problem', 'https://github.com/filipinascimento/helios-web/issues/new', '_blank', 'noopener'],
    ]);
    // Below the corner, 4 pixels down, at its right edge; at least 165 wide, each link at least 34 high.
    const place = await page.evaluate(() => {
      const nav = document.querySelector('helios-menu').getBoundingClientRect();
      const corner = window.__c.bar.cornerElement.getBoundingClientRect();
      const joint = window.__c.bar.querySelector('.helios-canvas-toolbar__joint').getBoundingClientRect();
      return {
        below: Math.round(nav.top - corner.bottom),
        right: Math.round(nav.right - joint.right),
        width: nav.width,
        heights: [...document.querySelectorAll('helios-menu a')].map((link) => Math.round(link.getBoundingClientRect().height)),
      };
    });
    expect(place.below).toBe(4);
    expect(Math.abs(place.right)).toBeLessThanOrEqual(1);
    expect(place.width).toBeGreaterThanOrEqual(165);
    for (const height of place.heights) expect(height).toBeGreaterThanOrEqual(34);
    // Focus is on the first link; Escape closes the list and gives focus back to the corner.
    expect(await page.evaluate(() => document.activeElement.textContent.trim())).toBe('Helios Web website');
    await page.keyboard.press('Escape');
    await expect(nav).toHaveCount(0);
    await expect(corner).toHaveAttribute('aria-expanded', 'false');
    expect(await says()).toEqual(['false', null, null]);
    await expect(corner).toBeFocused();
    // Pressing the corner again while the list is open closes it.
    await corner.click();
    await expect(nav).toBeVisible();
    await corner.click();
    await expect(nav).toHaveCount(0);
    // A corner of the host with an action among its items is the button of a menu, and one with links only is not;
    // the button follows the items it is given.
    const custom = page.locator('.helios-canvas-toolbar__corner');
    await page.evaluate(() => { window.__c.bar.corner = { label: 'Lab menu', items: [{ label: 'Lab handbook', href: 'https://example.org/handbook' }, { label: 'About this view', run() {} }] }; });
    await expect(custom).toHaveAttribute('aria-haspopup', 'menu');
    await expect(custom).toHaveAccessibleName('Lab menu');
    await custom.click();
    await expect(page.getByRole('menu', { name: 'Lab menu' })).toBeVisible();
    await expect(custom).toHaveAttribute('aria-haspopup', 'menu');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.__c.bar.corner = { label: 'Lab links', items: [{ label: 'Lab handbook', href: 'https://example.org/handbook' }] }; });
    await expect(custom).toHaveAccessibleName('Lab links');
    expect(await custom.evaluate((button) => [button.getAttribute('aria-expanded'), button.getAttribute('aria-haspopup')])).toEqual(['false', null]);
    await custom.click();
    await expect(page.getByRole('navigation', { name: 'Lab links' })).toBeVisible();
    expect(await custom.evaluate((button) => [button.getAttribute('aria-expanded'), button.getAttribute('aria-haspopup')])).toEqual(['true', null]);
    watch.assertClean();
  });

  test('bars-canvas-08: the chip says how much is selected and asks for the Inspector; it leaves with the selection', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const chip = page.locator('.helios-canvas-toolbar__chip');
    await expect(chip).toBeHidden();
    await page.evaluate(() => { window.__c.helios.select(2, 1); });
    await expect(chip).toBeVisible();
    // Nodes and edges together.
    await expect(page.getByRole('button', { name: 'Inspect 3' })).toBeVisible();
    // Under the row, 5 pixels down, at its end.
    const at = await parts(page);
    expect(Math.round(at.chip.top - at.row.bottom)).toBe(5);
    expect(at.chip.right).toBe(at.row.right);
    // A large count is written as the reader's language writes numbers.
    await page.evaluate(() => { window.__c.helios.select(1200, 34); });
    await expect(chip).toHaveText(`Inspect ${(1234).toLocaleString()}`);
    // The text changes in place: the chip is the same element, and nothing else was built again.
    const stable = await page.evaluate(async () => {
      const { bar, helios } = window.__c;
      const before = [bar.chipElement, bar.toolElement('demo.pointer'), bar.cornerElement];
      helios.select(7);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [bar.chipElement.textContent, bar.chipElement === before[0], bar.toolElement('demo.pointer') === before[1], bar.cornerElement === before[2]];
    });
    expect(stable).toEqual(['Inspect 7', true, true, true]);

    // Pressing it tells the host, and opens the Inspector through the command of the workspace.
    await page.evaluate(() => { window.__c.box.addEventListener('helios-inspect', (event) => window.__c.calls.push(['helios-inspect', event.detail.nodes, event.detail.edges])); });
    await chip.click();
    expect(await page.evaluate(() => window.__c.calls)).toEqual([['helios-inspect', 7, 0], ['panel.open', 'inspect', 'inspect']]);
    // A host that cancels the event does something else.
    await page.evaluate(() => {
      window.__c.calls.length = 0;
      window.__c.box.addEventListener('helios-inspect', (event) => event.preventDefault());
    });
    await chip.click();
    expect(await page.evaluate(() => window.__c.calls)).toEqual([['helios-inspect', 7, 0]]);

    // With focus on the chip, clearing the selection moves focus to a tool: it is not lost.
    await chip.focus();
    await page.evaluate(() => { window.__c.helios.select(0); });
    await expect(chip).toBeHidden();
    expect(await focused(page)).not.toBeNull();

    // `chip: false`, and a scope without the selection capability: no chip.
    await page.evaluate(async () => {
      window.__c.helios.select(4);
      window.__c.bar.chip = false;
      await window.__c.bar.updateComplete;
    });
    await expect(chip).toBeHidden();
    await page.evaluate(async () => {
      window.__c.bar.chip = true;
      await window.__c.bar.updateComplete;
    });
    await expect(chip).toHaveText('Inspect 4');
    await page.evaluate(() => { window.__c.capabilities.set('selection', false); });
    await expect(chip).toBeHidden();
    watch.assertClean();
  });

  test('the toolbar is built once: a state that changes patches the part that shows it', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const changes = await page.evaluate(async () => {
      const { bar, helios } = window.__c;
      const seen = [];
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'childList') seen.push(`${record.target.className || record.target.localName}: +${record.addedNodes.length} -${record.removedNodes.length}`);
        }
      });
      observer.observe(bar, { childList: true, subtree: true });
      const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      helios.select(3);
      await wait();
      helios.select(4);
      await wait();
      bar.toolElement('demo.lasso').click();
      await wait();
      bar.zoomFactor = 2;
      await bar.updateComplete;
      await wait();
      observer.disconnect();
      return seen;
    });
    // Only the text of the chip was written: once when it appeared, once when the count changed.
    expect(changes).toEqual(['helios-canvas-toolbar__chip: +1 -0', 'helios-canvas-toolbar__chip: +1 -1']);
    watch.assertClean();
  });
});
