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

  test(`label text and outline follow the node color on ${renderer} ${renderer === 'webgpu' ? '@webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&nodes=32&mode=2d&layout=none`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(() => {
      const h = window.__helios;
      h.labels({ mode: 'auto', source: '$id', minScreenRadiusPx: 0, outlineWidth: 2 });
      h.labelMapper.channel('color').from('color').passthrough().done();
      h.labelMapper.channel('outlineColor').from('color').passthrough().done();
      h.nodeMapper.channel('color').constant([1, 0, 0, 0.5]).done();
    });
    const first = page.locator('.helios-label-layer text[data-node-id]').first();
    await expect(first).toHaveAttribute('fill', 'rgba(255,0,0,0.5)');
    await expect(first).toHaveAttribute('stroke', 'rgba(255,0,0,0.5)');
    await page.evaluate(() => { window.__helios.nodeMapper.channel('color').constant('#ff00ff').done(); });
    await expect(first).toHaveAttribute('fill', 'rgba(255,0,255,1)');
    await page.evaluate(() => {
      window.__helios.nodeMapper.channel('color').from('$index').threshold([10], ['#00ff00', '#0000ff']).done();
    });
    await expect(first).toHaveAttribute('stroke', /^rgba\(0,(255,0|0,255),1\)$/);
    const exported = await page.evaluate(async () => {
      const blob = await window.__helios.exportFigureBlob({ format: 'svg', svgMode: 'vector', includeLabels: true });
      const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
      return [...doc.querySelectorAll('text[data-node-id]')].map(t =>
        ({ id: Number(t.dataset.nodeId), fill: t.getAttribute('fill'), stroke: t.getAttribute('stroke') }));
    });
    expect(exported.length).toBeGreaterThan(0);
    for (const { id, fill, stroke } of exported) {
      expect(fill).toBe(id < 10 ? 'rgba(0,255,0,1)' : 'rgba(0,0,255,1)');
      expect(stroke).toBe(fill);
    }
  });

  test(`automatic label outlines track mapped fills and selection on ${renderer} ${renderer === 'webgpu' ? '@webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&nodes=32&mode=2d&layout=none`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(async () => {
      const h = window.__helios;
      h.labels({ mode: 'auto', source: '$id', minScreenRadiusPx: 0, selectedStyle: { fill: '#111111' } });
      h.nodeMapper.channel('color').constant('#ffff00').done();
      h.labelMapper.channel('color').from('color').passthrough().done();
      h.labelMapper.channel('outlineColor').constant('auto-contrast').done();
      const state = h.exportVisualizationState({ format: 'string' });
      h.mappers({ labelMapper: null });
      await h.restoreVisualizationState(state);
    });
    const labels = page.locator('.helios-label-layer text[data-node-id]');
    await expect(labels.first()).toHaveAttribute('stroke', '#000000');
    const id = Number(await labels.first().getAttribute('data-node-id'));
    await page.evaluate(id => { window.__helios.behavior.selection.selectNodes([id]); }, id);
    await expect(page.locator(`.helios-label-layer text[data-node-id="${id}"]`)).toHaveAttribute('stroke', '#ffffff');
    for (const svgMode of ['vector', 'hybrid']) {
      const strokes = await page.evaluate(async svgMode => {
        const blob = await window.__helios.exportFigureBlob({ format: 'svg', svgMode, includeLabels: true });
        const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
        return [...doc.querySelectorAll('text[data-node-id]')].map(t => [Number(t.dataset.nodeId), t.getAttribute('stroke')]);
      }, svgMode);
      expect(strokes).toContainEqual([id, '#ffffff']);
      expect(strokes.some(([other, stroke]) => other !== id && stroke === '#000000')).toBe(true);
    }
  });
}

// The Labels tab of Mapping & style, with a label channel chosen: its channel editor.
async function openLabelChannel(page, channel, name) {
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && window.__heliosUI);
  await page.evaluate(async (channel) => {
    await window.__heliosUI.ready;
    window.__heliosUI.open('mapping', { tab: 'labels', params: { channel } });
  }, channel);
  const panel = page.locator('helios-panel[panel-id="mapping"]').first();
  await expect(panel.getByRole('tab', { name: 'Labels', exact: true })).toHaveAttribute('aria-selected', 'true');
  const editor = panel.getByRole('group', { name: `${name} mapping`, exact: true });
  await expect(editor).toBeVisible();
  return { panel, editor };
}

test('edit and clear a categorical font style in the label mapper tab', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&renderer=webgl&mode=2d&layout=none&session=0&interface=studio&documents=0');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const { editor: panel } = await openLabelChannel(page, 'style', 'Font style');
  const source = panel.getByRole('combobox', { name: 'Source attribute', exact: true });
  await source.selectOption({ label: 'role' });
  await panel.getByText('Category assignments', { exact: true }).first().click();
  const table = panel.getByRole('group', { name: 'Category assignments' });
  await table.getByRole('combobox', { name: 'anchor', exact: true }).selectOption({ label: 'Italic' });
  // The channel editor of the view writes each change as it is made: there is no Apply button.
  const config = () => page.evaluate(() => window.__helios.behavior.mappers.getSerializedChannelConfig('label', 'style'));
  await expect.poll(async () => (await config())?.range ?? []).toEqual(expect.arrayContaining(['italic']));
  expect(await config()).toMatchObject({ type: 'categorical', attributes: 'role', range: expect.arrayContaining(['italic']) });
  await source.selectOption({ label: 'Label settings' });
  await expect.poll(async () => (await config())?.type).toBe('constant');
  expect(await config()).toMatchObject({ type: 'constant', value: null });
});

test('choose Node color for either label color channel in the panel', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&renderer=webgl&mode=2d&layout=none&session=0&interface=studio&documents=0');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const { panel } = await openLabelChannel(page, 'color', 'Text color');
  const names = { color: 'Text color', outlineColor: 'Outline color', size: 'Font size' };
  // The channel chosen on the mapping board of the labels.
  const choose = async (channel) => {
    await panel.getByRole('button', { name: `${names[channel]} channel`, exact: true }).click();
    const editor = panel.getByRole('group', { name: `${names[channel]} mapping`, exact: true });
    await expect(editor).toBeVisible();
    return editor;
  };
  for (const channel of ['color', 'outlineColor']) {
    const editor = await choose(channel);
    const source = editor.getByRole('combobox', { name: 'Source attribute', exact: true });
    await source.selectOption({ label: 'Node color' });
    await expect.poll(async () => (await page.evaluate(c => window.__helios.behavior.mappers.getSerializedChannelConfig('label', c), channel))?.type).toBe('passthrough');
    const config = await page.evaluate(c => window.__helios.behavior.mappers.getSerializedChannelConfig('label', c), channel);
    expect(config).toMatchObject({ type: 'passthrough', attributes: 'color' });
  }
  const source = panel.getByRole('group', { name: 'Outline color mapping', exact: true }).getByRole('combobox', { name: 'Source attribute', exact: true });
  await source.selectOption({ label: 'Contrast with text' });
  await expect.poll(async () => (await page.evaluate(() => window.__helios.behavior.mappers.getSerializedChannelConfig('label', 'outlineColor')))?.type).not.toBe('passthrough');
  await choose('size');
  const outline = await choose('outlineColor');
  await expect(outline.getByRole('combobox', { name: 'Source attribute', exact: true }).locator('option:checked')).toHaveText('Contrast with text');

});
