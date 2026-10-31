import test from 'node:test';
import assert from 'node:assert/strict';
import { WebGPUBindGroupCache } from '../src/rendering/resources/WebGPUBindGroupCache.js';
import { WebGPUResourceCache } from '../src/rendering/resources/WebGPUResourceCache.js';
import { AmbientOcclusionWebGPU } from '../src/rendering/engine/AmbientOcclusionWebGPU.js';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { DensityLayer } from '../src/rendering/engine/DensityLayer.js';

function fixture(t) {
  for (const name of ['GPUBufferUsage', 'GPUTextureUsage']) {
    const previous = globalThis[name];
    globalThis[name] = { UNIFORM: 1, COPY_DST: 2, VERTEX: 4, STORAGE: 8,
      RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 32, STORAGE_BINDING: 64, COPY_SRC: 128 };
    t.after(() => { globalThis[name] = previous; });
  }
  const groups = [];
  const views = [];
  const writes = [];
  const gpu = {
    createBuffer: () => ({ destroy() {} }),
    createSampler: () => ({}),
    createTexture: (descriptor) => ({
      descriptor, destroyed: false,
      createView() { const view = { texture: this }; views.push(view); return view; },
      destroy() { this.destroyed = true; },
    }),
    createBindGroup: (descriptor) => { groups.push(descriptor); return descriptor; },
    queue: { writeBuffer: (...args) => writes.push(args), writeTexture() {} },
  };
  return { gpu, groups, views, writes };
}

test('binding reuse includes layout/device identity and bounds alternating resources', (t) => {
  const { gpu, groups } = fixture(t);
  const cache = new WebGPUBindGroupCache();
  const layout = {};
  const a = {};
  const b = {};
  const entries = () => [];
  const get = (resources, activeLayout = layout, device = gpu) =>
    cache.get(device, 'pass', activeLayout, resources, entries);
  const first = get([a, 0]);
  const second = get([b, 0]);
  assert.equal(get([a, 0]), first);
  assert.equal(get([b, 0]), second);
  assert.equal(groups.length, 2);
  assert.notEqual(get([a, 16]), first, 'buffer offsets are part of the binding contract');
  assert.notEqual(get([a, 16], {}), first, 'layouts are actual objects, not labels');
  for (let i = 0; i < 100; i++) get([{}, 0]);
  assert.equal(cache.groups.get('pass').length, 2);
  const beforeDeviceChange = groups.length;
  get([a, 0], layout, { createBindGroup: gpu.createBindGroup });
  assert.equal(groups.length, beforeDeviceChange + 1);
  assert.equal(cache.groups.get('pass').length, 1);
  cache.clear();
  assert.equal(cache.groups.size, 0);
  assert.equal(cache.device, null);
});

test('AO reuses views and groups but rebinds resized and replaced resources', (t) => {
  const { gpu, groups, views } = fixture(t);
  const ao = new AmbientOcclusionWebGPU({ device: gpu });
  ao.aoBindGroupLayout = {};
  ao.blurBindGroupLayout = {};
  ao.compositeBindGroupLayout = {};
  ao.ensureBuffers();
  ao.ensureTextures(100, 80, 'bgra8unorm', { resolutionScale: 0.5 });
  ao.ensureBindGroups();
  const first = ao.aoBindGroup;
  for (let i = 0; i < 10; i++) {
    gpu.queue.writeBuffer(ao.settingsBuffer, 0, ao.settingsArray);
    ao.ensureBindGroups();
  }
  assert.equal(groups.length, 4);
  assert.equal(views.length, 4);
  assert.equal(ao.aoBindGroup, first);
  const oldDepth = ao.prepassDepth;
  ao.ensureTextures(200, 160, 'bgra8unorm', { resolutionScale: 0.5 });
  ao.ensureBindGroups();
  assert.equal(groups.length, 8);
  assert.equal(oldDepth.destroyed, true);
  assert.equal(ao.aoBindGroup.entries[1].resource.texture, ao.prepassDepth);
  ao.ensureTextures(200, 160, 'bgra8unorm', { resolutionScale: 1 });
  ao.ensureBindGroups();
  assert.equal(groups.length, 12, 'AO quality texture replacements invalidate all four groups');
  ao.aoBindGroupLayout = {};
  ao.ensureBindGroups();
  assert.equal(groups.length, 13, 'only the changed layout rebuilds');
  ao.destroy();
  assert.equal(ao.bindingCache.groups.size, 0);
  assert.equal(ao.aoBindGroup, null);
});

