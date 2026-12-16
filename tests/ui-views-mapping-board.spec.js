// The Mapping & style view, its mapping part and the tabs Nodes and Edges: docs/ui/spec/12_views_appearance_and_output.md,
// sections 2.1 to 2.3, 2.7 and the checks views-mapping-01, 02, 07 and 09.
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with a node attribute `Score` (1 to 12), the interface over it and the Mapping panel open.
async function openMapping(page, { open = {}, width = 1000, height = 760, layout = 'desktop' } = {}) {
  await page.setViewportSize({ width: Math.max(width, 390), height: Math.max(height, 640) });
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([open, layout]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('Score', AttributeType.Float, 1);
    // Allocate first, view second: the buffer is read only inside the access block.
    network.withBufferAccess(() => {
      const score = network.getNodeAttributeBuffer('Score').view;
      for (let index = 0; index < 12; index += 1) score[index] = index + 1;
    });
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout, shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('mapping', open);
    await window.__shell.panel('mapping').updateComplete;
  }, [open, layout]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Mapping & style', exact: true }) });
}

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);
const attributeOf = (page, scope, channel) => page.evaluate(([scope, channel]) => {
  const config = window.__ui.helios.behavior.mappers.getChannelConfig(scope, channel);
  return [config?.attributes].flat()[0] ?? null;
}, [scope, channel]);
const port = (panel, side, name) => panel.locator(`.helios-mapping-board__socket[data-${side}="${name}"] .helios-mapping-board__port`);
const body = (panel, side, name) => panel.locator(`.helios-mapping-board__socket[data-${side}="${name}"] .helios-mapping-board__body`);
// What the board and the editor of the tab that is shown show.
const shown = (page) => page.evaluate(() => {
  const panel = window.__shell.panel('mapping');
  const board = panel.querySelector('.helios-mapping-board');
  const editor = panel.querySelector('.helios-channel-editor');
  return { board: board?.selected ?? null, inspected: board?.inspected ?? null, editor: editor?.channel ?? null, attribute: editor?.attribute ?? null, scope: editor?.scope ?? null };
});

// The lit pixels of the canvas: the panel is closed while it is measured, so that it covers nothing.
async function canvasImage(page) {
  await page.evaluate(() => window.__shell.close('mapping'));
  await frames(page, 6);
  const png = PNG.sync.read(await page.locator('#canvas canvas').first().screenshot());
  const at = (x, y) => { const index = (y * png.width + x) * 4; return [png.data[index], png.data[index + 1], png.data[index + 2]]; };
  const background = at(5, png.height - 5);
  const lit = (x, y) => at(x, y).some((value, channel) => Math.abs(value - background[channel]) > 24);
  return { png, at, lit };
}

