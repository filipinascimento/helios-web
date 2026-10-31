import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { normalizeEdgeGeometries, prewarmShaderJob } from '../src/rendering/resources/ShaderPrewarm.js';

function fixture() {
  globalThis.GPUShaderStage ??= { VERTEX: 1, FRAGMENT: 2 };
  const descriptors = [], pending = [];
  const gpu = { createPipelineLayout: (d) => d, createBindGroupLayout: (d) => d, createShaderModule: (d) => d,
    createRenderPipeline(d) { const p = { d }; descriptors.push(p); return p; },
    createRenderPipelineAsync(d) { return new Promise((resolve, reject) => pending.push({ d, resolve, reject })); } };
  const layer = new GraphLayerWebGPU({ edgeRenderingMode: 'line', edgeFastRendering: false });
  layer.device = { device: gpu, format: 'bgra8unorm', depthFormat: 'depth24plus' };
  layer.baseDepthStencil = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' };
  layer.resolveEdgeBindings = () => ({ layout: {} }); layer.getEdgeModule = () => ({}); layer.getEdgeWeightedModule = () => ({});
  return { layer, gpu, descriptors, pending };
}

test('WebGPU compiles only selected geometry and reuses each normal/AO/weighted pipeline', () => {
  const { layer, gpu, descriptors } = fixture();
  for (const mode of ['alpha', 'ao-depth']) for (const geometry of ['line', 'quad']) {
    const n = descriptors.length;
    layer.getEdgePipelinesForMode(mode, gpu, true, {}, 1, null, geometry);
    assert.equal(descriptors.length, n + 1);
    assert.equal(descriptors.at(-1).d.vertex.entryPoint, geometry === 'line' ? 'edgeVertex' : 'edgeQuadVertex');
    layer.getEdgePipelinesForMode(mode, gpu, true, {}, 1, null, geometry); assert.equal(descriptors.length, n + 1);
  }
  for (const geometry of ['line', 'quad']) {
    const n = descriptors.length;
    assert(layer.ensureWeightedPipelines(gpu, 'bgra8unorm', true, {}, geometry));
    assert.equal(descriptors.length, n + 1);
    assert(layer.ensureWeightedPipelines(gpu, 'bgra8unorm', true, {}, geometry)); assert.equal(descriptors.length, n + 1);
  }
  layer.ensureWeightedPipelines(gpu, 'rgba8unorm', true, {}, 'quad');
  assert.equal(layer.edgeWeightedPipeline, null); assert(layer.edgeWeightedQuadPipeline);
});

test('async prewarming surfaces failure, preserves a synchronous winner and rejects stale device generations', async () => {
  const { layer, gpu, pending } = fixture();
  const warm = layer.getEdgePipelinesForMode('alpha', gpu, true, {}, 1, null, 'quad', true);
  const sync = layer.getEdgePipelinesForMode('alpha', gpu, true, {}, 1, null, 'quad').quad;
  pending.shift().resolve({ async: true }); await warm;
  assert.equal(layer.getEdgePipelinesForMode('alpha', gpu, true, {}, 1, null, 'quad').quad, sync);
  const fail = layer.getEdgePipelinesForMode('alpha', gpu, true, {}, 1, null, 'line', true);
  pending.shift().reject(new Error('compiler rejected')); await assert.rejects(fail, /compiler rejected/);
  const stale = layer.getEdgePipelinesForMode('ao-depth', gpu, true, {}, 1, null, 'line', true);
  layer.destroy(); pending.shift().resolve({}); await assert.rejects(stale, /recreation or disposal/);
  assert.equal(layer.edgePipelineCache.size, 0);
});

test('weighted async completion cannot replace a newer format or variant', async () => {
  const { layer, gpu, pending } = fixture();
  const warm = layer.ensureWeightedPipelines(gpu, 'bgra8unorm', true, {}, 'quad', true);
  layer.ensureWeightedPipelines(gpu, 'rgba8unorm', true, {}, 'line');
  pending.shift().resolve({}); await assert.rejects(warm, /weighted configuration change/);
  assert.equal(layer.edgeWeightedQuadPipeline, null); assert(layer.edgeWeightedPipeline);
});

test('prewarm work is explicit, coalesced, sequential and bounded', async () => {
  const owner = {}, visited = []; let release;
  assert.deepEqual(normalizeEdgeGeometries(['quad', 'line']), ['line', 'quad']);
  assert.throws(() => normalizeEdgeGeometries(['line', 'quad', 'line'])); assert.throws(() => normalizeEdgeGeometries(['triangle']));
  const work = (g) => { visited.push(g); return new Promise((resolve) => { release = resolve; }); };
  const a = prewarmShaderJob(owner, ['line', 'quad'], 'config', work);
  assert.equal(prewarmShaderJob(owner, ['line', 'quad'], 'config', work), a);
  await assert.rejects(prewarmShaderJob(owner, ['quad'], 'config', work), /already running/);
  assert.deepEqual(visited, ['line']); release(); await new Promise(setImmediate);
  assert.deepEqual(visited, ['line', 'quad']); release(); await a; assert.equal(owner._shaderPrewarmJob, null);
  await assert.rejects(prewarmShaderJob(owner, ['line'], 'config', () => { throw new Error('bad shader'); }), /bad shader/);
  assert.equal(owner._shaderPrewarmJob, null);
});


test('WebGPU device loss invalidates an in-flight compiler result', async () => {
  globalThis.GPUBufferUsage ??= { UNIFORM: 1, COPY_DST: 2, VERTEX: 4, STORAGE: 8 };
  const { layer, gpu, pending } = fixture(); let lose;
  gpu.lost = new Promise((resolve) => { lose = resolve; });
  gpu.createBuffer = (d) => ({ getMappedRange: () => new ArrayBuffer(d.size), unmap() {}, destroy() {} });
  layer.initializeWebGPU(layer.device);
  const warm = layer.getEdgePipelinesForMode('alpha', gpu, true, {}, 1, null, 'line', true);
  lose({ reason: 'destroyed' }); await new Promise(setImmediate);
  pending.shift().resolve({}); await assert.rejects(warm, /recreation or disposal/);
  assert.equal(layer.edgePipelineCache.size, 0);
});
