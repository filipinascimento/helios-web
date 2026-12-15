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

// The labels of the rows of the channel's group that are not hidden, in order (closed folds included).
const rowLabels = (page) => page.evaluate(() => [...document.querySelectorAll('#editor .helios-channel-editor__group .helios-setting-row')]
  .filter((row) => !row.closest('[hidden]'))
  .map((row) => row.labelText));

const buttons = (page) => page.evaluate(() => [...document.querySelectorAll('#editor .helios-channel-editor__group .helios-button')]
  .filter((button) => !button.closest('[hidden]'))
  .map((button) => button.label));

const sourceSelect = (editor) => editor.getByRole('combobox', { name: 'Source attribute', exact: true });

// The value of a HeliosSelect (its native options carry labels, not values).
const valueOf = (locator) => locator.evaluate((input) => input.closest('.helios-select').value);
const expectValue = (locator, value) => expect.poll(() => valueOf(locator)).toEqual(value);

// The shapes the engine drew: the low byte of the render style of each node.
const drawnShapes = (page) => page.evaluate(async () => {
  const { NODE_RENDER_STYLE_ATTRIBUTE } = await import('/src/pipeline/constants.js');
  const { NODE_SHAPES } = await import('/src/rendering/engine/shaders/nodeContour.js');
  const network = window.__ui.helios.network;
  // A uniform shape has no attribute; it is looked up before the session, which must not allocate.
  if (!network.getNodeAttributeInfo(NODE_RENDER_STYLE_ATTRIBUTE)) return null;
  return network.withBufferAccess(() => {
    const view = network.getNodeAttributeBuffer(NODE_RENDER_STYLE_ATTRIBUTE).view;
    return Array.from({ length: network.nodeCount }, (_, id) => NODE_SHAPES[view[id] & 0xff]);
  });
});

const drawnSizes = (page) => page.evaluate(() => {
  const network = window.__ui.helios.network;
  return network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer('_helios_visuals_size').view.subarray(0, network.nodeCount)));
});

