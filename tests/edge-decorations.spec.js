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
