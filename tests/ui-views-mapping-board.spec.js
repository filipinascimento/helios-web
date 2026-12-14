// The Mapping & style view, its mapping part and the tabs Nodes and Edges: docs/ui/spec/12_views_appearance_and_output.md,
// sections 2.1 to 2.3, 2.7 and the checks views-mapping-01, 02, 07 and 09.
import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { watchPage } from './ui-helpers.js';

const APPEARANCE = 'behaviors.appearance.';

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
const rowsOf = (page) => page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-setting-row')]
  .filter((row) => !row.closest('.helios-channel-editor'))
  .map((row) => [row.labelText ?? row.label, (row.key ?? '').replace(/^behaviors\.appearance\./, ''), (row.controlElement ?? row.querySelector('.helios-control'))?.localName ?? 'none']));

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

// The width of node 0, the ring's node on the middle line right of the centre: the first run of lit pixels to the
// right of the centre.
function nodeWidth({ png, lit }) {
  const middle = Math.round(png.height / 2);
  let best = 0;
  for (let y = middle - 3; y <= middle + 3; y += 1) {
    let left = Math.round(png.width / 2);
    while (left < png.width - 1 && !lit(left, y)) left += 1;
    let right = left;
    while (right < png.width - 1 && lit(right + 1, y)) right += 1;
    if (lit(left, y)) best = Math.max(best, right - left + 1);
  }
  return best;
}

function litCount({ png, lit }) {
  let count = 0;
  for (let y = 0; y < png.height; y += 1) for (let x = 0; x < png.width; x += 1) if (lit(x, y)) count += 1;
  return count;
}

