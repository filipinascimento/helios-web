import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CpuLabelCandidateReducer } from '../src/labels/CpuLabelCandidateReducer.js';
import { LabelCanonicalSelector } from '../src/labels/LabelCanonicalSelector.js';
import {
  ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES,
  WebGpuLabelCandidateReducer,
  decodeWebGpuLabelCandidateReadback,
  reduceWebGpuLabelCandidatesReference,
  resolveWebGpuLabelReductionPlan,
} from '../src/labels/WebGpuLabelCandidateReducer.js';
import {
  LABEL_VALIDITY_FLAGS,
  computeLabelPackedPriority,
  labelStateSemanticBand,
  quantizeLabelFeatures,
} from '../src/labels/labelTypes.js';
import {
  WEBGPU_LABEL_CANDIDATE_SHADERS,
  WEBGPU_LABEL_OUTPUT_HEADER_BYTES,
  WEBGPU_LABEL_OUTPUT_STRIDE_BYTES,
} from '../src/labels/webgpuLabelCandidateShader.js';

const IDENTITY = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

test('state priority tiers dominate size and treat selected plus highlighted as selected', () => {
  assert.deepEqual([0, 1, 2, 4, 6, 8].map(labelStateSemanticBand), [0, 0, 2, 1, 2, 0]);
  for (const band of [1, 2]) {
    assert.ok(computeLabelPackedPriority({ semanticBand: band, densityBand: 0 })
      > computeLabelPackedPriority({ semanticBand: band - 1, areaBand: 255, visibilityBand: 255 }));
  }
  const { canonicalCandidates: result } = reduceWebGpuLabelCandidatesReference({
    viewport: { width: 600, height: 400 },
    config: { statePriority: true },
    candidates: [0, 4, 6].map((state, id) => ({
      id, state, anchorX: 100 + id * 100, anchorY: 100, screenRadiusPx: 100 / (id + 1),
    })),
  });
  const entries = Array.from(result.ids, (id, i) => ({ id, band: result.semanticBand[i], score: result.utilityBands[i] }));
  assert.deepEqual(entries.sort((a, b) => b.score - a.score).map(entry => entry.id), [2, 1, 0]);
});

function writeOutputRecords(buffer, records) {
  const view = new DataView(buffer.data);
  view.setUint32(0, records.length, true);
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    const offset = WEBGPU_LABEL_OUTPUT_HEADER_BYTES + index * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES;
    view.setUint32(offset, record.id, true);
    view.setUint32(offset + 4, record.identityEpoch ?? 1, true);
    view.setUint32(offset + 8, record.validityFlags ?? 11, true);
    view.setInt32(offset + 12, record.utilityBand, true);
    view.setFloat32(offset + 16, record.anchorX, true);
    view.setFloat32(offset + 20, record.anchorY, true);
    view.setFloat32(offset + 24, record.depth ?? 0, true);
    view.setFloat32(offset + 28, record.screenRadiusPx ?? 4, true);
    view.setUint32(offset + 32, record.areaBand ?? 5, true);
    view.setUint32(offset + 36, record.visibilityBand ?? 255, true);
    view.setUint32(offset + 40, record.densityBand ?? 0, true);
    view.setUint32(offset + 44, record.semanticBand ?? 0, true);
    view.setFloat32(offset + 48, record.worldX ?? 0, true);
    view.setFloat32(offset + 52, record.worldY ?? 0, true);
    view.setFloat32(offset + 56, record.worldZ ?? 0, true);
  }
}

class MockBuffer {
  constructor(device, descriptor) {
    this.device = device;
    this.label = descriptor.label;
    this.size = descriptor.size;
    this.usage = descriptor.usage;
    this.data = new ArrayBuffer(this.size);
    this.destroyed = false;
    this.mapState = descriptor.mappedAtCreation ? 'mapped' : 'unmapped';
  }

  mapAsync() {
    if (this.destroyed || this.mapState !== 'unmapped') return Promise.reject(new Error('Cannot map this buffer'));
    this.mapState = 'pending';
    const ready = this.device.deferMaps
      ? new Promise((resolve) => this.device.mapResolvers.push(resolve))
      : Promise.resolve();
    return ready.then(() => { this.mapState = 'mapped'; });
  }

  getMappedRange(offset = 0, size = this.size - offset) {
    assert.equal(this.mapState, 'mapped');
    if (offset === 0 && size === this.size) return this.data;
    return this.data.slice(offset, offset + size);
  }

  unmap() { this.mapState = 'unmapped'; }

  destroy() {
    this.destroyed = true;
  }
}

