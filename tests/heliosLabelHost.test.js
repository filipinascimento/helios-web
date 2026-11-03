import assert from 'node:assert/strict';
import test from 'node:test';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { HeliosLabelHost } from '../src/labels/HeliosLabelHost.js';
import { VISUAL_ATTRIBUTE_NAMES } from '../src/pipeline/constants.js';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';

const IDENTITY = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

function createRenderNetwork(activeIds = [0, 1]) {
  const active = new Set(activeIds);
  return {
    nodeCount: active.size,
    nodeCapacity: Math.max(0, ...activeIds) + 1,
    nodeIndices: Uint32Array.from(activeIds),
    getTopologyVersions: () => ({ node: 3, edge: 0 }),
    hasNodeIndices: (ids) => Array.from(ids, (id) => active.has(Number(id))),
    withBufferAccess: (callback) => callback(),
  };
}

function createCategoryRenderNetwork(initialLabels, initialVersion = 1) {
  let labels = initialLabels;
  let version = initialVersion;
  let dimension = 1;
  let dictionaryReads = 0;
  const values = Uint32Array.of(1, 2, 1);
  const network = {
    nodeCount: 3,
    nodeCapacity: 3,
    nodeIndices: Uint32Array.of(0, 1, 2),
    getTopologyVersions: () => ({ node: 1, edge: 0 }),
    getNodeAttributeInfo: (name) => (
      name === 'group'
        ? { type: AttributeType.Category, dimension, complex: false }
        : null
    ),
    getNodeAttributeVersion: (name) => (name === 'group' ? version : 0),
    getNodeAttributeCategoryDictionary(name) {
      assert.equal(name, 'group');
      dictionaryReads += 1;
      return {
        entries: Object.entries(labels).map(([id, label]) => ({
          id: Number(id),
          label,
        })),
      };
    },
    getNodeAttributeBuffer: (name) => (name === 'group' ? { view: values } : null),
    withBufferAccess: (callback) => callback(),
  };
  return {
    network,
    dictionaryReads: () => dictionaryReads,
    update(nextLabels, nextVersion, nextDimension = dimension) {
      labels = nextLabels;
      version = nextVersion;
      dimension = nextDimension;
    },
  };
}

function createHelios(graphLayer, renderNetwork, overrides = {}) {
  return {
    _rendererGeneration: 11,
    _deviceGeneration: 12,
    scheduler: {
      now: () => 100,
      requestRender() {},
    },
    renderer: {
      graphLayer,
      device: { type: 'webgpu' },
    },
    network: renderNetwork,
    _getRenderNetwork: () => renderNetwork,
    snapshotNodePositions: async () => null,
    ...overrides,
  };
}

test('label snapshots distinguish position sources even when their revisions repeat or restart', () => {
  const network = createRenderNetwork();
  network.getNodeAttributeVersion = () => 10;
  const helios = createHelios({}, network);
  const host = new HeliosLabelHost(helios);
  const capture = () => host.captureFrameSnapshot({ source: '$id' });
  const initial = capture();
  assert.equal(capture().positionSourceVersion, initial.positionSourceVersion);
  const delegate = { version: 1 };
  helios._positionsConfig = { source: 'delegate', delegate };
  const delegated = capture();
  assert.equal(delegated.positionVersion, 1);
  assert.ok(delegated.positionSourceVersion > initial.positionSourceVersion);
  delegate.version = 2;
  assert.equal(capture().positionSourceVersion, delegated.positionSourceVersion);
  delegate.version = 1;
  const restarted = capture();
  assert.ok(restarted.positionSourceVersion > delegated.positionSourceVersion);
  helios._positionsConfig.delegate = { version: 1 };
  const replaced = capture();
  assert.ok(replaced.positionSourceVersion > restarted.positionSourceVersion);
  helios._positionsConfig = { source: 'network', delegate: null };
  assert.ok(capture().positionSourceVersion > replaced.positionSourceVersion);
  host.destroy();
  assert.equal(host._positionSourceRef, null);
});

