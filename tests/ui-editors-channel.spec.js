// The channel editor and the assignment table with a real Helios instance:
// docs/ui/spec/10_editors.md, sections 6 and 7 (checks edit-channel-01 to -10 and -12
// and edit-assign-03 to -05). Ports of tests/mappers-panel-scale-apply.spec.js,
// tests/mappers-panel-edge-node-passthrough-endpoints.spec.js and
// tests/mappers-panel-network-replaced.spec.js.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The fixture's ring of 12 nodes and 12 edges, with attributes of each kind, and an editor in a scope around the instance.
async function setup(page, { scope = 'node', channel = 'color', apply = 'live', attribute = null } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(async ({ scope, channel, apply, attribute }) => {
    await window.__ui.create({}, { width: 640, height: 420 });
    const { helios, AttributeType, lib } = window.__ui;
    const network = helios.network;
    const count = network.nodeCount;
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.defineNodeAttribute('rank', AttributeType.Integer, 1);
    network.defineNodeAttribute('group', AttributeType.String, 1);
    network.defineNodeAttribute('topic', AttributeType.String, 1);
    network.defineNodeAttribute('place', AttributeType.Float, 3);
    network.defineEdgeAttribute('weight', AttributeType.Float, 1);
    for (let id = 0; id < count; id += 1) {
      network.setNodeStringAttribute('group', id, ['a', 'b', 'c'][id % 3]);
      network.setNodeStringAttribute('topic', id, `t${id % 4}`);
    }
    network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });
    // Allocate first, view second.
    network.withBufferAccess(() => {
      const score = network.getNodeAttributeBuffer('score').view;
      const rank = network.getNodeAttributeBuffer('rank').view;
      const place = network.getNodeAttributeBuffer('place').view;
      for (let id = 0; id < count; id += 1) {
        score[id] = id / (count - 1);
        rank[id] = count - id;
        place.set([id, 0, 0], 3 * id);
      }
      const weight = network.getEdgeAttributeBuffer('weight').view;
      for (let id = 0; id < network.edgeCount; id += 1) weight[id] = id + 1;
    });
    // Every write, with the animation frame it happened in.
    window.__frame = 0;
    const tick = () => { window.__frame += 1; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    window.__writes = [];
    const mappers = helios.behavior.mappers;
    const original = mappers.setChannelConfig.bind(mappers);
    mappers.setChannelConfig = (mode, name, config, options) => {
      window.__writes.push({ mode, channel: name, type: config?.type ?? null, attributes: config?.attributes ?? null, frame: window.__frame, time: performance.now() });
      return original(mode, name, config, options);
    };
    const holder = document.createElement('div');
    holder.style.inlineSize = '340px';
    const scopeElement = lib.createElement(document, lib.HeliosScope, { helios });
    const editor = lib.createElement(document, lib.HeliosChannelEditor, { scope, channel, apply, attribute });
    editor.id = 'editor';
    window.__heard = [];
    for (const type of ['helios-apply', 'helios-select', 'helios-draft-change']) {
      editor.addEventListener(type, (event) => window.__heard.push([type, event.detail.channel ?? null, event.detail.valid ?? null]));
    }
    scopeElement.append(editor);
    holder.append(scopeElement);
    document.body.append(holder);
    await editor.updateComplete;
  }, { scope, channel, apply, attribute });
  await frames(page);
  return page.locator('#editor');
}

const config = (page, scope, channel) => page.evaluate(([scope, channel]) => {
  const value = window.__ui.helios.behavior.mappers.getSerializedChannelConfig(scope, channel);
  return value ? JSON.parse(JSON.stringify(value)) : null;
}, [scope, channel]);

const setConfig = (page, scope, channel, value) => page.evaluate(([scope, channel, value]) => {
  window.__ui.helios.behavior.mappers.setChannelConfig(scope, channel, value);
}, [scope, channel, value]);

// Shows a channel in the editor, after setting its config from code.
async function show(page, scope, channel, value) {
  if (value !== undefined) await setConfig(page, scope, channel, value);
  await page.evaluate(async ([scope, channel]) => {
    const editor = document.getElementById('editor');
    editor.scope = scope;
    editor.channel = channel;
    await editor.updateComplete;
  }, [scope, channel]);
  await frames(page, 2);
}

const sourceSelect = (editor) => editor.getByRole('combobox', { name: 'Source', exact: true });

// The value of a HeliosSelect (its native options carry labels, not values).
const valueOf = (locator) => locator.evaluate((input) => input.closest('.helios-select').value);
const expectValue = (locator, value) => expect.poll(() => valueOf(locator)).toEqual(value);

const drawnSizes = (page) => page.evaluate(() => {
  const network = window.__ui.helios.network;
  return network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer('_helios_visuals_size').view.subarray(0, network.nodeCount)));
});