test.describe('HeliosChannelEditor', () => {
  test('edit-channel-01: each source and method shows the rows of the anatomy table, with those names', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page);
    await show(page, 'node', 'color', { type: 'constant', value: '#ff0000ff' });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Value', 'Alpha']);
    await expect(editor.getByRole('heading', { name: 'Color mapping' })).toBeVisible();

    await show(page, 'edge', 'width', { type: 'constant', value: 2 });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Endpoints', 'Value']);
    await editor.getByRole('radio', { name: 'Separate' }).click();
    await expect.poll(() => rowLabels(page)).toEqual(['Source attribute', 'Endpoints', 'Source value', 'Target value']);
    await expect.poll(() => config(page, 'edge', 'width')).toMatchObject({ type: 'constant', value: { source: 2, target: 2 } });

    await show(page, 'node', 'shape', { type: 'constant', value: 'circle' });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Value']);
    await expect(editor.getByRole('combobox', { name: 'Value' }).locator('option', { hasText: 'Cycle by node ID' })).toHaveCount(1);

    await show(page, 'edge', 'color', { type: 'nodeAttribute', nodeAttribute: 'color', endpoints: 'both', attributes: ['@node.color'] });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Endpoints']);

    await show(page, 'node', 'color', { type: 'categorical', attributes: 'group', domain: [0, 1, 2], range: ['#ff0000ff', '#00ff00ff', '#0000ffff'], defaultValue: '#888888ff' });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with', 'Palette', 'a', 'b', 'c', 'Other values', 'Order', 'Maximum categories']);
    expect(await buttons(page)).toEqual(['Disconnect']);

    await show(page, 'node', 'size', { type: 'categorical', attributes: 'group', domain: [0, 1, 2], range: [2, 4, 6], defaultValue: 1 });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with', 'a', 'b', 'c', 'Other values', 'Order', 'Maximum categories', 'Distribute over', 'Direction']);

    await show(page, 'node', 'shape', { type: 'threshold', attributes: 'score', domain: [0.5], range: ['circle', 'square'], defaultValue: 'circle' });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with', 'Upper bound 1', 'Below 0.5', 'Above last bound']);
    expect(await buttons(page)).toEqual(['Add range break', 'Disconnect']);

    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with', 'Output range', 'Data domain', 'Transform', 'Exponent', 'Missing value']);
    expect(await buttons(page)).toEqual(['Add override', 'Disconnect']);

    await show(page, 'node', 'color', { type: 'colormap', attributes: 'score', colormap: 'interpolateViridis', domain: [0, 1], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with', 'Palette', 'Data domain', 'Transform', 'Exponent', 'Missing value',
      'Diverging', 'Clamp minimum', 'Clamp maximum', 'Alpha']);

    await show(page, 'node', 'position', { type: 'passthrough', attributes: 'place' });
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Map with']);
    await expect(editor.locator('.helios-channel-editor__text', { hasText: 'Passthrough' })).toBeVisible();

    await show(page, 'label', 'color', { type: 'constant', value: null });
    expect(await rowLabels(page)).toEqual(['Source attribute']);
    await expectValue(sourceSelect(editor), 'label-settings');

    // A String attribute of the nodes: "Create categories", and the reason the draft cannot be written.
    await show(page, 'node', 'color', { type: 'constant', value: '#ff0000ff' });
    await sourceSelect(editor).selectOption({ label: 'topic' });
    await expect(editor.getByRole('button', { name: 'Create categories' })).toBeVisible();
    await expect(editor.locator('.helios-channel-editor__note')).toHaveText('Create categories from this text attribute first.');
    expect(await config(page, 'node', 'color')).toMatchObject({ type: 'constant', value: '#ff0000ff' });
    await editor.getByRole('button', { name: 'Create categories' }).click();
    await expect.poll(() => config(page, 'node', 'color').then((value) => value?.type)).toBe('categorical');
    await expect(editor.locator('.helios-channel-editor__note')).toBeHidden();

    // A custom mapping: shown, not editable.
    await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.nodeMapper.channel('size').from('score').scale((value) => value * 2).done();
      helios.nodeMapper.defaultMapper.getChannel('size').meta = { name: 'Doubled', description: 'Twice the score', source: 'notebook' };
    });
    await show(page, 'node', 'size');
    expect(await rowLabels(page)).toEqual(['Source attribute', 'Description', 'Source']);
    await expect(editor.getByText('Custom mapping', { exact: true }).last()).toBeVisible();
    // Every row has a tooltip.
    const hints = await page.evaluate(() => [...document.querySelectorAll('#editor .helios-setting-row')].filter((row) => !row.closest('[hidden]') && !row.closest('.helios-assignment-table')).map((row) => row.hint));
    expect(hints.every(Boolean)).toBe(true);
    watch.assertClean();
  });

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

  test('edit-channel-03: manual mode changes nothing until Apply; Revert restores the rows; both are disabled while clean', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size', apply: 'manual' });
    await show(page, 'node', 'size', { type: 'constant', value: 5 });
    const apply = editor.getByRole('button', { name: 'Apply', exact: true });
    const revert = editor.getByRole('button', { name: 'Revert', exact: true });
    await expect(apply).toBeDisabled();
    await expect(revert).toBeDisabled();
    const value = editor.getByRole('spinbutton', { name: 'Value' });
    await value.fill('9');
    await value.press('Enter');
    await expect(apply).toBeEnabled();
    await expect(revert).toBeEnabled();
    expect(await config(page, 'node', 'size')).toMatchObject({ type: 'constant', value: 5 });
    await revert.click();
    await expect(value).toHaveValue('5');
    await expect(apply).toBeDisabled();
    await expect(revert).toBeDisabled();
    await value.fill('7');
    await value.press('Enter');
    await apply.click();
    expect(await config(page, 'node', 'size')).toMatchObject({ type: 'constant', value: 7 });
    await expect(apply).toBeDisabled();
    expect(await page.evaluate(() => window.__heard.filter(([type]) => type === 'helios-apply').length)).toBe(1);
    watch.assertClean();
  });

  test('edit-channel-04: switching node size from categories back to a scale writes a config with a two-number range', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'color', apply: 'manual' });
    await page.evaluate(() => {
      window.__ui.helios.nodeMapper.defaultMapper.setChannel('size', { name: 'size', type: 'categorical', attributes: 'bogus_category', domain: [0, 1, 2], range: [4, 8, 12] });
    });
    await show(page, 'node', 'size');
    // The attribute does not exist: the channel reads as its unassigned source.
    await expectValue(sourceSelect(editor), 'fixed');
    await sourceSelect(editor).selectOption({ label: 'Index' });
    const mapWith = editor.locator('.helios-setting-row').filter({ hasText: 'Map with' }).getByRole('combobox');
    await expectValue(mapWith, 'scale');
    const range = editor.locator('.helios-setting-row').filter({ hasText: 'Output range' }).getByRole('spinbutton');
    await expect(range).toHaveCount(2);
    await expect(range.nth(0)).toHaveValue('1');
    await expect(range.nth(1)).toHaveValue('20');
    await editor.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.__writes.at(-1) ?? null)).toMatchObject({ mode: 'node', channel: 'size', type: 'linear', attributes: '$index' });
    const live = await config(page, 'node', 'size');
    expect({ type: live.type, attributes: live.attributes, range: live.range }).toEqual({ type: 'linear', attributes: '$index', range: [1, 20] });
    watch.assertClean();
  });

  test('edit-channel-05: a config set from code updates the clean editor, and not one with an unapplied edit in manual mode', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'color', apply: 'manual' });
    await show(page, 'node', 'color', { type: 'colormap', attributes: '$index', colormap: 'interpolateViridis', domain: [0, 11], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true });
    await expectValue(sourceSelect(editor), 'index');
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

  test('edit-channel-06: a fixed shape, then a category attribute mapped to node shape assigns a shape per category, then ranges', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'shape' });
    const value = editor.getByRole('combobox', { name: 'Value', exact: true });
    await expectValue(value, 'circle');
    await value.selectOption({ label: 'Triangle' });
    await expect.poll(() => config(page, 'node', 'shape')).toMatchObject({ type: 'constant', value: 'triangle' });
    await expect.poll(() => page.evaluate(() => window.__ui.helios.renderer.graphLayer.renderNodeShape)).toBe('triangle');

    await sourceSelect(editor).selectOption({ label: 'group' });
    await editor.getByText('Category assignments', { exact: true }).click();
    await editor.getByRole('combobox', { name: 'a', exact: true }).selectOption({ label: 'Star' });
    await editor.getByRole('combobox', { name: 'b', exact: true }).selectOption({ label: 'Square' });
    await expect.poll(async () => (await config(page, 'node', 'shape'))?.range ?? []).toEqual(expect.arrayContaining(['star', 'square']));
    const categorical = await config(page, 'node', 'shape');
    expect(categorical.type).toBe('categorical');
    expect(categorical.attributes).toBe('group');
    // Drawn: node 0 is in a, node 1 in b.
    await expect.poll(() => drawnShapes(page).then((shapes) => shapes?.slice(0, 2))).toEqual(['star', 'square']);

    await sourceSelect(editor).selectOption({ label: 'score' });
    const bound = editor.getByRole('spinbutton', { name: 'Upper bound 1' });
    await bound.fill('0.3');
    await bound.press('Enter');
    await editor.getByRole('combobox', { name: 'Above last bound' }).selectOption({ label: 'Star' });
    await expect.poll(() => config(page, 'node', 'shape')).toMatchObject({ type: 'threshold', domain: [0.3], range: ['circle', 'star'] });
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

  test('edit-channel-07: an edge colour from a node attribute changes its endpoints and applies', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { scope: 'edge', channel: 'color', apply: 'manual' });
    await expectValue(sourceSelect(editor), 'node:color');
    const apply = editor.getByRole('button', { name: 'Apply', exact: true });
    await editor.getByRole('radio', { name: 'Source', exact: true }).click();
    await expect(apply).toBeEnabled();
    await apply.click();
    const read = () => page.evaluate(() => {
      const channel = window.__ui.helios.behavior.mappers.getChannelConfig('edge', 'color');
      return { type: channel.type, nodeAttribute: channel.nodeAttribute ?? null, endpoints: channel.endpoints ?? null };
    });
    expect(await read()).toEqual({ type: 'nodeAttribute', nodeAttribute: 'color', endpoints: 'source' });
    await editor.getByRole('radio', { name: 'Target', exact: true }).click();
    await apply.click();
    expect(await read()).toEqual({ type: 'nodeAttribute', nodeAttribute: 'color', endpoints: 'destination' });
    watch.assertClean();
  });

  test('edit-channel-08: after the network is replaced the editor lists the new attributes and throws nothing', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size' });
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await expectValue(sourceSelect(editor), 'attribute:score');
    await page.evaluate(async () => {
      const { helios, AttributeType } = window.__ui;
      const Network = helios.network.constructor;
      const network = await Network.create({ directed: false, initialNodes: 0 });
      const nodes = network.addNodes(32);
      network.addEdges(Array.from(nodes, (node, index) => [node, nodes[(index + 1) % nodes.length]]));
      network.defineNodeAttribute('fresh', AttributeType.Float, 1);
      await helios.replaceNetwork(network, { disposeOld: true, keepCamera: true });
    });
    await page.waitForFunction(() => window.__ui.helios.network.nodeCount === 32);
    await frames(page);
    const options = () => sourceSelect(editor).evaluate((input) => input.closest('.helios-select').options.map((option) => option.value));
    await expect.poll(options).toContain('attribute:fresh');
    expect(await options()).not.toContain('attribute:score');
    await expectValue(sourceSelect(editor), 'fixed');
    await sourceSelect(editor).selectOption({ label: 'Index' });
    await expect.poll(async () => (await config(page, 'node', 'size'))?.attributes).toBe('$index');
    await sourceSelect(editor).selectOption({ label: 'fresh' });
    await expect.poll(async () => (await config(page, 'node', 'size'))?.attributes).toBe('fresh');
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

  test('edit-channel-10: "Connect to" connects and selects the channel; "Used by" selects', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'color', attribute: 'score' });
    await setConfig(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await expect(editor.getByRole('heading', { name: 'score attribute' })).toBeVisible();
    await expect(editor.locator('.helios-channel-editor__details .helios-setting-row').filter({ hasText: 'Data type' })).toContainText('Float');
    await editor.getByRole('button', { name: 'Size', exact: true }).click();
    await expect(editor.getByRole('heading', { name: 'Size mapping' })).toBeVisible();
    expect(await page.evaluate(() => [document.getElementById('editor').channel, document.getElementById('editor').attribute])).toEqual(['size', null]);
    expect(await page.evaluate(() => window.__heard.filter(([type]) => type === 'helios-select').map(([, channel]) => channel))).toEqual(['size']);

    await page.evaluate(() => { document.getElementById('editor').attribute = 'score'; });
    const connect = editor.getByRole('combobox', { name: 'Connect to' });
    await expect(connect.locator('option')).toContainText(['Choose visual…', 'Color']);
    await connect.selectOption({ label: 'Color' });
    await expect(editor.getByRole('heading', { name: 'Color mapping' })).toBeVisible();
    const live = await config(page, 'node', 'color');
    expect({ type: live.type, attributes: live.attributes, domain: live.domain }).toEqual({ type: 'colormap', attributes: 'score', domain: [0, 1] });
    await expectValue(sourceSelect(editor), 'attribute:score');
    watch.assertClean();
  });
});

