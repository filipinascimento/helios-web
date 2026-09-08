import assert from 'node:assert/strict';
import test from 'node:test';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { GraphLayerWebGL } from '../src/rendering/engine/GraphLayerWebGL.js';

function cameraUniforms() {
  return {
    mode: '2d',
    projectionType: 'orthographic',
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    view: new Float32Array([
      2, 0, 0, 0,
      0, 2, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    position: [1, 2, 3],
    up: [0, 1, 0],
    right: [1, 0, 0],
    viewport: { width: 640, height: 360, devicePixelRatio: 2 },
  };
}

function currentNodes(overrides = {}) {
  return {
    count: 2,
    capacity: 8,
    states: new Uint32Array(8),
    sizes: new Float32Array(8),
    outlineWidths: new Float32Array(8),
    versions: {
      topology: 3,
      indices: 4,
      positions: 5,
      sizes: 6,
      states: 7,
      outlineWidths: 8,
    },
    ...overrides,
  };
}

test('WebGPU label resources describe the exact active render inputs and logical viewport', () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  layer.size = { width: 320, height: 180, devicePixelRatio: 1 };
  const resources = {
    ids: { name: 'ids' },
    target: { name: 'target' },
    source: { name: 'source' },
    sizes: { name: 'sizes' },
    states: { name: 'states' },
    outlines: { name: 'outlines' },
  };
  layer.nodeBuffersGpu = {
    indices: { buffer: resources.ids },
    positions: { buffer: resources.target },
    positionsFrom: { buffer: resources.source },
    sizes: { buffer: resources.sizes },
    states: { buffer: resources.states },
    outlineWidths: { buffer: resources.outlines },
  };
  layer.setPositionInterpolationState({
    enabled: true,
    factor: 0.5,
    sourceVersion: 12,
    sourceCount: 8,
  });

  layer._captureLabelRenderResources({
    nodes: currentNodes(),
    nodeVariant: { sizeBuffer: true, outlineWidthBuffer: true },
    visualConfig: { node: { size: { mode: 'buffer' }, outline: { mode: 'buffer' } } },
    cameraUniforms: cameraUniforms(),
    context: { width: 1280, height: 720 },
    frame: { timestamp: 25 },
  });

  const snapshot = layer.getLabelRenderResources();
  assert.equal(snapshot.backend, 'webgpu');
  assert.equal(snapshot.backendGeneration, 1);
  assert.equal(snapshot.resourceGeneration, 1);
  assert.equal(snapshot.activeCount, 2);
  assert.equal(snapshot.nodeCapacity, 8);
  assert.deepEqual(snapshot.addressing, {
    activeIds: 'instance-index-to-node-id',
    nodeResources: 'node-id',
  });
  assert.equal(snapshot.activeIds.resource, resources.ids);
  assert.equal(snapshot.activeIds.version, 4);
  assert.equal(snapshot.positions.targetResource, resources.target);
  assert.equal(snapshot.positions.targetVersion, 5);
  assert.equal(snapshot.positions.sourceResource, resources.source);
  assert.equal(snapshot.positions.sourceVersion, 12);
  assert.equal(snapshot.positions.interpolationEnabled, true);
  assert.equal(snapshot.positions.interpolationFactor, 0.5);
  assert.equal(snapshot.sizes.mode, 'buffer');
  assert.equal(snapshot.sizes.resource, resources.sizes);
  assert.equal(snapshot.outlines.resource, resources.outlines);
  assert.equal(snapshot.states.resource, resources.states);
  assert.equal(snapshot.visualStyle.revision, 1);
  assert.equal(snapshot.styleRevision, snapshot.visualStyle.revision);
  assert.deepEqual(snapshot.viewport, {
    width: 640,
    height: 360,
    devicePixelRatio: 2,
    rasterX: 0,
    rasterY: 0,
    rasterWidth: 1280,
    rasterHeight: 720,
  });
  assert.deepEqual(snapshot.camera.position, [1, 2, 3]);
  assert.equal(snapshot.frameTimestamp, 25);
});

test('WebGPU label resources omit inactive cached optionals and version style/resource changes', () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  const target = { name: 'target' };
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: target },
    positionsFrom: { buffer: { name: 'stale-source' } },
    sizes: { buffer: { name: 'stale-sizes' } },
    states: { buffer: { name: 'stale-states' } },
    outlineWidths: { buffer: { name: 'stale-outlines' } },
  };
  layer.setPositionInterpolationState({ enabled: true, factor: 0.25, sourceVersion: 2, sourceCount: 8 });
  const nodes = currentNodes();
  layer._captureLabelRenderResources({
    nodes,
    nodeVariant: { sizeBuffer: true, outlineWidthBuffer: true },
    visualConfig: { node: { size: { mode: 'buffer' }, outline: { mode: 'buffer' } } },
  });
  const first = layer.getLabelRenderResources();

  layer.setPositionInterpolationState({ enabled: false });
  layer._captureLabelRenderResources({
    nodes: currentNodes({ states: null, sizes: null, outlineWidths: null }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: {
      node: {
        size: { mode: 'uniform', value: 11 },
        outline: { mode: 'uniform', value: 2 },
      },
    },
  });
  const second = layer.getLabelRenderResources();

  assert.equal(second.positions.sourceResource, null);
  assert.equal(second.positions.sourceVersion, null);
  assert.equal(second.positions.interpolationEnabled, false);
  assert.equal(second.sizes.mode, 'uniform');
  assert.equal(second.sizes.resource, null);
  assert.equal(second.sizes.uniformValue, 11);
  assert.equal(second.outlines.mode, 'uniform');
  assert.equal(second.outlines.resource, null);
  assert.equal(second.outlines.uniformValue, 2);
  assert.equal(second.states.mode, 'none');
  assert.equal(second.states.resource, null);
  assert.ok(second.visualStyle.revision > first.visualStyle.revision);
  assert.ok(second.resourceGeneration > first.resourceGeneration);
  assert.equal(second.frameRevision, first.frameRevision + 1);
});

