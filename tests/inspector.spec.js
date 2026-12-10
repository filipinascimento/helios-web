import { expect, test } from '@playwright/test';

async function openInspector(page, editable = true) {
  await page.setViewportSize({ width: 1400, height: 850 });
  const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=none&mode=2d&dataset=directed`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(async editable => {
    const h = window.__helios;
    document.getElementById('app').style.width = '1300px';
    const { HeliosUI } = await import('/src/ui/HeliosUI.js');
    const ui = h.ui ?? new HeliosUI({ helios: h });
    ui.createInspectorPanel({ editable });
    ui.interfaceBehavior.controlsOpen(true);
    h.disableNodePicking();
    h.disableEdgePicking();
  }, editable);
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

test('create nodes and edge from an empty graph, inspect the edge, then delete mixed selection', async ({ page }) => {
  test.slow();
  const panel = await openInspector(page);
  await page.evaluate(() => {
    const h = window.__helios;
    h.network.removeNodes(h.network.withBufferAccess(() => Array.from(h.network.nodeIndices), { nodeIndices: true }));
    h.network.defineEdgeAttribute('relationship', 0, 1);
    h.edgeWidthBase(12);
    h.nodeSizeBase(14);
  });
  // Only the inspector may pick here. The framework selection scopes are off.
  await page.evaluate(() => {
    window.graphClicks = [];
    window.__helios.on('graph:click', e => window.graphClicks.push(e.detail.kind));
  });
  await panel.getByRole('switch', { name: 'Edit network' }).click();
  const canvas = await page.evaluate(() => {
    const rect = window.__helios.layers.canvas.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  const left = { x: canvas.x - 40, y: canvas.y };
  const right = { x: canvas.x + 40, y: canvas.y };
  for (const point of [left, right]) {
    await panel.getByRole('button', { name: 'Add node', exact: true }).click();
    await page.mouse.click(point.x, point.y);
    await expect(panel.getByRole('status')).toHaveText(/Added node/);
  }
  await panel.getByRole('button', { name: 'Add edge' }).click();
  await page.mouse.click(left.x, left.y);
  await expect(panel.getByRole('status')).toHaveText(/Choose the target for node/);
  await page.mouse.click(right.x, right.y);
  await expect(panel.getByRole('status')).toHaveText(/Added edge/);
  await page.mouse.click(canvas.x, canvas.y + 40);
  await page.mouse.click(canvas.x, canvas.y);
  const relationship = panel.getByRole('textbox', { name: 'relationship' });
  await expect(relationship).toBeVisible();
  expect(await page.evaluate(() => window.graphClicks)).toEqual([]);
  await page.evaluate(() => { window.__helios.enableNodePicking({ resolutionScale: 0.5 }); });
  await page.mouse.click(canvas.x, canvas.y);
  await expect.poll(() => page.evaluate(() => window.graphClicks)).toEqual([null]);
  await expect(relationship).toBeVisible();
  await relationship.fill('cites');
  await panel.getByRole('button', { name: 'Apply relationship' }).click();
  await page.evaluate(() => {
    const h = window.__helios;
    const nodes = h.network.withBufferAccess(() => Array.from(h.network.nodeIndices), { nodeIndices: true });
    const edge = h.network.withBufferAccess(() => h.network.edgeIndices[0], { edgeIndices: true });
    h.behavior.selection.applyNodeSelectionSet([nodes[0]], 'replace');
    h.behavior.selection.applyEdgeSelectionSet([edge], 'replace');
    h.addEdge(nodes[1], nodes[0]);
  });
  const remove = panel.getByRole('button', { name: 'Delete selection' });
  page.once('dialog', async dialog => {
    expect(dialog.message()).toMatch(/1 node and 1 edge.*connected edges/);
    await dialog.dismiss();
  });
  await remove.click();
  expect(await page.evaluate(() => window.__helios.network.edgeCount)).toBe(2);
  page.once('dialog', dialog => dialog.accept());
  await remove.click();
  await expect(panel.getByRole('status')).toContainText('2 edges');
  expect(await page.evaluate(() => [window.__helios.network.nodeCount, window.__helios.network.edgeCount])).toEqual([1, 0]);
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

test('fullscreen inspector returns to the graph to place a node and restores the controls afterward', async ({ page }) => {
  const panel = await openInspector(page);
  await page.evaluate(() => { document.getElementById('app').style.width = '500px'; });
  await page.waitForFunction(() => window.__helios.ui.interfaceBehavior.isFullscreen());
  await page.evaluate(() => { window.__helios.ui.interfaceBehavior.activateControl('helios-ui-inspector'); });
  await panel.getByRole('switch', { name: 'Edit network' }).click();
  await panel.getByRole('button', { name: 'Add node', exact: true }).click();
  await expect(page.locator('.helios-ui-inspector-prompt')).toBeVisible();
  const count = await page.evaluate(() => window.__helios.network.nodeCount);
  const point = await page.evaluate(() => {
    const rect = window.__helios.layers.canvas.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 + 32 };
  });
  await page.mouse.click(point.x, point.y);
  await expect(panel.getByRole('status')).toHaveText(/Added node/);
  expect(await page.evaluate(() => window.__helios.network.nodeCount)).toBe(count + 1);
});