test.describe('HeliosAssignmentTable', () => {
  async function mountTable(page, props) {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(async (props) => {
      const { lib } = window.__ui;
      const holder = document.createElement('div');
      holder.style.inlineSize = '320px';
      const scope = lib.createElement(document, lib.HeliosScope, {});
      const table = lib.createElement(document, lib.HeliosAssignmentTable, props);
      table.id = 'table';
      window.__changes = [];
      table.addEventListener('helios-change', (event) => window.__changes.push(JSON.parse(JSON.stringify(event.detail))));
      scope.append(table);
      holder.append(scope);
      document.body.append(holder);
      await table.updateComplete;
    }, props);
    await frames(page);
    return page.locator('#table');
  }

  const SHAPES = [{ value: 'circle', label: 'Circle' }, { value: 'square', label: 'Square' }, { value: 'star', label: 'Star' }];
  const ENTRIES = [{ id: 10, label: 'Alpha', count: 4 }, { id: 11, label: 'Beta', count: 3 }, { id: 12, label: 'Gamma', count: 2 }, { id: 13, label: 'Delta', count: 1 }];

  test('edit-assign-03: "Move up" on the third row makes it second and fires one change with the new manual order', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, { kind: 'choice', choices: SHAPES, order: 'manual', manual: [10, 11, 12, 13], entries: ENTRIES });
    const order = () => page.evaluate(() => [...document.querySelectorAll('#table .helios-setting-row')].map((row) => row.labelText));
    expect(await order()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    await table.getByRole('button', { name: 'Move Gamma up' }).click();
    expect(await order()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta']);
    const changes = await page.evaluate(() => window.__changes);
    expect(changes).toHaveLength(1);
    expect(changes[0].manual).toEqual([10, 12, 11, 13]);
    expect(Object.keys(changes[0].values).sort()).toEqual(['10', '11', '12', '13']);
    await expect(table.getByRole('button', { name: 'Move Alpha up' })).toBeDisabled();
    // The grip drags a row: Delta to the top.
    const grip = table.locator('.helios-setting-row').filter({ hasText: 'Delta' }).locator('.helios-assignment-table__grip');
    const first = await table.locator('.helios-setting-row').first().boundingBox();
    const box = await grip.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 10, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2, first.y + 2, { steps: 6 });
    await frames(page, 2);
    await page.mouse.up();
    expect(await order()).toEqual(['Delta', 'Alpha', 'Gamma', 'Beta']);
    expect((await page.evaluate(() => window.__changes)).at(-1).manual).toEqual([13, 10, 12, 11]);
    watch.assertClean();
  });

  test('edit-assign-04: a bound cannot be set above the next bound; adding a break appends one bound and one value', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, { mode: 'ranges', kind: 'choice', choices: SHAPES, bounds: [2, 5], values: ['circle', 'square', 'star'], extent: [0, 10] });
    const first = table.getByRole('spinbutton', { name: 'Upper bound 1' });
    // A bound typed above the next one is not written: the field says it is invalid, with a message, and goes back
    // to the last valid bound when it loses focus.
    await first.fill('9');
    await first.press('Enter');
    await expect(first).toHaveAttribute('aria-invalid', 'true');
    await expect(table.getByRole('alert')).toHaveText(/between the bounds before and after it/);
    expect(await page.evaluate(() => window.__changes)).toEqual([]);
    await first.blur();
    await expect(first).toHaveValue('2');
    await expect(first).not.toHaveAttribute('aria-invalid', 'true');
    await expect(table.getByRole('alert')).toBeHidden();
    // A bound between its neighbours is written.
    await first.fill('4');
    await first.press('Enter');
    let last = (await page.evaluate(() => window.__changes)).at(-1);
    expect(last.bounds).toEqual([4, 5]);
    await table.getByRole('button', { name: 'Add range break' }).click();
    last = (await page.evaluate(() => window.__changes)).at(-1);
    expect(last.bounds).toHaveLength(3);
    expect(last.values).toHaveLength(4);
    expect(last.bounds[2]).toBe(7.5);
    // The interval the break opens takes the next choice; "Above last bound" keeps its value.
    expect(last.values).toEqual(['circle', 'square', 'circle', 'star']);
    await expect(table.getByRole('spinbutton', { name: 'Upper bound 3' })).toHaveValue('7.5');
    await table.getByRole('button', { name: 'Remove last break' }).click();
    last = (await page.evaluate(() => window.__changes)).at(-1);
    expect(last.bounds).toHaveLength(2);
    expect(last.values).toHaveLength(3);
    watch.assertClean();
  });

  test('edit-channel-11: a method registered in the registry of the scope is offered by "Map with", and its config is written', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { scope: 'node', channel: 'shape' });
    // The scope gets a registry of its own, as a workspace has, and a host registers a method in it.
    await page.evaluate(async () => {
      const { lib } = window.__ui;
      lib.registerBuiltins();
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.channelMethods.register({
        id: 'quantile-breaks',
        label: 'Quantile breaks',
        engineType: 'threshold',
        applies: (scope, channel, attribute) => channel === 'shape' && attribute?.dimension === 1 && attribute.type === 'Float',
        toConfig: (draft) => ({
          type: 'threshold',
          attributes: draft.source.replace(/^attribute:/, ''),
          domain: draft.quantiles.map((q) => q / 4),
          range: ['circle', 'square', 'star', 'wye'],
          defaultValue: 'circle',
          meta: { method: 'quantile-breaks', quantiles: draft.quantiles },
        }),
        fromConfig: (config, { scope, channel }) => (config.meta?.method === 'quantile-breaks'
          ? { scope, channel, source: `attribute:${config.attributes}`, method: 'quantile-breaks', quantiles: [...config.meta.quantiles] }
          : null),
        create: ({ scope, channel, source }) => ({ scope, channel, source, method: 'quantile-breaks', quantiles: [1, 2, 3] }),
      });
      const editorElement = document.getElementById('editor');
      editorElement.parentElement.registry = registry;
      await editorElement.parentElement.updateComplete;
      await editorElement.updateComplete;
    });
    await frames(page, 2);
    await sourceSelect(editor).selectOption({ label: 'score' });
    const mapWith = editor.locator('.helios-setting-row').filter({ hasText: 'Map with' }).getByRole('combobox');
    await expect(mapWith.locator('option')).toHaveText(['Ranges', 'Quantile breaks']);
    await mapWith.selectOption({ label: 'Quantile breaks' });
    await expect.poll(() => config(page, 'node', 'shape').then((value) => value?.meta?.method ?? null)).toBe('quantile-breaks');
    const written = await config(page, 'node', 'shape');
    expect({ type: written.type, attributes: written.attributes, domain: written.domain }).toEqual({ type: 'threshold', attributes: 'score', domain: [0.25, 0.5, 0.75] });
    // The editor reads its own config back as that method.
    await expectValue(mapWith, 'quantile-breaks');
    // An attribute the method does not apply to is not offered it.
    await sourceSelect(editor).selectOption({ label: 'rank' });
    // One method is left: it is named, with nothing to choose.
    await expect(editor.locator('.helios-channel-editor__text', { hasText: 'Ranges' })).toBeVisible();
    await expect(editor.getByText('Quantile breaks')).toHaveCount(0);
    watch.assertClean();
  });

  test('edit-assign-05: each value control is named by its row label', async ({ page }) => {
    const watch = watchPage(page);
    const table = await mountTable(page, { kind: 'choice', choices: SHAPES, order: 'alphabetical', entries: ENTRIES, values: { 10: 'star' } });
    for (const label of ['Alpha', 'Beta', 'Gamma', 'Delta']) await expect(table.getByRole('combobox', { name: label, exact: true })).toHaveCount(1);
    await expectValue(table.getByRole('combobox', { name: 'Alpha', exact: true }), 'star');
    await page.evaluate(() => {
      const table = document.getElementById('table');
      table.mode = 'ranges';
      table.bounds = [3];
      table.values = ['circle', 'square'];
    });
    await expect(table.getByRole('spinbutton', { name: 'Upper bound 1' })).toHaveCount(1);
    await expectValue(table.getByRole('combobox', { name: 'Below 3' }), 'circle');
    await expectValue(table.getByRole('combobox', { name: 'Above last bound' }), 'square');
    watch.assertClean();
  });
});

