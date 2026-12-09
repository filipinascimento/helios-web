import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

test('AO depth-only prepass preserves coverage and stays close to color prepass @webgpu', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 400, height: 300 });
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&mode=3d&layout=none&nodes=96');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async (floatType) => {
    const h = window.__helios, device = h.renderer.device, gpu = device.device, layer = h.renderer.graphLayer;
    const errors = [], samples = [];
    gpu.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
    h.stopLayout(); h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    h.labels({ mode: 'off' }); h.supersampling('off');
    h.edgeFastRendering(false); h.edgeAdaptiveQualityEnabled(false);
    h.shadedEnabled(true); h.shadedNodes(true); h.shadedEdges(true);
    h.ambientOcclusionEnabled(true); h.nodeOutlineWidthBase(2);
    h.network.defineNodeAttribute('ao_group', floatType, 1);
    h.network.withBufferAccess(() => { const v = h.network.getNodeAttributeBuffer('ao_group').view; for (let i = 0; i < v.length; i++) v[i] = i; });
    h.network.bumpNodeAttributeVersion('ao_group');
    h.setCameraPose({ mode: '3d', target: [0, 0, 0], distance: 500 }, { source: 'test', applyState: false });
    const frames = async () => {
      for (let i = 0; i < 2; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
      await gpu.queue.onSubmittedWorkDone();
    };
    await frames();
    const target = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height);
    h.renderer.setRenderTarget(target);
    const width = target.width, height = target.height, bytes = width * height * 4;
    const referenceColor = gpu.createTexture({ size: [width, height], format: device.format, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const referenceView = referenceColor.createView();
    const output = gpu.createBuffer({ size: bytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = gpu.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const module = gpu.createShaderModule({ code: `
      @group(0) @binding(0) var depth: texture_depth_2d;
      @group(0) @binding(1) var<storage, read_write> values: array<f32>;
      @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3<u32>) {
        let size = textureDimensions(depth);
        if (id.x >= size.x * size.y) { return; }
        values[id.x] = textureLoad(depth, vec2<i32>(i32(id.x % size.x), i32(id.x / size.x)), 0);
      }` });
    const pipeline = gpu.createComputePipeline({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    const readDepth = async () => {
      const bindings = gpu.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: layer.ambientOcclusion.prepassDepth.createView() }, { binding: 1, resource: { buffer: output } },
      ] });
      const encoder = gpu.createCommandEncoder(), pass = encoder.beginComputePass();
      pass.setPipeline(pipeline); pass.setBindGroup(0, bindings); pass.dispatchWorkgroups(Math.ceil(width * height / 64)); pass.end();
      encoder.copyBufferToBuffer(output, 0, readback, 0, bytes); gpu.queue.submit([encoder.finish()]);
      await readback.mapAsync(GPUMapMode.READ); const data = new Uint32Array(readback.getMappedRange()).slice(); readback.unmap(); return data;
    };
    const nodePipeline = layer.getNodePipeline, edgePipelines = layer.getEdgePipelinesForMode, begin = GPUCommandEncoder.prototype.beginRenderPass;
    let reference = false;
    layer.getNodePipeline = function (indices, variant, options) { return nodePipeline.call(this, indices, variant, reference ? { ...options, depthOnly: false } : options); };
    layer.getEdgePipelinesForMode = function (mode, ...args) { return edgePipelines.call(this, reference && mode === 'ao-depth' ? 'alpha' : mode, ...args); };
    GPUCommandEncoder.prototype.beginRenderPass = function (descriptor) {
      return begin.call(this, reference && descriptor.label === 'Helios AO depth prepass'
        ? { ...descriptor, colorAttachments: [{ view: referenceView, clearValue: [0, 0, 0, 0], loadOp: 'clear', storeOp: 'store' }] }
        : descriptor);
    };
    const capture = async () => {
      await frames();
      return { depth: await readDepth(), color: await device.readPixels(target, { width, height }) };
    };
    try {
      for (const mode of ['fast', 'smooth']) for (const quality of ['low', 'medium', 'high', 'ultra']) {
        for (const selection of ['nodes', 'edges', 'both']) for (const geometry of ['line', 'quad']) {
          h.ambientOcclusionMode(mode); h.ambientOcclusionQuality(quality);
          h.ambientOcclusionNodes(selection !== 'edges'); h.ambientOcclusionEdges(selection !== 'nodes');
          h.renderer.setEdgeRenderingMode(geometry); h.edgeTransparencyMode(quality === 'low' ? 'alpha' : 'weighted');
          if (quality === 'medium') h.setGraphFilter({ nodeQuery: 'ao_group < 48', scope: 'render' }); else h.clearGraphFilter();
          h.behavior.selection.selectNodes(quality === 'high' ? [3, 6] : [], { mode: 'replace' });
          reference = false; const actual = await capture(); reference = true; const expected = await capture();
          let depthChanged = 0, colorChanged = 0, occupied = 0, depthDiff = 0, colorDiff = 0, occupiedDiff = 0, colorSum = 0, colorOver8 = 0;
          for (let i = 0; i < actual.depth.length; i++) {
            depthChanged += Number(actual.depth[i] !== expected.depth[i]);
            occupied += Number(actual.depth[i] !== 0x3f800000);
            occupiedDiff += Number((actual.depth[i] !== 0x3f800000) !== (expected.depth[i] !== 0x3f800000));
            depthDiff = Math.max(depthDiff, Math.abs(actual.depth[i] - expected.depth[i]));
          }
          for (let i = 0; i < actual.color.length; i++) {
            colorChanged += Number(actual.color[i] !== expected.color[i]);
            const delta = Math.abs(actual.color[i] - expected.color[i]);
            colorDiff = Math.max(colorDiff, delta);
            colorSum += delta;
            colorOver8 += Number(delta > 8);
          }
          samples.push({ mode, quality, selection, geometry, depthChanged, colorChanged, occupied, depthDiff, colorDiff, occupiedDiff, colorMeanPerOccupiedComponent: colorSum / (4 * Math.max(occupied, 1)), colorOver8, occupiedComponents: 4 * occupied });
        }
      }
    } finally {
      layer.getNodePipeline = nodePipeline; layer.getEdgePipelinesForMode = edgePipelines; GPUCommandEncoder.prototype.beginRenderPass = begin;
      referenceColor.destroy(); output.destroy(); readback.destroy(); h.renderer.setRenderTarget(null); target.texture.destroy(); target.depthTexture?.destroy();
    }
    return { samples, errors, colorAttachmentRemoved: !layer.ambientOcclusion.prepassColor };
  }, AttributeType.Float);
  expect(result.colorAttachmentRemoved).toBe(true);
  expect(result.errors).toEqual([]);
  await testInfo.attach('ao-depth-parity', { body: JSON.stringify(result), contentType: 'application/json' });
  for (const sample of result.samples) {
    // Separate fragment entry points may compile floating-point depth math
    // differently. AO normal reconstruction can amplify a few depth ULPs;
    // bound both peak error and its spread, normalized by occupied geometry.
    expect(sample.occupiedDiff, JSON.stringify(sample)).toBe(0);
    expect(sample.depthDiff, JSON.stringify(sample)).toBeLessThanOrEqual(16);
    expect(sample.colorDiff, JSON.stringify(sample)).toBeLessThanOrEqual(32);
    expect(sample.colorMeanPerOccupiedComponent, JSON.stringify(sample)).toBeLessThanOrEqual(1);
    expect(sample.colorOver8 / sample.occupiedComponents, JSON.stringify(sample)).toBeLessThanOrEqual(0.02);
    expect(sample.occupied, JSON.stringify(sample)).toBeGreaterThan(0);
  }
});