test('label resource versions normalize unknown active-index revisions to topology', () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'positions' } },
  };
  layer._captureLabelRenderResources({
    nodes: currentNodes({
      versions: {
        topology: 9,
        indices: Number.NaN,
        positions: 10,
        sizes: 0,
        states: 0,
        outlineWidths: 0,
      },
      readPositionsById: (_ids, options) => ({ positions: options.out, version: 10 }),
    }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
  });

  assert.equal(layer.getLabelRenderResources().activeIds.version, 9);
  assert.equal(layer._labelRenderedPositionProvider.activeIdsVersion, 9);
  assert.equal(
    layer._areSparsePositionProvidersStructurallyCompatible(
      layer._labelRenderedPositionProvider,
      layer._labelRenderedPositionProvider,
    ),
    true,
  );
});

test('label resources expose the renderer-effective neutral no-state scale when styling is disabled', () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'positions' } },
    states: { buffer: { name: 'states' } },
  };
  layer.setNodeNoStateStyle({
    sizeMul: 7,
    opacityMul: 0.25,
    outlineMul: 5,
    discard: true,
  });
  layer.nodeNoStateStyleEnabled = false;

  layer._captureLabelRenderResources({
    nodes: currentNodes({ sizes: null, outlineWidths: null }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: {
      node: {
        size: { mode: 'uniform', value: 11 },
        outline: { mode: 'uniform', value: 2 },
      },
    },
  });

  const snapshot = layer.getLabelRenderResources();
  assert.equal(snapshot.visualStyle.noStateStyleEnabled, false);
  assert.deepEqual(snapshot.visualStyle.noStateScale, [1, 1, 1, 0]);
  assert.deepEqual(Array.from(layer.nodeNoStateScale), [7, 0.25, 5, 1]);
});