test.describe('HeliosChannelEditor distributions', () => {
  test('distributions: false leaves the histogram behind the data domain unread and hidden; true reads and shows it, in place', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page);
    const backdrop = () => page.evaluate(() => {
      const element = document.querySelector('#editor .helios-channel-editor__backdrop');
      return element ? { hidden: element.hidden, count: element.summary?.count ?? null } : null;
    });
    // Off before a scale is shown: the histogram is not read.
    await page.evaluate(async () => {
      const element = document.getElementById('editor');
      element.distributions = false;
      await element.updateComplete;
    });
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await expect(editor.getByRole('spinbutton').first()).toBeVisible();
    await frames(page, 6);
    expect(await backdrop()).toEqual({ hidden: true, count: null });
    await page.evaluate(() => { window.__row = document.querySelector('#editor .helios-channel-editor__domain'); });

    // On: read then, and drawn behind the interval of the same row.
    await page.evaluate(() => { document.getElementById('editor').distributions = true; });
    await expect.poll(backdrop).toEqual({ hidden: false, count: 12 });
    await expect(editor.locator('.helios-channel-editor__backdrop')).toBeVisible();

    // Off again: hidden, nothing built again.
    await page.evaluate(() => { document.getElementById('editor').distributions = false; });
    await expect.poll(backdrop).toEqual({ hidden: true, count: 12 });
    await expect(editor.locator('.helios-channel-editor__backdrop')).toBeHidden();
    expect(await page.evaluate(() => window.__row === document.querySelector('#editor .helios-channel-editor__domain') && window.__row.isConnected)).toBe(true);
    watch.assertClean();
  });

  test('edit-channel-12: where the interval of the data domain puts its track on a row of its own, the histogram stands behind that row', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page);
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await expect(editor.locator('.helios-channel-editor__backdrop')).toBeVisible();
    const read = () => page.evaluate(() => {
      const box = (element) => { const r = element.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((value) => Math.round(value * 100) / 100); };
      const domain = document.querySelector('#editor .helios-channel-editor__domain');
      const interval = domain.querySelector('.helios-interval');
      return {
        domain: box(domain),
        interval: box(interval),
        track: box(interval.querySelector('.helios-interval__track')),
        backdrop: box(domain.querySelector('.helios-channel-editor__backdrop')),
        plot: box(domain.querySelector('.helios-histogram__plot')),
        line: box(interval.querySelector('.helios-interval__line')),
        fields: [...interval.querySelectorAll('.helios-interval__field')].map(box),
        em: parseFloat(getComputedStyle(interval).fontSize),
      };
    });
    // Wide (the editor is 340 pixels): one row, and the histogram has the box of the track.
    const wide = await read();
    expect(wide.interval[2]).toBeGreaterThanOrEqual(8 * wide.em + 54);
    expect(wide.interval).toEqual(wide.domain);
    expect(wide.backdrop).toEqual(wide.track);
    expect(wide.fields[0][1]).toBeLessThan(wide.track[1] + wide.track[3]);
    // Its bars span the line of the track: the plot is half a thumb in from each end, as the line is.
    expect([wide.plot[0], wide.plot[2]]).toEqual([wide.line[0], wide.line[2]]);

    // Narrow: the track has the first row and the whole width, and the histogram is still exactly behind it.
    await page.evaluate(() => { document.getElementById('editor').closest('div').style.inlineSize = '210px'; });
    await frames(page, 3);
    const narrow = await read();
    expect(narrow.interval[2]).toBeLessThan(8 * narrow.em + 54);
    expect(narrow.interval).toEqual(narrow.domain);
    expect(narrow.track[2]).toBe(narrow.interval[2]);
    expect(narrow.track[1]).toBe(narrow.interval[1]);
    expect(narrow.backdrop).toEqual(narrow.track);
    expect([narrow.plot[0], narrow.plot[2]]).toEqual([narrow.line[0], narrow.line[2]]);
    // The fields are under the track and the histogram, not over them.
    for (const field of narrow.fields) expect(field[1]).toBeGreaterThanOrEqual(narrow.backdrop[1] + narrow.backdrop[3]);
    expect(narrow.domain[3]).toBe(narrow.fields[0][1] + narrow.fields[0][3] - narrow.domain[1]);
    watch.assertClean();
  });
});

