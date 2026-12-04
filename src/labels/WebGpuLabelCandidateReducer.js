import {
  LABEL_VALIDITY_FLAGS,
  compareCanonicalLabelCandidates,
  computeLabelPackedPriority,
  labelHandleKey,
  labelStateSemanticBand,
  normalizeLabelHandle,
  quantizeLabelFeatures,
} from './labelTypes.js';
import {
  WEBGPU_LABEL_CANDIDATE_SHADERS,
  WEBGPU_LABEL_MAX_STATE_SLOTS,
  WEBGPU_LABEL_OUTPUT_HEADER_BYTES,
  WEBGPU_LABEL_OUTPUT_STRIDE_BYTES,
  WEBGPU_LABEL_PARAMS_BYTES,
  WEBGPU_LABEL_WORKGROUP_SIZE,
} from './webgpuLabelCandidateShader.js';

export const ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES = 4096;
export const DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS = Object.freeze({
  tileSizePx: 64,
  globalReservoirSize: 128,
  maxReducedCandidates: 2048,
  minScreenRadiusPx: 0,
  semanticBand: 0,
  statePriority: false,
});

const GPU_USAGE_FALLBACK = Object.freeze({
  MAP_READ: 0x0001,
  MAP_WRITE: 0x0002,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
});

function gpuUsage(name) {
  return typeof GPUBufferUsage !== 'undefined' && Number.isFinite(GPUBufferUsage?.[name])
    ? GPUBufferUsage[name]
    : GPU_USAGE_FALLBACK[name];
}

function gpuMapMode(name) {
  return typeof GPUMapMode !== 'undefined' ? GPUMapMode[name] : (name === 'READ' ? 1 : 2);
}

function computeStage() {
  return typeof GPUShaderStage !== 'undefined' && Number.isFinite(GPUShaderStage?.COMPUTE)
    ? GPUShaderStage.COMPUTE
    : 4;
}

function boundedInteger(value, minimum, maximum, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(numeric)));
}