test('WebGL label resources expose current active IDs/state texture metadata with backend parity', () => {
  const layer = new GraphLayerWebGL();
  layer._beginLabelBackendGeneration('webgl2');
  layer.gl = {
    MAX_TEXTURE_SIZE: 0x0D33,
    getParameter(value) {
      return value === this.MAX_TEXTURE_SIZE ? 16 : 0;
    },
  };
  const resources = {
    ids: { name: 'ids' },
    target: { name: 'target' },
    source: { name: 'source' },
    sizes: { name: 'sizes' },
    states: { name: 'states' },
    outlines: { name: 'outlines' },
  };
  layer.nodeIdBuffer = resources.ids;
  layer.bufferMeta.nodeIds = { version: 4, count: 2, byteLength: 8 };
  layer._activeNodePositionTexture = resources.target;
  layer.nodeTextures.positionsFrom = resources.source;
  layer.nodeTextures.sizes = resources.sizes;
  layer.nodeTextures.states = resources.states;
  layer.nodeTextures.outlineWidths = resources.outlines;
  layer.textureMeta.nodePositions = { version: 5, count: 8, byteLength: 96 };
  layer.textureMeta.nodePositionsFrom = { version: 12, count: 8, byteLength: 96 };
  layer.textureMeta.nodeSizes = { version: 6, count: 8, byteLength: 32 };
  layer.textureMeta.nodeStates = { version: 7, count: 8, byteLength: 32 };
  layer.textureMeta.nodeOutlineWidths = { version: 8, count: 8, byteLength: 32 };
  layer.setPositionInterpolationState({
    enabled: true,
    factor: 0.75,
    sourceVersion: 12,
    sourceCount: 8,
    sourceView: new Float32Array(24),
  });

  layer._captureLabelRenderResources({
    nodes: currentNodes(),
    nodeVariant: { sizeBuffer: true, outlineWidthBuffer: true },
    cameraUniforms: cameraUniforms(),
    context: { viewport: new Int32Array([4, 8, 1280, 720]) },
    frame: { timestamp: 50 },
    sizeUniformValue: 8,
    outlineUniformValue: 0,
  });

  const snapshot = layer.getLabelRenderResources();
  assert.equal(snapshot.backend, 'webgl2');
  assert.equal(snapshot.activeIds.resource, resources.ids);
  assert.equal(snapshot.activeIds.resourceType, 'vertex-buffer');
  assert.equal(snapshot.activeIds.meta.version, 4);
  assert.equal(snapshot.positions.targetResource, resources.target);
  assert.equal(snapshot.positions.sourceResource, resources.source);
  assert.equal(snapshot.positions.interpolationFactor, 0.75);
  assert.equal(snapshot.sizes.resourceType, 'texture');
  assert.equal(snapshot.states.resource, resources.states);
  assert.equal(snapshot.states.meta.count, 8);
  assert.equal(snapshot.states.meta.width, 8);
  assert.equal(snapshot.states.meta.height, 1);
  assert.equal(snapshot.viewport.rasterX, 4);
  assert.equal(snapshot.viewport.rasterY, 8);

  const shared = layer.getSharedSparseResources();
  assert.equal(shared.buffers.nodeIds, resources.ids);
  assert.equal(shared.bufferMeta.nodeIds.version, 4);
  assert.equal(shared.textures.nodeStates, resources.states);
  assert.equal(shared.textureMeta.nodeStates.version, 7);
  assert.equal(shared.textures.nodePositions, resources.target);
});

