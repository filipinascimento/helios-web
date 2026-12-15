// <helios-mapping-board> and its cables: docs/ui/spec/10_editors.md, sections 4 and 5.
// The cases of the mockup's tests mapping-cables.mjs and mapping-connectors.mjs, ported.
import { expect, test } from '@playwright/test';
import { classicScrollbars, mountCustom, watchPage } from './ui-helpers.js';

const ROW = '.helios-mapping-board__socket';
const src = (page, name) => page.locator(`${ROW}[data-attribute="${name}"]`);
const dst = (page, id) => page.locator(`${ROW}[data-channel="${id}"]`);
const port = (row) => row.locator('.helios-mapping-board__port');
const body = (row) => row.locator('.helios-mapping-board__body');
const dot = (row) => row.locator('.helios-mapping-board__connector');
const strand = (page, id) => page.locator(`.helios-mapping-board__cable[data-channel="${id}"] .helios-mapping-board__cable-strand`);
const frames = (page, count = 2) => page.evaluate((n) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(n);
}), count);

async function centre(locator) {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
}

async function drag(page, a, b) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 9 });
  await page.mouse.up();
  await frames(page);
}

const connection = (page, channel) => page.evaluate((id) => window.__ui.element.shownConnections[id] ?? null, channel);

// A host's lists, as mapping-cables.mjs: two attributes and forty more, four channels.
async function mountHost(page, { width = 360, connections = { color: 'Group', size: 'Score' }, size = 'pointer' } = {}) {
  await mountCustom(page, ({ lib, el }) => {
    const out = { selects: [], connects: [], disconnects: [], previews: [] };
    window.__out = out;
    const board = el(lib.HeliosMappingBoard, {
      scope: '',
      sources: ['Group', 'Score', ...Array.from({ length: 40 }, (_, i) => `Metric${i}`)].map((name) => ({ name, kind: name === 'Group' ? 'category' : 'number' })),
      channels: [
        { id: 'color', label: 'Color', colorToken: '--helios-ui-channel-color' },
        { id: 'size', label: 'Size', colorToken: '--helios-ui-channel-size' },
        { id: 'shape', label: 'Shape', colorToken: '--helios-ui-channel-shape' },
        { id: 'outline', label: 'Outline width', colorToken: '--helios-ui-channel-outline' },
      ],
      connections: window.__connections,
      canConnect: (id, field) => id !== 'size' || field !== 'Group',
    });
    board.addEventListener('helios-select', (event) => out.selects.push(event.detail));
    board.addEventListener('helios-connect', (event) => out.connects.push(event.detail));
    board.addEventListener('helios-disconnect', (event) => out.disconnects.push(event.detail));
    board.addEventListener('helios-preview', (event) => out.previews.push(event.detail));
    return board;
  }, { width, size });
  await page.evaluate((value) => {
    window.__ui.element.connections = value;
    return window.__ui.element.updateComplete;
  }, connections);
  await page.evaluate(() => {
    window.__ui.frame.style.cssText += ';position:absolute;left:80px;top:60px';
  });
  await frames(page, 3);
}

// The engine fixture with a Float, a String and a Category attribute on the nodes, and the board with scope="node".
async function mountEngine(page, { width = 360 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await classicScrollbars(page);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async (frameWidth) => {
    const ui = window.__ui;
    const { lib, AttributeType } = ui;
    lib.defineHeliosUI();
    await ui.create({}, { width: 640, height: 420 });
    const network = ui.helios.network;
    const ids = network.withBufferAccess(() => Array.from(network.nodeIndices));
    network.defineNodeAttribute('Score', AttributeType.Float, 1);
    network.defineNodeAttribute('Topic', AttributeType.String, 1);
    network.defineNodeAttribute('Group', AttributeType.String, 1);
    ids.forEach((id, index) => {
      network.setNodeStringAttribute('Topic', id, `t${index}`);
      network.setNodeStringAttribute('Group', id, ['a', 'b', 'c'][index % 3]);
    });
    network.categorizeNodeAttribute('Group', { sortOrder: 'alphabetical' });
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('Score').view;
      ids.forEach((id, index) => { view[id] = index; });
    });
    const scope = new lib.HeliosScope();
    scope.helios = ui.helios;
    scope.theme = 'dark';
    const frame = document.createElement('div');
    frame.style.cssText = `position:absolute;left:700px;top:20px;width:${frameWidth}px`;
    const board = lib.createElement(document, lib.HeliosMappingBoard, { scope: 'node' });
    frame.append(board);
    scope.append(frame);
    document.body.append(scope);
    Object.assign(ui, { board, element: board, scope });
    await board.updateComplete;
  }, width);
  await frames(page, 3);
}

const engineConfig = (page, channel) => page.evaluate((id) => {
  const config = window.__ui.helios.behavior.mappers.getChannelConfig('node', id);
  return config ? { type: config.type, attributes: config.attributes } : null;
}, channel);

