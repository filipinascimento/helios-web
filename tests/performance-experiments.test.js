import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { applyExperiment, replaceExactly } from '../scripts/performance/experiments.mjs';
import { EdgeFrameCache, edgeFrameShaders } from '../scripts/performance/experiments/edge-frames.js';
import { createGraphWebGPUSources } from '../src/rendering/engine/shaders/graphWebGPU.js';
import { parseOptions, comparePair } from '../scripts/performance/core.mjs';

test('experiments refuse source drift, unsupported backends and unknown modes', () => {
  assert.throws(() => replaceExactly('x', 'y', 'z'), /source drift/);
  for (const args of [['--experiment', 'missing'], ['--experiment', 'edge-frames', '--renderer', 'webgl'], ['--edgeGeometry', 'points']]) assert.throws(() => parseOptions(args));
  assert.equal(parseOptions(['--experiment', 'discard-vertex', '--renderer', 'webgl', '--edgeGeometry', 'line']).edgeGeometry, 'line');
  assert.ok(parseOptions(['--renderer', 'webgl']).cases.every(name => !name.startsWith('labelKernel')));
  assert.throws(() => parseOptions(['--renderer', 'webgl', '--cases', 'labelKernel2d']), /require WebGPU/);
});

test('all prototypes apply only to isolated source snapshots', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'helios-experiment-test-'));
  try {
    for (const name of ['discard-vertex', 'edge-frames', 'label-atomics']) {
      const dir = path.join(tmp, name); await fs.cp('src', path.join(dir, 'src'), { recursive: true });
      await applyExperiment(dir, name);
      const file = name === 'label-atomics' ? 'src/labels/webgpuLabelCandidateShader.js' : name === 'edge-frames' ? 'src/rendering/engine/GraphLayerWebGPU.js' : 'src/rendering/engine/shaders/graphWebGPU.js';
      const original = await fs.readFile(file, 'utf8'), actual = await fs.readFile(path.join(dir, file), 'utf8');
      assert.equal(actual === original, name === 'discard-vertex' && original.includes('var rejected: EdgeVertexOutput;'));
    }
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('discard transforms are idempotent on enabled sources and reject partial transforms', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'helios-discard-transform-'));
  try {
    await fs.cp('src', path.join(tmp, 'src'), { recursive: true });
    await applyExperiment(tmp, 'discard-vertex');
    const file = path.join(tmp, 'src/rendering/engine/shaders/graphWebGL.js');
    const first = await fs.readFile(file, 'utf8');
    await applyExperiment(tmp, 'discard-vertex');
    assert.equal(await fs.readFile(file, 'utf8'), first);
    await fs.writeFile(file, first.replace('if (discardFlag != 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }', ''));
    await assert.rejects(applyExperiment(tmp, 'discard-vertex'), /partial early-discard/);
  } finally { await fs.rm(tmp, { recursive: true, force: true }); }
});

test('edge-frame prototype preserves endpoint state code and both vertex entry points across variants', () => {
  for (const mode of ['2d', '3d']) for (const trim of [false, true]) for (const fastPath of [false, true]) {
    const sources = createGraphWebGPUSources(4, { edge: { cameraMode: mode, trim, widthClampToNodeDiameter: trim, fastPath, positionInterpolation: true, shading: true } });
    const { draw, compute } = edgeFrameShaders(sources.EDGE_WEIGHTED_WGSL);
    assert.match(draw, /fn edgeVertex\(/); assert.match(draw, /fn edgeQuadVertex\(/);
    assert.match(compute, /fn prepareEdgeFrames\(/); assert.match(compute, /startPosFrom/);
    assert.match(draw, /experimentFrames.data\[input.instance/);
    assert.match(compute, /arrayLength\(&experimentFrames.data\) \/ 3u/);
  }
});

test('GPU label traces must match before a timing comparison is accepted', () => {
  const a = { status: 'ok', contract: { labelKernel: true, frames: 1 }, raw: { labelKernelTrace: [{ hash: 1, count: 8 }] }, metrics: { renderIntervalMs: { p95: 1 }, cpuSubmissionMs: { p50: 1 }, completedWindowMsPerFrame: 1 } };
  const b = structuredClone(a); b.raw.labelKernelTrace[0].hash = 2;
  assert.equal(comparePair(a, b).comparable, false);
});

test('edge-frame storage retains capacity, binds the active range and rejects a full binding budget', () => {
  const priorStage = globalThis.GPUShaderStage, priorUsage = globalThis.GPUBufferUsage;
  globalThis.GPUShaderStage = { VERTEX: 1, COMPUTE: 4 };
  globalThis.GPUBufferUsage = { STORAGE: 128 };
  const buffers = [], groups = [], submissions = [], dispatches = [];
  const device = {
    limits: { maxStorageBuffersPerShaderStage: 10, maxStorageBufferBindingSize: 1000000, maxComputeWorkgroupsPerDimension: 65535 },
    createBindGroupLayout: descriptor => descriptor,
    createPipelineLayout: descriptor => descriptor,
    createShaderModule: descriptor => descriptor,
    createComputePipeline: descriptor => descriptor,
    createBuffer: descriptor => { const b = { ...descriptor, destroyed: 0, destroy() { this.destroyed++; } }; buffers.push(b); return b; },
    createBindGroup: descriptor => { groups.push(descriptor); return descriptor; },
    createCommandEncoder: () => ({ beginComputePass: () => ({ setPipeline() {}, setBindGroup() {},
      dispatchWorkgroups: (...args) => dispatches.push(args), end() {} }), finish: () => ({}) }),
    queue: { submit: commands => submissions.push(commands) },
  };
  const layer = { getEdgeVariantKey: () => 'test', resolveEdgeBindings: () => ({ specs: [{ type: 'uniform' }, { type: 'read-only-storage' }], layout: {} }), edgeBindGroup: {} };
  try {
    const cache = new EdgeFrameCache(device);
    const shader = createGraphWebGPUSources().EDGE_WGSL;
    cache.register(layer, true, {}, shader);
    cache.prepare(layer, true, {}, 1000);
    cache.prepare(layer, true, {}, 1000);
    assert.equal(buffers.length, 1); assert.equal(groups.length, 2);
    assert.equal(buffers[0].size, 48000);
    cache.prepare(layer, true, {}, 500);
    assert.equal(buffers.length, 1); assert.equal(groups.at(-1).entries[0].resource.size, 24000);
    cache.prepare(layer, true, {}, 2000);
    assert.equal(buffers.length, 2); assert.equal(buffers[0].destroyed, 1);
    assert.equal(cache.capacity, 96000); assert.equal(submissions.length, 4);
    assert.deepEqual(dispatches, [[16, 1], [16, 1], [8, 1], [32, 1]]);
    assert.throws(() => cache.prepare(layer, true, {}, 100000), /storage binding limit/);
    cache.destroy(); assert.equal(buffers[1].destroyed, 1);
    const full = new EdgeFrameCache(device);
    assert.throws(() => full.register({ ...layer,
      resolveEdgeBindings: () => ({ specs: Array.from({ length: 10 }, () => ({ type: 'read-only-storage' })), layout: {} }),
    }, true, {}, shader), /needs 11 storage bindings/);
  } finally {
    if (priorStage === undefined) delete globalThis.GPUShaderStage; else globalThis.GPUShaderStage = priorStage;
    if (priorUsage === undefined) delete globalThis.GPUBufferUsage; else globalThis.GPUBufferUsage = priorUsage;
  }
});
