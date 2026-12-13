import { test, expect } from '@playwright/test';

test.describe('docs main app mappers', () => {
  test('edge color node passthrough endpoints update mapper config', async ({ page }) => {
    await page.goto('/?nodes=200&mode=2d&renderer=webgl&interface=studio&documents=0');

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    await page.evaluate(async () => {
      await window.__heliosUI.ready;
      window.__heliosUI.open('mapping', { tab: 'nodes' });
    });
    const panel = page.locator('helios-panel[panel-id="mapping"]').first();
    await expect(panel).toBeVisible();

    const edgesTab = panel.getByRole('tab', { name: 'Edges', exact: true });
    await expect(edgesTab).toBeVisible();
    await edgesTab.click();

    // The colour channel, chosen on the mapping board of the edges.
    await panel.getByRole('button', { name: 'Color channel', exact: true }).click();
    const editor = panel.getByRole('group', { name: 'Color mapping', exact: true });
    await expect(editor).toBeVisible();

    // The sources of the edge colour: the node attributes are named "Node · {name}".
    const nodeAttrSelect = editor.getByRole('combobox', { name: 'Source attribute', exact: true });
    const nodeAttrOptions = await nodeAttrSelect.evaluate((sel) => {
      return Array.from(sel.options ?? []).map((opt) => (opt.textContent ?? '').trim());
    });
    expect(nodeAttrOptions).toContain('Node · color');
    expect(nodeAttrOptions).not.toContain('Node · position');
    expect(nodeAttrOptions).not.toContain('Node · weight');

    const endpointsSelect = editor.getByRole('radiogroup', { name: 'Endpoints' });
    await expect(endpointsSelect.getByRole('radio')).toHaveText(['Both', 'Source', 'Target']);

    // The channel editor of the view writes each change as it is made: there is no Apply button.
    const readColorChannel = async () => page.evaluate(() => {
      const helios = window.__helios;
      const nodeMapper = helios?.nodeMapper?.toCombinedMapper?.() ?? null;
      const edgeMapper = helios?.edgeMapper?.toCombinedMapper?.({ nodeMapper }) ?? null;
      const channel = edgeMapper?.getChannel?.('color') ?? null;
      if (!channel) throw new Error('missing combined edge color channel');
      return {
        type: channel.type ?? null,
        nodeAttribute: channel.nodeAttribute ?? null,
        attributes: Array.isArray(channel.attributes) ? Array.from(channel.attributes) : channel.attributes ?? null,
        endpoints: channel.endpoints ?? null,
      };
    });

    await expect.poll(() => nodeAttrSelect.evaluate((input) => input.closest('helios-select').value)).toBe('node:color');

    // The app starts with the edge colour taken from both endpoints (`nodeToEdge`). Showing the endpoints writes
    // nothing: the live editor writes a choice the person makes.
    const before = await readColorChannel();
    expect(before.endpoints).toBe('both');

    // Target: the engine takes the colour of the destination node.
    await endpointsSelect.getByRole('radio', { name: 'Target', exact: true }).click();
    await expect.poll(async () => (await readColorChannel()).endpoints).toBe('destination');
    const target = await readColorChannel();
    expect(target).toEqual({ type: 'nodeAttribute', nodeAttribute: 'color', attributes: ['@node.color'], endpoints: 'destination' });

    // Both: the engine has the config of both endpoints, from the same node attribute.
    await expect(endpointsSelect).toBeVisible();
    await endpointsSelect.getByRole('radio', { name: 'Both', exact: true }).click();
    await expect.poll(async () => (await readColorChannel()).endpoints).toBe('both');
    const both = await readColorChannel();
    expect(both).toEqual({ type: 'nodeAttribute', nodeAttribute: 'color', attributes: ['@node.color'], endpoints: 'both' });
    expect(both.nodeAttribute).toBe(target.nodeAttribute);
  });
});