function finite(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function roundUp(value, alignment) {
  return Math.ceil(value / alignment) * alignment;
}

function normalizeViewport(viewport) {
  const result = Object.freeze({
    width: finite(viewport?.width, 0),
    height: finite(viewport?.height, 0),
    pixelRatio: Math.max(0, finite(viewport?.pixelRatio ?? viewport?.devicePixelRatio, 1)),
  });
  if (result.width <= 0 || result.height <= 0) {
    throw new RangeError('WebGPU label reduction requires a positive logical CSS viewport');
  }
  return result;
}

function hashId(value) {
  let result = Number(value) >>> 0;
  result ^= result >>> 16;
  result = Math.imul(result, 0x7feb352d) >>> 0;
  result ^= result >>> 15;
  result = Math.imul(result, 0x846ca68b) >>> 0;
  return (result ^ (result >>> 16)) >>> 0;
}

/**
 * Chooses a fixed dual-grid shape whose complete slot output fits the compact
 * readback cap. Increasing viewport size increases tile size, not JS/GPU state.
 */
export function resolveWebGpuLabelReductionPlan(options = {}) {
  const viewport = normalizeViewport(options.viewport);
  const maxReducedCandidates = boundedInteger(
    options.maxReducedCandidates,
    3,
    ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES,
    DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS.maxReducedCandidates,
  );
  const desiredGlobal = boundedInteger(
    options.globalReservoirSize,
    0,
    Math.max(0, maxReducedCandidates - 2),
    Math.min(DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS.globalReservoirSize, maxReducedCandidates - 2),
  );
  // Never let the screen-global reservoir crowd out both spatial grids.
  const globalReservoirSize = Math.min(desiredGlobal, Math.floor(maxReducedCandidates / 3));
  const gridBudget = maxReducedCandidates - globalReservoirSize;
  let tileSizePx = boundedInteger(
    options.tileSizePx,
    8,
    16384,
    DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS.tileSizePx,
  );
  const maxCellsPerGrid = Math.max(1, Math.floor(gridBudget / 2));
  tileSizePx = Math.max(
    tileSizePx,
    Math.ceil(Math.sqrt((viewport.width * viewport.height) / maxCellsPerGrid)),
  );
  let tilesX = Math.max(1, Math.ceil(viewport.width / tileSizePx));
  let tilesY = Math.max(1, Math.ceil(viewport.height / tileSizePx));
  while (tilesX * tilesY * 2 > gridBudget) {
    tileSizePx += Math.max(1, Math.ceil(tileSizePx * 0.25));
    tilesX = Math.max(1, Math.ceil(viewport.width / tileSizePx));
    tilesY = Math.max(1, Math.ceil(viewport.height / tileSizePx));
  }
  const tileCellCount = tilesX * tilesY;
  const totalSlots = tileCellCount * 2 + globalReservoirSize;
  const outputBytes = WEBGPU_LABEL_OUTPUT_HEADER_BYTES
    + totalSlots * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES;
  return Object.freeze({
    viewport,
    tileSizePx,
    tilesX,
    tilesY,
    tileCellCount,
    globalReservoirSize,
    totalSlots,
    maxReducedCandidates,
    outputCapacity: totalSlots,
    slotBytes: totalSlots * 8,
    outputBytes,
    readbackBytes: outputBytes,
  });
}

function recordComparator(left, right) {
  return compareCanonicalLabelCandidates(left, right)
    || left.anchorX - right.anchorX
    || left.anchorY - right.anchorY
    || left.depth - right.depth;
}

function columnsFromRecords(records) {
  const count = records.length;
  const ids = new Array(count);
  const identityEpochs = new Array(count);
  const anchorX = new Float64Array(count);
  const anchorY = new Float64Array(count);
  const depth = new Float64Array(count);
  const areaBand = new Uint16Array(count);
  const visibilityBand = new Uint16Array(count);
  const densityBand = new Uint16Array(count);
  const semanticBand = new Uint16Array(count);
  const validityFlags = new Uint32Array(count);
  const packedPriorities = new Int32Array(count);
  const utilityBands = new Int32Array(count);
  const widthPx = new Float64Array(count);
  const heightPx = new Float64Array(count);
  const payloads = new Array(count);
  for (let index = 0; index < count; index += 1) {
    const record = records[index];
    ids[index] = record.id;
    identityEpochs[index] = record.identityEpoch;
    anchorX[index] = record.anchorX;
    anchorY[index] = record.anchorY;
    depth[index] = record.depth;
    areaBand[index] = record.areaBand;
    visibilityBand[index] = record.visibilityBand;
    densityBand[index] = record.densityBand;
    semanticBand[index] = record.semanticBand;
    validityFlags[index] = record.validityFlags;
    packedPriorities[index] = record.utilityBand;
    utilityBands[index] = record.utilityBand;
    widthPx[index] = finite(record.widthPx, Number.NaN);
    heightPx[index] = finite(record.heightPx, Number.NaN);
    payloads[index] = record.payload ?? record;
  }
  return {
    count,
    ids,
    identityEpochs,
    anchorX,
    anchorY,
    depth,
    areaBand,
    visibilityBand,
    densityBand,
    semanticBand,
    validityFlags,
    packedPriorities,
    utilityBands,
    widthPx,
    heightPx,
    payloads,
  };
}

function dedupeAndSort(records, limit) {
  const byHandle = new Map();
  let duplicateCount = 0;
  for (const record of records) {
    const handle = normalizeLabelHandle(record.id, record.identityEpoch);
    if (!handle) continue;
    const normalized = { ...record, handle, packedPriority: record.utilityBand };
    const key = labelHandleKey(handle);
    const prior = byHandle.get(key);
    if (!prior || recordComparator(normalized, prior) < 0) byHandle.set(key, normalized);
    if (prior) duplicateCount += 1;
  }
  const sorted = [...byHandle.values()].sort(recordComparator).slice(0, limit);
  return { records: sorted, duplicateCount };
}

/** Decode and deterministically normalize the compact GPU output only. */
export function decodeWebGpuLabelCandidateReadback(buffer, options = {}) {
  const byteLength = buffer?.byteLength ?? 0;
  if (byteLength < WEBGPU_LABEL_OUTPUT_HEADER_BYTES) {
    return { records: [], columns: columnsFromRecords([]), rawCount: 0, duplicateCount: 0 };
  }
  const view = new DataView(buffer);
  const available = Math.floor(
    (byteLength - WEBGPU_LABEL_OUTPUT_HEADER_BYTES) / WEBGPU_LABEL_OUTPUT_STRIDE_BYTES,
  );
  const cap = Math.min(
    available,
    boundedInteger(options.outputCapacity, 0, ABSOLUTE_MAX_WEBGPU_LABEL_CANDIDATES, available),
  );
  const rawCount = Math.min(view.getUint32(0, true), cap);
  const records = [];
  for (let index = 0; index < rawCount; index += 1) {
    const offset = WEBGPU_LABEL_OUTPUT_HEADER_BYTES + index * WEBGPU_LABEL_OUTPUT_STRIDE_BYTES;
    const record = {
      id: view.getUint32(offset, true),
      identityEpoch: view.getUint32(offset + 4, true),
      validityFlags: view.getUint32(offset + 8, true),
      utilityBand: view.getInt32(offset + 12, true),
      anchorX: view.getFloat32(offset + 16, true),
      anchorY: view.getFloat32(offset + 20, true),
      depth: view.getFloat32(offset + 24, true),
      screenRadiusPx: view.getFloat32(offset + 28, true),
      areaBand: view.getUint32(offset + 32, true),
      visibilityBand: view.getUint32(offset + 36, true),
      densityBand: view.getUint32(offset + 40, true),
      semanticBand: view.getUint32(offset + 44, true),
      worldX: view.getFloat32(offset + 48, true),
      worldY: view.getFloat32(offset + 52, true),
      worldZ: view.getFloat32(offset + 56, true),
      widthPx: Number.NaN,
      heightPx: Number.NaN,
    };
    if (!Number.isFinite(record.anchorX) || !Number.isFinite(record.anchorY)) continue;
    records.push(record);
  }
  const normalized = dedupeAndSort(records, cap);
  return {
    records: normalized.records,
    columns: columnsFromRecords(normalized.records),
    rawCount,
    duplicateCount: normalized.duplicateCount,
  };
}

function tileSlotsFor(record, plan) {
  const tile = plan.tileSizePx;
  const x = Math.min(plan.tilesX - 1, Math.max(0, Math.floor(record.anchorX / tile)));
  const y = Math.min(plan.tilesY - 1, Math.max(0, Math.floor(record.anchorY / tile)));
  const shiftedX = Math.min(
    plan.tilesX - 1,
    Math.max(0, Math.floor((record.anchorX + tile * 0.5) / tile)),
  );
  const shiftedY = Math.min(
    plan.tilesY - 1,
    Math.max(0, Math.floor((record.anchorY + tile * 0.5) / tile)),
  );
  return [
    y * plan.tilesX + x,
    plan.tileCellCount + shiftedY * plan.tilesX + shiftedX,
  ];
}

function betterRecord(candidate, incumbent) {
  if (!incumbent) return true;
  if (candidate.utilityBand !== incumbent.utilityBand) {
    return candidate.utilityBand > incumbent.utilityBand;
  }
  return (candidate.id >>> 0) < (incumbent.id >>> 0);
}

/**
 * Device-free mirror of shader membership. It is a conformance oracle, not a
 * production fallback and never reads Helios/WASM buffers.
 */
export function reduceWebGpuLabelCandidatesReference(request = {}) {
  const config = { ...DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS, ...(request.config ?? {}) };
  const plan = resolveWebGpuLabelReductionPlan({ ...config, viewport: request.viewport });
  const fallbackEpoch = request.identityEpoch ?? request.snapshotToken?.identityEpoch ?? 0;
  const slots = new Array(plan.totalSlots).fill(null);
  let eligibleCount = 0;
  for (const source of request.candidates ?? []) {
    const id = Number(source?.handle?.id ?? source?.id);
    const identityEpoch = source?.handle?.identityEpoch ?? source?.identityEpoch ?? fallbackEpoch;
    const anchorX = Number(source?.anchorX);
    const anchorY = Number(source?.anchorY);
    const radius = Number(source?.screenRadiusPx ?? source?.radiusPx);
    const validityFlags = Number(source?.validityFlags ?? 0) >>> 0;
    if (!Number.isInteger(id) || id < 0 || id > 0xffffffff) continue;
    if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY) || !Number.isFinite(radius)) continue;
    if ((validityFlags & LABEL_VALIDITY_FLAGS.HARD_INVALID) !== 0) continue;
    if (anchorX < 0 || anchorX > plan.viewport.width || anchorY < 0 || anchorY > plan.viewport.height) continue;
    if (radius < Math.max(0, finite(config.minScreenRadiusPx, 0))) continue;
    const bands = quantizeLabelFeatures({
      projectedAreaPx2: Math.PI * radius * radius,
      visibleFraction: 1,
      localDensity: 0,
      semanticBand: config.statePriority === true
        ? labelStateSemanticBand(source.state)
        : source.semanticBand ?? source.semanticPriority ?? config.semanticBand,
    });
    const utilityBand = computeLabelPackedPriority(bands);
    const record = {
      id: id >>> 0,
      identityEpoch,
      anchorX,
      anchorY,
      depth: finite(source.depth, 0),
      screenRadiusPx: radius,
      validityFlags: LABEL_VALIDITY_FLAGS.PROJECTED
        | LABEL_VALIDITY_FLAGS.ANCHOR_IN_VIEWPORT
        | LABEL_VALIDITY_FLAGS.VISIBLE,
      ...bands,
      utilityBand,
      packedPriority: utilityBand,
      widthPx: source.widthPx,
      heightPx: source.heightPx,
      payload: source.payload ?? source,
    };
    for (const slot of tileSlotsFor(record, plan)) {
      if (betterRecord(record, slots[slot])) slots[slot] = record;
    }
    if (plan.globalReservoirSize > 0) {
      const slot = plan.tileCellCount * 2 + hashId(record.id) % plan.globalReservoirSize;
      if (betterRecord(record, slots[slot])) slots[slot] = record;
    }
    eligibleCount += 1;
  }
  const normalized = dedupeAndSort(slots.filter(Boolean), plan.outputCapacity);
  return {
    canonicalCandidates: columnsFromRecords(normalized.records),
    snapshotToken: request.snapshotToken ?? null,
    viewport: plan.viewport,
    reductionMetrics: {
      backend: 'webgpu-reference',
      scannedCount: request.candidates?.length ?? 0,
      eligibleCount,
      rawSlotWinnerCount: slots.filter(Boolean).length,
      candidateCount: normalized.records.length,
      duplicateMergeCount: normalized.duplicateCount,
      maxReducedCandidates: plan.maxReducedCandidates,
      tileSizePx: plan.tileSizePx,
      dualGrid: true,
      globalReservoirSize: plan.globalReservoirSize,
      readbackBytes: plan.readbackBytes,
    },
  };
}

