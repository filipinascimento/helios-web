import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  test(`label mappings survive restore, attribute edits and figure export on ${renderer} ${renderer === 'webgpu' ? '@webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&nodes=32&mode=2d&layout=none`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(async () => {
      const h = window.__helios;
      const net = h.network;
      net.defineNodeAttribute('score', net.getNodeAttributeInfo('_helios_visuals_position').type, 1);
      h.labels({ mode: 'auto', source: '$id', fontSizeScale: 1, minScreenRadiusPx: 0 });
      h.labelMapper.channel('size').from('score').linear([0, 1], [11, 22]).done();
      h.labelMapper.channel('style').constant('italic').done();
      h.labelMapper.channel('weight').constant(600).done();
      h.labelMapper.channel('color').from('$index').threshold([10], ['#113399', '#337711']).done();
      h.labelMapper.channel('outline').constant(3).done();
      h.labelMapper.channel('outlineColor').constant('#ccbb11').done();
      const snapshot = h.exportVisualizationState({ format: 'string' });
      h.mappers({ labelMapper: null });
      await h.restoreVisualizationState(snapshot);
    });
    const labels = page.locator('.helios-label-layer text[data-node-id]');
    await expect(labels.first()).toHaveAttribute('font-size', '11');
    await expect(labels.first()).toHaveAttribute('font-style', 'italic');
    await expect(labels.first()).toHaveAttribute('font-weight', '600');
    await page.evaluate(() => {
      const net = window.__helios.network;
      net.withBufferAccess(() => {
        const score = net.getNodeAttributeBuffer('score');
        score.view.fill(1);
        score.bumpVersion();
      });
    });
    await expect(labels.first()).toHaveAttribute('font-size', '22');
    const snapshots = await page.evaluate(async () => {
      const h = window.__helios;
      const result = [];
      for (const svgMode of ['vector', 'hybrid']) {
        const blob = await h.exportFigureBlob({ format: 'svg', svgMode, includeLabels: true });
        const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
        result.push([...doc.querySelectorAll('text[data-node-id]')].map(t => ({
          id: Number(t.dataset.nodeId), size: t.getAttribute('font-size'), style: t.getAttribute('font-style'),
          fill: t.getAttribute('fill'), stroke: t.getAttribute('stroke'), outline: t.getAttribute('stroke-width'),
        })));
      }
      return result;
    });
    for (const snapshot of snapshots) {
      expect(snapshot.length).toBeGreaterThan(0);
      for (const label of snapshot) expect(label).toMatchObject({
        size: '22', style: 'italic', fill: label.id < 10 ? '#113399' : '#337711', stroke: '#ccbb11', outline: '3',
      });
    }
    await page.evaluate(() => { window.__helios.mappers({ labelMapper: null }); });
    await expect(labels.first()).toHaveAttribute('font-size', '12');
    await expect(labels.first()).not.toHaveAttribute('font-style', 'italic');
  });
}

test('edit and clear a categorical font style in the label mapper tab', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&renderer=webgl&mode=2d&layout=none&session=0');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const panel = page.locator('.helios-ui-panel[data-panel-id="helios-ui-mappers"]').first();
  await page.evaluate(() => {
    const ui = window.__helios.behavior.interface;
    ui.openControlsSurface?.();
    ui.activateControl?.('helios-ui-mappers');
  });
  await panel.getByRole('button', { name: 'Labels', exact: true }).click();
  await panel.locator('select').first().selectOption('style');
  const source = panel.locator('.helios-ui-row:visible').filter({ has: page.getByText('Attribute', { exact: true }) }).locator('select');
  await source.selectOption('role');
  const table = panel.getByRole('table', { name: 'Category assignments' });
  await table.getByRole('combobox', { name: 'anchor', exact: true }).selectOption('italic');
  const apply = panel.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true });
  await apply.click();
  const config = () => page.evaluate(() => window.__helios.behavior.mappers.getSerializedChannelConfig('label', 'style'));
  expect(await config()).toMatchObject({ type: 'categorical', attributes: 'role', range: expect.arrayContaining(['italic']) });
  await source.selectOption('$label-default');
  await apply.click();
  expect(await config()).toMatchObject({ type: 'constant', value: null });
});