test('HeliosLabelHost caches category dictionaries by attribute version', () => {
  const category = createCategoryRenderNetwork({ 1: 'Alpha', 2: 'Beta' }, 4);
  const host = new HeliosLabelHost(createHelios({}, category.network));
  const config = { source: 'group' };

  assert.deepEqual(
    Array.from(host.resolveLabelTexts(Uint32Array.of(0, 1), config)),
    [[0, 'Alpha'], [1, 'Beta']],
  );
  assert.deepEqual(
    Array.from(host.resolveLabelTexts(Uint32Array.of(1, 2), config)),
    [[1, 'Beta'], [2, 'Alpha']],
  );
  assert.equal(category.dictionaryReads(), 1, 'unchanged category dictionaries are reused');

  category.update({ 1: 'One', 2: 'Two' }, 5);
  assert.deepEqual(
    Array.from(host.resolveLabelTexts(Uint32Array.of(0, 1), config)),
    [[0, 'One'], [1, 'Two']],
  );
  assert.equal(category.dictionaryReads(), 2, 'a new attribute version rebuilds the lookup');

  category.update({ 1: 'Primary', 2: 'Secondary' }, 5, 2);
  assert.equal(
    host.resolveLabelTexts(Uint32Array.of(0), config).get(0),
    'Primary',
  );
  assert.equal(category.dictionaryReads(), 3, 'a redefined attribute rebuilds at the same version');
  host.destroy();
});

test('HeliosLabelHost category cache releases replaced and destroyed networks', () => {
  const first = createCategoryRenderNetwork({ 1: 'First', 2: 'Old' }, 1);
  const second = createCategoryRenderNetwork({ 1: 'Second', 2: 'New' }, 1);
  let currentNetwork = first.network;
  const helios = createHelios({}, first.network, {
    _getRenderNetwork: () => currentNetwork,
  });
  const host = new HeliosLabelHost(helios);

  assert.equal(host.resolveLabelTexts(Uint32Array.of(0), { source: 'group' }).get(0), 'First');
  assert.equal(host._categoryLabelCache.network, first.network);

  currentNetwork = second.network;
  helios.network = second.network;
  host.handleNetworkReplaced();
  assert.equal(host._categoryLabelCache.network, null);
  assert.equal(host.resolveLabelTexts(Uint32Array.of(0), { source: 'group' }).get(0), 'Second');
  assert.equal(host._categoryLabelCache.network, second.network);
  assert.equal(first.dictionaryReads(), 1);
  assert.equal(second.dictionaryReads(), 1);

  host.destroy();
  assert.equal(host._categoryLabelCache.network, null);
  assert.equal(host._categoryLabelCache.entries.size, 0);
});

test('frame snapshots expose programmatic camera animation and the exact wheel-idle deadline', () => {
  const renderNetwork = createRenderNetwork([0, 1]);
  const helios = createHelios({}, renderNetwork, {
    _cameraTransitionController: { active: true, version: 7 },
    _picking: {
      gesture: {
        active: false,
        cameraMoved: false,
        lastWheelAt: 50,
        lastManualCameraMoveAt: 40,
      },
    },
  });
  const host = new HeliosLabelHost(helios);
  const snapshot = host.captureFrameSnapshot({}, { capturedAt: 100 });

  assert.equal(snapshot.cameraTransitionVersion, 7);
  assert.equal(snapshot.interaction.cameraTransitionActive, true);
  assert.equal(snapshot.interaction.cameraActive, true);
  assert.equal(snapshot.interaction.wheelActive, true);
  assert.equal(snapshot.interaction.wheelQuietAt, 171);
  assert.equal(snapshot.interaction.manualCameraRecent, true);
  assert.equal(snapshot.interaction.manualCameraQuietAt, 171);
  assert.equal(snapshot.interaction.lastManualCameraAt, 50);

  const quietSnapshot = host.captureFrameSnapshot({}, { capturedAt: 300 });
  assert.equal(quietSnapshot.interaction.manualCameraRecent, false);
  assert.equal(quietSnapshot.interaction.manualCameraQuietAt, null);
  assert.equal(quietSnapshot.interaction.lastManualCameraAt, 50);
  host.destroy();
});