function resourceToken(resources, semanticPriority = null) {
  return Object.freeze({
    backend: resources.backend,
    backendGeneration: resources.backendGeneration,
    resourceGeneration: resources.resourceGeneration,
    frameRevision: resources.frameRevision,
    topologyVersion: resources.activeIds?.topologyVersion ?? resources.activeIds?.meta?.topologyVersion,
    activeIdsVersion: resources.activeIds?.version,
    positionVersion: resources.positions?.targetVersion,
    sourceVersion: resources.positions?.sourceVersion,
    sizeVersion: resources.sizes?.version,
    outlineVersion: resources.outlines?.version,
    stateVersion: resources.states?.version,
    styleRevision: resources.styleRevision,
    semanticVersion: semanticPriority?.version ?? null,
  });
}

function validateResources(resources) {
  if (!resources || resources.backend !== 'webgpu') {
    throw new TypeError('WebGpuLabelCandidateReducer requires a WebGPU label render-resource snapshot');
  }
  if (resources.activeCount > 0 && !resources.activeIds?.resource) {
    throw new Error('WebGPU label resources are missing the active-ID storage buffer');
  }
  if (resources.activeCount > 0 && !resources.positions?.targetResource) {
    throw new Error('WebGPU label resources are missing the target-position storage buffer');
  }
  if (!resources.camera?.viewProjection || resources.camera.viewProjection.length < 16) {
    throw new Error('WebGPU label resources are missing a complete camera matrix');
  }
}

