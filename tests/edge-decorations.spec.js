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
    const update = await page.evaluate(async () => {
      const h = window.__helios;
      const layer = h.renderer.graphLayer;
      const resource = () => layer.edgeBuffersGpu?.states?.buffer ?? layer.edgeTextures?.states;
      const before = resource();
      const { DASHED } = h.constructor.EDGE_DECORATION_FLAGS;
      h.edgeState(1, 'SELECTED', { mode: 'add' });
      h.edgeState(1, DASHED, { mode: 'remove' });
      h.requestRender();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const { probeEdgeDecorations } = await import('/tests/fixtures/edge-decoration-probes.js');
      const rows = await probeEdgeDecorations();
      const mask = h.network.withBufferAccess(() => h.network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view[1]);
      return { reused: Boolean(before) && before === resource(), selected: (mask & 2) !== 0, changed: rows[1] };
    });
    expect(update).toMatchObject({ reused: true, selected: true, changed: { hits: [1], misses: [] } });
  });
}