test('sparse displayed projections preserve rendered size and perspective depth priority', () => {
  const attributes = new Map([
    [VISUAL_ATTRIBUTE_NAMES.NODE_SIZE_ATTRIBUTE, Float32Array.of(1, 4, 4)],
    [VISUAL_ATTRIBUTE_NAMES.NODE_OUTLINE_WIDTH_ATTRIBUTE, Float32Array.of(0, 0, 0)],
    [VISUAL_ATTRIBUTE_NAMES.NODE_STATE_ATTRIBUTE, Uint32Array.of(0, 0, 0)],
  ]);
  const renderNetwork = {
    ...createRenderNetwork([0, 1, 2]),
    getNodeAttributeInfo: (name) => (attributes.has(name) ? { dimension: 1 } : null),
    getNodeAttributeBuffer: (name) => ({ view: attributes.get(name) }),
  };
  const host = new HeliosLabelHost(createHelios({}, renderNetwork));
  const perspective = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 1,
    0, 0, 0, 2,
  ]);
  const projected = host.projectPositions(
    Uint32Array.of(0, 1, 2),
    Float32Array.of(
      0, 0, 0,
      0, 0, 0,
      0, 0, 2,
    ),
    {
      viewProjection: perspective,
      viewport: { width: 100, height: 100 },
      right: Float32Array.of(1, 0, 0),
      mode: '3d',
      zoom: 1,
      style: {
        nodeSizeBase: 0,
        nodeSizeScale: 1,
        nodeOutlineWidthBase: 0,
        nodeOutlineWidthScale: 0,
        stateSlotCount: 0,
        nodeNoStateScale: Float32Array.of(1, 1, 1, 0),
        nodeStateScale: new Float32Array(0),
      },
    },
  );

  assert.ok(projected.get(1).screenRadiusPx > projected.get(0).screenRadiusPx * 3.9,
    'a larger rendered node has proportionally more label priority');
  assert.ok(projected.get(1).screenRadiusPx > projected.get(2).screenRadiusPx * 1.9,
    'the same rendered size is larger in screen space when it is closer');
  assert.ok(projected.get(1).projectedAreaPx2 > projected.get(2).projectedAreaPx2 * 3.9);
  host.destroy();
});

test('HeliosLabelHost prefers exact graph-layer rendered positions and preserves validity/generations', async () => {
  const layer = new GraphLayerWebGPU();
  layer._beginLabelBackendGeneration('webgpu');
  const target = new Float32Array([
    10, 20, 30,
    20, 30, 40,
  ]);
  const source = new Float32Array([
    0, 0, 0,
    2, 4, 6,
  ]);
  const renderNetwork = createRenderNetwork([0]);
  let fallbackCalls = 0;
  layer.nodeBuffersGpu = {
    indices: { buffer: { name: 'ids' } },
    positions: { buffer: { name: 'target' } },
    positionsFrom: { buffer: { name: 'source' } },
  };
  layer.setPositionInterpolationState({
    enabled: true,
    factor: 0.5,
    sourceVersion: 8,
    sourceCount: 2,
    sourceView: source,
  });
  layer._captureLabelRenderResources({
    nodes: {
      count: 1,
      capacity: 2,
      states: null,
      sizes: null,
      outlineWidths: null,
      readPositionsById(ids, options) {
        for (let i = 0; i < ids.length; i += 1) {
          const sourceOffset = ids[i] * 3;
          const targetOffset = i * 3;
          options.out[targetOffset] = target[sourceOffset];
          options.out[targetOffset + 1] = target[sourceOffset + 1];
          options.out[targetOffset + 2] = target[sourceOffset + 2];
        }
        return { positions: options.out, version: 9, source: 'host-test-sparse' };
      },
      readActiveMask: (ids) => renderNetwork.hasNodeIndices(ids),
      sparseReadbackMode: 'host-test-sparse',
      versions: {
        topology: 3,
        indices: 3,
        positions: 9,
        sizes: 0,
        states: 0,
        outlineWidths: 0,
      },
    },
    nodeVariant: { sizeBuffer: false, outlineWidthBuffer: false },
    visualConfig: {
      node: {
        size: { mode: 'uniform', value: 1 },
        outline: { mode: 'uniform', value: 0 },
      },
    },
    frame: { timestamp: 90 },
  });
  const helios = createHelios(layer, renderNetwork, {
    async snapshotNodePositions() {
      fallbackCalls += 1;
      throw new Error('fallback must not run');
    },
  });
  const host = new HeliosLabelHost(helios);

  const result = await host.readRenderedPositionsById([0, 1]);

  assert.equal(fallbackCalls, 0);
  assert.equal(result.renderedPositionPath, 'graph-layer');
  assert.equal(result.supported, true);
  assert.equal(result.approximate, false);
  assert.deepEqual(Array.from(result.positions), [5, 10, 15, 0, 0, 0]);
  assert.deepEqual(Array.from(result.valid), [1, 0]);
  assert.equal(result.validCount, 1);
  assert.equal(result.interpolationFactor, 0.5);
  assert.equal(result.backendGeneration, 1);
  assert.equal(result.resourceGeneration, 1);
  assert.equal(result.frameRevision, 1);
  assert.equal(result.topologyVersion, 3);
  assert.equal(result.activeIdsVersion, 3);
  assert.equal(result.positionVersion, 9);
  assert.equal(result.sourceVersion, 8);
  assert.equal(result.rendererGeneration, 11);
  assert.equal(result.deviceGeneration, 12);
});