test.describe('mapping board, with a host\'s lists', () => {
  test.use({ viewport: { width: 900, height: 800 } });
  let watch;
  test.beforeEach(async ({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('edit-board-01, 02: cables are curves; a body selects without targets; arming dims the channels that cannot take it', async ({ page }) => {
    await mountHost(page);
    await expect(strand(page, 'color')).toHaveCount(1);
    expect(await strand(page, 'color').getAttribute('d')).toContain('Q');
    await expect(page.locator('.helios-mapping-board__head', { hasText: 'Visuals' })).toBeVisible();
    await body(src(page, 'Group')).click();
    expect(await page.evaluate(() => window.__out.selects.at(-1))).toEqual({ attribute: 'Group' });
    await body(dst(page, 'size')).hover();
    expect(await page.locator(`${ROW}[data-state], ${ROW}[data-target], .helios-mapping-board__cable[data-loose="true"]`).count()).toBe(0);
    await body(dst(page, 'size')).click();
    expect(await page.evaluate(() => window.__out.selects.at(-1))).toEqual({ channel: 'size' });
    await expect(body(dst(page, 'size'))).toHaveAttribute('aria-pressed', 'true');
    expect(await connection(page, 'size')).toBe('Score');

    await port(src(page, 'Group')).click();
    await expect(port(dst(page, 'size'))).toBeDisabled();
    await expect(body(dst(page, 'size'))).toBeEnabled();
    await expect(dst(page, 'color')).toHaveAttribute('data-state', 'available');
    await expect(dst(page, 'size')).toHaveAttribute('data-state', 'incompatible');
    expect(await dst(page, 'size').evaluate((row) => getComputedStyle(row).opacity)).toBe('0.38');
    await expect(page.locator('.helios-mapping-board__cable[data-loose="true"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(port(dst(page, 'size'))).toBeEnabled();
    await expect(page.locator(`${ROW}[data-state]`)).toHaveCount(0);
  });

  test('edit-board-03, 04, 05: click to connect, drag to move, rewire the source end, disconnect two ways', async ({ page }) => {
    await mountHost(page);
    await port(src(page, 'Score')).click();
    await expect(port(src(page, 'Score'))).toHaveAttribute('aria-pressed', 'true');
    await port(dst(page, 'shape')).click();
    expect(await connection(page, 'shape')).toBe('Score');
    await expect(page.locator('.helios-mapping-board__status')).toHaveText('Score connected to Shape');

    await drag(page, await centre(dot(dst(page, 'shape'))), await centre(dst(page, 'outline')));
    expect(await connection(page, 'outline')).toBe('Score');
    expect(await connection(page, 'shape')).toBe(null);
    expect(await page.evaluate(() => window.__out.connects.at(-1))).toEqual({ channel: 'outline', attribute: 'Score', from: 'shape' });

    // The cable near its attribute end, dragged to another attribute.
    await frames(page, 4);
    const hit = page.locator('.helios-mapping-board__cable[data-channel="outline"] .helios-mapping-board__cable-hit');
    const nearSource = await hit.evaluate((path) => {
      const point = path.getPointAtLength(path.getTotalLength() * 0.22).matrixTransform(path.getScreenCTM());
      return { x: point.x, y: point.y };
    });
    await drag(page, nearSource, await centre(src(page, 'Group')));
    expect(await connection(page, 'outline')).toBe('Group');

    // A press on a connected channel's connector disconnects and keeps the attribute in hand.
    await dot(dst(page, 'outline')).click();
    expect(await connection(page, 'outline')).toBe(null);
    await expect(port(src(page, 'Group'))).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.helios-mapping-board__status')).toHaveText('Outline width disconnected');
    await page.keyboard.press('Escape');

    // A connector dragged to empty space disconnects.
    await drag(page, await centre(dot(dst(page, 'color'))), { x: 550, y: 525 });
    expect(await connection(page, 'color')).toBe(null);
  });

  test('edit-board-06: keyboard only, both ways', async ({ page }) => {
    await mountHost(page, { connections: { size: 'Score' } });
    await port(dst(page, 'color')).focus();
    await page.keyboard.press('Enter');
    await expect(port(dst(page, 'color'))).toHaveAttribute('aria-pressed', 'true');
    await port(src(page, 'Score')).focus();
    await expect(src(page, 'Score')).toHaveAttribute('data-target', '');
    expect(await page.evaluate(() => window.__out.previews.at(-1))).toEqual({ channel: 'color', attribute: 'Score' });
    await page.keyboard.press('Enter');
    expect(await connection(page, 'color')).toBe('Score');
    await body(dst(page, 'color')).focus();
    await page.keyboard.press('Delete');
    expect(await connection(page, 'color')).toBe(null);
    await expect(port(src(page, 'Score'))).toHaveAttribute('aria-pressed', 'true');
    await expect(port(src(page, 'Score'))).toBeFocused();
    await page.keyboard.press('Escape');
    // The names and descriptions say what each port is and what it is connected to.
    await expect(port(dst(page, 'size'))).toHaveAttribute('aria-label', 'Visual port, Size');
    await expect(port(dst(page, 'size'))).toHaveAttribute('aria-description', 'Size from Score. Drag to rewire. Press to disconnect.');
    await expect(port(dst(page, 'color'))).toHaveAttribute('aria-description', 'Choose or drag to an attribute');
    await expect(body(src(page, 'Score'))).toHaveAttribute('aria-label', 'Attribute Score');
    await expect(body(dst(page, 'size'))).toHaveAttribute('aria-label', 'Size channel');
    await expect(body(dst(page, 'size'))).toHaveAttribute('aria-keyshortcuts', 'Delete Backspace');
    // Each list is one tab stop; arrow keys move between rows and between the body and the port.
    await body(src(page, 'Group')).focus();
    await page.keyboard.press('ArrowDown');
    await expect(body(src(page, 'Score'))).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(port(src(page, 'Score'))).toBeFocused();
    expect(await page.locator('.helios-mapping-board__sources button[tabindex="0"]').count()).toBe(1);
  });

  test('edit-board-19: an item says what it is connected to in its description, patched in place', async ({ page }) => {
    await mountHost(page, { connections: { color: 'Group', size: 'Score' } });
    const described = (row) => body(row).getAttribute('aria-description');
    await page.evaluate(() => { window.__bodies = [...document.querySelectorAll('.helios-mapping-board__body')]; });
    expect(await described(src(page, 'Group'))).toBe('Mapped to Color');
    expect(await described(src(page, 'Score'))).toBe('Mapped to Size');
    expect(await described(src(page, 'Metric0'))).toBeNull();
    expect(await described(dst(page, 'color'))).toBe('Mapped from Group');
    expect(await described(dst(page, 'size'))).toBe('Mapped from Score');
    expect(await described(dst(page, 'shape'))).toBeNull();
    // The browser gives it as the description of the button, after its name.
    await expect(body(src(page, 'Group'))).toHaveAccessibleName('Attribute Group');
    await expect(body(src(page, 'Group'))).toHaveAccessibleDescription('Mapped to Color');
    await expect(body(dst(page, 'size'))).toHaveAccessibleDescription('Mapped from Score');
    await expect(body(dst(page, 'shape'))).toHaveAccessibleDescription('');
    // Whether an item is pressed says whose details are shown, not what is connected.
    await expect(body(src(page, 'Group'))).toHaveAttribute('aria-pressed', 'false');
    await expect(body(dst(page, 'size'))).toHaveAttribute('aria-pressed', 'false');

    // A second and a third visual of one attribute, by the keyboard: the visuals are a list, in the order of the board.
    for (const channel of ['outline', 'shape']) {
      await port(dst(page, channel)).focus();
      await page.keyboard.press('Enter');
      await port(src(page, 'Score')).focus();
      await page.keyboard.press('Enter');
      expect(await connection(page, channel)).toBe('Score');
      expect(await described(src(page, 'Score'))).toBe(channel === 'outline' ? 'Mapped to Size and Outline width' : 'Mapped to Size, Shape, and Outline width');
      expect(await described(dst(page, channel))).toBe('Mapped from Score');
    }
    // A connection that is removed leaves the descriptions of both ends.
    await body(dst(page, 'size')).focus();
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    expect(await described(dst(page, 'size'))).toBeNull();
    expect(await described(src(page, 'Score'))).toBe('Mapped to Shape and Outline width');
    // Connections the host sets are said too.
    await page.evaluate(() => {
      window.__ui.element.connections = { color: 'Score' };
      return window.__ui.element.updateComplete;
    });
    expect(await described(src(page, 'Group'))).toBeNull();
    expect(await described(src(page, 'Score'))).toBe('Mapped to Color');
    expect(await described(dst(page, 'color'))).toBe('Mapped from Score');
    expect(await described(dst(page, 'shape'))).toBeNull();
    // The buttons are the ones that were there: only the attribute changed.
    expect(await page.evaluate(() => {
      const now = [...document.querySelectorAll('.helios-mapping-board__body')];
      return window.__bodies.length === now.length && window.__bodies.every((element, index) => element === now[index]);
    })).toBe(true);
    // Every group of the board has a name.
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('[role="group"]')].map((group) => group.getAttribute('aria-label')
      ?? document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent.trim() ?? ''))).toEqual(['Attributes', 'Visuals']);
  });

  test('each list is one tab stop from the start, before anything was focused, and stays one when rows are added', async ({ page }) => {
    await mountHost(page);
    const stops = () => page.evaluate(() => ['sources', 'channels'].map((list) => {
      const buttons = [...document.querySelectorAll(`.helios-mapping-board__${list} button`)];
      return [buttons.length > 3, buttons.filter((button) => button.tabIndex === 0).length];
    }));
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    expect(await stops()).toEqual([[true, 1], [true, 1]]);
    await page.evaluate(async () => {
      const board = window.__ui.element;
      board.sources = [{ name: 'Added', kind: 'number' }, ...board.sources];
      board.channels = [...board.channels, { id: 'opacity', label: 'Opacity', colorToken: '--helios-ui-channel-color' }];
      await board.updateComplete;
    });
    expect(await stops()).toEqual([[true, 1], [true, 1]]);
  });

  test('edit-board-07: with reduced motion a new cable does not move; Escape during a drag changes nothing', async ({ page }) => {
    await mountHost(page, { connections: { size: 'Score' } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await drag(page, await centre(dot(src(page, 'Group'))), await centre(dst(page, 'color')));
    expect(await connection(page, 'color')).toBe('Group');
    await expect(strand(page, 'color')).toHaveCount(1);
    const fixed = await strand(page, 'color').getAttribute('d');
    await page.waitForTimeout(80);
    expect(await strand(page, 'color').getAttribute('d')).toBe(fixed);
    const stop = await centre(src(page, 'Score'));
    await page.mouse.move(stop.x, stop.y);
    await page.mouse.down();
    await page.mouse.move(stop.x + 40, stop.y + 10, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await frames(page);
    expect(await connection(page, 'color')).toBe('Group');
    expect(await connection(page, 'size')).toBe('Score');
    await expect(page.locator('.helios-mapping-board__cable[data-loose="true"]')).toHaveCount(0);
  });

  test('edit-board-08, edit-cords-01: cables end on the connectors, or at the list edge for rows out of view; the grip', async ({ page }) => {
    await mountHost(page, { connections: { color: 'Group', size: 'Metric39' } });
    await frames(page, 3);
    // The colour cable starts and ends exactly at the centres of its two connectors.
    const ends = await page.evaluate(() => {
      const grid = document.querySelector('.helios-mapping-board__grid').getBoundingClientRect();
      const centreOf = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return [box.x + box.width / 2 - grid.x, box.y + box.height / 2 - grid.y];
      };
      const d = document.querySelector('.helios-mapping-board__cable[data-channel="color"] .helios-mapping-board__cable-strand').getAttribute('d');
      const numbers = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
      return {
        start: numbers.slice(0, 2),
        end: numbers.slice(-2),
        a: centreOf('[data-attribute="Group"] .helios-mapping-board__connector'),
        b: centreOf('[data-channel="color"] .helios-mapping-board__connector'),
      };
    });
    for (let index = 0; index < 2; index += 1) {
      expect(Math.abs(ends.start[index] - ends.a[index])).toBeLessThan(0.02);
      expect(Math.abs(ends.end[index] - ends.b[index])).toBeLessThan(0.02);
    }
    // Metric39 is below the list: its cable ends at the bottom edge.
    await expect(page.locator('.helios-mapping-board__cable[data-channel="size"]')).toHaveAttribute('data-source-edge', 'below');
    await page.locator('.helios-mapping-board__sources').evaluate((list) => { list.scrollTop = 500; });
    await expect(page.locator('.helios-mapping-board__cable[data-channel="color"]')).toHaveAttribute('data-source-edge', 'above');
    const edge = await page.evaluate(() => {
      const grid = document.querySelector('.helios-mapping-board__grid').getBoundingClientRect();
      const list = document.querySelector('.helios-mapping-board__sources').getBoundingClientRect();
      const d = document.querySelector('.helios-mapping-board__cable[data-channel="color"] .helios-mapping-board__cable-strand').getAttribute('d');
      return { y: Number(d.match(/-?\d+(?:\.\d+)?/g)[1]), top: list.top - grid.top, right: list.right - grid.left, x: Number(d.match(/-?\d+(?:\.\d+)?/g)[0]) };
    });
    expect(Math.abs(edge.y - (edge.top + 1.5))).toBeLessThan(0.02);
    expect(edge.x).toBeGreaterThan(edge.right);
    await expect(page.locator('.helios-mapping-board__cable[data-channel="color"] .helios-mapping-board__cable-continuation')).not.toHaveAttribute('d', '');

    const grip = page.getByRole('separator', { name: 'Mapping board height' });
    await expect(grip).toHaveAttribute('aria-valuemin', '72');
    await expect(grip).toHaveAttribute('aria-valuemax', '420');
    await expect(grip).toHaveAttribute('aria-orientation', 'horizontal');
    await grip.focus();
    await page.keyboard.press('Home');
    await expect(grip).toHaveAttribute('aria-valuenow', '72');
    expect(await page.locator('.helios-mapping-board__sources').evaluate((list) => list.offsetHeight)).toBe(72);
    await page.keyboard.press('ArrowDown');
    await expect(grip).toHaveAttribute('aria-valuenow', '84');
    await page.keyboard.press('End');
    await expect(grip).toHaveAttribute('aria-valuenow', '420');
    // A drag on the grip, then a double click returns to the automatic height.
    const at = await centre(grip);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x, at.y - 200, { steps: 5 });
    await page.mouse.up();
    await expect(grip).toHaveAttribute('aria-valuenow', '220');
    await grip.dblclick();
    expect(await page.evaluate(() => window.__ui.element.listHeight)).toBe(null);
    await frames(page);
    await expect(grip).toHaveAttribute('aria-valuenow', '185');
  });

  test('search hides rows and their cables; disconnecting a hidden attribute clears the search', async ({ page }) => {
    await mountHost(page);
    await page.locator('.helios-mapping-board__search input').fill('metric1');
    await frames(page);
    await expect(src(page, 'Group')).toBeHidden();
    await expect(src(page, 'Metric1')).toBeVisible();
    await expect(src(page, 'Metric10')).toBeVisible();
    await expect(strand(page, 'color')).toHaveCount(0);
    expect(await page.locator(ROW).count()).toBe(46);
    await page.locator('.helios-mapping-board__search input').fill('nothing here');
    await expect(page.locator('.helios-mapping-board__empty')).toHaveText('No matching attributes');
    await expect(page.locator('.helios-mapping-board__empty')).toBeVisible();
    await port(dst(page, 'color')).click();
    expect(await connection(page, 'color')).toBe(null);
    await expect(page.locator('.helios-mapping-board__search input')).toHaveValue('');
    await expect(src(page, 'Group')).toBeVisible();
    await expect(port(src(page, 'Group'))).toHaveAttribute('aria-pressed', 'true');
  });

  test('a cancelled event changes nothing; rows are kept by key across changes', async ({ page }) => {
    await mountHost(page);
    await page.evaluate(() => {
      const board = window.__ui.element;
      window.__kept = board.querySelector('[data-attribute="Score"]');
      board.addEventListener('helios-connect', (event) => event.preventDefault(), { once: true });
      board.addEventListener('helios-disconnect', (event) => event.preventDefault(), { once: true });
    });
    await port(src(page, 'Score')).click();
    await port(dst(page, 'shape')).click();
    expect(await connection(page, 'shape')).toBe(null);
    await port(dst(page, 'color')).click();
    expect(await connection(page, 'color')).toBe('Group');
    await port(src(page, 'Score')).click();
    await port(dst(page, 'shape')).click();
    expect(await connection(page, 'shape')).toBe('Score');
    await page.evaluate(() => {
      const board = window.__ui.element;
      board.sources = [{ name: 'New', kind: 'text' }, ...board.sources.filter((entry) => entry.name !== 'Metric0')];
      return board.updateComplete;
    });
    expect(await page.evaluate(() => window.__kept === window.__ui.element.querySelector('[data-attribute="Score"]'))).toBe(true);
    await expect(src(page, 'Metric0')).toHaveCount(0);
    expect(await page.locator(`.helios-mapping-board__sources ${ROW}`).first().getAttribute('data-attribute')).toBe('New');
  });

  test('edit-board-10, 11: each line has its own colour, given to both connectors; an attribute feeding two shows both', async ({ page }) => {
    await mountHost(page, { connections: { color: 'Group', size: 'Score' } });
    const read = () => page.evaluate(() => {
      const connectors = {};
      for (const row of document.querySelectorAll('.helios-mapping-board__socket')) {
        if (row.hidden) continue;
        const style = getComputedStyle(row.querySelector('.helios-mapping-board__connector'));
        connectors[row.dataset.attribute ? `attribute ${row.dataset.attribute}` : `visual ${row.dataset.channel}`] = {
          ring: style.borderTopColor,
          fill: style.backgroundImage === 'none' ? style.backgroundColor : style.backgroundImage,
        };
      }
      const lines = {};
      for (const group of document.querySelectorAll('.helios-mapping-board__cable[data-channel]')) {
        if (group.dataset.channel) lines[group.dataset.channel] = getComputedStyle(group.querySelector('.helios-mapping-board__cable-strand')).stroke;
      }
      const probe = document.createElement('i');
      probe.style.color = 'var(--helios-ui-socket)';
      document.querySelector('.helios-mapping-board').append(probe);
      const plain = getComputedStyle(probe).color;
      probe.remove();
      return { connectors, lines, plain };
    });
    let now = await read();
    expect(Object.keys(now.lines).sort()).toEqual(['color', 'size']);
    expect(now.lines.color).not.toBe(now.lines.size);
    for (const [channel, attribute] of [['color', 'Group'], ['size', 'Score']]) {
      for (const end of [`visual ${channel}`, `attribute ${attribute}`]) {
        expect(now.connectors[end].ring).toBe(now.lines[channel]);
        expect(now.connectors[end].fill).toBe(now.lines[channel]);
      }
    }
    for (const end of ['attribute Metric0', 'visual shape', 'visual outline']) {
      expect(now.connectors[end].ring).toBe(now.plain);
      expect(now.connectors[end].fill).not.toBe(now.plain);
    }
    await port(src(page, 'Group')).click();
    await port(dst(page, 'shape')).click();
    await frames(page);
    now = await read();
    expect(new Set(Object.values(now.lines)).size).toBe(3);
    expect(now.connectors['visual shape'].ring).toBe(now.lines.shape);
    const mixed = now.connectors['attribute Group'].fill;
    expect(mixed.startsWith('conic-gradient(')).toBe(true);
    expect(mixed).toContain(now.lines.color);
    expect(mixed).toContain(now.lines.shape);
  });

  // Side by side: a board of 360 pixels, the least width that does not stack its lists (edit-board-17).
  for (const width of [1440, 390]) {
    test(`edit-board-12, 13: side by side both scroll tracks are in the gutter, clear of the connectors, at ${width} pixels`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await mountHost(page, { width: 360 });
      await page.evaluate(() => {
        window.__ui.frame.style.left = '10px';
        window.__ui.element.listHeight = 90;
        return window.__ui.element.updateComplete;
      });
      await frames(page);
      const lanes = await page.evaluate(() => {
        const box = (element) => element.getBoundingClientRect();
        const fields = document.querySelector('.helios-mapping-board__sources');
        const channels = document.querySelector('.helios-mapping-board__channels');
        const columns = [fields, channels].map((list) => box(list.parentElement));
        return {
          direction: getComputedStyle(channels).direction,
          sideBySide: columns[1].left > columns[0].right && Math.abs(columns[1].top - columns[0].top) < 0.5,
          scrolls: channels.scrollHeight > channels.clientHeight && fields.scrollHeight > fields.clientHeight,
          fieldsReach: box(fields).right - columns[0].right,
          channelsReach: columns[1].left - box(channels).left,
          fieldDot: box(fields).right - box(fields.querySelector('.helios-mapping-board__connector')).right,
          channelDot: box(channels.querySelector('.helios-mapping-board__connector')).left - box(channels).left,
          between: box(channels).left - box(fields).right,
        };
      });
      expect(lanes.scrolls).toBe(true);
      expect(lanes.sideBySide).toBe(true);
      expect(lanes.direction).toBe('rtl');
      expect(lanes.fieldsReach).toBeGreaterThanOrEqual(16);
      expect(lanes.channelsReach).toBeGreaterThanOrEqual(16);
      expect(lanes.fieldDot).toBeGreaterThanOrEqual(24);
      expect(lanes.channelDot).toBeGreaterThanOrEqual(24);
      expect(lanes.between).toBeGreaterThanOrEqual(12);
      // Narrow (the lists are stacked there): rows shrink with their lists, so no connector leaves its list.
      await page.evaluate(() => { window.__ui.frame.style.width = '240px'; });
      await frames(page);
      const narrow = await page.evaluate(() => ['.helios-mapping-board__sources', '.helios-mapping-board__channels'].map((selector) => {
        const list = document.querySelector(selector);
        const frame = list.getBoundingClientRect();
        return {
          sideways: list.scrollWidth - list.clientWidth,
          wider: [...list.querySelectorAll('.helios-mapping-board__socket:not([hidden])')].filter((row) => row.getBoundingClientRect().width > list.clientWidth + 0.5).length,
          outside: [...list.querySelectorAll('.helios-mapping-board__socket:not([hidden]) .helios-mapping-board__connector')].filter((element) => {
            const box = element.getBoundingClientRect();
            return box.left < frame.left || box.right > frame.right;
          }).length,
        };
      }));
      expect(narrow).toEqual([{ sideways: 0, wider: 0, outside: 0 }, { sideways: 0, wider: 0, outside: 0 }]);
    });
  }

  // What the board shows of its two lists. Runs in the page.
  const readLayout = () => {
    const box = (element) => element.getBoundingClientRect();
    const board = document.querySelector('.helios-mapping-board');
    const grid = box(board.querySelector('.helios-mapping-board__grid'));
    const [sources, channels] = ['.helios-mapping-board__sources', '.helios-mapping-board__channels'].map((selector) => board.querySelector(selector));
    const columns = [sources, channels].map((list) => box(list.parentElement));
    const rows = [sources, channels].flatMap((list) => [...list.querySelectorAll('.helios-mapping-board__socket:not([hidden])')].map((row) => {
      const name = row.querySelector('.helios-mapping-board__name');
      const port = box(row.querySelector('.helios-mapping-board__port'));
      const body = box(row.querySelector('.helios-mapping-board__body'));
      const dot = box(row.querySelector('.helios-mapping-board__connector'));
      return {
        name: name.textContent,
        cut: name.scrollWidth - name.clientWidth,
        nameWidth: name.clientWidth,
        portAfterBody: port.left >= body.right - 0.5,
        portAtRight: Math.abs(port.right - (box(row).right - 1)) < 0.6,
        trackToDot: box(list).right - dot.right,
        inside: box(row).left >= box(list).left && box(row).right <= box(list).right + 0.5,
      };
    }));
    // Two buttons of the board that share more than one square pixel.
    const buttons = [...board.querySelectorAll('button, input, [role="separator"]')].filter((element) => element.checkVisibility());
    let overlaps = 0;
    for (let a = 0; a < buttons.length; a += 1) {
      for (let b = a + 1; b < buttons.length; b += 1) {
        if (buttons[a].contains(buttons[b]) || buttons[b].contains(buttons[a])) continue;
        // Rows of one list scroll under its edge: they are compared where they are shown.
        const clip = (element) => {
          const r = box(element);
          const list = element.closest('.helios-mapping-board__list');
          const frame = list ? box(list) : r;
          return { left: r.left, right: r.right, top: Math.max(r.top, frame.top), bottom: Math.min(r.bottom, frame.bottom) };
        };
        const [p, q] = [clip(buttons[a]), clip(buttons[b])];
        if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) overlaps += 1;
      }
    }
    return {
      grid: grid.width,
      stacked: columns[1].top >= columns[0].bottom,
      sideBySide: columns[1].left > columns[0].right && Math.abs(columns[1].top - columns[0].top) < 0.5,
      columnWidths: columns.map((column) => column.width),
      directions: [sources, channels].map((list) => getComputedStyle(list).direction),
      sideways: [sources, channels].map((list) => list.scrollWidth - list.clientWidth),
      rows,
      overlaps,
    };
  };

  // 229 pixels with ports of the touch size is the board of the Mapping panel in a page of 1280 pixels zoomed to 200%.
  for (const [size, width] of [['touch', 229], ['pointer', 220], ['pointer', 359]]) {
    test(`edit-board-17: a board narrower than 360 pixels stacks its lists and shows every name, at ${width} pixels (${size})`, async ({ page }) => {
      await mountHost(page, { width, size });
      await page.evaluate(() => {
        window.__ui.frame.style.left = '10px';
        // The longest names of the three scopes, with the four of the host.
        window.__ui.element.channels = [...window.__ui.element.channels, { id: 'outlineColor', label: 'Outline color' }, { id: 'weight', label: 'Font weight' }, { id: 'decoration', label: 'Decoration' }];
        return window.__ui.element.updateComplete;
      });
      await frames(page);
      const layout = await page.evaluate(readLayout);
      expect(layout.grid).toBe(width);
      expect(layout.stacked).toBe(true);
      expect(layout.columnWidths).toEqual([width, width]);
      expect(layout.directions).toEqual(['ltr', 'ltr']);
      expect(layout.sideways).toEqual([0, 0]);
      expect(layout.rows.length).toBeGreaterThan(8);
      // Every name is shown in full, and the two that begin alike can be told apart.
      expect(layout.rows.filter((row) => row.cut > 0).map((row) => row.name)).toEqual([]);
      expect(layout.rows.map((row) => row.name)).toEqual(expect.arrayContaining(['Group', 'Score', 'Color', 'Outline width', 'Outline color', 'Font weight']));
      // The port of every row is at the right, after its body; the scroll track is clear of every connector.
      expect(layout.rows.filter((row) => !row.portAfterBody || !row.portAtRight || !row.inside).map((row) => row.name)).toEqual([]);
      expect(Math.min(...layout.rows.map((row) => row.trackToDot))).toBeGreaterThanOrEqual(24);
      expect(layout.overlaps).toBe(0);
    });
  }

  test('edit-board-17: at 360 pixels the lists stand side by side, and a board that grows or shrinks across that width changes at once', async ({ page }) => {
    await mountHost(page, { width: 360 });
    await frames(page);
    let layout = await page.evaluate(readLayout);
    expect(layout.sideBySide).toBe(true);
    expect(layout.stacked).toBe(false);
    expect(layout.directions).toEqual(['ltr', 'rtl']);
    // One pixel narrower the lists are stacked.
    await page.evaluate(() => { window.__ui.frame.style.width = '359px'; });
    await frames(page);
    layout = await page.evaluate(readLayout);
    expect(layout.stacked).toBe(true);
    // The cables follow: each still ends on its two connectors.
    const ends = await page.evaluate(() => {
      const grid = document.querySelector('.helios-mapping-board__grid').getBoundingClientRect();
      const centreOf = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return [box.x + box.width / 2 - grid.x, box.y + box.height / 2 - grid.y];
      };
      const numbers = document.querySelector('.helios-mapping-board__cable[data-channel="color"] .helios-mapping-board__cable-strand').getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
      return { start: numbers.slice(0, 2), end: numbers.slice(-2), a: centreOf('[data-attribute="Group"] .helios-mapping-board__connector'), b: centreOf('[data-channel="color"] .helios-mapping-board__connector') };
    });
    for (let index = 0; index < 2; index += 1) {
      expect(Math.abs(ends.start[index] - ends.a[index])).toBeLessThan(0.02);
      expect(Math.abs(ends.end[index] - ends.b[index])).toBeLessThan(0.02);
    }
    await page.evaluate(() => { window.__ui.frame.style.width = '360px'; });
    await frames(page);
    expect((await page.evaluate(readLayout)).sideBySide).toBe(true);
  });

  test('edit-board-18: with the lists stacked the cables run down the lane at the right, and a port under a cable takes the press', async ({ page }) => {
    // At rest: with reduced motion a cable is drawn as its rest curve.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mountHost(page, { width: 300, connections: { color: 'Group', size: 'Metric39' } });
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.evaluate(() => { window.__ui.element.connections = { color: 'Group', size: 'Metric39', outline: 'Score' }; return window.__ui.element.updateComplete; });
    await frames(page, 3);
    const read = () => page.evaluate(() => {
      const grid = document.querySelector('.helios-mapping-board__grid').getBoundingClientRect();
      const centreOf = (selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return [box.x + box.width / 2 - grid.x, box.y + box.height / 2 - grid.y];
      };
      const points = (channel) => {
        const numbers = document.querySelector(`.helios-mapping-board__cable[data-channel="${channel}"] .helios-mapping-board__cable-strand`).getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
        return numbers.reduce((list, value, index) => (index % 2 ? list : [...list, [value, numbers[index + 1]]]), []);
      };
      const lists = ['.helios-mapping-board__sources', '.helios-mapping-board__channels'].map((selector) => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return { top: box.top - grid.top, bottom: box.bottom - grid.top, right: box.right - grid.left };
      });
      return {
        color: points('color'),
        size: points('size'),
        outline: points('outline'),
        group: centreOf('[data-attribute="Group"] .helios-mapping-board__connector'),
        colorDot: centreOf('[data-channel="color"] .helios-mapping-board__connector'),
        sizeDot: centreOf('[data-channel="size"] .helios-mapping-board__connector'),
        lists,
      };
    });
    let now = await read();
    // The colour cable starts and ends on its two connectors, which stand one above the other, and bends to the right between them.
    expect(Math.abs(now.color[0][0] - now.group[0])).toBeLessThan(0.02);
    expect(Math.abs(now.color[0][1] - now.group[1])).toBeLessThan(0.02);
    expect(Math.abs(now.color.at(-1)[0] - now.colorDot[0])).toBeLessThan(0.02);
    expect(Math.abs(now.color.at(-1)[1] - now.colorDot[1])).toBeLessThan(0.02);
    expect(Math.abs(now.group[0] - now.colorDot[0])).toBeLessThan(0.6);
    expect(now.colorDot[1]).toBeGreaterThan(now.group[1] + 100);
    const column = Math.max(now.group[0], now.colorDot[0]);
    expect(Math.max(...now.color.map(([x]) => x))).toBeGreaterThan(column + 9.5);
    expect(Math.min(...now.color.map(([x]) => x))).toBeGreaterThanOrEqual(Math.min(now.group[0], now.colorDot[0]) - 0.01);
    // The cables stand apart by their rank (the third one 8 pixels further out), and stay clear of the right edge of the lists, where a scroll track of 15 pixels is.
    expect(Math.max(...now.outline.map(([x]) => x)) - Math.max(...now.color.map(([x]) => x))).toBeGreaterThan(7.5);
    expect(Math.max(...now.outline.map(([x]) => x))).toBeLessThan(now.lists[0].right - 15 - 2.75);
    // Metric39 is below the attributes: its cable starts at the bottom edge of that list, in the lane.
    await expect(page.locator('.helios-mapping-board__cable[data-channel="size"]')).toHaveAttribute('data-source-edge', 'below');
    expect(Math.abs(now.size[0][1] - (now.lists[0].bottom - 1.5))).toBeLessThan(0.02);
    expect(now.size[0][0]).toBeGreaterThan(column);
    expect(now.size[0][0]).toBeLessThan(now.lists[0].right);
    expect(Math.abs(now.size.at(-1)[1] - now.sizeDot[1])).toBeLessThan(0.02);
    // Scrolled, Group is above the list: the colour cable starts at the top edge, with its mark.
    await page.locator('.helios-mapping-board__sources').evaluate((list) => { list.scrollTop = 500; });
    await expect(page.locator('.helios-mapping-board__cable[data-channel="color"]')).toHaveAttribute('data-source-edge', 'above');
    now = await read();
    expect(Math.abs(now.color[0][1] - (now.lists[0].top + 1.5))).toBeLessThan(0.02);
    expect(now.color[0][0]).toBeGreaterThan(column);
    expect(now.color[0][0]).toBeLessThan(now.lists[0].right);
    await expect(page.locator('.helios-mapping-board__cable[data-channel="color"] .helios-mapping-board__cable-continuation')).not.toHaveAttribute('d', '');
    await page.locator('.helios-mapping-board__sources').evaluate((list) => { list.scrollTop = 0; });
    await frames(page, 3);

    // Every port that is shown takes a press anywhere on it, also where a cable passes: the cables lie under the ports.
    const covered = await page.evaluate(() => {
      const out = [];
      for (const port of document.querySelectorAll('.helios-mapping-board__socket:not([hidden]) .helios-mapping-board__port')) {
        const box = port.getBoundingClientRect();
        const list = port.closest('.helios-mapping-board__list').getBoundingClientRect();
        const y = box.top + box.height / 2;
        if (y < list.top + 2 || y > list.bottom - 2) continue;
        for (const x of [box.left + 2, box.left + box.width / 2, box.right - 2]) {
          if (!port.contains(document.elementFromPoint(x, y))) out.push(`${port.closest('.helios-mapping-board__socket').dataset.attribute ?? port.closest('.helios-mapping-board__socket').dataset.channel} at ${Math.round(x - box.left)}`);
        }
      }
      return out;
    });
    expect(covered).toEqual([]);
    // The cable from Group to Color passes the port of Score; a press at its right end arms Score.
    const scorePort = port(src(page, 'Score'));
    const box = await scorePort.boundingBox();
    await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
    await expect(scorePort).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    // A cable can still be taken beside the rows: dragged from its middle to another visual, it moves there.
    now = await read();
    const grid = await page.locator('.helios-mapping-board__grid').boundingBox();
    const middle = now.color[Math.floor(now.color.length / 2)];
    await drag(page, { x: grid.x + middle[0], y: grid.y + middle[1] + 12 }, await centre(dst(page, 'shape')));
    expect(await connection(page, 'shape')).toBe('Group');
    expect(await connection(page, 'color')).toBe(null);
  });

  test('edit-board-16, edit-cords-02: listeners, observers and frames live only while the board is in the page', async ({ page }) => {
    await page.addInitScript(() => {
      const live = { window: 0, document: 0, observers: 0, frames: new Set() };
      window.__live = live;
      for (const [target, key] of [[window, 'window'], [document, 'document']]) {
        const add = target.addEventListener.bind(target);
        const remove = target.removeEventListener.bind(target);
        const held = new Map();
        target.addEventListener = (type, handler, options) => {
          if (!window.__counting) return add(type, handler, options);
          const id = `${type}|${typeof options === 'object' ? Boolean(options?.capture) : Boolean(options)}`;
          const entry = { type, handler, id };
          if ([...held.keys()].some((other) => other.handler === handler && other.id === id)) return add(type, handler, options);
          held.set(entry, true);
          live[key] += 1;
          const drop = () => {
            if (!held.delete(entry)) return;
            live[key] -= 1;
          };
          entry.drop = drop;
          options?.signal?.addEventListener('abort', drop, { once: true });
          if (options?.once) {
            const wrapped = (event) => { drop(); handler.call?.(target, event) ?? handler.handleEvent?.(event); };
            entry.handler = wrapped;
            return add(type, wrapped, options);
          }
          return add(type, handler, options);
        };
        target.removeEventListener = (type, handler, options) => {
          const id = `${type}|${typeof options === 'object' ? Boolean(options?.capture) : Boolean(options)}`;
          for (const entry of held.keys()) if (entry.handler === handler && entry.id === id) entry.drop();
          return remove(type, handler, options);
        };
      }
      const Observer = window.ResizeObserver;
      window.ResizeObserver = class extends Observer {
        observe(...args) { if (!this.counted) { this.counted = true; live.observers += 1; } return super.observe(...args); }
        disconnect() { if (this.counted) { this.counted = false; live.observers -= 1; } return super.disconnect(); }
      };
      const request = window.requestAnimationFrame.bind(window);
      const cancel = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback) => {
        const id = request((time) => { live.frames.delete(id); callback(time); });
        if (window.__counting) live.frames.add(id);
        return id;
      };
      window.cancelAnimationFrame = (id) => { live.frames.delete(id); cancel(id); };
    });
    await mountHost(page);
    const counts = () => page.evaluate(() => ({ window: window.__live.window, document: window.__live.document, observers: window.__live.observers, frames: window.__live.frames.size }));
    const before = await page.evaluate(async () => {
      const board = window.__ui.element;
      const frame = window.__ui.frame;
      board.remove();
      await new Promise((resolve) => setTimeout(resolve, 50));
      window.__counting = true;
      window.__live.window = 0;
      window.__live.document = 0;
      window.__live.observers = 0;
      window.__live.frames.clear();
      frame.append(board);
      await board.updateComplete;
      return { window: window.__live.window, document: window.__live.document, observers: window.__live.observers };
    });
    expect(before.window).toBeGreaterThan(0);
    expect(before.document).toBeGreaterThan(0);
    expect(before.observers).toBe(1);
    // A change sets the cables moving; two seconds later no frame is pending.
    await port(src(page, 'Metric1')).click();
    await port(dst(page, 'shape')).click();
    await page.waitForTimeout(2000);
    expect((await counts()).frames).toBe(0);
    // Removed in the middle of a drag and of the settling: nothing is left.
    const start = await centre(dot(src(page, 'Metric2')));
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 60, start.y + 5, { steps: 4 });
    await page.evaluate(() => window.__ui.element.remove());
    await page.mouse.up();
    await page.waitForTimeout(50);
    expect(await counts()).toEqual({ window: 0, document: 0, observers: 0, frames: 0 });
  });

  test('edit-board-15: the second example of the specification works with no Helios instance', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      const board = el(lib.HeliosMappingBoard, {});
      board.sources = [{ name: 'Voltage', kind: 'number' }, { name: 'Zone', kind: 'category' }];
      board.channels = [{ id: 'fill', label: 'Fill' }, { id: 'height', label: 'Height' }];
      board.connections = { fill: 'Zone', height: null };
      board.canConnect = (channel, attribute) => channel !== 'height' || attribute === 'Voltage';
      window.__applied = [];
      board.addEventListener('helios-connect', (e) => window.__applied.push([e.detail.channel, e.detail.attribute]));
      return board;
    }, { width: 360 });
    await frames(page);
    await expect(strand(page, 'fill')).toHaveCount(1);
    await expect(body(dst(page, 'fill'))).toHaveAttribute('aria-label', 'Fill channel');
    await port(src(page, 'Zone')).click();
    await expect(port(dst(page, 'height'))).toBeDisabled();
    await page.keyboard.press('Escape');
    await drag(page, await centre(dot(src(page, 'Voltage'))), await centre(dst(page, 'height')));
    expect(await page.evaluate(() => window.__applied)).toEqual([['height', 'Voltage']]);
    expect(await connection(page, 'height')).toBe('Voltage');
    await expect(strand(page, 'height')).toHaveCount(1);
    // A channel without a colour token takes the cable colour of the theme.
    const colors = await page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--helios-ui-cable-color)';
      document.querySelector('.helios-mapping-board').append(probe);
      const cable = getComputedStyle(probe).color;
      probe.remove();
      return { cable, line: getComputedStyle(document.querySelector('[data-channel="height"] .helios-mapping-board__cable-strand')).stroke };
    });
    expect(colors.line).toBe(colors.cable);
  });
});