test('WebGL label resources never expose stale optional textures or inactive ID buffers', () => {
  const layer = new GraphLayerWebGL();
  layer._beginLabelBackendGeneration('webgl2');
  layer.nodeIdBuffer = { name: 'ids' };
  layer._activeNodePositionTexture = { name: 'target' };
  layer.nodeTextures.positionsFrom = { name: 'stale-source' };
  layer.nodeTextures.sizes = { name: 'stale-sizes' };
  layer.nodeTextures.states = { name: 'stale-states' };
  layer.nodeTextures.outlineWidths = { name: 'stale-outlines' };
  layer.setPositionInterpolationState({ enabled: false });

  layer._captureLabelRenderResources({
    nodes: currentNodes({ count: 0, states: null, sizes: null, outlineWidths: null }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    sizeUniformValue: 9,
    outlineUniformValue: 1,
  });

  const snapshot = layer.getLabelRenderResources();
  assert.equal(snapshot.activeCount, 0);
  assert.equal(snapshot.activeIds.resource, null);
  assert.equal(snapshot.positions.targetResource, null);
  assert.equal(snapshot.positions.sourceResource, null);
  assert.equal(snapshot.sizes.resource, null);
  assert.equal(snapshot.outlines.resource, null);
  assert.equal(snapshot.states.resource, null);
  const shared = layer.getSharedSparseResources();
  assert.equal(shared.buffers.nodeIds, null);
  assert.equal(shared.textures.nodeStates, null);
});

test('sparse rendered-position snapshots match source-target interpolation at factors 0, 0.5, and 1', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  const targetPositions = new Float32Array([
    10, 20, 30,
    20, 30, 40,
    30, 40, 50,
    40, 50, 60,
  ]);
  const sourcePositions = new Float32Array([
    0, 0, 0,
    2, 4, 6,
    10, 20, 30,
    4, 8, 12,
  ]);
  let bufferAccessCount = 0;
  const active = new Set([0, 2, 3]);
  const network = {
    withBufferAccess(fn) {
      bufferAccessCount += 1;
      return fn();
    },
    getNodeAttributeBuffer() {
      return { view: targetPositions, version: 55 };
    },
    hasNodeIndices(ids) {
      return Array.from(ids, (id) => active.has(id));
    },
  };
  const readPositionsById = layer._createNetworkSparsePositionReader(network, 'positions');
  const readActiveMask = layer._createSparseActiveMaskReader(network);
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'target' } },
    positionsFrom: { buffer: { name: 'source' } },
    sizes: { buffer: { name: 'sizes' } },
    states: { buffer: { name: 'states' } },
  };
  const ids = new Uint32Array([2, 0, 1, 99]);
  const expectations = new Map([
    [0, [10, 20, 30, 0, 0, 0]],
    [0.5, [20, 30, 40, 5, 10, 15]],
    [1, [30, 40, 50, 10, 20, 30]],
  ]);

  for (const [factor, expected] of expectations) {
    layer.setPositionInterpolationState({
      enabled: true,
      factor,
      sourceVersion: 54,
      sourceCount: 4,
      sourceView: sourcePositions,
    });
    layer._captureLabelRenderResources({
      nodes: currentNodes({
        capacity: 4,
        readPositionsById,
        readActiveMask,
        sparseReadbackMode: 'network-sparse',
      }),
      nodeVariant: { sizeBuffer: true, outlineWidthBuffer: false },
      visualConfig: { node: { size: { mode: 'buffer' }, outline: { mode: 'uniform', value: 0 } } },
    });

    const capabilities = layer.getRenderedPositionSnapshotCapabilities();
    assert.equal(capabilities.supported, true);
    assert.equal(capabilities.exactInterpolation, true);
    assert.equal(capabilities.maxIds, 4096);
    const result = await layer.snapshotRenderedNodePositionsById(ids);
    assert.equal(result.supported, true);
    assert.equal(result.validCount, 2);
    assert.deepEqual(Array.from(result.valid), [1, 1, 0, 0]);
    assert.deepEqual(Array.from(result.positions.slice(0, 6)), expected);
    assert.deepEqual(Array.from(result.positions.slice(6)), [0, 0, 0, 0, 0, 0]);
    assert.equal(result.positionVersion, 55);
    assert.equal(result.interpolationFactor, factor);
    assert.equal(result.source, 'network-sparse');
    assert.equal(result.stale, false);
  }
  assert.equal(bufferAccessCount, expectations.size);
});

test('WebGL sparse rendered-position provider has the same bounded interpolation semantics', async () => {
  const layer = new GraphLayerWebGL();
  layer._beginLabelBackendGeneration('webgl2');
  const targetPositions = new Float32Array([
    4, 8, 12,
    8, 12, 16,
  ]);
  const sourcePositions = new Float32Array([
    0, 0, 0,
    4, 4, 4,
  ]);
  const network = {
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({ view: targetPositions, version: 9 }),
    hasNodeIndices: (ids) => Array.from(ids, (id) => id < 2),
  };
  layer.nodeIdBuffer = { name: 'ids' };
  layer._activeNodePositionTexture = { name: 'target' };
  layer.nodeTextures.positionsFrom = { name: 'source' };
  layer.nodeTextures.sizes = { name: 'sizes' };
  layer.nodeTextures.states = { name: 'states' };
  layer.setPositionInterpolationState({
    enabled: true,
    factor: 0.5,
    sourceVersion: 8,
    sourceCount: 2,
    sourceView: sourcePositions,
  });
  const readPositionsById = layer._createNetworkSparsePositionReader(network, 'positions');
  layer._captureLabelRenderResources({
    nodes: currentNodes({
      count: 2,
      capacity: 2,
      readPositionsById,
      readPositionsByIdSync: readPositionsById,
      readActiveMask: layer._createSparseActiveMaskReader(network),
      sparseReadbackMode: 'network-sparse',
    }),
    nodeVariant: { sizeBuffer: true, outlineWidthBuffer: false },
    sizeUniformValue: 8,
    outlineUniformValue: 0,
  });

  const result = await layer.snapshotRenderedNodePositionsById([1, 0]);
  assert.equal(result.supported, true);
  assert.equal(result.backend, 'webgl2');
  assert.deepEqual(Array.from(result.valid), [1, 1]);
  assert.deepEqual(Array.from(result.positions), [6, 8, 10, 2, 4, 6]);
  const synchronous = layer.snapshotRenderedNodePositionsByIdSync([1, 0]);
  assert.equal(synchronous.supported, true);
  assert.equal(synchronous.backend, 'webgl2');
  assert.deepEqual(Array.from(synchronous.valid), [1, 1]);
  assert.deepEqual(Array.from(synchronous.positions), [6, 8, 10, 2, 4, 6]);
});

