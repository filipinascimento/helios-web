import { test, expect } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  test(`2D node specialization matches dynamic shaders through shading and state changes ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 400, height: 300 });
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=2d&layout=none&nodes=96`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async () => {
      const h = window.__helios, layer = h.renderer.graphLayer, device = h.renderer.device;
      const errors = [], samples = [];
      device.device?.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
      h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.labels({ mode: 'off' }); h.supersampling('off'); h.renderer.clearColor = [0, 0, 0, 1]; h.edgeOpacityBase(0); h.edgeOpacityScale(0);
      const frames = async () => {
        for (let i = 0; i < 2; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
        await device.device?.queue.onSubmittedWorkDone();
      };
      await frames();
      const target = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height);
      h.renderer.setRenderTarget(target);
      const resolve = layer.resolveNodeVariant;
      let reference = false;
      layer.resolveNodeVariant = function (...args) { const value = resolve.apply(this, args); if (reference) value.cameraMode = 'dynamic'; return value; };
      const capture = async () => {
        await frames();
        return h.renderer.readPixels(target, { width: target.width, height: target.height });
      };
      try {
        for (const shading of [false, true]) for (const size of [0, 0.2, 12, 64]) for (const outline of [0, 6]) {
          h.shadedEnabled(shading); h.shadedNodes(shading);
          h.nodeSizeBase(size); h.nodeSizeScale(0); h.nodeOutlineWidthBase(outline); h.nodeOutlineWidthScale(0);
          h.behavior.selection.selectNodes(outline ? [3, 6] : [], { mode: 'replace' });
          h.setCameraPose({ mode: '2d', target: [0, 0, 0], zoom: outline ? 2 : 0.7, pan2D: [0, 0] }, { source: 'test', applyState: false });
          reference = false; const actual = await capture(); reference = true; const expected = await capture();
          let changed = 0, maxDifference = 0, occupied = 0;
          for (let i = 0; i < actual.length; i++) { changed += Number(actual[i] !== expected[i]); maxDifference = Math.max(maxDifference, Math.abs(actual[i] - expected[i])); }
          for (let i = 0; i < actual.length; i += 4) occupied += Number(actual[i] > 8 || actual[i + 1] > 8 || actual[i + 2] > 8);
          samples.push({ shading, size, outline, changed, maxDifference, occupied });
        }
        // Reuse both camera pipelines repeatedly, including the 3D AO depth path.
        for (const mode of ['3d', '2d', '3d', '2d']) {
          reference = false; h.setCameraPose({ mode, target: [0, 0, 0], distance: 600 }, { source: 'test', applyState: false });
          h.ambientOcclusionEnabled(true); await frames();
        }
      } finally {
        layer.resolveNodeVariant = resolve; h.renderer.setRenderTarget(null);
        if (device.device) { target.texture.destroy(); target.depthTexture?.destroy(); }
        else { const gl = device.gl; gl.deleteFramebuffer(target.handle); gl.deleteTexture(target.texture); gl.deleteRenderbuffer(target.depth); }
      }
      return { samples, errors };
    });
    expect(result.errors).toEqual([]);
    for (const sample of result.samples) {
      expect(sample.changed, JSON.stringify(sample)).toBe(0);
      if (sample.size >= 12) expect(sample.occupied, JSON.stringify(sample)).toBeGreaterThan(100);
    }
    await testInfo.attach('node-2d-parity', { body: JSON.stringify(result), contentType: 'application/json' });
  });
}