test('AO depth-only prepass retains single-sample depth with 4x alpha canvas MSAA @webgpu', async ({ page }, testInfo) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&mode=3d&layout=none&nodes=96');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const { Helios } = await import('/src/index.js');
    const host = document.createElement('div'); host.style.cssText = 'width:320px;height:240px'; document.body.append(host);
    const h = new Helios(window.__helios.network, { container: host, renderer: 'webgpu', mode: '3d',
      layout: { type: 'static' }, antialias: true, transparencyModeEdges: 'alpha', ui: false, quickControls: false });
    await h.ready; h.stopLayout(); h.edgeAdaptiveQualityEnabled(false); h.edgeFastRendering(false);
    const device = h.renderer.device, errors = [], samples = [];
    device.device.addEventListener('uncapturederror', (event) => errors.push(event.error.message));
    h.ambientOcclusionEnabled(true); h.ambientOcclusionNodes(true); h.ambientOcclusionEdges(true);
    for (const mode of ['fast', 'smooth']) {
      h.ambientOcclusionMode(mode);
      for (let i = 0; i < 3; i++) { h.requestRender(); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); }
      await device.device.queue.onSubmittedWorkDone();
      const ao = h.renderer.graphLayer.ambientOcclusion;
      samples.push({ mode, canvasSamples: device.sampleCount, depthSamples: ao.prepassDepth.sampleCount,
        colorRemoved: !ao.prepassColor, width: ao.prepassDepth.width, height: ao.prepassDepth.height });
    }
    h.destroy(); host.remove(); return { samples, errors };
  });
  expect(result.errors).toEqual([]);
  for (const sample of result.samples) {
    expect(sample.canvasSamples).toBe(4); expect(sample.depthSamples).toBe(1);
    expect(sample.colorRemoved).toBe(true); expect(sample.width).toBeGreaterThan(0); expect(sample.height).toBeGreaterThan(0);
  }
  await testInfo.attach('ao-msaa', { body: JSON.stringify(result), contentType: 'application/json' });
});