test.describe('mapping view: the mapping part, Nodes and Edges', () => {
  test('the tabs are in the order of the specification, the view opens at Nodes, and Nodes and Edges have their groups and rows', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await expect(panel.getByRole('tab')).toHaveText(['Nodes', 'Edges', 'Labels', 'Density', 'Legends']);
    await expect(panel.getByRole('tab', { name: 'Nodes' })).toHaveAttribute('aria-selected', 'true');
    const groups = () => page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-setting-group')]
      .filter((group) => !group.hidden).map((group) => [group.resolvedGroupId, group.heading]));
    expect(await page.evaluate(() => {
      const spec = window.__shell.panels.get('mapping');
      return [spec.tabIcons ?? window.__ui.lib.HeliosMappingView.tabIcons, window.__ui.lib.HeliosMappingView.openTab];
    })).toEqual([{ nodes: 'nodes', edges: 'edges', labels: 'labels', density: 'density', legends: 'legends' }, 'nodes']);
    expect(await groups()).toEqual([['board', ''], ['channel', 'Color mapping'], ['scale', 'Node scale']]);
    await expect(panel.getByRole('searchbox', { name: 'Find mapping attribute' })).toBeVisible();
    expect(await rowsOf(page)).toEqual([
      ['Size', 'nodeSizeScale', 'helios-value-control'],
      ['Opacity', 'nodeOpacityScale', 'helios-value-control'],
      ['Outline scale', 'nodeOutlineWidthScale', 'helios-value-control'],
      ['Base size', 'nodeSizeBase', 'helios-value-control'],
      ['Base opacity', 'nodeOpacityBase', 'helios-value-control'],
      ['Base outline', 'nodeOutlineWidthBase', 'helios-value-control'],
    ]);
    // The fold is closed until asked for; the ranges are the engine's.
    await expect(panel.getByText('Base size')).toBeHidden();
    await panel.getByText('Outline & base values').click();
    await expect(panel.getByText('Base size')).toBeVisible();
    const limits = (names) => page.evaluate((names) => Object.fromEntries(names.map((name) => {
      const control = document.querySelector(`.helios-setting[key="behaviors.appearance.${name}"]`).controlElement;
      return [name, [control.min ?? null, control.softMax ?? null, control.step ?? null]];
    })), names);
    expect(await limits(['nodeSizeScale', 'nodeOpacityScale', 'nodeOutlineWidthScale', 'nodeSizeBase', 'nodeOpacityBase', 'nodeOutlineWidthBase'])).toEqual({
      nodeSizeScale: [0, 5, 0.05], nodeOpacityScale: [0, 2, 0.05], nodeOutlineWidthScale: [0, 4, 0.05],
      nodeSizeBase: [0, 10, 0.1], nodeOpacityBase: [0, 1, 0.01], nodeOutlineWidthBase: [0, 5, 0.05],
    });
    const opacity = panel.locator(`.helios-setting[key="${APPEARANCE}nodeOpacityScale"]`).getByRole('spinbutton');
    await opacity.fill('1.5');
    await opacity.press('Enter');
    expect(await state(page, `${APPEARANCE}nodeOpacityScale`)).toBe(1.5);

    await panel.getByRole('tab', { name: 'Edges' }).click();
    expect(await groups()).toEqual([['board', ''], ['channel', 'Color mapping'], ['geometry', 'Edge geometry']]);
    expect(await rowsOf(page)).toEqual([
      ['Parallel edges', 'edgeRouting', 'helios-select'],
      ['Show self-loops', 'edgeSelfLoops', 'helios-switch'],
      ['Arrowhead', 'edgeArrowHead', 'helios-select'],
      ['Arrowhead scale', 'edgeArrowScale', 'helios-value-control'],
      ['Width scale', 'edgeWidthScale', 'helios-value-control'],
      ['Opacity scale', 'edgeOpacityScale', 'helios-value-control'],
      ['Base width', 'edgeWidthBase', 'helios-value-control'],
      ['Base opacity', 'edgeOpacityBase', 'helios-value-control'],
      ['Endpoint trim', 'edgeEndpointTrim', 'helios-value-control'],
    ]);
    const routing = panel.getByRole('combobox', { name: 'Parallel edges' });
    await expect(routing.locator('option')).toHaveText(['Off', 'Straight offsets', 'Curved', 'Clockwise (directed)']);
    await routing.selectOption({ label: 'Curved' });
    expect(await state(page, `${APPEARANCE}edgeRouting`)).toBe('curved');
    await panel.getByText('Arrowheads & stroke').click();
    await expect(panel.getByRole('combobox', { name: 'Arrowhead', exact: true }).locator('option')).toHaveText(['Triangle', 'Diamond', 'Bar']);
    await panel.getByRole('combobox', { name: 'Arrowhead', exact: true }).selectOption({ label: 'Bar' });
    expect(await state(page, `${APPEARANCE}edgeArrowHead`)).toBe('bar');
    // The edge board offers the edge channels.
    expect(await page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-mapping-board__socket[data-channel]')].map((row) => row.dataset.channel)))
      .toEqual(['color', 'width', 'opacity', 'decoration']);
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

  test('views-mapping-02: a mapping set from code appears on the board and in the editor without the panel being opened again', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await expect(panel.locator('.helios-mapping-board__cable[data-channel="color"]')).toHaveCount(0);
    await page.evaluate(() => {
      const ok = window.__ui.helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'colormap', attributes: 'Score', domain: [1, 12], colormap: 'interpolateViridis', clamp: true });
      if (!ok) throw new Error('the engine did not take the mapping');
    });
    await expect(panel.locator('.helios-mapping-board__cable[data-channel="color"]')).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => window.__shell.panel('mapping').querySelector('.helios-channel-editor__source').value)).toBe('attribute:Score');
    // Removed from code: the cable goes, and the editor follows.
    await page.evaluate(() => window.__ui.helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'constant', value: [0.2, 0.4, 0.8, 1] }));
    await expect(panel.locator('.helios-mapping-board__cable[data-channel="color"]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__shell.panel('mapping').querySelector('.helios-channel-editor__source').value)).not.toBe('attribute:Score');
    watch.assertClean();
  });

  test('the board and the editor show one channel: a channel chosen on the board, an attribute inspected, and "Connect to" of the editor', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    expect(await shown(page)).toEqual({ board: 'color', inspected: null, editor: 'color', attribute: null, scope: 'node' });
    await body(panel, 'channel', 'shape').click();
    await expect.poll(() => shown(page)).toEqual({ board: 'shape', inspected: null, editor: 'shape', attribute: null, scope: 'node' });
    expect(await state(page, 'mapping.node.channel')).toBe('shape');
    await expect(panel.getByText('Shape mapping', { exact: true })).toBeVisible();

    // An attribute's body shows its details in place of the channel.
    await body(panel, 'attribute', 'Score').click();
    await expect.poll(() => shown(page)).toEqual({ board: 'shape', inspected: 'Score', editor: 'shape', attribute: 'Score', scope: 'node' });
    const connect = panel.getByRole('combobox', { name: 'Connect to' });
    await expect(connect).toBeVisible();
    await connect.selectOption({ label: 'Size' });
    await expect.poll(() => attributeOf(page, 'node', 'size')).toBe('Score');
    await expect.poll(() => shown(page)).toEqual({ board: 'size', inspected: null, editor: 'size', attribute: null, scope: 'node' });
    expect(await state(page, 'mapping.node.channel')).toBe('size');

    // The key moves both, from code or a document.
    await page.evaluate(() => window.__ui.helios.states.set('mapping.node.channel', 'outline', { source: 'ui' }));
    await expect.poll(() => shown(page)).toEqual({ board: 'outline', inspected: null, editor: 'outline', attribute: null, scope: 'node' });

    // Each scope keeps its own channel.
    await panel.getByRole('tab', { name: 'Edges' }).click();
    await expect.poll(() => shown(page)).toEqual({ board: 'color', inspected: null, editor: 'color', attribute: null, scope: 'edge' });
    await body(panel, 'channel', 'width').click();
    await expect.poll(() => shown(page)).toEqual({ board: 'width', inspected: null, editor: 'width', attribute: null, scope: 'edge' });
    await panel.getByRole('tab', { name: 'Nodes' }).click();
    await expect.poll(() => shown(page)).toEqual({ board: 'outline', inspected: null, editor: 'outline', attribute: null, scope: 'node' });
    watch.assertClean();
  });

  test('views-mapping-09: opening with params selects that channel, once per request; "Map to node color" of the data view shows Color', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'nodes', params: { channel: 'size' } } });
    await expect.poll(() => shown(page)).toEqual({ board: 'size', inspected: null, editor: 'size', attribute: null, scope: 'node' });
    await expect(panel.getByText('Size mapping', { exact: true })).toBeVisible();
    // Another channel chosen by hand stays when the tab is drawn again with the same request.
    await body(panel, 'channel', 'shape').click();
    await page.evaluate(() => window.__shell.panel('mapping').viewInstance.redraw());
    await frames(page, 4);
    expect((await shown(page)).editor).toBe('shape');

    // The request of the Network data view's "Map to node color".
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

  test('views-mapping-07: Node scale Size 2 doubles the drawn radius, and "Show self-loops" draws a loop', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.network.removeEdges(helios.network.withBufferAccess(() => Array.from(helios.network.edgeIndices), { edgeIndices: true }));
    });
    const size = (value) => page.evaluate(async (value) => {
      window.__shell.open('mapping', { tab: 'nodes' });
      await window.__shell.panel('mapping').updateComplete;
    }, value).then(async () => {
      const field = panel.locator(`.helios-setting[key="${APPEARANCE}nodeSizeScale"]`).getByRole('spinbutton');
      await field.fill(String(value));
      await field.press('Enter');
      await expect.poll(() => state(page, `${APPEARANCE}nodeSizeScale`)).toBe(value);
      return nodeWidth(await canvasImage(page));
    });
    const one = await size(1);
    const two = await size(2);
    expect(one).toBeGreaterThan(3);
    expect(two / one).toBeGreaterThan(1.75);
    expect(two / one).toBeLessThan(2.25);

    // A loop on node 0: drawn only with the switch on. The camera stays where it is, so that the loop is all that changes.
    await page.evaluate(() => {
      window.__ui.helios.cameraControls({ autoFit: false });
      window.__ui.helios.network.addEdges([[0, 0]]);
    });
    const lit = async (on) => {
      await page.evaluate(async () => {
        window.__shell.open('mapping', { tab: 'edges' });
        await window.__shell.panel('mapping').updateComplete;
      });
      const toggle = panel.getByRole('switch', { name: 'Show self-loops' });
      if ((await toggle.getAttribute('aria-checked') === 'true') !== on) await toggle.click();
      await expect.poll(() => state(page, `${APPEARANCE}edgeSelfLoops`)).toBe(on);
      return litCount(await canvasImage(page));
    };
    const without = await lit(false);
    const withLoop = await lit(true);
    expect(withLoop - without).toBeGreaterThan(20);
    watch.assertClean();
  });

  test('the arrow under the list of visuals stays on the list when the editor appears and when the palette list opens below it; the palette list has its own', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page, { open: { tab: 'nodes' }, height: 640 });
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

  test('a phone layout (390 pixels) does not scroll sideways in any tab', async ({ page }) => {
    const watch = watchPage(page);
    await openMapping(page, { width: 390, height: 844, layout: 'auto' });
    await page.evaluate(() => window.__ui.helios.states.set('density.enabled', true, { source: 'ui' }));
    for (const tab of ['nodes', 'edges', 'labels', 'density', 'legends']) {
      await page.evaluate((tab) => window.__shell.open('mapping', { tab }), tab);
      await frames(page, 4);
      // Every fold open, so that every row is measured.
      await page.evaluate(() => { for (const fold of window.__shell.panel('mapping').querySelectorAll('.helios-disclosure')) fold.open = true; });
      await frames(page, 4);
      const sizes = await page.evaluate(() => {
        const panel = window.__shell.panel('mapping');
        const scroller = panel.contentElement.scroller ?? panel.contentElement;
        return [scroller.scrollWidth, scroller.clientWidth, panel.bodyElement.scrollWidth, panel.bodyElement.clientWidth, panel.closest('[data-layout]')?.getAttribute('data-layout')];
      });
      expect(sizes[0], `${tab}: the content`).toBeLessThanOrEqual(sizes[1] + 1);
      expect(sizes[2], `${tab}: the body`).toBeLessThanOrEqual(sizes[3] + 1);
      expect(sizes[4]).toBe('phone');
    }
    watch.assertClean();
  });

  test('a subclass that overrides the scale group or the mapping part changes that part only', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openMapping(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      class LabMappingView extends lib.HeliosMappingView {
        static tag = 'lab-mapping-board-view';
        renderScaleGroup(builder, context) {
          const group = super.renderScaleGroup(builder, context);
          group.append(builder.note('Lab scale note'));
          return group;
        }
        renderMappingPart(builder, scope, context) {
          return [...super.renderMappingPart(builder, scope, context), builder.note(`Lab part ${scope}`)];
        }
      }
      window.__shell.panels.set(LabMappingView);
    });
    await expect(panel.getByText('Lab scale note')).toBeVisible();
    await expect(panel.getByText('Lab part node')).toBeVisible();
    await panel.getByRole('tab', { name: 'Edges' }).click();
    await expect(panel.getByText('Lab part edge')).toBeVisible();
    await expect(panel.getByText('Lab scale note')).toHaveCount(0);
    watch.assertClean();
  });
});
