import { expect, test } from '@playwright/test';

async function openInspector(page, editable = true) {
  await page.setViewportSize({ width: 1400, height: 850 });
  const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=none&mode=2d&dataset=directed&inspector=${editable ? 'edit' : 'read'}`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const h = window.__helios;
    h.disableNodePicking();
    h.disableEdgePicking();
  });
  return page.locator('[data-panel-id="helios-ui-inspector"]').first();
}

test('inspector edits typed fields and observes direct edits and deletion', async ({ page }) => {
  const panel = await openInspector(page);
  await panel.getByRole('spinbutton', { name: 'Element ID' }).fill('0');
  await panel.getByRole('button', { name: 'Inspect', exact: true }).click();
  await expect(panel.getByText('Node 0', { exact: true })).toBeVisible();
  await expect(panel.getByText('A', { exact: true })).toBeVisible();
  const edit = panel.getByRole('switch', { name: 'Edit network' });
  await edit.click();
  const field = panel.getByRole('textbox', { name: 'label', exact: true });
  await field.fill('South');
  await panel.getByRole('button', { name: 'Apply label' }).click();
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
  const edit = panel.getByRole('switch', { name: 'Edit network' });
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
    await page.mouse.click(x + dx, y);
    await page.mouse.click(x + dx + 80, y);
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
  await panel.getByRole('button', { name: 'Apply relationship' }).click();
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
  const panel = await openInspector(page);
  const edit = panel.getByRole('switch', { name: 'Edit network' });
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
  const panel = await openInspector(page, false);
  await expect(panel.getByRole('switch', { name: 'Edit network' })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Add node' })).toHaveCount(0);
  await panel.getByRole('spinbutton', { name: 'Element ID' }).scrollIntoViewIfNeeded();
  const pickingUsers = () => page.evaluate(() => window.__helios._inspectorPickingUsers ?? 0);
  await expect.poll(pickingUsers).toBe(1);
  await page.evaluate(() => { window.__helios.ui.panelManager.getPanel('helios-ui-inspector').setCollapsed(true); });
  await expect.poll(pickingUsers).toBe(0);
  await page.evaluate(() => { window.__helios.ui.panelManager.getPanel('helios-ui-inspector').setCollapsed(false); });
  // Collapsing the last panel can clamp the dock's scroll position.
  await panel.getByRole('spinbutton', { name: 'Element ID' }).scrollIntoViewIfNeeded();
  await expect.poll(pickingUsers).toBe(1);
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.interfaceVisible(false); });
  await expect.poll(pickingUsers).toBe(0);
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.interfaceVisible(true); });
  await expect.poll(pickingUsers).toBe(1);
  expect(await page.evaluate(() => {
    const h = window.__helios;
    h.ui.panelManager.removePanel('helios-ui-inspector');
    return [h._inspectorPickingUsers, h._pickingListenersAttached, h._hasHoverPickingEnabled()];
  })).toEqual([0, false, false]);
});

test('fullscreen read-only inspector returns from the graph to the picked edge', async ({ page }) => {
  const panel = await openInspector(page, false);
  await page.evaluate(() => {
    document.getElementById('app').style.width = '500px';
    window.__helios.edgeWidthBase(12);
  });
  await page.waitForFunction(() => window.__helios.ui.interfaceBehavior.isFullscreen());
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.activateControl('helios-ui-inspector'); });
  await panel.getByRole('button', { name: 'Pick on graph' }).click();
  await expect(page.locator('.helios-ui-inspector-prompt')).toBeVisible();
  const { x, y } = await graphCenter(page);
  await page.mouse.click(x, y);
  await expect(panel.locator('strong')).toHaveText(/^Edge /);
  await expect(page.locator('.helios-ui-inspector-prompt')).toBeHidden();
});

test.describe('touch editing', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 750 } });

  test('successive taps add one node each and each pair adds one edge', async ({ page }) => {
    const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
    await page.goto('/?editing=1&session=0&mode=2d&layout=none&nodes=20&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const original = await page.evaluate(() => {
      const h = window.__helios;
      h.cameraControls({ autoFit: false });
      return [h.network.nodeCount, h.network.edgeCount];
    });
    const { x, y } = await graphCenter(page);
    await toolbar(page, 'add-node').tap();
    await page.touchscreen.tap(x - 45, y + 100);
    await page.touchscreen.tap(x + 45, y + 100);
    const counts = () => page.evaluate(() => [window.__helios.network.nodeCount, window.__helios.network.edgeCount]);
    await expect.poll(counts).toEqual([original[0] + 2, original[1]]);
    await toolbar(page, 'add-edge').tap();
    await page.touchscreen.tap(x - 45, y + 100);
    await page.touchscreen.tap(x + 45, y + 100);
    await expect.poll(counts).toEqual([original[0] + 2, original[1] + 1]);
    await expect(toolbar(page, 'add-edge')).toHaveAttribute('aria-pressed', 'true');
  });
});