test('HeliosLabelHost falls back only for an explicitly unsupported graph provider', async () => {
  const renderNetwork = createRenderNetwork([0]);
  let graphReads = 0;
  let fallbackReads = 0;
  const graphLayer = {
    getRenderedPositionSnapshotCapabilities() {
      return {
        supported: false,
        reason: 'interpolation-source-unavailable',
      };
    },
    async snapshotRenderedNodePositionsById() {
      graphReads += 1;
      return null;
    },
    getPositionInterpolationState() {
      return { enabled: false, factor: 1 };
    },
  };
  const helios = createHelios(graphLayer, renderNetwork, {
    async snapshotNodePositions(ids, options = {}) {
      fallbackReads += 1;
      const positions = options.out ?? new Float32Array(ids.length * 3);
      positions.set([1, 2, 3, 4, 5, 6]);
      return { ids: new Uint32Array(ids), positions, version: 20 };
    },
  });
  const host = new HeliosLabelHost(helios);

  const result = await host.readRenderedPositionsById([0, 1]);

  assert.equal(graphReads, 0);
  assert.equal(fallbackReads, 1);
  assert.equal(result.renderedPositionPath, 'helios-snapshot-fallback');
  assert.equal(result.fallbackReason, 'interpolation-source-unavailable');
  assert.equal(result.supported, true);
  assert.deepEqual(Array.from(result.valid), [1, 0]);
  assert.deepEqual(Array.from(result.positions), [1, 2, 3, 0, 0, 0]);
});

test('HeliosLabelHost does not hide graph-layer structural staleness behind fallback positions', async () => {
  const renderNetwork = createRenderNetwork([0]);
  let fallbackReads = 0;
  const graphLayer = {
    getRenderedPositionSnapshotCapabilities: () => ({ supported: true }),
    async snapshotRenderedNodePositionsById(ids) {
      return {
        supported: false,
        reason: 'provider-changed',
        stale: true,
        ids: new Uint32Array(ids),
        positions: null,
        backendGeneration: 4,
        resourceGeneration: 8,
      };
    },
  };
  const helios = createHelios(graphLayer, renderNetwork, {
    async snapshotNodePositions() {
      fallbackReads += 1;
      return { positions: new Float32Array([9, 9, 9]) };
    },
  });
  const host = new HeliosLabelHost(helios);

  const result = await host.readRenderedPositionsById([0]);

  assert.equal(fallbackReads, 0);
  assert.equal(result.renderedPositionPath, 'graph-layer');
  assert.equal(result.supported, false);
  assert.equal(result.reason, 'provider-changed');
  assert.equal(result.stale, true);
  assert.equal(result.backendGeneration, 4);
  assert.equal(result.resourceGeneration, 8);
});

test('HeliosLabelHost does not fall back after a supported graph reader throws', async () => {
  const renderNetwork = createRenderNetwork([0]);
  let fallbackReads = 0;
  const failure = new Error('device lost');
  const graphLayer = {
    getRenderedPositionSnapshotCapabilities: () => ({ supported: true }),
    async snapshotRenderedNodePositionsById() {
      throw failure;
    },
  };
  const helios = createHelios(graphLayer, renderNetwork, {
    async snapshotNodePositions() {
      fallbackReads += 1;
      return { positions: new Float32Array([9, 9, 9]) };
    },
  });
  const host = new HeliosLabelHost(helios);

  const result = await host.readRenderedPositionsById([0]);

  assert.equal(fallbackReads, 0);
  assert.equal(result.renderedPositionPath, 'graph-layer');
  assert.equal(result.supported, false);
  assert.equal(result.reason, 'graph-layer-read-failed');
  assert.equal(result.error, failure);
});