test.describe('HeliosChannelEditor', () => {

  test('edit-channel-02: live, moving the output range of node size changes the engine and the drawn sizes, at most one write per frame', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size' });
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await page.evaluate(() => { window.__writes = []; });
    const range = editor.locator('.helios-setting-row').filter({ hasText: 'Output range' }).locator('.helios-interval');
    const thumb = range.getByRole('slider').last();
    const box = await thumb.boundingBox();
    const started = await page.evaluate(() => performance.now());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) {
      await page.mouse.move(box.x + box.width / 2 - step * 3, box.y + box.height / 2);
      await page.waitForTimeout(30);
    }
    await page.mouse.up();
    await frames(page, 3);
    const { writes, elapsed } = await page.evaluate((started) => ({ writes: window.__writes, elapsed: performance.now() - started }), started);
    expect(writes.length).toBeGreaterThan(0);
    const perFrame = new Set(writes.map((write) => write.frame));
    expect(perFrame.size, 'one write per frame at most').toBe(writes.length);
    expect(writes.length, 'at most ten writes a second, and one on release').toBeLessThanOrEqual(Math.ceil(elapsed / 100) + 2);
    const live = await config(page, 'node', 'size');
    expect(live.type).toBe('linear');
    expect(live.range[1]).toBeLessThan(20);
    const shown = await range.getByRole('spinbutton').last().inputValue();
    expect(Number(shown)).toBeCloseTo(live.range[1], 2);
    // Drawn: the node with the greatest score has the end of the range.
    await expect.poll(async () => {
      const sizes = await drawnSizes(page);
      return Math.abs(sizes[sizes.length - 1] - live.range[1]) < 1e-3 && Math.abs(sizes[0] - live.range[0]) < 1e-3;
    }).toBe(true);
    watch.assertClean();
  });

  test('edit-channel-12: a wider domain positions the bars over the data and brushing changes the mapper', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size' });
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [-1, 3], range: [1, 20], transformType: 'linear', transformPower: 1 });
    const plot = editor.locator('.helios-channel-editor__domain .helios-interval__plot');
    await expect(plot).toBeVisible();
    await plot.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await plot.boundingBox();
    const chart = await plot.locator('helios-histogram').boundingBox();
    expect(chart.x).toBeCloseTo(x + width / 4, 0);
    expect(chart.width).toBeCloseTo(width / 4, 0);
    await page.mouse.move(x + width * 0.3, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.45, y + height / 2, { steps: 5 });
    await page.mouse.up();
    await frames(page);
    const { domain } = await config(page, 'node', 'size');
    expect(domain[0]).toBeCloseTo(0.2, 1);
    expect(domain[1]).toBeCloseTo(0.8, 1);
    watch.assertClean();
  });

  test('category moves enter Manual and limits update the mapping while editing', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page);
    const range = ['#33445580', '#ff7f0eff', '#2ca02cff'];
    await show(page, 'node', 'color', {
      type: 'categorical', attributes: 'group', domain: [0, 1, 2], range, defaultValue: '#888888ff',
    });
    await editor.getByText('Category assignments', { exact: true }).click();
    const list = editor.getByRole('group', { name: 'Category assignments' });
    const order = editor.getByRole('combobox', { name: 'Order', exact: true });
    const color = () => config(page, 'node', 'color');
    await expect(list.getByRole('spinbutton')).toHaveCount(0);
    await expect(list.locator(':scope > :last-child')).toHaveText('Other values');
    await list.getByRole('button', { name: 'Move a down' }).click();
    await expectValue(order, 'manual');
    await expect.poll(color).toMatchObject({ domain: [1, 0, 2], range: [range[1], range[0], range[2]] });
    await order.selectOption({ label: 'Alphabetical' });
    await expect.poll(async () => (await color()).domain).toEqual([0, 1, 2]);
    const grip = list.locator('.helios-assignment-table__grip').first();
    await grip.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await grip.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width / 2, y + height * 2.5, { steps: 6 });
    await page.mouse.up();
    await expectValue(order, 'manual');
    const moved = { domain: [1, 2, 0], range: [range[1], range[2], range[0]] };
    await expect.poll(color).toMatchObject(moved);

    const cap = editor.getByRole('spinbutton', { name: 'Maximum categories' });
    await cap.fill('1');
    await expect.poll(async () => (await color()).domain).toEqual([1]);
    await cap.press('Escape');
    await expect.poll(color).toMatchObject(moved);
    const slider = editor.locator('helios-setting-row').filter({ hasText: 'Maximum categories' }).locator('.helios-slider');
    await slider.scrollIntoViewIfNeeded();
    const track = await slider.boundingBox();
    await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2);
    await page.mouse.down();
    await expect.poll(async () => (await color()).domain).toEqual([1, 2]);
    await page.mouse.move(track.x + track.width - 4, track.y + track.height / 2);
    await expect.poll(color).toMatchObject(moved);
    await page.mouse.up();
    watch.assertClean();
  });

  test('edit-channel-05: a config set from code updates the clean editor, and not one with an unapplied edit in manual mode', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'color', apply: 'manual' });
    await show(page, 'node', 'color', { type: 'colormap', attributes: '$index', colormap: 'interpolateViridis', domain: [0, 11], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true });
    await expectValue(sourceSelect(editor), 'index');
    const plot = editor.locator('.helios-channel-editor__domain .helios-interval__plot');
    await expect(plot).toBeVisible();
    expect(await plot.locator('helios-histogram').evaluate((chart) => chart.summary.count)).toBe(12);
    await setConfig(page, 'node', 'color', {
      type: 'categorical', attributes: 'group', domain: [0, 1, 2], range: ['#1f77b4ff', '#ff7f0eff', '#2ca02cff'], defaultValue: '#888888ff',
      meta: { categorical: { palette: 'category18', preferScheme: true } },
    });
    await expectValue(sourceSelect(editor), 'attribute:group');
    await expect(editor.locator('.helios-channel-editor__text', { hasText: 'Categories' })).toBeVisible();
    await expect(editor.getByText('Other values', { exact: true })).toHaveCount(1);
    // An unapplied edit: the engine's next change does not replace it.
    await editor.getByText('Category assignments', { exact: true }).click();
    await editor.getByRole('combobox', { name: 'Order' }).selectOption({ label: 'Alphabetical' });
    await expect(editor.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
    await setConfig(page, 'node', 'color', { type: 'colormap', attributes: 'score', colormap: 'interpolateViridis', domain: [0, 1], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true });
    await frames(page);
    await expectValue(sourceSelect(editor), 'attribute:group');
    await expectValue(editor.getByRole('combobox', { name: 'Order' }), 'alphabetical');
    watch.assertClean();
  });

  test('data-source-08 (in the editor): the counts of the categories are those of the network when the order it is drawn in changes during the read', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'shape' });
    const truth = await page.evaluate(() => {
      const { helios, AttributeType } = window.__ui;
      const network = helios.network;
      network.addNodes(900);
      const count = network.nodeCount;
      network.defineNodeAttribute('kind', AttributeType.String, 1);
      const truth = { x: 0, y: 0, z: 0 };
      for (let id = 0; id < count; id += 1) {
        const kind = 'xyz'[id % 3];
        network.setNodeStringAttribute('kind', id, kind);
        truth[kind] += 1;
      }
      network.categorizeNodeAttribute('kind', { sortOrder: 'alphabetical' });
      // After each buffer session that read 'kind', a node that was read already is drawn last, as the engine does
      // for a node under the pointer. A read by position would count it again and skip the node at its place.
      const open = network.withBufferAccess.bind(network);
      const buffer = network.getNodeAttributeBuffer.bind(network);
      let reading = false;
      window.__moved = [];
      network.getNodeAttributeBuffer = (name) => { reading ||= name === 'kind'; return buffer(name); };
      network.withBufferAccess = (fn, needs) => {
        reading = false;
        const result = open(fn, needs);
        if (reading) {
          const id = 3 * window.__moved.length;
          network.promoteActiveNodesToRenderEnd([id]);
          window.__moved.push(id);
        }
        reading = false;
        return result;
      };
      return { count, kinds: Object.entries(truth) };
    });
    expect(truth.count).toBe(912);
    await sourceSelect(editor).selectOption({ label: 'kind' });
    await editor.getByText('Category assignments', { exact: true }).click();
    const counts = () => page.evaluate(() => (document.querySelector('#editor helios-assignment-table')?.entries ?? []).map((entry) => [entry.label, entry.count]));
    await expect.poll(counts).toEqual(truth.kinds);
    // The read took several sessions, and the order changed after each: the nodes moved are the last ones drawn.
    const drawn = await page.evaluate(() => {
      const network = window.__ui.helios.network;
      return { moved: window.__moved, last: network.withBufferAccess(() => Array.from(network.nodeIndices.slice(-3)), { nodeIndices: true }) };
    });
    expect(drawn.moved.length).toBeGreaterThanOrEqual(3);
    expect(drawn.moved).toEqual(expect.arrayContaining(drawn.last));
    watch.assertClean();
  });

  test('edit-channel-09: a fold opened before a change of method is open after it', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size' });
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    const fold = () => editor.locator('.helios-disclosure').filter({ hasText: 'Transform, limits & overrides' });
    await expect(fold()).toHaveCount(1);
    await fold().getByText('Transform, limits & overrides', { exact: true }).click();
    await expect(fold().getByRole('combobox', { name: 'Transform' })).toBeVisible();
    const mapWith = editor.locator('.helios-setting-row').filter({ hasText: 'Map with' }).getByRole('combobox');
    await mapWith.selectOption({ label: 'Passthrough' });
    await expect(fold()).toHaveCount(0);
    await expect.poll(async () => (await config(page, 'node', 'size'))?.type).toBe('passthrough');
    await mapWith.selectOption({ label: 'Scale' });
    await expect(fold()).toHaveCount(1);
    await expect(fold().getByRole('combobox', { name: 'Transform' })).toBeVisible();
    // The scale draft of the source was remembered.
    await expect.poll(async () => (await config(page, 'node', 'size'))?.range).toEqual([1, 20]);
    watch.assertClean();
  });
});
