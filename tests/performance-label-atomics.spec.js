import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyExperiment } from '../scripts/performance/experiments.mjs';

test('experimental label atomics preserve ties, state priority and interpolation @webgpu', async ({ page }) => {
  test.setTimeout(90_000);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'helios-label-oracle-'));
  let score;
  try {
    await fs.cp('src/labels', path.join(directory, 'src/labels'), { recursive: true });
    await fs.writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
    await applyExperiment(directory, 'label-atomics');
    const module = await import(pathToFileURL(path.join(directory, 'src/labels/webgpuLabelCandidateShader.js')));
    score = module.WEBGPU_LABEL_CANDIDATE_SHADERS.score;
  } finally { await fs.rm(directory, { recursive: true, force: true }); }
  await page.goto('/tests/fixtures/blank.html');
  const result = await page.evaluate(async (candidateScore) => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const { WebGpuLabelCandidateReducer } = await import('/src/labels/WebGpuLabelCandidateReducer.js');
    const errors = [];
    device.addEventListener('uncapturederror', event => errors.push(event.error.message));
    const original = device.createShaderModule;
    const baseline = new WebGpuLabelCandidateReducer(device);
    const candidate = new WebGpuLabelCandidateReducer(device);
    const buffers = [];
    const buffer = values => {
      const b = device.createBuffer({ size: values.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
      new Uint8Array(b.getMappedRange()).set(new Uint8Array(values.buffer)); b.unmap(); buffers.push(b); return b;
    };
    const count = 4096;
    const idValues = Uint32Array.from({ length: count }, (_, i) => i);
    const positionValues = new Float32Array(count * 3);
    const sourceValues = new Float32Array(count * 3);
    const stateValues = new Uint32Array(count);
    const sizeValues = new Float32Array(count).fill(0.02);
    const ids = buffer(idValues), positions = buffer(positionValues), sources = buffer(sourceValues);
    const states = buffer(stateValues), sizes = buffer(sizeValues);
    const identity = new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    const stateScale = new Float32Array([1,1,1,0, 1,1,1,0, 1,1,1,0, 1,1,1,1]);
    const meta = components => ({ count, components, byteLength: count * components * 4, topologyVersion: 1 });
    const resources = {
      backend: 'webgpu', backendGeneration: 1, resourceGeneration: 1, frameRevision: 1,
      activeCount: count, nodeCapacity: count,
      addressing: { activeIds: 'instance-index-to-node-id', nodeResources: 'node-id' },
      activeIds: { resource: ids, resourceType: 'storage-buffer', count, version: 1, topologyVersion: 1, meta: meta(1) },
      positions: { targetResource: positions, targetResourceType: 'storage-buffer', targetVersion: 1, targetMeta: meta(3),
        sourceResource: sources, sourceVersion: 1, sourceMeta: meta(3), interpolationEnabled: false, interpolationFactor: 1 },
      sizes: { mode: 'buffer', resource: sizes, version: 1, meta: meta(1) },
      outlines: { mode: 'uniform', resource: null, uniformValue: 0, version: 1 },
      states: { mode: 'buffer', resource: states, version: 1, meta: meta(1) },
      visualStyle: { revision: 1, nodeSizeBase: 0, nodeSizeScale: 1, outlineWidthBase: 0, outlineWidthScale: 0,
        semanticZoomExponent: 0, stateSlotCount: 4, noStateScale: new Float32Array([1,1,1,0]), stateScale },
      styleRevision: 1, viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      camera: { mode: '3d', projectionType: 'orthographic', viewProjection: identity, view: identity, right: new Float32Array([1,0,0]) },
    };
    const rows = [];
    const canonical = reduction => Object.fromEntries(Object.entries(reduction.canonicalCandidates)
      .filter(([, value]) => ArrayBuffer.isView(value) || Array.isArray(value)).map(([key, value]) => [key, Array.from(value)]));
    try {
      for (const name of ['ties', 'reverse-ties', 'selected-discard', 'discard-selected', 'highlight', 'varying-sizes', 'all-discarded', 'ties-after-empty', 'dual-grid-interpolation']) {
        for (let i = 0; i < count; i++) idValues[i] = name === 'ties' ? i : count - 1 - i;
        stateValues.fill(0); sizeValues.fill(0.02);
        if (name === 'selected-discard') { stateValues[0] = 8; stateValues[1] = 4; stateValues[2000] = 2; stateValues[3000] = 2; }
        if (name === 'discard-selected') { stateValues[0] = 4; stateValues[2000] = 2 | 8; stateValues[3000] = 2; }
        if (name === 'highlight') { stateValues[0] = 8; stateValues[1] = 4; stateValues[2000] = 4; }
        if (name === 'varying-sizes') { sizeValues[3500] = 0.9; sizeValues[4000] = 0.9; }
        if (name === 'all-discarded') stateValues.fill(8);
        if (name === 'dual-grid-interpolation') {
          for (let i = 0; i < count; i++) {
            positionValues[i * 3] = (i % 64) / 32 - 0.98;
            positionValues[i * 3 + 1] = Math.floor(i / 64) / 32 - 0.98;
            positionValues[i * 3 + 2] = i % 19 === 0 ? 3 : 0;
            sourceValues[i * 3] = -positionValues[i * 3];
            sourceValues[i * 3 + 1] = positionValues[i * 3 + 1] * 0.5;
            stateValues[i] = i % 29 === 0 ? 8 : i % 17 === 0 ? 2 : i % 23 === 0 ? 4 : 0;
          }
          resources.positions.interpolationEnabled = true; resources.positions.interpolationFactor = 0.6;
        }
        for (const [target, value] of [[ids,idValues],[states,stateValues],[sizes,sizeValues],[positions,positionValues],[sources,sourceValues]]) device.queue.writeBuffer(target, 0, value);
        resources.frameRevision++;
        const request = { renderResources: resources, identityEpoch: 2147483650,
          config: { statePriority: true, tileSizePx: 48, globalReservoirSize: name === 'dual-grid-interpolation' ? 480 : 0, maxReducedCandidates: 2880 } };
        const expected = canonical(await baseline.reduce(request));
        device.createShaderModule = function (descriptor) {
          return original.call(this, { ...descriptor, code: descriptor.code.includes('fn submitScore(') ? candidateScore : descriptor.code });
        };
        for (let repeat = 0; repeat < 6; repeat++) {
          const actual = canonical(await candidate.reduce(request));
          rows.push({ name, repeat, equal: JSON.stringify(actual) === JSON.stringify(expected), ids: actual.ids });
        }
        device.createShaderModule = original;
      }
      await device.queue.onSubmittedWorkDone();
      return { rows, errors };
    } finally {
      device.createShaderModule = original; baseline.destroy(); candidate.destroy();
      buffers.forEach(b => b.destroy()); device.destroy();
    }
  }, score);
  test.skip(result == null, 'WebGPU unavailable');
  expect(result.errors).toEqual([]);
  expect(result.rows.every(row => row.equal)).toBe(true);
  for (const [name, id] of [['ties', 0], ['reverse-ties', 0], ['selected-discard', 2000], ['discard-selected', 3000], ['highlight', 1], ['varying-sizes', 3500], ['ties-after-empty', 0]]) {
    for (const row of result.rows.filter(row => row.name === name)) expect(row.ids).toEqual([id]);
  }
  for (const row of result.rows.filter(row => row.name === 'all-discarded')) expect(row.ids).toEqual([]);
  expect(result.rows.find(row => row.name === 'dual-grid-interpolation').ids.length).toBeGreaterThan(50);
});