test('CPU scene snapshot follows allocate-first/view-second with a real WASM network', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0, initialEdges: 0 });
  try {
    network.addNodes(3);
    network.defineNodeAttribute(VISUAL_ATTRIBUTE_NAMES.NODE_POSITION_ATTRIBUTE, AttributeType.Float, 3);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer(VISUAL_ATTRIBUTE_NAMES.NODE_POSITION_ATTRIBUTE).view.set([
        -0.5, 0, 0,
        0, 0, 0,
        0.5, 0, 0,
      ]);
    });
    network._invalidateAttributePointerCache?.();
    const graphLayer = {
      getPositionInterpolationState: () => ({ enabled: false, factor: 1 }),
      nodeSizeBase: 0,
      nodeSizeScale: 1,
      nodeOutlineWidthBase: 0,
      nodeOutlineWidthScale: 0,
      semanticZoomExponent: 0,
      stateSlotCount: 0,
      nodeStateScale: new Float32Array(0),
      nodeNoStateScale: new Float32Array([1, 1, 1, 0]),
    };
    const helios = createHelios(graphLayer, network, {
      size: { width: 640, height: 360 },
      _positionsConfig: { source: 'network', delegate: null },
      renderer: {
        graphLayer,
        device: { type: 'webgl' },
        camera: {
          zoom: 1,
          getUniforms: () => ({
            viewProjection: IDENTITY,
            right: [1, 0, 0],
            viewport: { width: 640, height: 360, pixelRatio: 1 },
            mode: '3d',
            projectionType: 'perspective',
          }),
        },
      },
    });
    const host = new HeliosLabelHost(helios);
    const result = host.withCpuSceneSnapshot(
      { mode: 'auto', source: '$id', maxVisible: 3 },
      (scene) => ({
        ids: Array.from(scene.ids),
        positions: Array.from(scene.positions.slice(0, 9)),
        sizes: scene.sizes,
        outlines: scene.outlines,
        states: scene.states,
      }),
    );

    assert.deepEqual(result.ids, [0, 1, 2]);
    assert.deepEqual(result.positions, [-0.5, 0, 0, 0, 0, 0, 0.5, 0, 0]);
    assert.equal(result.sizes, null, 'optional visual buffers are not required');
    assert.equal(result.outlines, null);
    assert.equal(result.states, null);
    host.destroy();
  } finally {
    network.dispose();
  }
});

test('CPU scene resolves metadata before acquiring a delegate-backed position view', () => {
  let positionViewAcquired = false;
  let insideAccess = false;
  const network = {
    nodeCount: 2,
    nodeIndices: Uint32Array.of(0, 1),
    getTopologyVersions: () => ({ node: 1, edge: 0 }),
    getNodeAttributeVersion: () => 1,
    getNodeAttributeNames: () => [],
    getNodeAttributeInfo() {
      assert.equal(positionViewAcquired, false, 'metadata lookup must precede every borrowed view');
      return null;
    },
    withBufferAccess(callback) {
      insideAccess = true;
      try {
        return callback();
      } finally {
        insideAccess = false;
      }
    },
  };
  const delegatePositions = new Float32Array([-0.5, 0, 0, 0.5, 0, 0]);
  const delegate = {
    version: 7,
    getNodePositionView() {
      positionViewAcquired = true;
      return delegatePositions;
    },
  };
  const graphLayer = { getPositionInterpolationState: () => ({ enabled: false, factor: 1 }) };
  const helios = createHelios(graphLayer, network, {
    size: { width: 640, height: 360 },
    _positionsConfig: { source: 'delegate', delegate },
    _buildPositionDelegateContext: () => ({}),
    renderer: {
      graphLayer,
      device: { type: 'webgpu' },
      camera: {
        zoom: 1,
        getUniforms: () => ({
          viewProjection: IDENTITY,
          right: [1, 0, 0],
          viewport: { width: 640, height: 360, pixelRatio: 1 },
          mode: '3d',
          projectionType: 'perspective',
        }),
      },
    },
  });
  const host = new HeliosLabelHost(helios);
  const result = host.withCpuSceneSnapshot(
    { mode: 'auto', source: '$id', maxVisible: 2 },
    (scene) => {
      assert.equal(insideAccess, true);
      return Array.from(scene.positions);
    },
  );

  assert.deepEqual(result, Array.from(delegatePositions));
  host.destroy();
});