test.describe('mapping board, touch', () => {
  test.use({ viewport: { width: 900, height: 800 }, hasTouch: true });
  let watch;
  test.beforeEach(async ({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('edit-board-09: tap on a body, tap on two ports, and a touch drag from a connector', async ({ page, browserName }) => {
    await mountHost(page, { connections: { size: 'Score' } });
    await body(src(page, 'Score')).tap();
    expect(await page.evaluate(() => window.__out.selects.at(-1))).toEqual({ attribute: 'Score' });
    await port(src(page, 'Score')).tap();
    await port(dst(page, 'color')).tap();
    expect(await connection(page, 'color')).toBe('Score');
    expect(await port(src(page, 'Group')).evaluate((element) => getComputedStyle(element).touchAction)).toBe('none');
    expect(await body(src(page, 'Group')).evaluate((element) => getComputedStyle(element).touchAction)).toBe('auto');
    test.skip(browserName !== 'chromium', 'the touch drag uses the protocol of Chromium');
    const session = await page.context().newCDPSession(page);
    const a = await centre(dot(src(page, 'Group')));
    const b = await centre(dst(page, 'color'));
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] });
    for (let step = 1; step <= 8; step += 1) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * step) / 8, y: a.y + ((b.y - a.y) * step) / 8 }] });
      await frames(page, 1);
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await frames(page);
    expect(await connection(page, 'color')).toBe('Group');
  });
});

