import { test, expect } from '@playwright/test';

test('early discard matches original shaders and GPU label candidates with density and AO @webgpu', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 480, height: 360 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&mode=3d&layout=none&nodes=512');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const h = window.__helios;
    if (!h.renderer.device.device) throw new Error('Native WebGPU required');
    const { compareDiscardShaders } = await import('/scripts/performance/discard-oracle.mjs');
    const { WebGpuLabelCandidateReducer } = await import('/src/labels/WebGpuLabelCandidateReducer.js');
    h.stopLayout('discard-parity'); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    h.edgeFastRendering(false); h.edgeAdaptiveQualityEnabled(false); h.supersampling('off');
    h.labels({ mode: 'auto', source: '$index', maxVisible: 32 });
    h.density({ enabled: true, property: 'Uniform' });
    h.nodeStateStyle(3, { discard: true }); h.edgeStateStyle(3, { discard: true });
    h.nodeState(Array.from({ length: 384 }, (_, i) => i), 8);
    h.edgeState(Array.from({ length: Math.floor(h.network.edgeCount * 0.75) }, (_, i) => i), 8);
    const rows = [];
    for (const mode of ['2d', '3d']) for (const geometry of ['line', 'quad']) {
      h.setCameraPose({ mode, target: [0,0,0], distance: 800, zoom: 1, rotation: [0,0,0,1] }, { source: 'test', applyState: false });
      h.renderer.setEdgeRenderingMode(geometry); h.edgeTransparencyMode('weighted');
      h.shadedEnabled(mode === '3d'); h.ambientOcclusionEnabled(mode === '3d'); h.ambientOcclusionEdges(true);
      for (let i = 0; i < 2; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
      await h.renderer.device.device.queue.onSubmittedWorkDone();
      rows.push({ mode, geometry, ...await compareDiscardShaders(h, WebGpuLabelCandidateReducer) });
    }
    return rows;
  });
  await testInfo.attach('discard-same-input', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
  expect(errors).toEqual([]);
  for (const row of result) {
    expect(row.exact).toBe(true); expect(row.errors).toEqual([]);
    expect(row.candidateBranches).toBeGreaterThan(0); expect(row.removedBranches).toBeGreaterThan(0);
    expect(row.rows.every(draw => draw.occupied >= 100 && draw.count > 0)).toBe(true);
  }
});