test('transient CPU scene copies only bounded sampled visual values from WASM', async () => {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0, initialEdges: 0 });
  try {
    network.addNodes(6);
    network.defineNodeAttribute(VISUAL_ATTRIBUTE_NAMES.NODE_SIZE_ATTRIBUTE, AttributeType.Float);
    network.defineNodeAttribute(VISUAL_ATTRIBUTE_NAMES.NODE_OUTLINE_WIDTH_ATTRIBUTE, AttributeType.Float);
    network.defineNodeAttribute(VISUAL_ATTRIBUTE_NAMES.NODE_STATE_ATTRIBUTE, AttributeType.UnsignedInteger);
    network.withBufferAccess(() => {
      network.getNodeAttributeBuffer(VISUAL_ATTRIBUTE_NAMES.NODE_SIZE_ATTRIBUTE).view.set([10, 11, 12, 13, 14, 15]);
      network.getNodeAttributeBuffer(VISUAL_ATTRIBUTE_NAMES.NODE_OUTLINE_WIDTH_ATTRIBUTE).view.set([20, 21, 22, 23, 24, 25]);
      network.getNodeAttributeBuffer(VISUAL_ATTRIBUTE_NAMES.NODE_STATE_ATTRIBUTE).view.set([30, 31, 32, 33, 34, 35]);
    });
    network._invalidateAttributePointerCache?.();
    const graphLayer = {
      nodeSizeBase: 0,
      nodeSizeScale: 1,
      nodeOutlineWidthBase: 0,
      nodeOutlineWidthScale: 1,
      semanticZoomExponent: 0,
      stateSlotCount: 0,
      nodeStateScale: new Float32Array(0),
      nodeNoStateScale: new Float32Array([1, 1, 1, 0]),
      getRenderedPositionSnapshotCapabilities: () => ({ supported: true, maxIds: 4096 }),
      async snapshotRenderedNodePositionsById(ids) {
        const positions = new Float32Array(ids.length * 3);
        for (let i = 0; i < ids.length; i += 1) positions[i * 3] = ids[i] / 10;
        return {
          supported: true,
          ids: new Uint32Array(ids),
          positions,
          valid: new Uint8Array(ids.length).fill(1),
          positionVersion: 9,
        };
      },
    };
    const helios = createHelios(graphLayer, network, {
      size: { width: 640, height: 360 },
      _positionsConfig: { source: 'delegate', delegate: { version: 9 } },
      renderer: {
        graphLayer,
        device: { type: 'webgl' },
        camera: {
          zoom: 1,
          getUniforms: () => ({
            viewProjection: IDENTITY,
            right: [1, 0, 0],
            viewport: { width: 640, height: 360, pixelRatio: 1 },
            mode: '3d',
            projectionType: 'perspective',
          }),
        },
      },
    });
    const host = new HeliosLabelHost(helios);
    const scene = await host.requestTransientCpuScene(
      { mode: 'auto', source: '$id', maxVisible: 3 },
      { maxNodes: 3 },
    );

    // These fixture masks include SELECTED: priority sampling keeps that tier
    // even with state styling disabled, while all copied arrays stay bounded.
    assert.deepEqual(Array.from(scene.ids), [0, 1, 4]);
    assert.deepEqual(Array.from(scene.sizes), [10, 11, 14]);
    assert.deepEqual(Array.from(scene.outlines), [20, 21, 24]);
    assert.deepEqual(Array.from(scene.states), [30, 31, 34]);
    assert.equal(scene.positions.length, 9);
    assert.equal(scene.denseVisuals, true);
    host.destroy();
  } finally {
    network.dispose();
  }
});

