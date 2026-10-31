import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) {
  test(`discarded states match empty geometry and restore colors ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 480, height: 360 });
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=3d&layout=none&nodes=128`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async floatType => {
      const h = window.__helios, gpuErrors = [];
      h.renderer.device.device?.addEventListener('uncapturederror', event => gpuErrors.push(event.error.message));
      h.stopLayout('discard-oracle'); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.labels({ mode: 'off' }); h.density({ enabled: false }); h.ambientOcclusionEnabled(false);
      h.supersampling('off'); h.edgeFastRendering(false); h.edgeAdaptiveQualityEnabled(false);
      h.enableAttributeTracking('$index', '$index', { autoUpdate: false });
      h.layers.canvas.style.pointerEvents = 'none';
      const nodeIds = Array.from({ length: h.network.nodeCount }, (_, i) => i);
      const edgeIds = Array.from({ length: h.network.edgeCount }, (_, i) => i);
      h.network.defineNodeAttribute('discard_oracle_index', floatType, 1);
      h.network.withBufferAccess(() => {
        const values = h.network.getNodeAttributeBuffer('discard_oracle_index').view;
        nodeIds.forEach(id => { values[id] = id; });
      });
      h.network.bumpNodeAttributeVersion('discard_oracle_index');
      const frame = async () => {
        for (let i = 0; i < 2; i++) {
          h.renderer.graphLayer.setHoveredNodeState(-1, 0);
          h.renderer.graphLayer.setHoveredEdgeState(-1, 0);
          h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
        }
        await h.renderer.device.device?.queue.onSubmittedWorkDone();
      };
      await frame();
      const target = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height);
      h.renderer.setRenderTarget(target);
      const capture = async () => {
        await frame();
        const bytes = await h.renderer.readPixels(target, { x: 0, y: 0, width: target.width, height: target.height });
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
      };
      const red = { colorMul: [0,0,0,1], colorAdd: [1,0,0,0], discard: false };
      const green = { colorMul: [0,0,0,1], colorAdd: [0,1,0,0], discard: false };
      const noState = style => { h.nodeNoStateStyle(style); h.edgeNoStateStyle(style); };
      const state = style => { h.nodeStateStyle(3, style); h.edgeStateStyle(3, style); };
      const setStates = value => { h.nodeState(nodeIds, value); h.edgeState(edgeIds, value); };
      const rows = [];
      try {
        for (const mode of ['2d', '3d']) for (const geometry of ['line', 'quad']) for (const transparency of ['alpha', 'weighted']) {
          h.setCameraPose({ mode, target: [0,0,0], distance: 800, zoom: 1, rotation: [0,0,0,1] }, { source: 'test', applyState: false });
          h.renderer.setEdgeRenderingMode(geometry); h.edgeTransparencyMode(transparency); h.shadedEnabled(mode === '3d');
          h.resetStateStyles(); setStates(0); noState(red);
          const original = await capture();
          h.setGraphFilter({ nodeQuery: 'discard_oracle_index < 0', scope: 'render' });
          const empty = await capture(), emptyNodes = h.getGraphFilter().nodeCount;
          h.clearGraphFilter(); await frame();
          state({ ...red, discard: true }); setStates(8);
          const hiddenByState = await capture();
          state(red); const restoredState = await capture();
          setStates(0); noState({ ...red, discard: true });
          const hiddenNoState = await capture();
          noState(green); const recolored = await capture();
          noState(red); const restored = await capture();
          rows.push({ mode, geometry, transparency, original, empty, emptyNodes, hiddenByState, restoredState, hiddenNoState, recolored, restored });
        }
      } finally {
        h.renderer.setRenderTarget(null);
        if (target.type === 'webgpu') { target.texture.destroy(); target.depthTexture?.destroy(); }
        else { const gl = h.renderer.device.gl; gl.deleteFramebuffer(target.handle); gl.deleteTexture(target.texture); gl.deleteRenderbuffer(target.depth); }
      }
      return { backend: h.renderer.device.type, rows, gpuErrors };
    }, AttributeType.Float);
    await testInfo.attach('discard-rendering', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
    expect(result.backend).toBe(renderer === 'webgpu' ? 'webgpu' : 'webgl2');
    expect(errors).toEqual([]); expect(result.gpuErrors).toEqual([]);
    for (const row of result.rows) {
      expect(row.emptyNodes).toBe(0);
      expect(row.original).not.toBe(row.empty);
      expect(row.hiddenByState).toBe(row.empty);
      expect(row.hiddenNoState).toBe(row.empty);
      expect(row.restoredState).toBe(row.original);
      expect(row.restored).toBe(row.original);
      expect(row.recolored).not.toBe(row.original);
      expect(row.recolored).not.toBe(row.empty);
    }
  });
}
