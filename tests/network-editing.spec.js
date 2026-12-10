import { expect, test } from '@playwright/test';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) {
  test('editing an idle graph refreshes filtered nodes, mapped size and visible labels ' + (renderer === 'webgpu' ? '@webgpu' : 'WebGL'), async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/tests/fixtures/demo.html?layout=none&mode=2d&nodes=12&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const id = await page.evaluate(type => {
      const h = window.__helios;
      h.stopLayout('editing-test');
      h.network.nodeAttribute('score', 0);
      h.network.defineNodeAttribute('edit_name', type);
      h.nodeMapper.channel('size').from('score').linear([0, 20], [1, 21]).done();
      h.labels({ mode: 'auto', source: 'edit_name', minScreenRadiusPx: 0 });
      h.setGraphFilter({ nodeQuery: 'score > 0', scope: 'render' });
      h.editing(true);
      const node = h.addNode({ position: [0, 0] });
      h.setElementAttribute('node', node, 'score', 11);
      h.network.setNodeStringAttribute('edit_name', node, 'First name');
      h.behavior.selection.selectNodes([node]);
      return node;
    }, AttributeType.String);
    const label = page.locator('.helios-label-layer text[data-node-id="' + id + '"]');
    await expect(label).toHaveText('First name');
    await expect.poll(() => page.evaluate(id => {
      const net = window.__helios.network;
      return net.withBufferAccess(() => net.getNodeAttributeBuffer('_helios_visuals_size').view[id]);
    }, id)).toBe(12);
    await page.evaluate(id => window.__helios.network.setNodeStringAttribute('edit_name', id, 'Updated name'), id);
    await expect(label).toHaveText('Updated name');
    await page.evaluate(id => { window.__helios.setElementAttribute('node', id, 'score', 0); }, id);
    await expect(label).toHaveCount(0);
    await page.evaluate(id => { window.__helios.setElementAttribute('node', id, 'score', 5); }, id);
    await expect(label).toHaveText('Updated name');
    await page.evaluate(() => {
      window.__helios.labels({ source: (id, network) => 'Label ' + network.getNodeStringAttribute('edit_name', id) });
    });
    await expect(label).toHaveText('Label Updated name');
    await page.evaluate(id => { window.__helios.network.setNodeStringAttribute('edit_name', id, 'from callback'); }, id);
    await expect(label).toHaveText('Label from callback');
    await page.evaluate(id => { window.__helios.network.removeNodes([id]); }, id);
    await expect(label).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('an editing session restores a saved graph after deleting a selected node', async ({ page }) => {
  test.setTimeout(90_000);
  const id = 'editing-reload-' + Date.now();
  const url = '/?renderer=webgl&layout=none&mode=2d&nodes=8&session=1&restoreNetwork=1&maxSessionBytes=0&workspaceId=' + id + '&sessionId=' + id;
  await page.goto(url);
  await page.waitForFunction(() => window.__helios?.storage?.capabilities?.sessions);
  const expected = await page.evaluate(async () => {
    const h = window.__helios;
    await h.ready;
    h.editing(true);
    const node = h.addNode({ position: [0, 0] });
    h.network.nodeAttribute('revision', 0);
    h.setElementAttribute('node', 0, 'revision', 6);
    h.addEdge(0, node);
    h.behavior.selection.selectNodes([node], { mode: 'replace' });
    const removed = h.deleteSelection();
    await h.storage.flush({ includeNetwork: true, network: { format: 'zxnet' } });
    return { nodes: h.network.nodeCount, edges: h.network.edgeCount, removed };
  });
  expect(expected.removed).toEqual({ nodes: 1, edges: 1 });
  await page.goto('/tests/fixtures/blank.html');
  await page.goto(url);
  await page.waitForFunction(() => window.__helios?.network?.hasNodeAttribute('revision'));
  const restored = await page.evaluate(() => {
    const h = window.__helios;
    return { nodes: h.network.nodeCount, edges: h.network.edgeCount, selected: [...h.behavior.selection.state.selectedNodes],
      value: h.inspectElement('node', 0).attributes.find(field => field.name === 'revision').value };
  });
  expect(restored).toEqual({ nodes: expected.nodes, edges: expected.edges, selected: [], value: 6 });
});