test.describe('mapping view: the mapping part, Nodes and Edges', () => {

  test('edge ends take independent sources and keep both cables when folded', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'edges' } });
    const split = panel.locator('.helios-mapping-board__split');
    const getColor = () => page.evaluate(() => window.__ui.helios.behavior.mappers.getSerializedChannelConfig('edge', 'color'));
    await expect(body(panel, 'attribute', '@node.Score')).toHaveText('Node · Score');
    await split.click();
    await port(panel, 'attribute', '@node.Score').click();
    await port(panel, 'channel', 'colorFrom').click();
    await expect.poll(getColor).toMatchObject({ type: 'edgeEndpoints', value: {
      source: { type: 'colormap', nodeAttribute: 'Score', domain: [1, 12] },
      target: { type: 'nodeToEdge' },
    } });
    await expect(body(panel, 'attribute', '@node.color')).toBeVisible();
    await expect(panel.getByText('Color from mapping', { exact: true })).toBeVisible();
    await split.click();
    await expect(body(panel, 'channel', 'color')).toBeVisible();
    await expect(body(panel, 'attribute', '@node.color')).toBeVisible();
    await expect(panel.locator('.helios-channel-editor__source')).toHaveJSProperty('value', 'separate');
    await split.click();
    await body(panel, 'channel', 'colorTo').click();
    await panel.locator('.helios-channel-editor__source-controls .helios-channel-editor__button').click();
    await expect.poll(getColor).toMatchObject({ value: { source: { nodeAttribute: 'Score' }, target: { type: 'constant' } } });
    await expect(body(panel, 'attribute', '@node.color')).toHaveCount(0);
    await port(panel, 'attribute', '@node.Score').click();
    await port(panel, 'channel', 'widthTo').click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.mappers.getChannelConfig('edge', 'width')?.value?.target?.nodeAttribute)).toBe('Score');
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'nodes' }));
    await expect(panel.locator('.helios-mapping-board__split')).toBeHidden();
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'edges' }));
    await expect(body(panel, 'channel', 'widthTo')).toBeVisible();
    await expect.poll(() => shown(page)).toMatchObject({ board: 'widthTo', editor: 'widthTo' });
    watch.assertClean();
  });

  test('views-mapping-01: connecting an attribute on the board changes the engine and the canvas, and the editor shows the channel; nothing is drawn again', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    const before = await canvasImage(page);
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'nodes' }));
    await frames(page);
    await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      window.__parts = [panel.querySelector('.helios-mapping-board'), panel.querySelector('.helios-channel-editor'), panel.querySelector(`.helios-setting[key="behaviors.appearance.nodeSizeScale"]`)];
    });
    await port(panel, 'attribute', 'Score').click();
    await port(panel, 'channel', 'size').click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBe('Score');
    await expect.poll(() => shown(page)).toEqual({ board: 'size', inspected: null, editor: 'size', attribute: null, scope: 'node' });
    await expect(panel.getByText('Size mapping', { exact: true })).toBeVisible();
    expect(await state(page, 'mapping.node.channel')).toBe('size');
    // The editor shows the source the board connected.
    await expect.poll(() => page.evaluate(() => window.__shell.panel('mapping').querySelector('.helios-channel-editor__source').value)).toBe('attribute:Score');
    // A setting changed meanwhile patches its row: the tab keeps its parts.
    await page.evaluate(() => window.__ui.helios.states.set('behaviors.appearance.nodeSizeScale', 1.25, { source: 'ui' }));
    await frames(page);
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      const now = [panel.querySelector('.helios-mapping-board'), panel.querySelector('.helios-channel-editor'), panel.querySelector(`.helios-setting[key="behaviors.appearance.nodeSizeScale"]`)];
      return now.every((part, index) => part === window.__parts[index] && part.isConnected);
    })).toBe(true);
    // The nodes now have twelve sizes: the canvas differs.
    const after = await canvasImage(page);
    let changed = 0;
    for (let index = 0; index < before.png.data.length; index += 4) {
      if (Math.abs(before.png.data[index] - after.png.data[index]) + Math.abs(before.png.data[index + 1] - after.png.data[index + 1]) > 40) changed += 1;
    }
    expect(changed).toBeGreaterThan(50);
    watch.assertClean();
  });

  test('views-mapping-09: opening with params selects that channel, once per request; the data view’s mapToColor method shows Color', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'nodes', params: { channel: 'size' } } });
    await expect.poll(() => shown(page)).toEqual({ board: 'size', inspected: null, editor: 'size', attribute: null, scope: 'node' });
    await expect(panel.getByText('Size mapping', { exact: true })).toBeVisible();
    // Another channel chosen by hand stays when the tab is drawn again with the same request.
    await body(panel, 'channel', 'shape').click();
    await page.evaluate(() => window.__shell.panel('mapping').viewInstance.redraw());
    await frames(page, 4);
    expect((await shown(page)).editor).toBe('shape');

    // The channel requested by mapToColor.
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'nodes', params: { channel: 'color' } }));
    await expect.poll(() => shown(page)).toEqual({ board: 'color', inspected: null, editor: 'color', attribute: null, scope: 'node' });
    await expect(panel.getByText('Color mapping', { exact: true })).toBeVisible();

    // Through the data view itself: the attribute is mapped and Mapping & style shows the edge colour.
    await page.evaluate(async () => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
      window.__shell.open('mapping', { tab: 'edges' });
      await window.__shell.panel('mapping').updateComplete;
      window.__shell.panel('mapping').querySelector('.helios-mapping-board__socket[data-channel="width"] .helios-mapping-board__body').click();
    });
    await expect.poll(() => shown(page)).toEqual({ board: 'width', inspected: null, editor: 'width', attribute: null, scope: 'edge' });
    expect(await page.evaluate(async () => {
      window.__shell.open('data', { tab: 'fields' });
      await window.__shell.panel('data').updateComplete;
      return window.__shell.panel('data').viewInstance.mapToColor({ scope: 'edge', name: 'Weight' });
    })).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__shell.isOpen('mapping'))).toBe(true);
    await expect.poll(() => shown(page)).toEqual({ board: 'color', inspected: null, editor: 'color', attribute: null, scope: 'edge' });
    expect(await attributeOf(page, 'edge', 'color')).toBe('Weight');
    watch.assertClean();
  });

  test('a compact side dock keeps both columns, reveals full names and grows with the base values', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { height: 1000 });
    const name = 'Measurement across all communities';
    await panel.evaluate((el, name) => {
      el.closest('.helios-dock').width = 280;
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      network.defineNodeAttribute(name, AttributeType.String, 1);
      for (let id = 0; id < 12; id += 1) network.setNodeStringAttribute(name, id, String(id));
      network.categorizeNodeAttribute(name);
    }, name);
    const field = body(panel, 'attribute', name);
    await expect(field).toBeVisible();
    const lists = panel.locator('.helios-mapping-board__list');
    const [left, right] = await lists.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().toJSON()));
    expect(left.top).toBeCloseTo(right.top, 0);
    expect(left.right).toBeLessThan(right.left);
    await field.hover();
    await expect(page.getByRole('tooltip')).toHaveText(name);
    await field.click();
    await expect(page.getByRole('tooltip')).toHaveText(name);
    await port(panel, 'attribute', name).click();
    await port(panel, 'channel', 'color').click();
    await expect.poll(() => attributeOf(page, 'node', 'color')).toBe(name);
    const categories = panel.getByRole('button', { name: 'Category assignments', exact: true });
    const arrows = panel.locator('.helios-scroll-hints-layer .helios-scroll-hint:visible');
    await expect(categories).toBeVisible();
    await frames(page);
    await expect(arrows).toHaveCount(0);
    await categories.click();
    await expect(arrows).toHaveCount(1);
    await categories.click();
    await expect(arrows).toHaveCount(0);
    const fold = panel.getByRole('button', { name: 'Outline & base values', exact: true });
    const initial = (await panel.boundingBox()).height;
    await fold.click();
    await frames(page);
    expect((await panel.boundingBox()).height).toBeGreaterThan(initial + 90);
    const dock = page.locator('.helios-dock').filter({ has: panel });
    await expect(dock.locator('.helios-scroll-hint:visible')).toHaveCount(0);
    await dock.evaluate((el) => { el.style.maxBlockSize = '480px'; });
    const arrow = dock.locator(':scope > .helios-scroll-hint[data-edge="down"]');
    await expect(arrow).toBeVisible();
    const box = await arrow.boundingBox();
    const frame = await dock.boundingBox();
    expect(box.y + box.height).toBeCloseTo(frame.y + frame.height, 0);
    await expect(panel.locator('.helios-scroll-hint:visible')).toHaveCount(0);
    await dock.evaluate((el) => { el.style.maxBlockSize = ''; });
    await expect(arrow).toBeHidden();
    watch.assertClean();
  });

  test('hidden sources can be searched, inspected, mapped and disconnected beside Source', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    const toggle = panel.getByRole('button', { name: 'Show hidden attributes' });
    const menu = panel.locator('.helios-channel-editor__source select');
    const hiddenOptions = menu.locator('option').filter({ hasText: /^_/ });
    await expect(hiddenOptions).toHaveCount(0);
    const index = body(panel, 'attribute', '$index');
    // The engine starts with Index driving Color even before the eye is used.
    await expect(index).toBeVisible();
    await panel.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await expect(index).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(index).toBeVisible();
    await expect(hiddenOptions.first()).toBeAttached();
    await expect(panel.locator('[data-internal][data-attribute^="_"]').first()).toBeVisible();
    const find = panel.getByRole('searchbox', { name: 'Find mapping attribute' });
    await find.fill('index');
    await expect(body(panel, 'attribute', 'Score')).toBeHidden();
    await index.click();
    await expect(panel.getByText('Integer', { exact: true })).toBeVisible();
    await port(panel, 'attribute', '$index').click();
    await expect(port(panel, 'channel', 'shape')).toBeDisabled();
    await port(panel, 'channel', 'size').click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBe('$index');
    await expect(panel.locator('[data-channel="size"][data-mapped]')).toBeVisible();
    await find.fill('');
    await toggle.click();
    await expect(index).toBeVisible();
    await expect(panel.locator('svg g[data-channel="size"]')).toBeVisible();
    await expect(panel.locator('[data-internal][data-attribute^="_"]')).toHaveCount(0);
    await expect(hiddenOptions).toHaveCount(0);
    expect(await attributeOf(page, 'node', 'size')).toBe('$index');
    const source = panel.getByRole('combobox', { name: 'Source', exact: true });
    await expect(source.locator('option:checked')).toHaveText('Index');
    const disconnect = panel.getByRole('button', { name: 'Disconnect', exact: true });
    expect(Math.abs((await disconnect.boundingBox()).y - (await source.boundingBox()).y)).toBeLessThan(3);
    await disconnect.click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBeNull();
    await expect(disconnect).toBeHidden();
    await expect(index).toBeHidden();
    const value = panel.locator('.helios-channel-editor').getByRole('slider').first();
    await value.press('Home');
    await value.press('ArrowRight');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.mappers.getChannelConfig('node', 'size').value)).toBeCloseTo(0.05);
    watch.assertClean();
  });

  test('with the eye off a hidden source stays until its last cable is removed', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    const source = panel.getByRole('combobox', { name: 'Source', exact: true });
    const index = body(panel, 'attribute', '$index');
    await source.selectOption({ label: 'Score' });
    await expect(index).toBeHidden();
    await source.selectOption({ label: 'Index' });
    await expect(index).toBeVisible();
    await expect(panel.locator('svg g[data-channel="color"]')).toBeVisible();
    await port(panel, 'attribute', '$index').click();
    await port(panel, 'channel', 'size').click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBe('$index');
    await panel.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBeNull();
    await expect(index).toBeVisible();
    await expect(panel.locator('svg g[data-channel="color"]')).toBeVisible();
    await port(panel, 'channel', 'color').click();
    await expect(index).toBeHidden();

    // An ordinary underscore-prefixed attribute follows the same rule as the virtual index.
    await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineNodeAttribute('_privateScore', AttributeType.Float, 1);
    });
    const toggle = panel.getByRole('button', { name: 'Show hidden attributes' });
    const field = body(panel, 'attribute', '_privateScore');
    await toggle.click();
    await port(panel, 'attribute', '_privateScore').click();
    await port(panel, 'channel', 'size').click();
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBe('_privateScore');
    await toggle.click();
    await expect(field).toBeVisible();
    await expect(index).toBeHidden();
    await source.selectOption({ label: 'Score' });
    await expect(field).toBeHidden();
    watch.assertClean();
  });

  test('the arrow under the list of visuals stays on the list when the editor appears and when the palette list opens below it; the palette list has its own', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'nodes' }, height: 640 });
    // The automatic height fits all built-in channels. Deliberately shorten the lists with the grip.
    await panel.getByRole('separator', { name: 'Mapping board height' }).press('ArrowUp');
    // How far below the lower edge of a list its arrow is: 0, or what is wrong.
    const offsets = () => page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      const bands = [...panel.querySelectorAll('.helios-scroll-hints-layer .helios-scroll-hint')]
        .filter((hint) => !hint.hidden && hint.dataset.edge === 'down').map((hint) => hint.getBoundingClientRect());
      const off = (list) => {
        if (!list || !list.clientHeight) return 'no list';
        const box = list.getBoundingClientRect();
        const own = bands.filter((band) => Math.abs(band.left - (box.left + list.clientLeft)) <= 1 && Math.abs(band.width - list.clientWidth) <= 1);
        return own.length === 1 ? Math.round(own[0].bottom - (box.top + list.clientTop + list.clientHeight)) : `${own.length} arrows`;
      };
      return { visuals: off(panel.querySelector('.helios-mapping-board__channels')), palettes: off(panel.querySelector('.helios-palette-picker__list')) };
    });
    await expect.poll(offsets).toEqual({ visuals: 0, palettes: 'no list' });
    // Connecting an attribute brings the editor of the channel in below the board.
    await port(panel, 'attribute', 'Score').click();
    await port(panel, 'channel', 'color').click();
    await expect.poll(() => attributeOf(page, 'node', 'color')).toBe('Score');
    await expect(panel.getByText('Color mapping', { exact: true })).toBeVisible();
    await frames(page, 2);
    expect(await offsets()).toEqual({ visuals: 0, palettes: 'no list' });
    // The palette list opens under its field: the panel grows, and each list keeps its own arrow.
    await panel.locator('.helios-palette-picker__trigger').click();
    await expect(panel.getByRole('listbox')).toBeVisible();
    await frames(page, 2);
    expect(await offsets()).toEqual({ visuals: 0, palettes: 0 });
    await page.keyboard.press('Escape');
    await expect(panel.getByRole('listbox')).toBeHidden();
    await frames(page, 2);
    expect(await offsets()).toEqual({ visuals: 0, palettes: 'no list' });
    watch.assertClean();
  });
});
