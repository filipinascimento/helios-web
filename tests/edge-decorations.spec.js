import { test, expect } from '@playwright/test';

for (const [renderer, mode] of [['webgl', '2d'], ['webgpu', '2d'], ['webgl', '3d'], ['webgpu', '3d']]) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}${mode} four straight-edge styles draw and pick their shafts, gaps and heads`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(`/?dataset=edge-styles&mode=${mode}&session=0&renderer=${renderer}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    // The dock resizes the graph after the UI is mounted; wait for the
    // camera viewport and the canvas to agree before taking pixel samples.
    await page.waitForFunction(() => {
      const h = window.__helios;
      const rect = h.layers.canvas.getBoundingClientRect();
      return !h._pendingFrameNetwork && rect.left > 0 && rect.width === h.size.width
        && rect.width === h.renderer.camera.getUniforms().viewport.width;
    });
    const rows = await page.evaluate(async () => {
      const { probeEdgeDecorations } = await import('/tests/fixtures/edge-decoration-probes.js');
      return probeEdgeDecorations();
    });
    expect(rows).toEqual([
      { hits: [0], misses: [], wing: null },
      { hits: [1], misses: [-1], wing: null },
      { hits: [2], misses: [], wing: 2 },
      { hits: [3], misses: [-1], wing: 3 },
    ]);
    const zoomSamples = await page.evaluate(async () => {
      const { probeDashZoom } = await import('/tests/fixtures/edge-decoration-probes.js');
      return probeDashZoom();
    });
    const mean = samples => samples.reduce((sum, value) => sum + value, 0) / samples.length;
    for (const sample of zoomSamples) {
      expect(sample.dash.length).toBeGreaterThan(0);
      expect(sample.gap.length).toBeGreaterThan(0);
      expect(sample.pickErrors).toEqual([]);
    }
    const [thin, normal, enlarged, closeUp] = zoomSamples;
    expect(Math.abs(mean(thin.dash) + mean(thin.gap) - 12)).toBeLessThan(1);
    for (const part of ['dash', 'gap']) {
      expect(Math.abs(mean(enlarged[part]) / mean(normal[part]) - 2)).toBeLessThan(0.15);
      expect(Math.abs(mean(closeUp[part]) / mean(normal[part]) - 8)).toBeLessThan(0.5);
    }

    const update = await page.evaluate(async () => {
      const h = window.__helios;
      const layer = h.renderer.graphLayer;
      const resource = () => layer.edgeBuffersGpu?.states?.buffer ?? layer.edgeTextures?.states;
      const before = resource();
      const { DASHED } = h.constructor.EDGE_DECORATION_FLAGS;
      h.edgeState(1, 'SELECTED', { mode: 'replace' });
      const state = () => h.network.withBufferAccess(() => h.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[1]);
      const keptDash = Boolean(state() & DASHED);
      // Reading the existing flags transfers control of these bits back to the caller.
      h.edgeMapper.channel('decoration').passthrough().done();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

      h.edgeState(1, DASHED, { mode: 'remove' });
      h.requestRender();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { probeEdgeDecorations } = await import('/tests/fixtures/edge-decoration-probes.js');
      const rows = await probeEdgeDecorations();
      const mask = h.network.withBufferAccess(() => h.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[1]);
      return { keptDash, reused: Boolean(before) && before === resource(), selected: (mask & 2) !== 0, changed: rows[1] };
    });
    expect(update).toMatchObject({ keptDash: true, reused: true, selected: true, changed: { hits: [1], misses: [] } });
  });
}

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}global arrowhead shape and scale update all arrows and their pick masks`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(`/?dataset=edge-styles&mode=2d&renderer=${renderer}`);
    await page.waitForFunction(() => {
      const h = window.__helios;
      return window.__HELIOS_DIAGNOSTICS__?.ready && !h._pendingFrameNetwork
        && h.layers.canvas.getBoundingClientRect().width === h.renderer.camera.getUniforms().viewport.width;
    });
    const appearance = await page.evaluate(async () => {
      const { EdgeArrowHead } = await import('/src/index.js');
      const h = window.__helios;
      const behavior = h.behavior.appearance;
      behavior.update({ edgeStyle: { arrowHead: EdgeArrowHead.Diamond, arrowScale: 1.5 } });
      const { arrowHead, arrowScale } = behavior.serialize().options.edgeStyle;
      return { arrowHead, arrowScale, active: [h.edgeArrowHead(), h.edgeArrowScale()] };
    });
    expect(appearance).toEqual({ arrowHead: 'diamond', arrowScale: 1.5, active: ['diamond', 1.5] });
    const { rows, reused } = await page.evaluate(async () => {
      const { probeGlobalArrowheads } = await import('/tests/fixtures/edge-decoration-probes.js');
      return probeGlobalArrowheads();
    });
    expect(reused).toBe(true);
    for (const row of rows) for (const head of row.heads) expect(head.mismatches).toEqual([]);
    for (let i = 0; i < 2; i++) {
      const [small, triangle, diamond, bar, hidden] = rows.map((r) => r.heads[i]);
      expect(triangle.halfWidth).toBeGreaterThan(small.halfWidth + 3);
      expect(triangle.peakOffset).toBeGreaterThan(diamond.peakOffset + 3);
      expect(diamond.wideColumns).toBeGreaterThan(bar.wideColumns + 4);
      expect(bar.wideColumns).toBeGreaterThan(0);
      expect(hidden.wideColumns).toBe(0);
    }
  });
}


test('edit a relationship category and switch to existing flags in the edge mapper', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&mode=2d&session=0&renderer=webgl');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const controls = window.__helios.behavior.interface;
    controls.openControlsSurface();
    controls.activateControl('helios-ui-mappers');
  });
  const panel = page.locator('[data-panel-id="helios-ui-mappers"]').first();
  await panel.getByRole('button', { name: 'Edges', exact: true }).click();
  const channel = panel.locator('select:visible').filter({ has: page.locator('option[value="decoration"]') });
  await channel.selectOption('decoration');
  const category = panel.getByRole('combobox', { name: 'tentative', exact: true });
  await expect(category).toHaveValue('dashed');
  await category.selectOption('arrow');
  const apply = panel.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true });
  await apply.click();
  const flags = () => page.evaluate(() => {
    const net = window.__helios.network;
    return net.withBufferAccess(() => net.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[1] >>> 28 & 3);
  });
  await expect.poll(flags).toBe(2);
  const source = panel.locator('select:visible').filter({ has: page.locator('option[value="_helios_visuals_edge_state"]') });
  await source.selectOption('_helios_visuals_edge_state');
  await apply.click();
  await expect.poll(() => page.evaluate(() => window.__helios.network.__heliosVisualConfig.edge.decoration.writesState)).toBe(false);
  expect(await flags()).toBe(2);
});


test('portable network restores the attribute mapping into a fresh view', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&mode=2d&session=0&renderer=webgl');
  await page.waitForFunction(() => window.__helios?.network?.__heliosVisualConfig?.edge?.decoration?.writesState);
  const bytes = await page.evaluate(async () => Array.from(await window.__helios.savePortableNetwork('bxnet', {
    output: 'uint8array', includeVisualization: true,
  })));
  await page.goto('/?nodes=8&mode=2d&layout=none&session=0&renderer=webgl');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(async (data) => {
    await window.__helios.loadNetwork(new File([new Uint8Array(data)], 'relationships.bxnet'));
  }, bytes);
  await expect.poll(() => page.evaluate(() => {
    const h = window.__helios;
    return [h.behavior.mappers.getChannelConfig('edge', 'decoration')?.attributes, h.renderer.graphLayer.edgeDecoration,
      h.behavior.mappers.getChannelConfig('node', 'shape')?.attributes, h.renderer.graphLayer.renderNodeShape];
  })).toEqual(['relationship', 'state-bits', 'role', 'mapped']);
});

test('edit numeric decoration ranges and restore them from a portable network', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&mode=2d&session=0&renderer=webgl');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const controls = window.__helios.behavior.interface;
    controls.openControlsSurface();
    controls.activateControl('helios-ui-mappers');
  });
  const panel = page.locator('[data-panel-id="helios-ui-mappers"]').first();
  await panel.getByRole('button', { name: 'Edges', exact: true }).click();
  await panel.locator('select:visible').filter({ has: page.locator('option[value="decoration"]') }).selectOption('decoration');
  await expect(panel.getByRole('table', { name: 'Category assignments' })).toBeVisible();
  await panel.locator('select:visible').filter({ has: page.locator('option[value="_helios_visuals_edge_state"]') }).selectOption('weight');
  const table = panel.getByRole('table', { name: 'Range assignments' });
  await expect(table).toBeVisible();
  const apply = panel.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true });
  await table.getByLabel('Upper bound for range 1').fill('0.3');
  await panel.getByRole('button', { name: 'Add range' }).click();
  await table.getByLabel('Upper bound for range 2').fill('0.1');
  await expect(apply).toBeDisabled();
  await table.getByLabel('Upper bound for range 2').fill('0.65');
  await table.getByLabel('Decoration for range 1').selectOption('dashed');
  await table.getByLabel('Decoration for range 3').selectOption('dashed-arrow');
  await apply.click();
  const codes = () => page.evaluate(() => {
    const net = window.__helios.network;
    return net.withBufferAccess(() => Array.from(net.edgeIndices, i => net.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[i] >>> 28 & 3));
  });
  await expect.poll(codes).toEqual([1, 2, 2, 3]);
  const bytes = await page.evaluate(async () => Array.from(await window.__helios.savePortableNetwork('bxnet', {
    output: 'uint8array', includeVisualization: true,
  })));
  await table.getByRole('button', { name: 'Remove range 2' }).click();
  await apply.click();
  await expect.poll(codes).toEqual([1, 3, 3, 3]);
  await page.evaluate(async data => window.__helios.loadNetwork(new File([new Uint8Array(data)], 'ranges.bxnet')).then(() => true), bytes);
  await expect.poll(codes).toEqual([1, 2, 2, 3]);
  const restored = await page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig('edge', 'decoration'));
  expect(restored).toMatchObject({ type: 'threshold', domain: [0.3, 0.65], range: ['dashed', 'arrow', 'dashed-arrow'] });
});

test('large category tables scroll and keep edits made to filtered rows', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=250&layout=none&mappers=1');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const h = window.__helios;
    const net = h.network;
    net.defineEdgeAttribute('kind', 0, 1);
    for (let i = 0; i < 200; i++) net.setEdgeStringAttribute('kind', i, 'Kind ' + String(i).padStart(3, '0'));
    net.categorizeEdgeAttribute('kind');
    h.behavior.mappers.setChannelConfig('edge', 'decoration', { attributes: 'kind', type: 'categorical', domain: [1], range: ['solid'] });
    h.behavior.interface.openControlsSurface();
    h.behavior.interface.activateControl('helios-ui-mappers');
  });
  const panel = page.locator('[data-panel-id="helios-ui-mappers"]').first();
  await panel.getByRole('button', { name: 'Edges', exact: true }).click();
  await panel.locator('select:visible').filter({ has: page.locator('option[value="decoration"]') }).selectOption('decoration');
  const viewport = panel.getByRole('region', { name: 'Category assignments' });
  const search = panel.getByRole('searchbox', { name: 'Find a category' });
  expect(await viewport.getByRole('combobox').count()).toBeLessThan(25);
  await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(viewport.getByLabel('Kind 199', { exact: true })).toBeVisible();
  await search.fill('Kind 199');
  await viewport.getByLabel('Kind 199', { exact: true }).selectOption('dashed-arrow');
  await search.fill('Kind 002');
  await search.fill('Kind 199');
  await expect(viewport.getByLabel('Kind 199', { exact: true })).toHaveValue('dashed-arrow');
  await panel.getByRole('button', { name: 'Apply', exact: true }).filter({ visible: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const net = window.__helios.network;
    return net.withBufferAccess(() => net.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[199] >>> 28 & 3);
  })).toBe(3);
});
