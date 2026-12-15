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
});