function emptyResult(request, resources, plan) {
  return {
    canonicalCandidates: columnsFromRecords([]),
    snapshotToken: request.snapshotToken ?? null,
    viewport: plan.viewport,
    resourceToken: resourceToken(resources, request.semanticPriority),
    reductionMetrics: {
      backend: 'webgpu',
      scannedCount: 0,
      candidateCount: 0,
      maxReducedCandidates: plan.maxReducedCandidates,
      dualGrid: true,
      globalReservoirSize: plan.globalReservoirSize,
      readbackBytes: 0,
      inFlightLimit: 1,
    },
  };
}

/**
 * Bounded WebGPU projection/reduction/readback spike. The raw GPUDevice is
 * injected; borrowed graph buffers remain owned by the renderer.
 */
export class WebGpuLabelCandidateReducer {
  constructor(device, options = {}) {
    this.device = device?.device ?? device ?? null;
    this.options = { ...DEFAULT_WEBGPU_LABEL_REDUCER_OPTIONS, ...options };
    this._inFlight = null;
    this._buffers = new Map();
    this._pipelines = null;
    this._pipelinePromise = null;
    this._destroyed = false;
  }

  get inFlightCount() {
    return this._inFlight ? 1 : 0;
  }

  reduce(request = {}) {
    if (this._destroyed) return Promise.reject(new Error('WebGpuLabelCandidateReducer is destroyed'));
    if (this._inFlight) {
      return Promise.reject(new Error('WebGpuLabelCandidateReducer permits only one in-flight reduction'));
    }
    const work = this._reduce(request);
    this._inFlight = work;
    return work.finally(() => {
      if (this._inFlight === work) this._inFlight = null;
    });
  }

