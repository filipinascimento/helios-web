import { test, expect } from '@playwright/test';

test('index/depth reduction respects spherical visibility, priorities, states and 2D order @webgpu', async ({ page }) => {
  await page.goto('/tests/fixtures/blank.html');
  const result = await page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const { WebGpuIndexDepthLabelCandidateReducer } = await import('/src/labels/WebGpuIndexDepthLabelCandidateReducer.js');
    const { WebGpuLabelCandidateReducer } = await import('/src/labels/WebGpuLabelCandidateReducer.js');
    const buffers = [];
    const buffer = values => {
      const b = device.createBuffer({ size: values.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(values.buffer)); b.unmap(); buffers.push(b); return b;
    };
    const identity = Float32Array.of(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1);
    const states = buffer(Uint32Array.of(0, 0, 0, 0, 8));
    const stateScale = new Float32Array(16);
    for (let i = 0; i < 4; i++) stateScale.set([1, 1, 1, i === 3 ? 1 : 0], i * 4);
    const resources = {
      backend: 'webgpu', backendGeneration: 1, resourceGeneration: 1, frameRevision: 1,
      activeCount: 5, nodeCapacity: 5,
      activeIds: { resource: buffer(Uint32Array.of(0, 1, 2, 3, 4)), version: 1 },
      positions: { targetResource: buffer(Float32Array.of(0,0,.4, 0,0,.7, .6,.4,.5, 2,0,.5, -.6,0,.5)), targetVersion: 1 },
      sizes: { mode: 'uniform', uniformValue: .18 }, outlines: { mode: 'uniform', uniformValue: 0 },
      states: { resource: states }, viewport: { width: 128, height: 128, devicePixelRatio: 2 },
      camera: { mode: '3d', viewProjection: identity, view: identity, position: [0,0,-5], right: [1,0,0], up: [0,1,0] },
      visualStyle: { nodeSizeBase: 0, nodeSizeScale: 1, outlineWidthBase: 0, outlineWidthScale: 0,
        stateSlotCount: 4, stateScale, noStateScale: [1,1,1,0] },
    };
    const config = { statePriority: true, tileSizePx: 16, globalReservoirSize: 128, maxReducedCandidates: 512 };
    const experimental = new WebGpuIndexDepthLabelCandidateReducer(device, { imageWidth: 128 });
    const baseline = new WebGpuLabelCandidateReducer(device);
    const shaders = await import('/src/labels/webgpuIndexDepthLabelShader.js');
    const { createSharedIndexReducer } = await import('/scripts/performance/safari-labels/experiments/shared-index-reducer.js');
    const Shared = createSharedIndexReducer(WebGpuLabelCandidateReducer, { shaders, getTarget: () => ({
      nodeAttribute:'$index', target:{texture:experimental._targets.index,width:128,height:128}, renderCount:1,
    }) });
    const shared = new Shared(device,{imageWidth:128});
    const reduce = async reducer => {
      const result = await reducer.reduce({ renderResources: resources, identityEpoch: 9, config });
      return { ids: [...result.canonicalCandidates.ids].sort((a,b) => a-b), metrics: result.reductionMetrics,
        world: result.canonicalCandidates.payloads.map(v => [v.id, v.worldX, v.worldY, v.worldZ]) };
    };
    try {
      const before = await reduce(baseline);
      const visible = await reduce(experimental);
      const repeat = await reduce(experimental);
      const sharedVisible = await reduce(shared);
      device.queue.writeBuffer(states, 4, Uint32Array.of(2));
      const selected = await reduce(experimental);
      const sharedSelected = await reduce(shared);
      resources.styleRevision = 1;
      let sharedChangeError;
      try { await reduce(shared); } catch(error) { sharedChangeError=String(error); }
      device.queue.writeBuffer(states, 4, Uint32Array.of(4));
      const highlighted = await reduce(experimental);
      device.queue.writeBuffer(states, 4, Uint32Array.of(0));
      resources.camera.mode = '2d';
      const flat = await reduce(experimental);
      resources.activeCount = 0;
      const empty = await reduce(experimental);
      resources.activeCount = 1;
      resources.camera.mode = '3d';
      resources.positions.sourceResource = buffer(Float32Array.of(-.4,0,.4, 0,0,.7, .6,.4,.5, 2,0,.5, -.6,0,.5));
      resources.positions.sourceMeta = { count: 5 };
      resources.positions.interpolationEnabled = true;
      resources.positions.interpolationFactor = .5;
      resources.viewport = { width: 256, height: 128, devicePixelRatio: 1 };
      const interpolated = await reduce(experimental);
      await device.queue.onSubmittedWorkDone();
      return { sharedVisible, sharedSelected, sharedChangeError, before, visible, repeat, selected, highlighted, flat, empty, interpolated, errors };
    } finally {
      shared.destroy(); experimental.destroy(); baseline.destroy(); buffers.forEach(b => b.destroy()); device.destroy();
    }
  });
  test.skip(result == null, 'WebGPU unavailable');
  expect(result.errors).toEqual([]);
  expect(result.sharedVisible.ids).toEqual([0, 2]);
  expect(result.sharedSelected.ids).toContain(1);
  expect(result.sharedVisible.metrics.extraRasterPasses).toBe(0);
  expect(result.sharedChangeError).toContain('freshness integration is not implemented');
  expect(result.before.ids).toEqual([0, 1, 2]);
  expect(result.visible.ids).toEqual([0, 2]);
  expect(result.repeat.ids).toEqual(result.visible.ids);
  expect(result.selected.ids).toContain(1);
  expect(result.highlighted.ids).toContain(1);
  expect(result.flat.ids).toEqual([1, 2]);
  expect(result.empty.ids).toEqual([]);
  expect(result.interpolated.ids).toEqual([0]);
  expect(result.interpolated.world[0][1]).toBeCloseTo(-.2, 5);
  expect(result.interpolated.metrics.imageHeight).toBe(64);
  expect(result.visible.metrics.fullImageReadbackBytes).toBe(0);
  expect(result.visible.metrics.priorityScanPasses).toBe(2);
});