test('weighted resolve reuses views until targets, sampler, or layout change', (t) => {
  const { gpu, groups, views } = fixture(t);
  const layer = new GraphLayerWebGPU();
  layer.edgeResolveLayout = {};
  layer.weightedTextures = { color: gpu.createTexture() };
  layer.ensureWeightedResolveBindGroup(gpu);
  for (let i = 0; i < 10; i++) layer.ensureWeightedResolveBindGroup(gpu);
  assert.equal(groups.length, 1);
  assert.equal(views.length, 1);
  assert.equal(layer.edgeResolveBindGroup.entries.length, 2);
  assert.equal(layer.weightedBindingCache.getDefaultView(layer.weightedTextures.color),
    layer.edgeResolveBindGroup.entries[1].resource);
  layer.weightedTextures = { color: gpu.createTexture() };
  layer.ensureWeightedResolveBindGroup(gpu);
  layer.weightedSampler = {};
  layer.ensureWeightedResolveBindGroup(gpu);
  layer.edgeResolveLayout = {};
  layer.ensureWeightedResolveBindGroup(gpu);
  assert.equal(groups.length, 4);
  assert.equal(views.length, 2);
  layer.destroy();
  assert.equal(layer.weightedBindingCache.groups.size, 0);
  assert.equal(layer.edgeResolveBindGroup, null);
});

test('density bindings follow alternating layout buffers, colormaps, resize, and log-ratio mode', (t) => {
  const { gpu, groups, views, writes } = fixture(t);
  const layer = new DensityLayer();
  const resources = new WebGPUResourceCache();
  layer.device = { device: gpu, resourceCache: { webgpu: resources } };
  Object.assign(layer.webgpu, { ready: true, cameraBuffer: gpu.createBuffer(),
    compositeParamsBuffer: gpu.createBuffer(), compositeLogRatioParamsBuffer: gpu.createBuffer(),
    splatLayout: {}, compositeLayout: {}, compositeLogRatioLayout: {}, sampler: {} });
  const positions = [{}, {}];
  const shared = { indexBuffer: {}, positionBuffer: positions[0] };
  layer.resolveWebGPUPositionAndIndexBuffers = () => shared;
  const draws = [];
  const context = { device: gpu, width: 100, height: 80, colorView: {},
    commandEncoder: { beginRenderPass: () => ({
      setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, end() {},
      draw: (...args) => draws.push(args),
    }) } };
  const camera = { viewProjection: new Float32Array(16) };
  const computed = { mode: 'weighted', count: 2, positionCount: 2,
    weights: new Float32Array([1, 2]), weightVersion: 1, colormapKey: 'interpolateOrRd', diverging: false };
  const render = () => layer.renderWebGPU(context, {}, camera, computed);
  render();
  const originalComposite = layer.webgpu.bindGroupComposite;
  const originalSplat = layer.webgpu.bindGroupSplat;
  const initialViews = views.length;
  for (let i = 0; i < 10; i++) {
    shared.positionBuffer = positions[i % 2];
    render();
  }
  assert.equal(groups.length, 3, 'two splat groups and one composite');
  assert.equal(views.length, initialViews);
  assert.equal(writes.filter((write) => write[2] === computed.weights).length, 1,
    'alternating GPU layout positions do not upload unchanged weights');
  assert.ok(writes.length > 20, 'camera and composite uniforms still update');
  assert.equal(draws.filter((draw) => draw[1] === 2).length, 11);
  shared.positionBuffer = positions[0];
  render();
  assert.equal(layer.webgpu.bindGroupSplat, originalSplat);
  computed.colormapKey = 'interpolateViridis';
  render();
  assert.notEqual(layer.webgpu.bindGroupComposite, originalComposite);
  assert.equal(layer.webgpu.bindGroupSplat, originalSplat);
  assert.equal(groups.length, 4);
  computed.weights[0] = 3;
  computed.weightVersion++;
  render();
  assert.equal(writes.filter((write) => write[2] === computed.weights).length, 2);
  assert.equal(groups.length, 4, 'changed content in the same GPU buffer reuses its binding');
  context.width = 200;
  render();
  assert.equal(groups.length, 5);
  assert.equal(layer.webgpu.bindGroupComposite.entries[1].resource.texture, layer.webgpu.densityTexture);
  Object.assign(computed, { mode: 'logRatio', numeratorWeights: new Float32Array([1, 0]),
    denominatorWeights: new Float32Array([0, 1]), numeratorTotal: 1, denominatorTotal: 1 });
  render();
  assert.equal(groups.length, 8);
  assert.equal(writes.filter((write) => write[2] === computed.numeratorWeights).length, 1);
  assert.equal(writes.filter((write) => write[2] === computed.denominatorWeights).length, 1);
  computed.weightVersion++;
  render();
  assert.equal(writes.filter((write) => write[2] === computed.numeratorWeights).length, 2);
  assert.equal(writes.filter((write) => write[2] === computed.denominatorWeights).length, 2);
  render();
  assert.equal(groups.length, 8);
  assert.equal(layer.webgpu.bindGroupCompositeLogRatio.entries[1].resource.texture, layer.webgpu.numeratorTexture);
  computed.mode = 'weighted';
  render();
  assert.equal(groups.length, 8);
  layer.destroyWebGPU();
  assert.equal(layer.webgpuBindingCache.groups.size, 0);
  assert.equal(layer.webgpu.bindGroupComposite, null);
});