test('sparse rendered-position snapshots reject unbounded requests before reading positions', async () => {
  const layer = new GraphLayerWebGPU();
  let reads = 0;
  layer._beginLabelBackendGeneration('webgpu');
  layer.nodeBuffersGpu = {
    indices: { buffer: {} },
    positions: { buffer: {} },
  };
  layer._captureLabelRenderResources({
    nodes: currentNodes({
      readPositionsById() {
        reads += 1;
        return new Float32Array(0);
      },
      sparseReadbackMode: 'probe',
    }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
  });

  await assert.rejects(
    layer.snapshotRenderedNodePositionsById(new Uint32Array(4097)),
    /capped at 4096/,
  );
  assert.equal(reads, 0);
});

test('sparse rendered-position capabilities reject interpolation without a readable source', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  layer.nodeBuffersGpu = {
    indices: { buffer: {} },
    positions: { buffer: { name: 'target' } },
    positionsFrom: { buffer: { name: 'gpu-only-source' } },
  };
  layer.setPositionInterpolationState({
    enabled: true,
    factor: 0.5,
    sourceVersion: 1,
    sourceCount: 2,
    sourceView: null,
  });
  layer._captureLabelRenderResources({
    nodes: currentNodes({
      count: 2,
      capacity: 2,
      readPositionsById: (_ids, options) => ({ positions: options.out, version: 2 }),
      sparseReadbackMode: 'gpu-probe',
    }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
  });

  assert.deepEqual(layer.getRenderedPositionSnapshotCapabilities(), {
    supported: false,
    backend: 'webgpu',
    maxIds: 4096,
    exactInterpolation: false,
    targetSource: 'gpu-probe',
    readbackMode: 'gpu-probe',
    reason: 'interpolation-source-unavailable',
  });
  const result = await layer.snapshotRenderedNodePositionsById([0]);
  assert.equal(result.supported, false);
  assert.equal(result.reason, 'interpolation-source-unavailable');
});

test('sparse rendered-position readback accepts bounded frame drift when structural generations match', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  const buffers = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'positions' } },
  };
  layer.nodeBuffersGpu = buffers;
  let releaseRead;
  let markStarted;
  const readGate = new Promise((resolve) => { releaseRead = resolve; });
  const started = new Promise((resolve) => { markStarted = resolve; });
  const delayedReader = (_ids, options) => {
    markStarted();
    return readGate.then(() => {
      options.out.set([1, 2, 3], 0);
      return { positions: options.out, version: 5, source: 'delayed-sparse' };
    });
  };
  const capture = (positionVersion, reader) => layer._captureLabelRenderResources({
    nodes: currentNodes({
      count: 1,
      capacity: 1,
      states: null,
      sizes: null,
      outlineWidths: null,
      readPositionsById: reader,
      sparseReadbackMode: 'delayed-sparse',
      versions: {
        topology: 3,
        indices: 4,
        positions: positionVersion,
        sizes: 0,
        states: 0,
        outlineWidths: 0,
      },
    }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
  });

  capture(5, delayedReader);
  const pending = layer.snapshotRenderedNodePositionsById([0]);
  await started;
  capture(6, (_ids, options) => ({ positions: options.out, version: 6 }));
  releaseRead();
  const result = await pending;

  assert.equal(result.supported, true);
  assert.equal(result.positionVersion, 5);
  assert.equal(result.stale, false);
  assert.equal(result.staleReason, null);
  assert.deepEqual(Array.from(result.positions), [1, 2, 3]);
});

