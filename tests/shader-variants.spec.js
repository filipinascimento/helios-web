import { test, expect } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) test(`needed shader variants and explicit prewarm preserve rendered settings ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=2d&layout=none&nodes=128`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const h = window.__helios, layer = h.renderer.graphLayer, device = h.renderer.device, gpu = device.device;
    const errors = [], samples = [], counts = { sync: 0, async: 0 };
    gpu?.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
    h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    h.labels({ mode: 'off' }); h.supersampling('off'); h.edgeAdaptiveQualityEnabled(false); h.edgeFastRendering(false);
    h.edgeTransparencyMode('alpha'); h.ambientOcclusionEnabled(false); h.shadedEnabled(false); h.renderer.setEdgeRenderingMode('quad');
    const frames = async () => { for (let i = 0; i < 2; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); } await gpu?.queue.onSubmittedWorkDone(); };
    await frames();
    const target = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height); h.renderer.setRenderTarget(target); await frames();
    const clear = () => {
      if (gpu) { layer.nodePipelineCache.clear(); layer.edgePipelineCache.clear(); layer.edgeQuadPipelineCache.clear(); layer.weightedPipelineFormats = null; }
      else {
        for (const name of ['nodeProgramCache', 'nodeDepthProgramCache', 'edgeProgramCache', 'edgeDepthProgramCache', 'edgeQuadProgramCache', 'edgeQuadDepthProgramCache', 'edgeWeightedProgramCache', 'edgeWeightedQuadProgramCache']) layer[name].clear();
        for (const [key, entry] of device.resourceCache.webgl.programs) if (key.startsWith('graph:webgl:indirect:')) {
          device.gl.deleteProgram(entry.program); device.resourceCache.webgl.programs.delete(key);
        }
      }
    };
    const capture = async () => { await frames(); return h.renderer.readPixels(target, { width: target.width, height: target.height }); };
    const object = gpu ?? device.gl, name = gpu ? 'createRenderPipeline' : 'createProgram', original = object[name];
    object[name] = function (...args) { counts.sync++; return original.apply(this, args); };
    const asyncOriginal = gpu?.createRenderPipelineAsync;
    if (gpu) gpu.createRenderPipelineAsync = function (...args) { counts.async++; return asyncOriginal.apply(this, args); };
    let coldCount, warmCount, toggleCount;
    try {
      clear(); counts.sync = 0; await capture(); coldCount = counts.sync;
      counts.sync = counts.async = 0;
      await Promise.all([h.prewarm({ edgeGeometries: ['line'] }), h.prewarm({ edgeGeometries: ['line'] })]);
      warmCount = { ...counts }; counts.sync = counts.async = 0;
      h.renderer.setEdgeRenderingMode('line'); await capture(); toggleCount = { ...counts };
      for (const mode of ['2d', '3d']) for (const transparency of ['alpha', 'weighted']) for (const geometry of ['quad', 'line']) {
        h.setCameraPose({ mode, target: [0, 0, 0], distance: 800 }, { source: 'test', applyState: false });
        h.edgeTransparencyMode(transparency); h.renderer.setEdgeRenderingMode(geometry); h.shadedEnabled(true);
        h.ambientOcclusionEnabled(mode === '3d'); h.ambientOcclusionNodes(true); h.ambientOcclusionEdges(true);
        const actual = await capture();
        await h.prewarm({ edgeGeometries: ['line', 'quad'] });
        clear(); const reference = await capture(); let changed = 0;
        for (let i = 0; i < actual.length; i++) changed += Number(actual[i] !== reference[i]);
        samples.push({ mode, transparency, geometry, changed });
      }
      const invalid = await h.prewarm({ edgeGeometries: ['triangle'] }).then(() => false, () => true);
      if (!invalid) throw new Error('Invalid prewarm options accepted');
    } finally {
      object[name] = original; if (gpu) gpu.createRenderPipelineAsync = asyncOriginal;
      h.renderer.setRenderTarget(null);
      if (gpu) { target.texture.destroy(); target.depthTexture?.destroy(); }
      else { device.gl.deleteFramebuffer(target.handle); device.gl.deleteTexture(target.texture); device.gl.deleteRenderbuffer(target.depth); }
    }
    return { samples, errors, coldCount, warmCount, toggleCount };
  });
  expect(result.errors).toEqual([]); expect(result.coldCount).toBe(2);
  expect(result.warmCount).toEqual(renderer === 'webgpu' ? { sync: 0, async: 1 } : { sync: 1, async: 0 });
  expect(result.toggleCount).toEqual({ sync: 0, async: 0 });
  for (const sample of result.samples) expect(sample.changed, JSON.stringify(sample)).toBe(0);
  await testInfo.attach('shader-variant-checks', { body: JSON.stringify(result), contentType: 'application/json' });
});