class MockGpuDevice {
  constructor({ deferMaps = false } = {}) {
    this.deferMaps = deferMaps;
    this.mapResolvers = [];
    this.buffers = [];
    this.bindGroupLayouts = [];
    this.bindGroups = [];
    this.computePipelines = [];
    this.passes = [];
    this.copies = [];
    this.clears = [];
    this.nextOutput = [];
    this.limits = { maxComputeWorkgroupsPerDimension: 65535 };
    this.queue = {
      writeBuffer: (buffer, offset, source) => {
        const bytes = source instanceof ArrayBuffer
          ? new Uint8Array(source)
          : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
        new Uint8Array(buffer.data, offset, bytes.byteLength).set(bytes);
      },
      submit: (commands) => {
        const output = this.buffers.find((buffer) => buffer.label === 'labels:candidates:output');
        if (output) writeOutputRecords(output, this.nextOutput);
        for (const command of commands) {
          for (const copy of command.copyOperations) {
            const bytes = new Uint8Array(copy.source.data, copy.sourceOffset, copy.size);
            new Uint8Array(copy.destination.data, copy.destinationOffset, copy.size).set(bytes);
          }
        }
      },
    };
  }

  createBuffer(descriptor) {
    const buffer = new MockBuffer(this, descriptor);
    this.buffers.push(buffer);
    return buffer;
  }

  createBindGroupLayout(descriptor) {
    const layout = { ...descriptor };
    this.bindGroupLayouts.push(layout);
    return layout;
  }

  createShaderModule(descriptor) {
    return { ...descriptor };
  }

  createPipelineLayout(descriptor) {
    return { ...descriptor };
  }

  createComputePipeline(descriptor) {
    const pipeline = { ...descriptor };
    this.computePipelines.push(pipeline);
    return pipeline;
  }

  createComputePipelineAsync(descriptor) {
    return Promise.resolve(this.createComputePipeline(descriptor));
  }

  createBindGroup(descriptor) {
    const bindGroup = { ...descriptor };
    this.bindGroups.push(bindGroup);
    return bindGroup;
  }

  createCommandEncoder(descriptor) {
    const device = this;
    const copyOperations = [];
    return {
      descriptor,
      copyOperations,
      beginComputePass(passDescriptor) {
        const pass = {
          label: passDescriptor.label,
          dispatch: null,
          setPipeline(pipeline) { this.pipeline = pipeline; },
          setBindGroup(index, bindGroup) { this.bindGroup = { index, bindGroup }; },
          dispatchWorkgroups(x, y, z) { this.dispatch = { x, y, z }; },
          end() { device.passes.push(this); },
        };
        return pass;
      },
      clearBuffer(buffer, offset, size) {
        device.clears.push([buffer.label, offset, size, device.passes.length]);
      },
      copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size) {
        assert.equal(source.mapState, 'unmapped');
        assert.equal(destination.mapState, 'unmapped');
        const operation = { source, sourceOffset, destination, destinationOffset, size };
        copyOperations.push(operation);
        device.copies.push(operation);
      },
      finish() { return this; },
    };
  }

  resolveMaps() {
    for (const resolve of this.mapResolvers.splice(0)) resolve();
  }
}

function renderResources(device, overrides = {}) {
  const activeIds = device.createBuffer({ label: 'borrowed:active-ids', size: 1024, usage: 128 });
  const positions = device.createBuffer({ label: 'borrowed:positions', size: 4096, usage: 128 });
  return {
    backend: 'webgpu',
    backendGeneration: 2,
    resourceGeneration: 3,
    frameRevision: 4,
    activeCount: 100,
    nodeCapacity: 256,
    activeIds: {
      resource: activeIds,
      resourceType: 'storage-buffer',
      version: 5,
      topologyVersion: 6,
      meta: { count: 100, topologyVersion: 6 },
    },
    positions: {
      targetResource: positions,
      targetResourceType: 'storage-buffer',
      targetVersion: 7,
      targetMeta: { count: 256 },
      sourceResource: null,
      sourceVersion: null,
      sourceMeta: null,
      interpolationEnabled: false,
      interpolationFactor: 1,
    },
    sizes: { mode: 'uniform', resource: null, uniformValue: 0.1, version: 8 },
    outlines: { mode: 'uniform', resource: null, uniformValue: 0, version: 9 },
    states: { mode: 'none', resource: null, version: null },
    visualStyle: {
      revision: 10,
      nodeSizeBase: 0,
      nodeSizeScale: 1,
      outlineWidthBase: 0,
      outlineWidthScale: 0,
      semanticZoomExponent: 0,
      stateSlotCount: 0,
      noStateScale: new Float32Array([1, 1, 1, 0]),
      stateScale: new Float32Array(0),
    },
    styleRevision: 10,
    viewport: { width: 800, height: 600, devicePixelRatio: 2 },
    camera: {
      mode: '3d',
      viewProjection: new Float32Array(IDENTITY),
      view: new Float32Array(IDENTITY),
      right: new Float32Array([1, 0, 0]),
    },
    ...overrides,
  };
}