test.describe('mapping board, with the engine', () => {
  test.use({ viewport: { width: 1200, height: 800 } });
  let watch;
  test.beforeEach(async ({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('edit-board-14: a connection made on the board is in the engine, and a config set from code draws its cable', async ({ page }) => {
    await mountEngine(page);
    await expect(src(page, 'Score')).toHaveCount(1);
    await expect(src(page, 'Topic')).toHaveCount(1);
    await expect(src(page, 'Group')).toHaveCount(1);
    await expect(body(dst(page, 'outlineColor'))).toHaveAttribute('aria-label', 'Outline color channel');
    expect(await page.locator('.helios-mapping-board__channels .helios-mapping-board__socket').evaluateAll((rows) => rows.map((row) => row.dataset.channel)))
      .toEqual(['color', 'size', 'opacity', 'shape', 'outline', 'outlineColor', 'position']);
    // The kinds of the attributes are marked with icons.
    expect(await src(page, 'Group').locator('.helios-icon').getAttribute('data-icon')).toBe('type-category');
    expect(await src(page, 'Score').locator('.helios-icon').getAttribute('data-icon')).toBe('type-number');
    expect(await src(page, 'Topic').locator('.helios-icon').getAttribute('data-icon')).toBe('type-text');

    // Click to connect: a linear scale of Score on the size.
    await port(src(page, 'Score')).click();
    await expect(port(dst(page, 'position'))).toBeDisabled();
    await port(dst(page, 'size')).click();
    await expect.poll(() => engineConfig(page, 'size')).toEqual({ type: 'linear', attributes: 'Score' });
    await expect(strand(page, 'size')).toHaveCount(1);

    // Drag to connect: categories of Group on the colour.
    await drag(page, await centre(dot(src(page, 'Group'))), await centre(dst(page, 'color')));
    await expect.poll(() => engineConfig(page, 'color')).toEqual({ type: 'categorical', attributes: 'Group' });
    const colored = await page.evaluate(() => window.__ui.helios.behavior.mappers.getChannelConfig('node', 'color').range);
    expect(new Set(colored.map((value) => JSON.stringify(value))).size).toBe(3);

    // Rewiring moves the cable to another channel in the engine.
    await drag(page, await centre(dot(dst(page, 'size'))), await centre(dst(page, 'outline')));
    await expect.poll(() => engineConfig(page, 'outline')).toEqual({ type: 'linear', attributes: 'Score' });
    expect((await engineConfig(page, 'size'))?.type).toBe('constant');

    // Disconnect keeps the attribute armed.
    await port(dst(page, 'outline')).click();
    expect((await engineConfig(page, 'outline'))?.type).toBe('constant');
    await expect(port(src(page, 'Score'))).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');

    // A config set from code draws its cable.
    await page.evaluate(() => window.__ui.helios.behavior.mappers.setChannelConfig('node', 'opacity', { type: 'linear', attributes: 'Score', domain: [0, 11], range: [0.2, 1] }));
    await expect(strand(page, 'opacity')).toHaveCount(1);
    await expect(dst(page, 'opacity')).toHaveAttribute('data-mapped', '');
  });

  test('the board follows the network and keeps its state in the settings of the scope', async ({ page }) => {
    await mountEngine(page);
    await page.evaluate(() => window.__ui.helios.network.defineNodeAttribute('Weight', window.__ui.AttributeType.Float, 1));
    await expect(src(page, 'Weight')).toHaveCount(1);
    await page.evaluate(() => window.__ui.helios.network.removeNodeAttribute('Weight'));
    await expect(src(page, 'Weight')).toHaveCount(0);
    // The selected channel, the search and the height are kept under mapping.node.
    await body(dst(page, 'shape')).click();
    await page.locator('.helios-mapping-board__search input').fill('sc');
    await page.getByRole('separator', { name: 'Mapping board height' }).focus();
    await page.keyboard.press('Home');
    const stored = await page.evaluate(() => {
      const settings = window.__ui.board.context('settings');
      return ['channel', 'board.query', 'board.height'].map((key) => settings.get(`mapping.node.${key}`));
    });
    expect(stored).toEqual(['shape', 'sc', 72]);
    await expect(src(page, 'Topic')).toBeHidden();
    // A board made again reads them back.
    await page.evaluate(async () => {
      const { board } = window.__ui;
      const parent = board.parentElement;
      board.remove();
      const again = window.__ui.lib.createElement(document, window.__ui.lib.HeliosMappingBoard, { scope: 'node' });
      parent.append(again);
      window.__ui.board = again;
      window.__ui.element = again;
      await again.updateComplete;
    });
    expect(await page.evaluate(() => ({ selected: window.__ui.board.selected, query: window.__ui.board.query, height: window.__ui.board.listHeight }))).toEqual({ selected: 'shape', query: 'sc', height: 72 });
    await expect(body(dst(page, 'shape'))).toHaveAttribute('aria-pressed', 'true');
  });
});
