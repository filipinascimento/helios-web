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
    const bar = lib.createElement(document, lib.HeliosCanvasToolbar, props);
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
  test('a row and a column meet in a corner: one toolbar of two groups, its parts joined in one frame', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const toolbar = page.getByRole('toolbar', { name: 'Canvas tools' });
    await expect(toolbar).toHaveCount(1);
    // The arms are groups of the one toolbar, not toolbars inside a toolbar.
    await expect(page.getByRole('toolbar')).toHaveCount(1);
    expect(await toolbar.evaluate((bar) => bar.getAttribute('aria-orientation'))).toBeNull();
    const row = toolbar.getByRole('group', { name: 'Selection and editing' });
    const column = toolbar.getByRole('group', { name: 'View' });
    expect(await row.getByRole('button').evaluateAll((list) => list.map((item) => item.getAttribute('aria-label'))))
      .toEqual(['Delete selection', 'Add node', 'Add edge', 'Lasso', 'Rectangle', 'Move nodes', 'Pointer']);
    expect(await column.getByRole('button').evaluateAll((list) => list.map((item) => item.getAttribute('aria-label'))))
      .toEqual(['Dimension: 2D', 'Fit network', 'Pause layout', 'Zoom in', 'Zoom out']);
    await expect(toolbar.getByRole('button', { name: 'Helios Web links' })).toHaveAttribute('aria-expanded', 'false');
    // The row draws no line between its groups.
    expect(await row.locator('.helios-bar__separator').evaluateAll((list) => list.map((line) => getComputedStyle(line).display))).toEqual(['none']);

    const at = await parts(page);
    // At the top right of its place, 8 pixels in.
    expect(at.bar.top).toBe(8);
    expect(at.box.width - at.bar.right).toBe(8);
    // The corner is a square of the bar's thickness; the arms are as thick, and start where it ends.
    expect([at.joint.width, at.joint.height]).toEqual([40, 40]);
    expect([at.row.height, at.row.top, at.row.right]).toEqual([40, at.joint.top, at.joint.left]);
    expect([at.column.width, at.column.left, at.column.top]).toEqual([40, at.joint.left, at.joint.bottom]);
    for (const tool of [...at.rowTools, ...at.columnTools]) expect([tool.width, tool.height]).toEqual([35, 35]);
    // The tools touch: no gap between them.
    expect(at.rowTools.map((tool) => tool.left)).toEqual(at.rowTools.map((_, index) => at.rowTools[0].left + 35 * index));
    expect(at.columnTools.map((tool) => tool.top)).toEqual(at.columnTools.map((_, index) => at.columnTools[0].top + 35 * index));
    // The row is laid out from the corner: its last tool stands beside it.
    expect(at.row.right - at.rowTools.at(-1).right).toBeLessThanOrEqual(3);

    // One frame: each part is open towards the others, and rounded where the frame turns.
    const frame = await page.evaluate(() => {
      const { bar } = window.__c;
      const read = (element) => {
        const style = getComputedStyle(element);
        return {
          widths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].join(' '),
          radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].join(' '),
          color: style.borderTopColor === 'rgba(0, 0, 0, 0)' ? style.borderLeftColor : style.borderTopColor,
          fill: style.backgroundColor,
        };
      };
      const probe = document.createElement('span');
      probe.style.color = 'var(--helios-ui-border-strong)';
      bar.append(probe);
      const strong = getComputedStyle(probe).color;
      probe.remove();
      return { row: read(bar.rowElement), joint: read(bar.querySelector('.helios-canvas-toolbar__joint')), column: read(bar.columnElement), strong };
    });
    expect(frame.row.widths).toBe('1px 0px 1px 1px');
    expect(frame.joint.widths).toBe('1px 1px 0px 0px');
    expect(frame.column.widths).toBe('0px 1px 1px 1px');
    expect(frame.row.radius).toBe('7px 0px 0px 7px');
    expect(frame.joint.radius).toBe('0px 7px 0px 0px');
    expect(frame.column.radius).toBe('0px 0px 7px 7px');
    expect([frame.row.color, frame.joint.color, frame.column.color]).toEqual([frame.strong, frame.strong, frame.strong]);
    expect(new Set([frame.row.fill, frame.joint.fill, frame.column.fill]).size).toBe(1);
    watch.assertClean();
    expect(watch.warnings).toEqual([]);
  });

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

  test('bars-canvas-14: from the corner Home leads to the first tool of the row and End to the last of the column; an arm without tools leaves the corner where it is', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const corner = () => page.evaluate(() => { window.__c.bar.cornerElement.focus(); });
    const press = async (key) => {
      await page.keyboard.press(key);
      return focused(page);
    };
    await corner();
    expect(await focused(page)).toBe('Helios Web links');
    expect(await press('Home')).toBe('Delete selection');
    await corner();
    expect(await press('End')).toBe('Zoom out');
    // In an arm the two keys stay in the arm: the arrow that points at the corner reaches it.
    expect(await press('Home')).toBe('Dimension: 2D');
    expect(await press('ArrowUp')).toBe('Helios Web links');
    expect(await press('ArrowLeft')).toBe('Pointer');
    expect(await press('Home')).toBe('Delete selection');
    expect(await press('End')).toBe('Pointer');
    expect(await press('ArrowRight')).toBe('Helios Web links');
    // Neither key opens the menu of the corner, and no tool was run.
    expect(await page.evaluate(() => [window.__c.bar.cornerElement.getAttribute('aria-expanded'), document.querySelectorAll('helios-menu').length, window.__c.calls])).toEqual(['false', 0, []]);

    // Without a column the corner is the last stop of the toolbar: End stays, Home still leads into the row.
    const arms = (rowTools, columnTools) => page.evaluate(async ([rowTools, columnTools]) => {
      const { bar } = window.__c;
      Object.assign(bar, { rowTools, columnTools });
      await bar.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, [rowTools, columnTools]);
    await arms(null, []);
    await corner();
    expect(await press('End')).toBe('Helios Web links');
    expect(await press('Home')).toBe('Delete selection');
    // Without a row it is the first stop: Home stays, End leads down the column.
    await arms([], null);
    await corner();
    expect(await press('Home')).toBe('Helios Web links');
    expect(await press('End')).toBe('Zoom out');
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

  test('bars-canvas-07: without a corner button the row and the column meet in a plain corner', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page, { props: { corner: false } });
    await expect(page.getByRole('button', { name: 'Helios Web links' })).toHaveCount(0);
    expect(await page.evaluate(() => window.__c.bar.cornerElement)).toBeNull();
    const at = await parts(page);
    // The frame is the same one: the joint still stands between the arms.
    expect([at.joint.width, at.joint.height, at.row.right, at.column.top]).toEqual([40, 40, at.joint.left, at.joint.bottom]);
    expect(await page.evaluate(() => {
      const style = getComputedStyle(window.__c.bar.querySelector('.helios-canvas-toolbar__joint'));
      return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth, style.backgroundColor === getComputedStyle(window.__c.bar.rowElement).backgroundColor];
    })).toEqual(['1px', '1px', '0px', '0px', true]);
    // The arrow keys lead from one arm straight to the other.
    await page.evaluate(() => { window.__c.bar.focusItem(); });
    await page.keyboard.press('End');
    expect(await focused(page)).toBe('Pointer');
    await page.keyboard.press('ArrowRight');
    expect(await focused(page)).toBe('Dimension: 2D');
    await page.keyboard.press('ArrowUp');
    expect(await focused(page)).toBe('Pointer');

    // The corner comes back when the host asks for it, and leaves again, without the tools being built again.
    const kept = await page.evaluate(async () => {
      const { bar } = window.__c;
      const tool = bar.toolElement('demo.fit');
      bar.corner = null;
      await bar.updateComplete;
      const shown = Boolean(bar.cornerElement);
      bar.corner = false;
      await bar.updateComplete;
      return [shown, bar.cornerElement, bar.toolElement('demo.fit') === tool];
    });
    expect(kept).toEqual([true, null, true]);
    watch.assertClean();
  });

  test('a host gives the corner its own name, icon and items: links and actions', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    await page.evaluate(async () => {
      const { bar, calls } = window.__c;
      bar.corner = { label: 'Lab menu', icon: 'network', items: [
        { id: 'handbook', label: 'Lab handbook', href: 'https://example.org/handbook' },
        { id: 'about', label: 'About this view', run: () => { calls.push('about'); } },
      ] };
      await bar.updateComplete;
    });
    const corner = page.getByRole('button', { name: 'Lab menu' });
    expect(await corner.evaluate((button) => button.querySelector('svg').dataset.icon)).toBe('network');
    await corner.click();
    // Links and actions together are a menu, named after the button.
    const menu = page.getByRole('menu', { name: 'Lab menu' });
    await expect(menu).toBeVisible();
    expect(await menu.getByRole('menuitem').evaluateAll((list) => list.map((item) => [item.textContent.trim(), item.getAttribute('href')]))).toEqual([
      ['Lab handbook', 'https://example.org/handbook'],
      ['About this view', null],
    ]);
    await menu.getByRole('menuitem', { name: 'About this view' }).click();
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => window.__c.calls)).toEqual(['about']);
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

  test('bars-canvas-09: where the row does not fit it wraps, stays inside its place, and the graph under the empty cell is within reach', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page, { width: 190 });
    const at = await parts(page);
    // Further lines of whole tools, growing down and to the left.
    expect(at.row.height).toBeGreaterThan(40);
    expect(new Set(at.rowTools.map((tool) => tool.top)).size).toBeGreaterThan(1);
    // The row keeps 20 pixels from the left edge of its place.
    expect(at.row.left).toBeGreaterThanOrEqual(20);
    for (const tool of at.rowTools) {
      expect(tool.left).toBeGreaterThanOrEqual(at.row.left);
      expect(tool.right).toBeLessThanOrEqual(at.row.right);
      expect([tool.width, tool.height]).toEqual([35, 35]);
    }
    // The first tools are on the first line, and each line ends beside the column.
    expect(at.rowTools[0].top).toBeLessThan(at.rowTools.at(-1).top);
    expect(at.row.right).toBe(at.joint.left);
    // The corner and the column keep their place.
    expect([at.joint.top, at.box.width - at.joint.right, at.column.top]).toEqual([8, 8, at.joint.bottom]);

    // Under the row and left of the column the toolbar has nothing: a press there reaches the graph.
    const point = { x: at.row.left + 10, y: at.column.bottom - 10 };
    expect(point.y).toBeGreaterThan(at.row.bottom);
    const origin = await page.evaluate(() => { const rect = window.__c.box.getBoundingClientRect(); return { x: rect.left, y: rect.top }; });
    await page.mouse.click(origin.x + point.x, origin.y + point.y);
    expect(await page.evaluate(() => window.__c.under.length)).toBe(1);
    // And one on a tool does not.
    await page.mouse.click(origin.x + at.rowTools[0].left + 17, origin.y + at.rowTools[0].top + 17);
    expect(await page.evaluate(() => [window.__c.under.length, window.__c.calls])).toEqual([1, ['demo.delete']]);

    // With room again the row is one line.
    await page.evaluate(() => { window.__c.box.style.inlineSize = '420px'; });
    await frames(page);
    expect((await parts(page)).row.height).toBe(40);
    watch.assertClean();
  });

  test('bars-canvas-11: in a short place the column scrolls, and its last tool can be reached', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page, { height: 150 });
    const at = await parts(page);
    // The toolbar keeps 8 pixels from the bottom of its place.
    expect(at.column.bottom).toBeLessThanOrEqual(at.box.height - 8);
    const scroll = () => page.evaluate(() => {
      const track = window.__c.bar.columnElement.trackElement;
      return { top: track.scrollTop, room: track.scrollHeight - track.clientHeight };
    });
    expect((await scroll()).room).toBeGreaterThan(0);
    // The keyboard brings the last tool into view.
    await page.evaluate(() => { window.__c.bar.columnElement.focusItem(0); });
    await page.keyboard.press('End');
    expect(await focused(page)).toBe('Zoom out');
    const last = (await parts(page)).columnTools.at(-1);
    const column = (await parts(page)).column;
    expect(last.top).toBeGreaterThanOrEqual(column.top);
    expect(last.bottom).toBeLessThanOrEqual(column.bottom);
    expect((await scroll()).top).toBeGreaterThan(0);
    // The row and the corner did not move.
    expect([(await parts(page)).row.top, (await parts(page)).joint.top]).toEqual([8, 8]);
    watch.assertClean();
  });

  test('bars-canvas-04: with touch the corner is 43 pixels, the tools 39, and the arms as thick as the corner', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page, { size: 'touch' });
    await page.evaluate(() => { window.__c.helios.select(2); });
    await frames(page);
    const at = await parts(page);
    expect([at.joint.width, at.joint.height, at.row.height, at.column.width]).toEqual([43, 43, 43, 43]);
    for (const tool of [...at.rowTools, ...at.columnTools]) expect([tool.width, tool.height]).toEqual([39, 39]);
    // The chip is a touch target too.
    expect(at.chip.height).toBeGreaterThanOrEqual(36);
    // The choices of the dimension button have the size of the tools.
    await page.getByRole('button', { name: 'Dimension: 2D' }).click();
    const choices = await page.getByRole('menuitemradio').evaluateAll((list) => list.map((item) => { const rect = item.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; }));
    expect(choices).toEqual([[39, 39], [39, 39]]);
    watch.assertClean();
  });

  test('bars-canvas-02: the choices of the dimension button lie beside the column, level with the button', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const button = page.getByRole('button', { name: 'Dimension: 2D' });
    await button.click();
    const menu = page.getByRole('menu', { name: 'Dimension: 2D' });
    await expect(menu).toBeVisible();
    const place = await page.evaluate(() => {
      const { bar } = window.__c;
      const tool = bar.toolElement('demo.dimension').getBoundingClientRect();
      const column = bar.columnElement.getBoundingClientRect();
      return [...document.querySelectorAll('helios-menu [role="menuitemradio"]')].map((item) => {
        const rect = item.getBoundingClientRect();
        return { level: Math.abs(rect.top - tool.top) <= 1, beside: rect.right <= column.left + 1, size: [Math.round(rect.width), Math.round(rect.height)] };
      });
    });
    expect(place).toEqual([{ level: true, beside: true, size: [35, 35] }, { level: true, beside: true, size: [35, 35] }]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(button).toBeFocused();
    watch.assertClean();
  });

  test('the groups of each arm, the zoom factor and the name are the host\'s to set; a tool registered later gets its button', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page, { props: { zoomFactor: 2, label: 'Graph tools' } });
    await expect(page.getByRole('toolbar', { name: 'Graph tools' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    expect(await page.evaluate(() => window.__c.calls)).toEqual([['demo.zoom-in', 2]]);
    const names = () => page.evaluate(() => {
      const { bar } = window.__c;
      const read = (arm) => [...arm.querySelectorAll('[data-bar-item]')].map((item) => item.dataset.itemId);
      return { row: read(bar.rowElement), column: read(bar.columnElement) };
    });
    // A tool of a group an arm shows is added where its order puts it; the other buttons are kept.
    const kept = await page.evaluate(async () => {
      const { bar, registry } = window.__c;
      const fit = bar.toolElement('demo.fit');
      registry.tools.register({ id: 'lab.reset', group: 'view', order: 25, icon: 'reset', label: 'Reset view', run() {} });
      registry.tools.register({ id: 'lab.note', group: 'lab', icon: 'pin', label: 'Add note', run() {} });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return bar.toolElement('demo.fit') === fit;
    });
    expect(kept).toBe(true);
    expect(await names()).toEqual({
      row: ['demo.delete', 'demo.add-node', 'demo.add-edge', 'demo.lasso', 'demo.rectangle', 'demo.move', 'demo.pointer'],
      column: ['demo.dimension', 'demo.fit', 'lab.reset', 'demo.layout', 'demo.zoom-in', 'demo.zoom-out'],
    });
    // The host chooses the groups of each arm.
    await page.evaluate(async () => {
      const { bar } = window.__c;
      bar.rowTools = ['select'];
      bar.columnTools = ['view', 'lab'];
      bar.zoomFactor = 3;
      await bar.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    expect(await names()).toEqual({
      row: ['demo.lasso', 'demo.rectangle', 'demo.move', 'demo.pointer'],
      column: ['demo.dimension', 'demo.fit', 'lab.reset', 'demo.layout', 'demo.zoom-in', 'demo.zoom-out', 'lab.note'],
    });
    await page.evaluate(() => { window.__c.calls.length = 0; });
    await page.getByRole('button', { name: 'Zoom in' }).click();
    expect(await page.evaluate(() => window.__c.calls)).toEqual([['demo.zoom-in', 3]]);
    watch.assertClean();
  });

  test('without a network the toolbar is not shown, and it keeps no room', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    expect(await page.evaluate(() => window.__c.bar.reservedWidth)).toBe(40);
    await page.evaluate(() => { window.__c.capabilities.set('network', false); });
    await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toHaveCount(0);
    expect(await page.evaluate(() => [window.__c.bar.hasAttribute('data-empty'), window.__c.bar.reservedWidth])).toEqual([true, 0]);
    await page.evaluate(() => { window.__c.capabilities.set('network', true); });
    await expect(page.getByRole('toolbar', { name: 'Canvas tools' })).toBeVisible();
    // A host that does not want legends kept clear of the column says so.
    expect(await page.evaluate(async () => {
      const { bar } = window.__c;
      bar.reserveLegendSpace = false;
      await bar.updateComplete;
      return bar.reservedWidth;
    })).toBe(0);
    watch.assertClean();
  });

  for (const theme of ['dark', 'light', 'high-contrast']) {
    test(`bars-canvas-12: in the ${theme} theme the tools, the pressed tool and the chip can be read`, async ({ page }) => {
      const watch = watchPage(page);
      await mountCanvas(page, { theme });
      await page.evaluate(() => { window.__c.helios.select(3); });
      await frames(page, 3);
      const read = () => page.evaluate(() => {
        const { bar } = window.__c;
        const channel = (value) => { const part = value / 255; return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4; };
        const parse = (text) => {
          const canvas = document.createElement('canvas');
          canvas.width = 1; canvas.height = 1;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          context.fillStyle = text;
          context.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
          return [r, g, b, a / 255];
        };
        // A fill that lets the graph through is read over the darkest and the lightest the graph can be.
        const over = (front, back) => front.slice(0, 3).map((value, index) => value * front[3] + back[index] * (1 - front[3]));
        const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
        const ratio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
        const scheme = getComputedStyle(bar).colorScheme.includes('light') ? [255, 255, 255] : [0, 0, 0];
        const worst = (text, fills) => {
          let back = scheme;
          for (const fill of fills) back = over(parse(fill), back);
          return ratio(parse(text).slice(0, 3), back);
        };
        const frame = getComputedStyle(bar.rowElement).backgroundColor;
        const plain = bar.toolElement('demo.lasso');
        const pressed = bar.toolElement('demo.pointer');
        return {
          tool: worst(getComputedStyle(plain).color, [frame, getComputedStyle(plain).backgroundColor]),
          pressed: worst(getComputedStyle(pressed).color, [frame, getComputedStyle(pressed).backgroundColor]),
          chip: worst(getComputedStyle(bar.chipElement).color, [getComputedStyle(bar.chipElement).backgroundColor]),
          corner: worst(getComputedStyle(bar.cornerElement).color, [frame]),
          differs: getComputedStyle(pressed).backgroundColor !== getComputedStyle(plain).backgroundColor,
        };
      });
      // The colours of a tool that was just pressed change over a moment.
      await expect.poll(async () => (await read()).pressed).toBeGreaterThanOrEqual(4.5);
      const contrasts = await read();
      expect(contrasts.tool).toBeGreaterThanOrEqual(4.5);
      expect(contrasts.pressed).toBeGreaterThanOrEqual(4.5);
      expect(contrasts.chip).toBeGreaterThanOrEqual(4.5);
      expect(contrasts.corner).toBeGreaterThanOrEqual(3);
      // The pressed tool does not rely on its name alone.
      expect(contrasts.differs).toBe(true);
      watch.assertClean();
    });
  }

  test('bars-canvas-13: the toolbar follows the theme of its scope when it changes, and the material of the surface', async ({ page }) => {
    const watch = watchPage(page);
    await mountCanvas(page);
    const read = () => page.evaluate(() => {
      const { bar } = window.__c;
      return {
        fill: getComputedStyle(bar.rowElement).backgroundColor,
        joint: getComputedStyle(bar.querySelector('.helios-canvas-toolbar__joint')).backgroundColor,
        text: getComputedStyle(bar.toolElement('demo.lasso')).color,
        blur: getComputedStyle(bar.rowElement).backdropFilter ?? getComputedStyle(bar.rowElement).webkitBackdropFilter,
      };
    });
    const dark = await read();
    const kept = await page.evaluate(async () => {
      const { bar, scope } = window.__c;
      const tool = bar.toolElement('demo.lasso');
      scope.theme = 'light';
      await scope.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return bar.toolElement('demo.lasso') === tool;
    });
    // The colours change; nothing is built again.
    expect(kept).toBe(true);
    const light = await read();
    expect(light.fill).not.toBe(dark.fill);
    expect(light.text).not.toBe(dark.text);
    expect(light.joint).toBe(light.fill);
    // With the solid material the three parts are filled with the chrome colour, without a blur.
    const solid = await page.evaluate(() => {
      const { bar, scope } = window.__c;
      scope.setAttribute('data-surface', 'solid');
      const probe = document.createElement('span');
      probe.style.color = 'var(--helios-ui-chrome)';
      bar.append(probe);
      const chrome = getComputedStyle(probe).color;
      probe.remove();
      const style = (element) => getComputedStyle(element);
      const parts = [bar.rowElement, bar.querySelector('.helios-canvas-toolbar__joint'), bar.columnElement];
      return { chrome, fills: parts.map((part) => style(part).backgroundColor), blurs: parts.map((part) => style(part).backdropFilter ?? style(part).webkitBackdropFilter) };
    });
    expect(solid.fills).toEqual([solid.chrome, solid.chrome, solid.chrome]);
    expect(solid.blurs).toEqual(['none', 'none', 'none']);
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