function candidate(id, x, y, semanticBand = 0, radius = 4) {
  return {
    id,
    identityEpoch: 9,
    anchorX: x,
    anchorY: y,
    depth: id / 100,
    screenRadiusPx: radius,
    semanticBand,
    widthPx: 24,
    heightPx: 12,
    validityFlags: LABEL_VALIDITY_FLAGS.PROJECTED,
  };
}

test('dual-grid and global slot plan hard-caps every compact readback', () => {
  const plan = resolveWebGpuLabelReductionPlan({
    viewport: { width: 7680, height: 4320 },
    tileSizePx: 32,
    globalReservoirSize: 1000,
    maxReducedCandidates: 128,
  });
  assert.ok(plan.tileCellCount >= 1);
  assert.equal(plan.totalSlots, plan.tileCellCount * 2 + plan.globalReservoirSize);
  assert.ok(plan.totalSlots <= 128);
  assert.equal(
    plan.readbackBytes,
    WEBGPU_LABEL_OUTPUT_HEADER_BYTES + plan.totalSlots * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES,
  );

  const absolute = resolveWebGpuLabelReductionPlan({
    viewport: { width: 100000, height: 100000 },
    maxReducedCandidates: Number.MAX_SAFE_INTEGER,
  });
  assert.ok(absolute.totalSlots <= ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES);
});

test('reference reduction is permutation-independent with full stable-ID tie resolution', () => {
  const viewport = { width: 640, height: 360 };
  const inputs = [];
  for (let id = 0; id < 200; id += 1) {
    inputs.push(candidate(id, 8 + (id % 20) * 30, 8 + Math.floor(id / 20) * 30, id % 5, 2 + id % 7));
  }
  const request = {
    viewport,
    identityEpoch: 9,
    config: { maxReducedCandidates: 96, globalReservoirSize: 24, tileSizePx: 40 },
  };
  const first = reduceWebGpuLabelCandidatesReference({ ...request, candidates: inputs });
  const second = reduceWebGpuLabelCandidatesReference({ ...request, candidates: [...inputs].reverse() });
  assert.deepEqual(first.canonicalCandidates.ids, second.canonicalCandidates.ids);
  assert.deepEqual(
    Array.from(first.canonicalCandidates.utilityBands),
    Array.from(second.canonicalCandidates.utilityBands),
  );
  assert.ok(first.canonicalCandidates.count <= 96);

  const tied = reduceWebGpuLabelCandidatesReference({
    candidates: [candidate(5, 10, 10), candidate(2, 10, 10)],
    viewport,
    identityEpoch: 9,
    config: { maxReducedCandidates: 8, globalReservoirSize: 0, tileSizePx: 128 },
  });
  assert.deepEqual(tied.canonicalCandidates.ids, [2]);
});

test('reference feature bands and canonical selection conform to the CPU pipeline fixture', () => {
  const viewport = { width: 800, height: 200 };
  const inputs = Array.from({ length: 8 }, (_, id) => candidate(id, 50 + id * 90, 100, id, 3 + id));
  const gpuReference = reduceWebGpuLabelCandidatesReference({
    candidates: inputs,
    viewport,
    identityEpoch: 9,
    config: { maxReducedCandidates: 64, globalReservoirSize: 0, tileSizePx: 64 },
  });
  for (let index = 0; index < gpuReference.canonicalCandidates.count; index += 1) {
    const id = gpuReference.canonicalCandidates.ids[index];
    const input = inputs[id];
    const bands = quantizeLabelFeatures({
      projectedAreaPx2: Math.PI * input.screenRadiusPx ** 2,
      visibleFraction: 1,
      localDensity: 0,
      semanticBand: input.semanticBand,
    });
    assert.equal(gpuReference.canonicalCandidates.areaBand[index], bands.areaBand);
    assert.equal(gpuReference.canonicalCandidates.semanticBand[index], bands.semanticBand);
    assert.equal(
      gpuReference.canonicalCandidates.utilityBands[index],
      computeLabelPackedPriority(bands),
    );
  }

  const cpu = new CpuLabelCandidateReducer().reduce({
    candidates: inputs.map((input) => ({
      ...input,
      projectedAreaPx2: Math.PI * input.screenRadiusPx ** 2,
      visibleFraction: 1,
      localDensity: 0,
    })),
    viewport,
    identityEpoch: 9,
    config: {
      maxReducedCandidates: 64,
      globalReservoirSize: 0,
      perTileLimit: 1,
      tileSizePx: 64,
    },
  });
  const selector = new LabelCanonicalSelector();
  const gpuTarget = selector.select(gpuReference, { maxVisible: 8, viewport, collisionClearancePx: 0 });
  const cpuTarget = selector.select(cpu, { maxVisible: 8, viewport, collisionClearancePx: 0 });
  assert.deepEqual(gpuTarget.ids, cpuTarget.ids);
});