test('display tracking sparse reads do not wait behind canonical sampling', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'positions' } },
  };
  let releaseCanonical;
  let trackingStarted;
  const canonicalGate = new Promise((resolve) => { releaseCanonical = resolve; });
  const trackingStart = new Promise((resolve) => { trackingStarted = resolve; });
  layer._captureLabelRenderResources({
    nodes: currentNodes({
      count: 2,
      capacity: 2,
      readPositionsById: (ids, options) => {
        if (ids[0] === 0) {
          return canonicalGate.then(() => {
            options.out.set([0, 0, 0]);
            return { positions: options.out, version: 1, source: 'canonical-lane' };
          });
        }
        trackingStarted();
        options.out.set([1, 2, 3]);
        return { positions: options.out, version: 1, source: 'tracking-lane' };
      },
      sparseReadbackMode: 'two-lane-probe',
    }),
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
  });

  const canonical = layer.snapshotRenderedNodePositionsById([0]);
  const tracking = layer.snapshotRenderedNodePositionsById([1], {
    priority: 'display-tracking',
  });
  await trackingStart;
  const trackingResult = await tracking;
  assert.deepEqual(Array.from(trackingResult.positions), [1, 2, 3]);
  releaseCanonical();
  await canonical;
});

test('queued display tracking reads capture the current provider when their lane starts', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  let releaseLane;
  const laneGate = new Promise((resolve) => { releaseLane = resolve; });
  layer._labelDisplayTrackingSnapshotChain = laneGate;

  const capture = (bufferName, value, version) => {
    layer.nodeBuffersGpu = {
      indices: { buffer: { name: 'ids' } },
      positions: { buffer: { name: bufferName } },
    };
    layer._captureLabelRenderResources({
      nodes: currentNodes({
        count: 1,
        capacity: 1,
        readPositionsById: (_ids, options) => {
          options.out.set(value);
          return { positions: options.out, version, source: bufferName };
        },
        sparseReadbackMode: 'queued-provider-probe',
        versions: {
          topology: 3,
          indices: 4,
          positions: version,
          sizes: 0,
          states: 0,
          outlineWidths: 0,
        },
      }),
      nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
      visualConfig: { node: { size: { mode: 'uniform', value: 1 }, outline: { mode: 'uniform', value: 0 } } },
    });
  };

  capture('positions-a', [1, 2, 3], 5);
  const pending = layer.snapshotRenderedNodePositionsById([0], {
    priority: 'display-tracking',
  });
  capture('positions-b', [4, 5, 6], 6);
  releaseLane();

  const result = await pending;
  assert.equal(result.supported, true);
  assert.equal(result.positionVersion, 6);
  assert.deepEqual(Array.from(result.positions), [4, 5, 6]);
});

test('GPU position delegates feed the graph-layer provider through their bounded sparse API', async () => {
  const layer = new GraphLayerWebGPU();
  const gpuBuffer = { name: 'delegate-positions' };
  const network = { nodeCount: 2 };
  let sparseCalls = 0;
  let cpuViewCalls = 0;
  const delegate = {
    _context: { network },
    version: 7,
    ensureSynchronized() {},
    getWebGPUPositionBuffer() {
      return { buffer: gpuBuffer, count: 2, version: 7 };
    },
    getVersion() {
      return 7;
    },
    getNodePositionView() {
      cpuViewCalls += 1;
      return null;
    },
    async snapshotNodePositionsById(_context, ids, options) {
      sparseCalls += 1;
      for (let i = 0; i < ids.length; i += 1) {
        const offset = i * 3;
        options.out[offset] = ids[i] * 10;
        options.out[offset + 1] = ids[i] * 10 + 1;
        options.out[offset + 2] = ids[i] * 10 + 2;
      }
      return { positions: options.out, version: 7, source: 'delegate-webgpu-sparse' };
    },
  };
  layer.setPositionDelegate(delegate);

  const override = layer.resolvePositionSourceOverride(network, { backend: 'webgpu', device: {} });
  assert.equal(override.webgpuBuffer, gpuBuffer);
  assert.equal(override.sparseReadbackMode, 'delegate-sparse');
  const out = new Float32Array(6);
  const result = await override.readPositionsById(new Uint32Array([1, 0]), { out });

  assert.equal(sparseCalls, 1);
  assert.equal(cpuViewCalls, 0);
  assert.equal(result.version, 7);
  assert.deepEqual(Array.from(result.positions), [10, 11, 12, 0, 1, 2]);
});