test.describe('HeliosChannelEditor automatic domain', () => {
  // A network of `count` nodes in a ring whose `score` is `id / 8` (exact in a Float), shown in place of the current one.
  const replaceWithScores = (page, count) => page.evaluate(async (count) => {
    const { helios, AttributeType } = window.__ui;
    const Network = helios.network.constructor;
    const network = await Network.create({ directed: false, initialNodes: 0 });
    const nodes = network.addNodes(count);
    network.addEdges(Array.from(nodes, (node, index) => [node, nodes[(index + 1) % nodes.length]]));
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    // Allocate first, view second.
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('score').view;
      for (let id = 0; id < count; id += 1) view[id] = id / 8;
    });
    await helios.replaceNetwork(network, { disposeOld: true, keepCamera: true });
  }, count);
  const domainShown = (editor) => editor.getByRole('group', { name: 'Data domain' }).getByRole('spinbutton')
    .evaluateAll((inputs) => inputs.map((input) => Number(input.value)));

  test('a domain fitted to the extent follows a replaced network and is written; a typed domain is kept', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'size' });
    // Fitted: the domain is the extent of score on the ring of 12 nodes, [0, 1].
    await show(page, 'node', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1 });
    await expect.poll(() => domainShown(editor)).toEqual([0, 1]);
    // The extent is read before the network is replaced.
    await frames(page, 6);
    await replaceWithScores(page, 32);
    await page.waitForFunction(() => window.__ui.helios.network.nodeCount === 32);
    await expect.poll(async () => (await config(page, 'node', 'size'))?.domain).toEqual([0, 3.875]);
    await expect.poll(() => domainShown(editor)).toEqual([0, 3.875]);
    // Drawn: the node with the greatest score has the end of the range again.
    await expect.poll(async () => {
      const sizes = await drawnSizes(page);
      return sizes.length === 32 && Math.abs(sizes[31] - 20) < 1e-3 && Math.abs(sizes[0] - 1) < 1e-3;
    }).toBe(true);

    // Typed: the person types a domain that is not the extent; a replaced network leaves it.
    const low = editor.getByRole('group', { name: 'Data domain' }).getByRole('spinbutton').first();
    await low.fill('0.5');
    await low.press('Enter');
    await expect.poll(async () => (await config(page, 'node', 'size'))?.domain?.[0]).toBe(0.5);
    const typed = (await config(page, 'node', 'size')).domain;
    await frames(page, 6);
    await replaceWithScores(page, 20);
    await page.waitForFunction(() => window.__ui.helios.network.nodeCount === 20);
    await frames(page, 10);
    await page.waitForTimeout(200);
    expect((await config(page, 'node', 'size')).domain).toEqual(typed);
    expect(await domainShown(editor)).toEqual(typed);
    watch.assertClean();
  });

  test('the engine\'s default domain of an index colour scale follows a replaced network', async ({ page }) => {
    const watch = watchPage(page);
    const editor = await setup(page, { channel: 'color' });
    // The engine's default fit of an index: [0, count].
    await show(page, 'node', 'color', { type: 'colormap', attributes: '$index', colormap: 'interpolateViridis', domain: [0, 12] });
    await expect.poll(() => domainShown(editor)).toEqual([0, 12]);
    await frames(page, 6);
    await replaceWithScores(page, 32);
    await page.waitForFunction(() => window.__ui.helios.network.nodeCount === 32);
    await expect.poll(async () => (await config(page, 'node', 'color'))?.domain).toEqual([0, 31]);
    await expect.poll(() => domainShown(editor)).toEqual([0, 31]);
    watch.assertClean();
  });
});
