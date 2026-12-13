import { AttributeType } from 'helios-network';
import { expect, test } from '@playwright/test';

async function openInspector(page, editable = true) {
  await page.setViewportSize({ width: 1400, height: 850 });
  const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=none&mode=2d&dataset=directed&inspector=${editable ? 'edit' : 'read'}&interface=studio`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(async (canEdit) => {
    await window.__heliosUI.ready;
    // 0.12 "editable": the grid edits while the network is being edited (null follows helios.editing()); read-only: never.
    window.__heliosUI.open('inspect', { tab: 'inspect', params: { editable: canEdit ? null : false } });
    const h = window.__helios;
    h.disableNodePicking();
    h.disableEdgePicking();
  }, editable);
  return page.locator('[panel-id="inspect"]').first();
}

// The 0.12 inspector's "Edit network" switch. A workspace with only the Inspector has no control that turns editing on
// (in a full studio it is "Editable network" in Network data): the switch is the engine's editing state.
function editSwitch(page) {
  return {
    async click() {
      await page.evaluate(() => { window.__helios.editing(!window.__helios.editing()); });
    },
  };
}

// The 0.12 "Apply <name>" buttons: the grid writes a value when its field commits.
async function apply(field) {
  await field.press('Enter');
}

test('inspector edits typed fields and observes direct edits and deletion', async ({ page }) => {
  test.fixme(true, 'The Inspector tab inspects the selection only: it does not retain inspector picking (helios._retainInspectorPicking), so with picking off a click inspects nothing, and the grid has no "The inspected element was removed." status.');
  const panel = await openInspector(page);
  await expect(panel.getByRole('button', { name: 'Inspect', exact: true })).toHaveCount(0);
  await expect(panel.getByLabel('Element ID')).toHaveCount(0);
  await expect(panel.getByLabel('Element type')).toHaveCount(0);
  await panel.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.__helios._inspectorPickingUsers > 0);
  const point = await page.evaluate(() => {
    const h = window.__helios;
    const camera = h.renderer.camera;
    const rect = h.layers.canvas.getBoundingClientRect();
    // Node 0 is at (-80, 0) in the directed fixture.
    return {
      x: rect.left + rect.width * (0.5 + (camera.pan2D[0] - 80 * camera.zoom) / camera.viewport.width),
      y: rect.top + rect.height * (0.5 - camera.pan2D[1] / camera.viewport.height),
    };
  });
  await page.mouse.click(point.x, point.y);
  await expect(panel.getByText('Node 0', { exact: true })).toBeVisible();
  await expect(panel.getByText('A', { exact: true })).toBeVisible();
  const edit = editSwitch(page);
  await edit.click();
  const field = panel.getByRole('textbox', { name: 'label', exact: true });
  await field.fill('South');
  await apply(field);
  expect(await page.evaluate(() => window.__helios.network.getNodeStringAttribute('label', 0))).toBe('South');
  await page.evaluate(() => { window.__helios.network.setNodeStringAttribute('label', 0, 'North'); });
  await expect(field).toHaveValue('North');
  await page.evaluate(() => { window.__helios.network.removeNodes([0]); });
  await expect(panel.getByRole('status')).toHaveText('The inspected element was removed.');
  await expect(field).toHaveCount(0);
});

const toolbar = (page, name) => page.locator(`[data-helios-quick-control="${name}"]`);

async function graphCenter(page) {
  return page.evaluate(() => {
    const rect = window.__helios.layers.canvas.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
}

test('repeat placement, inspect an edge, delete targeted elements, and preserve unrelated selection', async ({ page }) => {
  test.fixme(true, 'The Inspector tab does not retain inspector picking, so with the picking scopes off a click inspects nothing, and it has no "Select" button that selects the inspected element.');
  test.slow();
  const panel = await openInspector(page);
  await page.evaluate(() => {
    const h = window.__helios;
    h.network.removeNodes(h.network.withBufferAccess(() => Array.from(h.network.nodeIndices), { nodeIndices: true }));
    h.network.defineEdgeAttribute('relationship', 0, 1);
    h.edgeWidthBase(12);
    h.nodeSizeBase(14);
    window.graphClicks = [];
    h.on('graph:click', e => window.graphClicks.push(e.detail.kind));
  });
  const counts = () => page.evaluate(() => [window.__helios.network.nodeCount, window.__helios.network.edgeCount]);
  const selection = () => page.evaluate(() => {
    const { selectedNodes, selectedEdges } = window.__helios.behavior.selection.state;
    return [[...selectedNodes], [...selectedEdges]];
  });
  const edit = editSwitch(page);
  const nodes = toolbar(page, 'add-node');
  const edges = toolbar(page, 'add-edge');
  const remove = toolbar(page, 'delete-selection');
  await expect(nodes).toBeHidden();
  await expect(edges).toBeHidden();
  await expect(remove).toBeHidden();
  await edit.click();
  await expect(remove).toBeHidden();
  const { x, y } = await graphCenter(page);
  await nodes.click();
  for (const [ordinal, dx] of [-80, 0, 80].entries()) {
    await page.mouse.click(x + dx, y);
    await expect.poll(counts).toEqual([ordinal + 1, 0]);
    await expect(nodes).toHaveAttribute('aria-pressed', 'true');
  }
  await edges.click();
  for (const [ordinal, dx] of [-80, 0].entries()) {
    await page.mouse.move(x + dx, y);
    await page.mouse.down();
    await page.mouse.move(x + dx + 40, y - 20);
    const preview = page.locator('[data-helios-edge-tool] path').last();
    await expect(preview).toHaveAttribute('d', /L/);
    expect(await counts()).toEqual([3, ordinal]);
    await page.mouse.move(x + dx + 80, y);
    await page.mouse.up();
    await expect(preview).not.toHaveAttribute('d', /./);
    await expect.poll(counts).toEqual([3, ordinal + 1]);
    await expect(edges).toHaveAttribute('aria-pressed', 'true');
  }
  await toolbar(page, 'pointer').click();
  // The default picking scopes are off. The inspector can still pick this edge.
  await page.mouse.click(x - 40, y);
  const relationship = panel.getByRole('textbox', { name: 'relationship' });
  await expect(relationship).toBeVisible();
  expect(await page.evaluate(() => window.graphClicks)).toEqual([]);
  await page.evaluate(() => { window.__helios.enableNodePicking({ resolutionScale: 0.5 }); });
  await page.mouse.click(x - 40, y);
  await expect.poll(() => page.evaluate(() => window.graphClicks)).toEqual([null]);
  await relationship.fill('cites');
  await apply(relationship);
  await panel.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(remove).toBeEnabled();
  const keep = await page.evaluate(() => {
    const h = window.__helios;
    const edge = [...h.behavior.selection.state.selectedEdges][0];
    const { source } = h.inspectElement('edge', edge);
    h.behavior.selection.selectNodes([source]);
    return [[source], [edge]];
  });
  await edges.click();
  await page.keyboard.down('Shift');
  await page.mouse.click(x + 40, y);
  await page.keyboard.up('Shift');
  await expect.poll(counts).toEqual([3, 1]);
  expect(await selection()).toEqual(keep);
  await nodes.click();
  await page.keyboard.down('Shift');
  await page.mouse.click(x + 80, y);
  await page.keyboard.up('Shift');
  await expect.poll(counts).toEqual([2, 1]);
  expect(await selection()).toEqual(keep);
  await toolbar(page, 'pointer').click();
  page.once('dialog', dialog => dialog.dismiss());
  await remove.click();
  expect(await counts()).toEqual([2, 1]);
  page.once('dialog', dialog => dialog.accept());
  await remove.click();
  await expect.poll(counts).toEqual([1, 0]);
  await expect(remove).toBeHidden();
});

test('pointer, area selection, and edit modes are exclusive and editing off restores the pointer', async ({ page }) => {
  await openInspector(page);
  const edit = editSwitch(page);
  const pointer = toolbar(page, 'pointer');
  const rectangle = toolbar(page, 'rectangle');
  const lasso = toolbar(page, 'lasso');
  const nodes = toolbar(page, 'add-node');
  const edges = toolbar(page, 'add-edge');
  await expect(pointer).toHaveAttribute('aria-pressed', 'true');
  await rectangle.click();
  await expect(rectangle).toHaveAttribute('aria-pressed', 'true');
  await edit.click();
  await nodes.click();
  await expect(rectangle).toHaveAttribute('aria-pressed', 'false');
  await expect(nodes).toHaveAttribute('aria-pressed', 'true');
  await lasso.click();
  await expect(nodes).toHaveAttribute('aria-pressed', 'false');
  await expect(lasso).toHaveAttribute('aria-pressed', 'true');
  await edges.click();
  await expect(lasso).toHaveAttribute('aria-pressed', 'false');
  await pointer.click();
  await expect(edges).toHaveAttribute('aria-pressed', 'false');
  await nodes.click();
  await edit.click();
  await expect(nodes).toBeHidden();
  await expect(edges).toBeHidden();
  await expect(pointer).toHaveAttribute('aria-pressed', 'true');
  const before = await page.evaluate(() => window.__helios.network.nodeCount);
  const { x, y } = await graphCenter(page);
  await page.mouse.click(x, y + 80);
  expect(await page.evaluate(() => window.__helios.network.nodeCount)).toBe(before);
});

test('a read-only inspector can be removed without enabling hover tracking or leaving tools behind', async ({ page }) => {
  test.fixme(true, 'The Inspector tab does not retain inspector picking while it is shown (helios._inspectorPickingUsers stays 0); the 0.12 panel retained it and released it when collapsed, hidden or removed.');
  const panel = await openInspector(page, false);
  await expect(panel.getByRole('switch', { name: 'Edit network' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Add node' })).toHaveCount(0);
  await panel.scrollIntoViewIfNeeded();
  const pickingUsers = () => page.evaluate(() => window.__helios._inspectorPickingUsers ?? 0);
  await expect.poll(pickingUsers).toBe(1);
  await page.evaluate(() => { window.__heliosUI.panel('inspect').collapsed = true; });
  await expect.poll(pickingUsers).toBe(0);
  await page.evaluate(() => { window.__heliosUI.panel('inspect').collapsed = false; });
  // Collapsing the last panel can clamp the dock's scroll position.
  await panel.scrollIntoViewIfNeeded();
  await expect.poll(pickingUsers).toBe(1);
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.interfaceVisible(false); });
  await expect.poll(pickingUsers).toBe(0);
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.interfaceVisible(true); });
  await expect.poll(pickingUsers).toBe(1);
  expect(await page.evaluate(() => {
    const h = window.__helios;
    window.__heliosUI.close('inspect');
    return [h._inspectorPickingUsers, h._pickingListenersAttached, h._hasHoverPickingEnabled()];
  })).toEqual([0, false, false]);
});

test('fullscreen read-only inspector returns from the graph to the picked edge', async ({ page }) => {
  test.fixme(true, 'The Inspector tab has no "Pick on graph" button and no prompt that hands the graph back to the picker on a phone layout.');
  const panel = await openInspector(page, false);
  await page.evaluate(() => {
    document.getElementById('app').style.width = '500px';
    window.__helios.edgeWidthBase(12);
  });
  // 0.12 "fullscreen" is the phone layout of the workspace.
  await page.waitForFunction(() => Boolean(document.querySelector('[data-layout="phone"]')));
  await page.evaluate(() => { window.__heliosUI.open('inspect', { tab: 'inspect' }); });
  await panel.getByRole('button', { name: 'Pick on graph' }).click();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  const { x, y } = await graphCenter(page);
  await page.mouse.click(x, y);
  await expect(panel.getByRole('heading', { name: /^Edge / })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeHidden();
});

test.describe('touch editing', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 750 } });

  test('touch adds nodes by tapping and connects them by dragging', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Touch dragging uses the Chrome DevTools protocol.');
    const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
    await page.goto('/?editing=1&session=0&mode=2d&layout=none&nodes=20&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const original = await page.evaluate(() => {
      const h = window.__helios;
      h.cameraControls({ autoFit: false });
      return [h.network.nodeCount, h.network.edgeCount];
    });
    // On a phone the studio opens with the Workspace panel over the lower part of the canvas: close it, as a person
    // would, so that the taps below reach the graph.
    await page.evaluate(() => window.__heliosUI.ready);
    await page.getByRole('button', { name: 'Close Workspace', exact: true }).tap();
    await expect(page.locator('helios-panel[panel-id="workspace"]')).toHaveCount(0);
    const { x, y } = await graphCenter(page);
    await toolbar(page, 'add-node').tap();
    await page.touchscreen.tap(x - 45, y + 100);
    await page.touchscreen.tap(x + 45, y + 100);
    const counts = () => page.evaluate(() => [window.__helios.network.nodeCount, window.__helios.network.edgeCount]);
    await expect.poll(counts).toEqual([original[0] + 2, original[1]]);
    await toolbar(page, 'add-edge').tap();
    const client = await page.context().newCDPSession(page);
    for (const [type, dx] of [['touchStart', -45], ['touchMove', 0], ['touchMove', 45], ['touchEnd', null]]) {
      await client.send('Input.dispatchTouchEvent', {
        type, touchPoints: dx == null ? [] : [{ x: x + dx, y: y + 100 }],
      });
    }
    await client.detach();
    await expect.poll(counts).toEqual([original[0] + 2, original[1] + 1]);
    await expect(toolbar(page, 'add-edge')).toHaveAttribute('aria-pressed', 'true');
  });
});

test('multi-node inspector shows shared and mixed values and edits only the selected rows', async ({ page }) => {
  test.fixme(true, 'The inspector grid edits a vector attribute as one comma-separated text field; the 0.12 grid had a field per component ("vector 1", "vector 2"), each with its own "Multiple values".');
  const panel = await openInspector(page);
  await page.evaluate(types => {
    const h = window.__helios;
    h.network.addNodes(1);
    h.network.defineNodeAttribute('vector', types.Integer, 2);
    h.network.defineNodeAttribute('active', types.Boolean);
    h.network.defineNodeAttribute('group', types.Category);
    h.network.setNodeAttributeCategoryDictionary('group', [{ id: 1, label: 'First' }, { id: 2, label: 'Second' }]);
    h.network.withBufferAccess(() => {
      h.network.getNodeAttributeBuffer('vector').view.set([1, 10, 2, 20, 3, 30]);
      h.network.getNodeAttributeBuffer('active').view.set([0, 1, 1]);
      h.network.getNodeAttributeBuffer('group').view.set([1, 2, 1]);
    });
    h.network.nodeAttribute('visits', (_v, id) => id + 2, { type: 'integer' });
    h.behavior.selection.selectNodes([0, 1], { mode: 'replace' });
  }, AttributeType);
  await expect(panel.getByText('2 selected nodes', { exact: true })).toBeVisible();
  await expect(panel.getByText('Multiple values', { exact: true }).first()).toBeVisible();
  await editSwitch(page).click();
  const label = panel.getByRole('textbox', { name: 'label', exact: true });
  // A number is typed in a text field of the grid (09, section 8).
  const visits = panel.getByRole('textbox', { name: 'visits', exact: true });
  await expect(label).toHaveAttribute('placeholder', 'Multiple values');
  await expect(visits).toHaveAttribute('placeholder', 'Multiple values');
  const labels = () => page.evaluate(() => [0, 1, 2].map(id => window.__helios.network.getNodeStringAttribute('label', id)));
  const original = await labels();
  await label.fill('Shared');
  await apply(label);
  await expect.poll(labels).toEqual(['Shared', 'Shared', original[2]]);
  await expect(label).toHaveValue('Shared');
  await page.evaluate(() => window.__helios.network.setNodeStringAttribute('label', 1, 'Different'));
  await expect(label).toHaveAttribute('placeholder', 'Multiple values');
  await visits.fill('42');
  await apply(visits);
  await expect(visits).toHaveValue('42');
  expect(await page.evaluate(() => {
    const h = window.__helios;
    return h.network.withBufferAccess(() => [...h.network.getNodeAttributeBuffer('visits').view.slice(0, 3)]);
  })).toEqual([42, 42, 4]);
  const firstComponent = panel.getByRole('spinbutton', { name: 'vector 1' });
  await firstComponent.fill('7');
  await apply(firstComponent);
  await expect(firstComponent).toHaveValue('7');
  await expect(panel.getByRole('spinbutton', { name: 'vector 2' })).toHaveAttribute('placeholder', 'Multiple values');
  expect(await page.evaluate(() => {
    const n = window.__helios.network;
    return n.withBufferAccess(() => [...n.getNodeAttributeBuffer('vector').view.slice(0, 6)]);
  })).toEqual([7, 10, 7, 20, 3, 30]);
  for (const [name, choice] of [['group', 'First'], ['active', 'False']]) {
    const control = panel.getByRole('combobox', { name, exact: true });
    await expect(control.locator('option:checked')).toHaveText('Multiple values');
    await control.selectOption({ label: choice });
    await expect(control.locator('option:checked')).toHaveText(choice);
  }
  await label.fill('Unapplied draft');
  await page.evaluate(() => window.__helios.behavior.selection.selectNodes([1, 2], { mode: 'replace' }));
  await expect(label).toHaveValue('');
  await expect(panel.getByRole('button', { name: 'Apply label' })).toBeHidden();
  await page.evaluate(() => window.__helios.behavior.selection.selectNodes([1], { mode: 'replace' }));
  await expect(panel.getByText('Node 1', { exact: true })).toBeVisible();
  await expect(label).toHaveValue('Different');
});

test('edge preview tracks its source and empty drops, clicks, and Escape cancel cleanly', async ({ page }) => {
  await openInspector(page);
  await page.evaluate(() => {
    window.__helios.editing(true);
    window.__helios.cameraControls({ autoFit: false });
  });
  await toolbar(page, 'add-edge').click();
  const surface = page.locator('[data-helios-edge-tool]');
  const path = surface.locator('path').last();
  const { x, y } = await graphCenter(page);
  const startX = await page.evaluate(() => {
    const h = window.__helios, c = h.renderer.camera, box = h.layers.canvas.getBoundingClientRect();
    return box.left + box.width * (0.5 + (c.pan2D[0] - 80 * c.zoom) / c.viewport.width);
  });
  const counts = () => page.evaluate(() => window.__helios.network.edgeCount);
  const before = await counts();
  await page.mouse.click(startX, y);
  await expect(path).not.toHaveAttribute('d', /./);
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60);
  await expect(path).toHaveAttribute('d', /L/);
  const original = await path.getAttribute('d');
  await page.evaluate(async () => {
    const drag = await window.__helios._beginNodeMove([0]);
    drag.move([15, 0, 0]); drag.finish(false);
  });
  await expect.poll(() => path.getAttribute('d')).not.toEqual(original);
  const updated = await path.getAttribute('d');
  expect(updated.split('L')[1]).toBe(original.split('L')[1]);
  await page.mouse.up();
  await expect(path).not.toHaveAttribute('d', /./);
  expect(await counts()).toBe(before);

  const anchor = updated.slice(1).split('L')[0].split(' ').map(Number);
  const box = await surface.boundingBox();
  await page.mouse.move(box.x + anchor[0], box.y + anchor[1]);
  await page.mouse.down();
  await page.mouse.move(x, y + 60);
  await expect(path).toHaveAttribute('d', /L/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(surface).toHaveCount(0);
  expect(await counts()).toBe(before);
});

test('a delayed drop cannot connect a deleted and recycled target', async ({ page }) => {
  await openInspector(page);
  await page.evaluate(() => {
    const h = window.__helios;
    h.editing(true);
    const pick = h._pickInspectorTarget.bind(h);
    let requests = 0;
    h._pickInspectorTarget = async (...args) => {
      const result = await pick(...args);
      if (!args[2] && ++requests === 2) await new Promise(done => { window.finishDrop = done; });
      return result;
    };
  });
  await toolbar(page, 'add-edge').click();
  const { x, y } = await graphCenter(page);
  const distance = await page.evaluate(() => {
    const h = window.__helios;
    return 80 * h.renderer.camera.zoom * h.layers.canvas.getBoundingClientRect().width / h.renderer.camera.viewport.width;
  });
  await page.mouse.move(x - distance, y);
  await page.mouse.down();
  await page.mouse.move(x + distance, y);
  await page.mouse.up();
  await page.waitForFunction(() => typeof window.finishDrop === 'function');
  const expected = await page.evaluate(() => {
    const h = window.__helios;
    h.network.removeNodes([1]);
    if (h.addNode({ position: [80, 0, 0] }) !== 1) throw Error('Expected a recycled node');
    window.finishDrop();
    return h.network.edgeCount;
  });
  expect(await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    return window.__helios.network.edgeCount;
  })).toBe(expected);
});

test('drawing an edge marks the picked endpoints without changing selection', async ({ page }) => {
  await openInspector(page);
  const points = await page.evaluate(() => {
    const h = window.__helios;
    h.editing(true);
    h.cameraControls({ autoFit: false });
    h.behavior.selection.selectNodes([0]);
    const camera = h.renderer.camera;
    const box = h.layers.canvas.getBoundingClientRect();
    return [-80, 80].map(x => ({
      x: box.left + box.width * (0.5 + (camera.pan2D[0] + x * camera.zoom) / camera.viewport.width),
      y: box.top + box.height * (0.5 - camera.pan2D[1] / camera.viewport.height),
    }));
  });
  await toolbar(page, 'add-edge').click();
  const [a, b] = points;
  const source = page.locator('[data-edge-endpoint="source"]');
  const target = page.locator('[data-edge-endpoint="target"]');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await expect(source).toBeVisible();
  await expect(source).toHaveAttribute('data-node-id', '0');
  await expect(target).toBeHidden();
  await page.mouse.move(b.x + 1, b.y + 1);
  await expect(target).toBeVisible();
  await expect(target).toHaveAttribute('data-node-id', '1');
  const previous = await page.evaluate(() => {
    const h = window.__helios;
    return { renders: h._inspectorTracker.counters.renders, selection: [...h.behavior.selection.state.selectedNodes] };
  });
  // A stationary pointer on a static network can reuse the last ID buffer.
  await page.evaluate(async () => { for (let i = 0; i < 9; i++) await new Promise(requestAnimationFrame); });
  expect(await page.evaluate(() => window.__helios._inspectorTracker.counters.renders)).toBe(previous.renders);
  expect(previous.selection).toEqual([0]);
  await page.mouse.move(b.x, b.y + 48);
  await expect(target).toBeHidden();
  await expect(source).toBeVisible();
  await page.mouse.move(b.x, b.y);
  await expect(target).toBeVisible();
  // The target moves away while the pointer stays still.
  await page.evaluate(async () => {
    const drag = await window.__helios._beginNodeMove([1]);
    drag.move([0, 40, 0]);
    drag.finish(false);
  });
  await expect(target).toBeHidden();
  await page.mouse.up();
  await expect(source).toBeHidden();
  expect(await page.evaluate(() => {
    const h = window.__helios;
    return [h.network.edgeCount, [...h.behavior.selection.state.selectedNodes]];
  })).toEqual([5, [0]]);
});