test('bounded CPU position sampling keeps state-priority nodes and caches the state scan', async () => {
  const values = new Uint32Array(100);
  values[98] = 6;
  values[97] = 4;
  let reads = 0;
  let version = 1;
  const states = new Proxy(values, { get(target, key) {
    if (/^\d+$/.test(String(key))) reads++;
    return target[key];
  } });
  const network = createRenderNetwork(Array.from({ length: 100 }, (_, id) => id));
  const stateName = VISUAL_ATTRIBUTE_NAMES.NODE_STATE_ATTRIBUTE;
  network.getNodeAttributeInfo = name => name === stateName ? { type: AttributeType.UnsignedInteger, dimension: 1 } : null;
  network.getNodeAttributeBuffer = () => ({ view: states });
  network.getNodeAttributeVersion = name => name === stateName ? version : 0;
  const host = new HeliosLabelHost(createHelios({}, network, {
    snapshotNodePositions: async ids => ({ positions: new Float32Array(ids.length * 3) }),
  }));
  const first = await host.requestTransientCpuScene({ mode: 'auto' }, { maxNodes: 4 });
  assert.deepEqual(Array.from(first.ids).slice(0, 2), [98, 97]);
  assert.equal(new Set(first.ids).size, 4);
  const firstReads = reads;
  const again = await host.requestTransientCpuScene({ mode: 'auto' }, { maxNodes: 4 });
  assert.deepEqual(again.ids, first.ids);
  assert.equal(reads - firstReads, 4, 'unchanged states only read the bounded sample');
  values[98] = 0;
  values[99] = 2;
  version++;
  const changed = await host.requestTransientCpuScene({ mode: 'auto' }, { maxNodes: 4 });
  assert.deepEqual(Array.from(changed.ids).slice(0, 2), [99, 97]);
  assert.equal(new Set(changed.ids).size, 4);
  host.destroy();
});

test('label semantic version changes with persistent node states', () => {
  let stateVersion = 1;
  const network = createRenderNetwork([0]);
  network.getNodeAttributeVersion = name => name === VISUAL_ATTRIBUTE_NAMES.NODE_STATE_ATTRIBUTE ? stateVersion : 0;
  const host = new HeliosLabelHost(createHelios({}, network));
  const before = host.captureFrameSnapshot({ mode: 'auto' });
  stateVersion++;
  const after = host.captureFrameSnapshot({ mode: 'auto' });
  assert.equal(after.semanticDataVersion, before.semanticDataVersion + 1);
  assert.equal(after.cameraVersion, before.cameraVersion);
  host.destroy();
});

test('selected-only tracked membership uses the complete selection without scanning it', () => {
  const selectedNodes = new Set([0, 1, 9000, 9001]);
  const host = new HeliosLabelHost(createHelios({}, createRenderNetwork([0, 1, 2, 9000]), {
    behavior: { selection: { state: { selectedNodes } } },
  }));
  assert.deepEqual(Array.from(host.getSelectedNodeIds(2)), [0, 1]);
  selectedNodes[Symbol.iterator] = () => { throw new Error('must not enumerate the selection'); };
  assert.deepEqual(Array.from(host.getActiveMembership([2, 9000, 9001], { selectedOnly: true })), [9000],
    'retain a selected resident beyond the candidate prefix, but exclude unselected and deleted nodes');
  assert.deepEqual(Array.from(host.getActiveMembership([2, 9000, 9001])), [2, 9000],
    'automatic mode still admits active unselected nodes');
  selectedNodes.delete(9000);
  assert.equal(host.getActiveMembership([9000], { selectedOnly: true }).size, 0);
  host.destroy();
});

test('resident projection preserves invalid camera-plane samples instead of silently losing them', () => {
  const host = new HeliosLabelHost(createHelios({}, createRenderNetwork([0, 1, 2])));
  const matrix = new Float32Array(IDENTITY);
  matrix[15] = 0;
  const snapshot = { viewProjection: matrix, viewport: { width: 800, height: 600 } };
  const projected = host.projectPositions(Uint32Array.of(0), Float32Array.of(0, 0, 0), snapshot, {});
  assert.equal(projected.size, 1, 'a missing observation would leave the previous visible rectangle alive');
  assert.equal(projected.get(0).w, 0);
  assert.equal(projected.get(0).hardInvalid, true);
  assert.equal(Number.isFinite(projected.get(0).anchorX), false);
  const depth = host.projectPositions(Uint32Array.of(0, 1, 2), Float32Array.of(0, 0, -2, 0, 0, 0, 0, 0, 2),
    { ...snapshot, viewProjection: IDENTITY }, {});
  assert.equal(depth.get(0).hardInvalid, true, 'before near plane');
  assert.equal(depth.get(1).hardInvalid, false, 'inside clip volume');
  assert.equal(depth.get(2).hardInvalid, true, 'beyond far plane');
});