test('compact decoder removes duplicate slot winners and sorts independently of atomic emission order', () => {
  const records = [
    { id: 7, identityEpoch: 1, utilityBand: 100, anchorX: 70, anchorY: 10 },
    { id: 2, identityEpoch: 1, utilityBand: 200, anchorX: 20, anchorY: 10 },
    { id: 7, identityEpoch: 1, utilityBand: 100, anchorX: 70, anchorY: 10 },
    { id: 1, identityEpoch: 1, utilityBand: 200, anchorX: 10, anchorY: 10, worldX: -3, worldY: 2.5, worldZ: 4 },
  ];
  const buffer = { data: new ArrayBuffer(WEBGPU_LABEL_OUTPUT_HEADER_BYTES + records.length * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES) };
  writeOutputRecords(buffer, records);
  const decoded = decodeWebGpuLabelCandidateReadback(buffer.data, { outputCapacity: records.length });
  assert.deepEqual(decoded.columns.ids, [1, 2, 7]);
  assert.equal(decoded.duplicateCount, 1);
  assert.deepEqual(['worldX', 'worldY', 'worldZ'].map(key => decoded.columns.payloads[0][key]), [-3, 2.5, 4],
    'tracking receives the selected GPU position without a second readback');
});

test('shader uses score then full-ID atomics, dual grids, and bounded compact emission', () => {
  assert.match(WEBGPU_LABEL_CANDIDATE_SHADERS.score, /atomicMax\(&slots\.data\[slot\]\.score/);
  assert.match(WEBGPU_LABEL_CANDIDATE_SHADERS.score, /atomicMax\(&slots\.data\[slot\]\.invertedId, ~id/);
  assert.match(WEBGPU_LABEL_CANDIDATE_SHADERS.score, /gridSlots/);
  assert.match(WEBGPU_LABEL_CANDIDATE_SHADERS.score, /hashId/);
  assert.match(WEBGPU_LABEL_CANDIDATE_SHADERS.emit, /outputIndex >= params\.outputInfo\.z/);
  assert.doesNotMatch(WEBGPU_LABEL_CANDIDATE_SHADERS.score, /atomic<u64>/);
  for (const source of [
    WEBGPU_LABEL_CANDIDATE_SHADERS.score,
    WEBGPU_LABEL_CANDIDATE_SHADERS.emit,
  ]) {
    assert.doesNotMatch(source, /\b(?:var|let|const)\s+(?:discard|target)\b/);
  }
});

test('GPU adapter reads back only its hard-capped compact output and uses eight storages per pass', async () => {
  const device = new MockGpuDevice();
  const resources = renderResources(device);
  device.nextOutput = [
    { id: 9, identityEpoch: 3, utilityBand: 10, anchorX: 90, anchorY: 50 },
    { id: 2, identityEpoch: 3, utilityBand: 20, anchorX: 20, anchorY: 50 },
    { id: 9, identityEpoch: 3, utilityBand: 10, anchorX: 90, anchorY: 50 },
  ];
  const reducer = new WebGpuLabelCandidateReducer(device, {
    maxReducedCandidates: 64,
    globalReservoirSize: 8,
  });
  const semantic = device.createBuffer({ label: 'borrowed:semantic', size: 1024, usage: 128 });
  const result = await reducer.reduce({
    renderResources: resources,
    identityEpoch: 3,
    snapshotToken: { identityEpoch: 3, requestId: 7 },
    semanticPriority: { resource: semantic, version: 12, meta: { count: 256 } },
    isResourceSnapshotCurrent(token) {
      assert.equal(token.semanticVersion, 12);
      return false;
    },
  });
  assert.deepEqual(result.canonicalCandidates.ids, [2, 9]);
  assert.equal(result.reductionMetrics.duplicateMergeCount, 1);
  assert.equal(device.passes.length, 3);
  assert.deepEqual(
    device.passes.map((pass) => pass.label),
    ['labels:candidates:score', 'labels:candidates:id-tie', 'labels:candidates:emit'],
  );
  const slotBuffer = device.buffers.find((b) => b.label === 'labels:candidates:slots');
  assert.deepEqual(device.clears, [
    [slotBuffer.label, 0, slotBuffer.size, 0],
    ['labels:candidates:output', 0, WEBGPU_LABEL_OUTPUT_HEADER_BYTES, 0],
  ]);
  const [upload, readback] = device.copies;
  assert.equal(device.copies.length, 2);
  assert.equal(upload.source.label, 'labels:candidates:params-upload');
  assert.equal(upload.destination.label, 'labels:candidates:params');
  assert.equal(upload.size, 720);
  assert.equal(readback.source.label, 'labels:candidates:output');
  assert.notEqual(readback.source, resources.activeIds.resource);
  assert.notEqual(readback.source, resources.positions.targetResource);
  assert.equal(readback.size, result.reductionMetrics.readbackBytes);
  assert.equal(result.reductionMetrics.semanticSource, 'buffer');
  assert.equal(result.stale, true);
  assert.equal(result.staleReason, 'resource-generation-changed');
  for (const layout of device.bindGroupLayouts) {
    const storageCount = layout.entries.filter((entry) => entry.buffer.type !== 'uniform').length;
    assert.equal(storageCount, 8);
  }
  reducer.destroy();
});

test('GPU label staging is reused across refreshes and remaps correctly after either mapping fails', async () => {
  const device = new MockGpuDevice();
  const resources = renderResources(device);
  const reducer = new WebGpuLabelCandidateReducer(device);
  const request = { renderResources: resources, identityEpoch: 3 };
  device.nextOutput = [{ id: 7, identityEpoch: 3, utilityBand: 10, anchorX: 8, anchorY: 4 }];
  const first = await reducer.reduce(request);
  const initialBuffers = [...device.buffers];
  for (const label of ['labels:candidates:params-upload', 'labels:candidates:readback']) {
    const buffer = device.buffers.find(item => item.label === label);
    const map = buffer.mapAsync;
    buffer.mapAsync = () => Promise.reject(new Error('mapping failed'));
    await assert.rejects(reducer.reduce(request), /mapping failed/);
    buffer.mapAsync = map;
    device.nextOutput = [];
    const next = await reducer.reduce(request);
    assert.deepEqual(next.canonicalCandidates.ids, []);
  }
  assert.deepEqual(device.buffers, initialBuffers);
  assert.deepEqual(first.canonicalCandidates.ids, [7]);
  reducer.destroy();
  assert.ok(device.buffers.filter(b => b.label.startsWith('labels:candidates:')).every(b => b.destroyed));
});

test('GPU adapter enforces one in-flight reduction without timers', async () => {
  const device = new MockGpuDevice({ deferMaps: true });
  const reducer = new WebGpuLabelCandidateReducer(device, {
    maxReducedCandidates: 32,
    globalReservoirSize: 4,
  });
  const resources = renderResources(device);
  device.nextOutput = [{ id: 1, identityEpoch: 1, utilityBand: 10, anchorX: 10, anchorY: 10 }];
  const first = reducer.reduce({ renderResources: resources, identityEpoch: 1 });
  assert.equal(reducer.inFlightCount, 1);
  await assert.rejects(
    reducer.reduce({ renderResources: resources, identityEpoch: 1 }),
    /only one in-flight reduction/,
  );
  for (let turn = 0; turn < 10 && device.mapResolvers.length === 0; turn += 1) {
    await Promise.resolve();
  }
  assert.equal(device.mapResolvers.length, 2);
  device.resolveMaps();
  const result = await first;
  assert.equal(result.canonicalCandidates.count, 1);
  assert.equal(reducer.inFlightCount, 0);
  reducer.destroy();
});

test('GPU adapter rejects pipeline validation failures before command submission', async () => {
  const device = new MockGpuDevice();
  device.createComputePipelineAsync = async ({ label }) => {
    throw new Error(`validation failed for ${label}`);
  };
  const reducer = new WebGpuLabelCandidateReducer(device);
  await assert.rejects(
    reducer.reduce({ renderResources: renderResources(device), identityEpoch: 1 }),
    /validation failed for labels:candidates:score-pipeline/,
  );
  assert.equal(device.passes.length, 0);
  assert.equal(device.copies.length, 0);
  assert.equal(reducer.inFlightCount, 0);
  reducer.destroy();
});