  async _reduce(request) {
    const resources = request.renderResources ?? request.resources;
    validateResources(resources);
    const options = { ...this.options, ...(request.config ?? {}) };
    const plan = resolveWebGpuLabelReductionPlan({ ...options, viewport: resources.viewport });
    if (resources.activeCount <= 0) return emptyResult(request, resources, plan);
    if (!this.device?.createBuffer || !this.device?.createCommandEncoder || !this.device?.queue) {
      throw new Error('A raw initialized GPUDevice is required for WebGPU label reduction');
    }
    if (!this._pipelines) await this._ensurePipelines();
    const dispatch = this._resolveDispatch(resources.activeCount);
    const buffers = this._ensureWorkingBuffers(plan);
    if (
      request.semanticPriority?.resource
      && Number.isFinite(request.semanticPriority?.meta?.count)
      && request.semanticPriority.meta.count < resources.nodeCapacity
    ) {
      throw new RangeError('Semantic-priority buffer does not cover the node-ID address space');
    }
    const semanticResource = request.semanticPriority?.resource
      ?? request.semanticResource
      ?? buffers.dummy;

    const target = resources.positions.targetResource;
    const source = resources.positions.interpolationEnabled && resources.positions.sourceResource
      ? resources.positions.sourceResource
      : target;
    const sizes = resources.sizes?.mode === 'buffer' && resources.sizes.resource
      ? resources.sizes.resource
      : buffers.dummy;
    const outlines = resources.outlines?.mode === 'buffer' && resources.outlines.resource
      ? resources.outlines.resource
      : buffers.dummy;
    const states = resources.states?.resource ?? buffers.dummy;
    const scoreBindGroup = this.device.createBindGroup({
      label: 'labels:candidates:score-bind-group',
      layout: this._pipelines.scoreLayout,
      entries: [
        buffers.params,
        resources.activeIds.resource,
        target,
        source,
        sizes,
        outlines,
        semanticResource,
        states,
        buffers.slots,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const emitBindGroup = this.device.createBindGroup({
      label: 'labels:candidates:emit-bind-group',
      layout: this._pipelines.emitLayout,
      entries: [
        buffers.params,
        target,
        source,
        sizes,
        outlines,
        semanticResource,
        states,
        buffers.slots,
        buffers.output,
      ].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });

    const upload = buffers.paramsUpload;
    // A failed submission may leave the reusable upload unmapped on a retry.
    if (upload.mapState === 'unmapped') await upload.mapAsync(gpuMapMode('WRITE'));
    try {
      this._writeParams(upload.getMappedRange(), resources, plan, options, request, dispatch);
    } finally {
      upload.unmap();
    }

    const encoder = this.device.createCommandEncoder({ label: 'labels:candidates:reduce' });
    encoder.copyBufferToBuffer(buffers.paramsUpload, 0, buffers.params, 0, WEBGPU_LABEL_PARAMS_BYTES);
    encoder.clearBuffer(buffers.slots, 0, plan.slotBytes);
    encoder.clearBuffer(buffers.output, 0, WEBGPU_LABEL_OUTPUT_HEADER_BYTES);
    this._encodeReduction(encoder, {
      resources, options, plan, dispatch, buffers, scoreBindGroup, emitBindGroup,
      inputBuffers: [buffers.params, resources.activeIds.resource, target, source, sizes, outlines, semanticResource, states],
    });
    encoder.copyBufferToBuffer(buffers.output, 0, buffers.readback, 0, plan.outputBytes);
    this.device.queue.submit([encoder.finish()]);
    // One reduction owns both staging buffers until both mappings have settled.
    const mappings = await Promise.allSettled([
      buffers.readback.mapAsync(gpuMapMode('READ'), 0, plan.outputBytes),
      upload.mapAsync(gpuMapMode('WRITE')),
    ]);
    let decoded;
    try {
      for (const mapping of mappings) {
        if (mapping.status === 'rejected') throw mapping.reason;
      }
      decoded = decodeWebGpuLabelCandidateReadback(buffers.readback.getMappedRange(0, plan.outputBytes), {
        outputCapacity: plan.outputCapacity,
      });
    } finally {
      if (buffers.readback.mapState === 'mapped') buffers.readback.unmap();
    }
    const capturedResourceToken = resourceToken(resources, request.semanticPriority);
    const stale = typeof request.isResourceSnapshotCurrent === 'function'
      && request.isResourceSnapshotCurrent(capturedResourceToken) !== true;
    return {
      canonicalCandidates: decoded.columns,
      snapshotToken: request.snapshotToken ?? null,
      viewport: plan.viewport,
      resourceToken: capturedResourceToken,
      stale,
      staleReason: stale ? 'resource-generation-changed' : null,
      reductionMetrics: {
        backend: 'webgpu',
        scannedCount: resources.activeCount,
        rawSlotWinnerCount: decoded.rawCount,
        duplicateMergeCount: decoded.duplicateCount,
        candidateCount: decoded.columns.count,
        maxReducedCandidates: plan.maxReducedCandidates,
        tileSizePx: plan.tileSizePx,
        tileCountPerGrid: plan.tileCellCount,
        dualGrid: true,
        globalReservoirSize: plan.globalReservoirSize,
        readbackBytes: plan.readbackBytes,
        storageBuffersPerPass: 8,
        inFlightLimit: 1,
        stateStyleSupported: true,
        outlineSupported: true,
        interpolationSupported: true,
        semanticSource: semanticResource === buffers.dummy ? 'uniform' : 'buffer',
        densitySource: 'constant-zero-spike',
        visibilitySource: 'projection-only-spike',
        ...this._getBackendMetrics(),
      },
    };
  }

  _getBackendMetrics() { return {}; }

  _getShaderSources() { return WEBGPU_LABEL_CANDIDATE_SHADERS; }

  _encodeReduction(encoder, { dispatch, plan, scoreBindGroup, emitBindGroup }) {
    const runPass = (label, pipeline, bindGroup, x, y = 1) => {
      const pass = encoder.beginComputePass({ label });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(x, y, 1);
      pass.end();
    };
    runPass('labels:candidates:score', this._pipelines.score, scoreBindGroup, dispatch.x, dispatch.y);
    runPass('labels:candidates:id-tie', this._pipelines.id, scoreBindGroup, dispatch.x, dispatch.y);
    runPass(
      'labels:candidates:emit',
      this._pipelines.emit,
      emitBindGroup,
      Math.ceil(plan.totalSlots / WEBGPU_LABEL_WORKGROUP_SIZE),
    );
  }

  _resolveDispatch(activeCount) {
    const max = Math.max(1, Math.floor(
      this.device?.limits?.maxComputeWorkgroupsPerDimension ?? 65535,
    ));
    const groups = Math.ceil(activeCount / WEBGPU_LABEL_WORKGROUP_SIZE);
    const x = Math.min(max, groups);
    const y = Math.ceil(groups / x);
    if (y > max) throw new RangeError('Active node count exceeds the bounded WebGPU dispatch grid');
    return { x, y, stride: x * WEBGPU_LABEL_WORKGROUP_SIZE };
  }

  _writeParams(buffer, resources, plan, options, request, dispatch) {
    const floats = new Float32Array(buffer);
    const uints = new Uint32Array(buffer);
    floats.set(resources.camera.viewProjection, 0);
    const right = resources.camera.right ?? [1, 0, 0];
    floats.set([finite(right[0], 1), finite(right[1], 0), finite(right[2], 0), 0], 16);
    floats.set([
      plan.viewport.width,
      plan.viewport.height,
      Math.max(0, finite(options.minScreenRadiusPx, 0)),
      resources.positions.interpolationEnabled
        ? Math.min(1, Math.max(0, finite(resources.positions.interpolationFactor, 1)))
        : 1,
    ], 20);
    const style = resources.visualStyle ?? {};
    floats.set([
      finite(style.nodeSizeBase, 0),
      finite(style.nodeSizeScale, 1),
      finite(style.outlineWidthBase, 0),
      finite(style.outlineWidthScale, 0),
    ], 24);
    const semanticExponent = Math.max(0, finite(style.semanticZoomExponent, 0));
    const zoom2d = Math.max(1e-3, Math.abs(finite(resources.camera.view?.[0], 1)));
    const semanticScale = resources.camera.mode === '2d' && semanticExponent > 0
      ? 1 / Math.pow(zoom2d, semanticExponent)
      : 1;
    floats.set([
      finite(resources.sizes?.uniformValue, 0),
      finite(resources.outlines?.uniformValue, 0),
      Math.min(255, Math.max(0, finite(options.semanticBand, 0))),
      semanticScale,
    ], 28);
    uints.set([
      resources.activeCount >>> 0,
      resources.nodeCapacity >>> 0,
      (resources.positions.sourceMeta?.count ?? resources.nodeCapacity) >>> 0,
      (request.identityEpoch ?? request.snapshotToken?.identityEpoch ?? 0) >>> 0,
    ], 32);
    uints.set([
      plan.tilesX,
      plan.tilesY,
      plan.tileSizePx,
      plan.tileCellCount,
    ], 36);
    uints.set([
      plan.globalReservoirSize,
      plan.totalSlots,
      plan.outputCapacity,
      dispatch.stride,
    ], 40);
    let flags = 0;
    if (resources.sizes?.mode === 'buffer' && resources.sizes.resource) flags |= 1;
    if (resources.outlines?.mode === 'buffer' && resources.outlines.resource) flags |= 2;
    if (resources.positions.interpolationEnabled && resources.positions.sourceResource) flags |= 4;
    if (request.semanticPriority?.resource || request.semanticResource) flags |= 8;
    if (resources.states?.resource) flags |= 16;
    if (options.statePriority === true) flags |= 32;
    const stateSlotCount = Math.min(
      WEBGPU_LABEL_MAX_STATE_SLOTS,
      Math.max(0, Math.floor(finite(style.stateSlotCount, 0))),
    );
    uints.set([flags, stateSlotCount, 0, 0], 44);
    const noState = style.noStateScale ?? [1, 1, 1, 0];
    floats.set([
      finite(noState[0], 1),
      finite(noState[1], 1),
      finite(noState[2], 1),
      finite(noState[3], 0),
    ], 48);
    for (let slot = 0; slot < WEBGPU_LABEL_MAX_STATE_SLOTS; slot += 1) {
      const offset = 52 + slot * 4;
      floats[offset] = finite(style.stateScale?.[slot * 4], 1);
      floats[offset + 1] = finite(style.stateScale?.[slot * 4 + 1], 1);
      floats[offset + 2] = finite(style.stateScale?.[slot * 4 + 2], 1);
      floats[offset + 3] = finite(style.stateScale?.[slot * 4 + 3], 0);
    }
  }

  _ensurePipelines() {
    if (this._pipelines) return Promise.resolve(this._pipelines);
    if (this._pipelinePromise) return this._pipelinePromise;
    const stage = computeStage();
    const shaders = this._getShaderSources();
    const scoreEntries = Array.from({ length: 9 }, (_, binding) => ({
      binding,
      visibility: stage,
      buffer: { type: binding === 0 ? 'uniform' : binding === 8 ? 'storage' : 'read-only-storage' },
    }));
    const emitEntries = Array.from({ length: 9 }, (_, binding) => ({
      binding,
      visibility: stage,
      buffer: { type: binding === 0 ? 'uniform' : binding >= 7 ? 'storage' : 'read-only-storage' },
    }));
    const scoreLayout = this.device.createBindGroupLayout({
      label: 'labels:candidates:score-layout',
      entries: scoreEntries,
    });
    const emitLayout = this.device.createBindGroupLayout({
      label: 'labels:candidates:emit-layout',
      entries: emitEntries,
    });
    const scoreModule = this.device.createShaderModule({
      label: 'labels:candidates:score-shader',
      code: shaders.score,
    });
    const emitModule = this.device.createShaderModule({
      label: 'labels:candidates:emit-shader',
      code: shaders.emit,
    });
    const scorePipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [scoreLayout] });
    const emitPipelineLayout = this.device.createPipelineLayout({ bindGroupLayouts: [emitLayout] });
    this._pipelinePromise = Promise.all([
      this.device.createComputePipelineAsync({
        label: 'labels:candidates:score-pipeline',
        layout: scorePipelineLayout,
        compute: { module: scoreModule, entryPoint: 'scorePass' },
      }),
      this.device.createComputePipelineAsync({
        label: 'labels:candidates:id-pipeline',
        layout: scorePipelineLayout,
        compute: { module: scoreModule, entryPoint: 'idPass' },
      }),
      this.device.createComputePipelineAsync({
        label: 'labels:candidates:emit-pipeline',
        layout: emitPipelineLayout,
        compute: { module: emitModule, entryPoint: 'emitPass' },
      }),
    ]).then(([scorePipeline, idPipeline, emitPipeline]) => {
      if (this._destroyed) throw new Error('WebGpuLabelCandidateReducer is destroyed');
      this._pipelines = {
        scoreLayout,
        emitLayout,
        score: scorePipeline,
        id: idPipeline,
        emit: emitPipeline,
      };
      return this._pipelines;
    }).finally(() => {
      this._pipelinePromise = null;
    });
    return this._pipelinePromise;
  }

  _ensureBuffer(name, size, usage, mappedAtCreation = false) {
    const required = roundUp(Math.max(4, size), 4);
    const cached = this._buffers.get(name);
    if (cached && cached.size >= required && cached.usage === usage) return cached.buffer;
    cached?.buffer?.destroy?.();
    const buffer = this.device.createBuffer({
      label: `labels:candidates:${name}`,
      size: required,
      usage,
      mappedAtCreation,
    });
    this._buffers.set(name, { buffer, size: required, usage });
    return buffer;
  }

  _ensureWorkingBuffers(plan) {
    return {
      paramsUpload: this._ensureBuffer(
        'params-upload', WEBGPU_LABEL_PARAMS_BYTES, gpuUsage('MAP_WRITE') | gpuUsage('COPY_SRC'), true,
      ),
      params: this._ensureBuffer(
        'params',
        WEBGPU_LABEL_PARAMS_BYTES,
        gpuUsage('UNIFORM') | gpuUsage('COPY_DST'),
      ),
      slots: this._ensureBuffer(
        'slots',
        plan.slotBytes,
        gpuUsage('STORAGE') | gpuUsage('COPY_DST'),
      ),
      output: this._ensureBuffer(
        'output',
        plan.outputBytes,
        gpuUsage('STORAGE') | gpuUsage('COPY_SRC') | gpuUsage('COPY_DST'),
      ),
      readback: this._ensureBuffer(
        'readback',
        plan.outputBytes,
        gpuUsage('MAP_READ') | gpuUsage('COPY_DST'),
      ),
      dummy: this._ensureBuffer(
        'dummy',
        16,
        gpuUsage('STORAGE') | gpuUsage('COPY_DST'),
      ),
    };
  }

  destroy() {
    this._destroyed = true;
    for (const entry of this._buffers.values()) entry.buffer?.destroy?.();
    this._buffers.clear();
    this._pipelines = null;
    this._pipelinePromise = null;
    this.device = null;
  }
}

export default WebGpuLabelCandidateReducer;
