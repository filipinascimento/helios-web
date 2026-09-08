import test from 'node:test';
import assert from 'node:assert/strict';
import { Helios } from '../src/Helios.js';
import { SvgLabelController } from '../src/labels/SvgLabelController.js';
import { PositionDelegate } from '../src/delegates/PositionDelegate.js';

class MockSvgElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.attributes = new Map();
    this.children = [];
    this.childElementCount = 0;
    this.dataset = {};
    this.style = {};
    this.textContent = '';
    this.parentNode = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  appendChild(child) {
    if (child.parentNode) {
      const siblings = child.parentNode.children;
      const index = siblings.indexOf(child);
      if (index >= 0) siblings.splice(index, 1);
      child.parentNode.childElementCount = siblings.length;
    }
    child.parentNode = this;
    this.children.push(child);
    this.childElementCount = this.children.length;
    return child;
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this.childElementCount = 0;
    for (const child of children) this.appendChild(child);
  }

  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    if (index >= 0) siblings.splice(index, 1);
    this.parentNode.childElementCount = siblings.length;
    this.parentNode = null;
  }
}

function withMockSvgDocument(fn) {
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElementNS: (_namespace, tagName) => new MockSvgElement(tagName),
  };
  try {
    return fn();
  } finally {
    if (previousDocument === undefined) {
      delete globalThis.document;
    } else {
      globalThis.document = previousDocument;
    }
  }
}

async function waitForProgressiveLabels(controller, limit = 30) {
  for (let i = 0; i < limit && controller._progressiveRankJob; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

test('SvgLabelController resolves network position source when delegation is inactive', () => {
  const view = new Float32Array([0, 1, 0, 2, 3, 0]);
  const helios = {
    network: {
      getNodeAttributeBuffer: () => ({ view }),
    },
    positions: () => ({ source: 'network', delegate: null }),
  };
  const controller = new SvgLabelController(helios, {});

  const resolved = controller._resolvePositionView({}, performance.now());
  assert.equal(resolved.source, 'network');
  assert.equal(resolved.view, view);
});

test('SvgLabelController position accessor can reuse caller storage', () => {
  const view = new Float32Array([0, 1, 0, 2, 3, 4]);
  const helios = {
    network: {
      getNodeAttributeBuffer: () => ({ view }),
    },
    positions: () => ({ source: 'network', delegate: null }),
  };
  const controller = new SvgLabelController(helios, {});

  const accessor = controller._resolvePositionAccessor({}, performance.now());
  const out = [0, 0, 0];
  const returned = accessor.getInto(1, out);

  assert.equal(returned, out);
  assert.deepEqual(out, [2, 3, 4]);
});

test('SvgLabelController prefers delegate CPU view when available', () => {
  const delegateView = new Float32Array([4, 5, 0, 6, 7, 0]);
  class CpuViewDelegate extends PositionDelegate {
    synchronizeTopology() {}
    getNodePositionView() {
      return delegateView;
    }
  }
  const delegate = new CpuViewDelegate();
  const helios = {
    network: {},
    positions: () => ({ source: 'delegate', delegate }),
  };
  const controller = new SvgLabelController(helios, {});

  const resolved = controller._resolvePositionView({}, performance.now());
  assert.equal(resolved.source, 'delegate-view');
  assert.equal(resolved.view, delegateView);
});

test('SvgLabelController falls back to delegate snapshot for GPU-only delegates', () => {
  class GpuOnlyDelegate extends PositionDelegate {
    synchronizeTopology() {}
    getGpuPositionResource() {
      return { buffer: { label: 'gpu-only' }, count: 2, version: 1 };
    }
    getNodePositionView() {
      return null;
    }
  }
  const delegate = new GpuOnlyDelegate();
  const helios = {
    network: {},
    positions: () => ({ source: 'delegate', delegate }),
  };
  const controller = new SvgLabelController(helios, {});
  let scheduled = false;
  controller._scheduleDelegateSnapshot = () => {
    scheduled = true;
    controller._delegateSnapshot = new Float32Array([8, 9, 0, 10, 11, 0]);
  };

  const resolved = controller._resolvePositionView({}, performance.now());
  assert.equal(scheduled, true);
  assert.equal(resolved.source, 'delegate-snapshot');
  assert.ok(resolved.view instanceof Float32Array);
  assert.deepEqual(Array.from(resolved.view), [8, 9, 0, 10, 11, 0]);
});

test('SvgLabelController full selection uses the filtered render network node set', () => {
  const positions = new Float32Array([
    -0.5, -0.5, 0,
    0.25, 0.25, 0,
    0.75, 0.75, 0,
  ]);
  const baseNetwork = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({ view: positions }),
  };
  const filteredNetwork = {
    nodeIndices: new Uint32Array([1]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({ view: positions }),
    getTopologyVersions: () => ({ node: 10, edge: 4 }),
  };
  const helios = {
    network: baseNetwork,
    _getRenderNetwork: () => filteredNetwork,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 1,
    nodeSizeScale: () => 1,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network: filteredNetwork }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 8 });

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController selected-only mode uses sparse selection behavior ids', () => {
  const positions = new Float32Array([
    -0.8, -0.8, 0,
    -0.3, -0.3, 0,
    0.2, 0.2, 0,
    0.3, -0.3, 0,
  ]);
  let requestedNodeIndices = false;
  let requestedNodeState = false;
  const network = {
    get nodeIndices() {
      throw new Error('selected-only sparse selection should not iterate nodeIndices');
    },
    withBufferAccess: (fn, options = {}) => {
      requestedNodeIndices = requestedNodeIndices || options.nodeIndices === true;
      return fn();
    },
    hasNodeIndices: (ids) => Array.from(ids, (id) => id !== 2),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      if (name === '_helios_visuals_state') {
        requestedNodeState = true;
        throw new Error('selected-only sparse selection should not scan node state');
      }
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    behaviors: {
      get: (id) => (id === 'selection'
        ? { state: { selectedNodes: new Set([1, 2, 3]) } }
        : null),
    },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'selected-only',
    source: '$id',
    maxVisible: 8,
  });

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.equal(requestedNodeIndices, false);
  assert.equal(requestedNodeState, false);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [1, 3]);
});

test('SvgLabelController selected-only sparse ids respect filtered render proxy membership', () => {
  const positions = new Float32Array([
    -0.8, -0.8, 0,
    -0.3, -0.3, 0,
    0.2, 0.2, 0,
    0.3, -0.3, 0,
  ]);
  const baseNetwork = {
    nodeIndices: new Uint32Array([0, 1, 2, 3]),
    edgeIndices: new Uint32Array(0),
    withBufferAccess: (fn) => fn(),
    hasNodeIndex: () => true,
    hasNodeIndices: (ids) => Array.from(ids, () => true),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const proxyOwner = Object.create(Helios.prototype);
  const renderNetwork = proxyOwner._createFilteredNetworkProxy({
    baseNetwork,
    nodeIndices: new Uint32Array([1, 3]),
    edgeIndices: new Uint32Array(0),
    version: 1,
  });
  const helios = {
    network: baseNetwork,
    _getRenderNetwork: () => renderNetwork,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    behaviors: {
      get: (id) => (id === 'selection'
        ? { state: { selectedNodes: new Set([1, 2, 3]) } }
        : null),
    },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network: renderNetwork }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'selected-only',
    source: '$id',
    maxVisible: 8,
  });

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [1, 3]);
});

test('SvgLabelController hovered-node labels ignore nodes outside filtered render proxy membership', () => {
  const positions = new Float32Array([
    -0.8, -0.8, 0,
    -0.3, -0.3, 0,
    0.2, 0.2, 0,
  ]);
  const baseNetwork = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    edgeIndices: new Uint32Array(0),
    withBufferAccess: (fn) => fn(),
    hasNodeIndex: () => true,
    hasNodeIndices: (ids) => Array.from(ids, () => true),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const proxyOwner = Object.create(Helios.prototype);
  const renderNetwork = proxyOwner._createFilteredNetworkProxy({
    baseNetwork,
    nodeIndices: new Uint32Array([1]),
    edgeIndices: new Uint32Array(0),
    version: 1,
  });
  const helios = {
    network: baseNetwork,
    _getRenderNetwork: () => renderNetwork,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network: renderNetwork }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, selectionMode: 'hovered-node', source: '$id' });
  controller._hoveredNode = 2;

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, false);
  assert.deepEqual(controller._visibleEntries, []);
});

test('SvgLabelController throttles full ranked reselects while large graph view changes', () => {
  const network = {
    nodeCount: 200000,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  let fullUpdates = 0;
  let reprojects = 0;
  let requestedRender = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: {
      camera: {
        getUniforms: () => uniforms,
      },
    },
    scheduler: {
      requestRender() {
        requestedRender += 1;
      },
    },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 8, maxUpdateFps: 20 });
  controller.group = { remove() {} };
  controller._runFullUpdate = () => {
    fullUpdates += 1;
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._lastVisibleSet = new Set([1]);
    return true;
  };
  controller._reprojectVisible = () => {
    reprojects += 1;
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  assert.equal(fullUpdates, 1);

  uniforms = makeUniforms(0.01);
  assert.equal(controller.update({ timestamp: 60 }), true);
  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 1);

  uniforms = makeUniforms(0.02);
  assert.equal(controller.update({ timestamp: 520 }), true);
  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 2);
  assert.equal(requestedRender, 0);

  controller.destroy();
});

test('SvgLabelController holds label membership during normal graph camera changes by default', () => {
  const network = {
    nodeCount: 200,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  let fullUpdates = 0;
  let reprojects = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: { camera: { getUniforms: () => uniforms } },
    scheduler: { requestRender() {} },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 8, maxUpdateFps: 20 });
  controller.group = { remove() {} };
  controller._runFullUpdate = () => {
    fullUpdates += 1;
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._lastVisibleSet = new Set([1]);
    return true;
  };
  controller._reprojectVisible = () => {
    reprojects += 1;
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  uniforms = makeUniforms(0.25);
  assert.equal(controller.update({ timestamp: 100 }), true);

  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 1);
  controller.destroy();
});

test('SvgLabelController can disable camera-change label stability', () => {
  const network = {
    nodeCount: 200,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  let fullUpdates = 0;
  let reprojects = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: { camera: { getUniforms: () => uniforms } },
    scheduler: { requestRender() {} },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 8,
    maxUpdateFps: 20,
    stabilityDuringInteraction: false,
  });
  controller.group = { remove() {} };
  controller._runFullUpdate = () => {
    fullUpdates += 1;
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._lastVisibleSet = new Set([1]);
    return true;
  };
  controller._reprojectVisible = () => {
    reprojects += 1;
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  uniforms = makeUniforms(0.25);
  assert.equal(controller.update({ timestamp: 100 }), true);

  assert.equal(fullUpdates, 2);
  assert.equal(reprojects, 0);
  controller.destroy();
});

test('SvgLabelController tracks active and recent camera interaction windows', () => {
  const now = 1000;
  const helios = {
    _picking: {
      suppressHover: false,
      gesture: {
        active: true,
        lastCameraMoveAt: Number.NEGATIVE_INFINITY,
        lastWheelAt: Number.NEGATIVE_INFINITY,
      },
    },
    _edgeAdaptiveRuntime: { cameraMovingUntil: Number.NEGATIVE_INFINITY },
    _cameraControlRuntime: { controlPoseActive: false },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ stabilityInteractionHoldMs: 700 });

  assert.equal(controller._isLabelInteractionActive(now), true);

  helios._picking.gesture.active = false;
  helios._picking.gesture.lastCameraMoveAt = now - 250;
  assert.equal(controller._isLabelInteractionActive(now), true);

  helios._picking.gesture.lastCameraMoveAt = now - 701;
  assert.equal(controller._isLabelInteractionActive(now), false);
});

test('SvgLabelController treats overlay hover changes as soft reproject reasons', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({ enabled: true, hoveredNodeEnabled: true });

  assert.equal(controller._isSoftLabelReselectReason('hover-reset'), true);
  assert.equal(controller._isSoftLabelReselectReason('hover-change'), true);

  controller.setConfig({ hoveredNodeEnabled: false, selectionMode: 'hovered-node' });
  assert.equal(controller._isSoftLabelReselectReason('hover-reset'), false);
});

test('SvgLabelController ignores hover churn for regular ranked labels', () => {
  const network = {
    nodeCount: 10,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    _picking: { hover: { kind: null, index: -1 } },
    renderer: { camera: { getUniforms: () => uniforms } },
    scheduler: { requestRender() {} },
    positions: () => ({ source: 'network', delegate: null }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, selectionMode: 'ranked', hoveredNodeEnabled: false, source: '$id', maxVisible: 8 });
  controller.group = { remove() {} };
  let fullUpdates = 0;
  let reprojects = 0;
  controller._runFullUpdate = () => {
    fullUpdates += 1;
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._candidateEntries = controller._visibleEntries;
    controller._lastVisibleSet = new Set([1]);
    return true;
  };
  controller._reprojectVisible = () => {
    reprojects += 1;
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  helios._picking.hover = { kind: 'node', index: 2 };
  controller.requestFullReselect('hover-change');
  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller.update({ timestamp: 16 }), false);

  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 0);
  controller.destroy();
});

test('SvgLabelController does not let soft hover reasons overwrite transition pool refill', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({ enabled: true, hoveredNodeEnabled: true });

  controller.requestFullReselect('transition-pool-refill');
  controller.requestFullReselect('hover-reset');

  assert.equal(controller._needsFullReselect, true);
  assert.equal(controller._lastReason, 'transition-pool-refill');
});

test('SvgLabelController treats layout position updates as stable reprojections', () => {
  let positionVersion = 1;
  const network = {
    nodeCount: 200,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: (name) => (name === '_helios_visuals_position' ? positionVersion : 0),
  };
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };
  let fullUpdates = 0;
  let reprojects = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: { camera: { getUniforms: () => uniforms } },
    scheduler: { requestRender() {} },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 8, maxUpdateFps: 20 });
  controller.group = { remove() {} };
  controller._runFullUpdate = () => {
    fullUpdates += 1;
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._lastVisibleSet = new Set([1]);
    return true;
  };
  controller._reprojectVisible = () => {
    reprojects += 1;
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  positionVersion += 1;
  controller.requestFullReselect('layout-update');
  assert.equal(controller.update({ timestamp: 100 }), true);

  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 1);
  assert.equal(controller._needsFullReselect, false);

  positionVersion += 1;
  controller.requestFullReselect('delegate-positions-readback-cache');
  assert.equal(controller.update({ timestamp: 140 }), true);
  assert.equal(fullUpdates, 1);
  assert.equal(reprojects, 2);
  assert.equal(controller._needsFullReselect, false);
  controller.destroy();
});

test('SvgLabelController progressively replaces labels that leave the camera view', () => {
  const positions = new Float32Array([
    -0.7, -0.7, 2,
    -0.3, -0.3, 2,
    -0.4, 0.4, 0,
    0.4, 0.4, 0,
  ]);
  const network = {
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  let requestedRender = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    scheduler: { requestRender() { requestedRender += 1; } },
    _picking: { gesture: { active: true } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 2,
    stabilityMotionRefreshMs: 0,
    stabilityTransitionPoolFactor: 2,
    stabilityTransitionPoolRefillRatio: 0.75,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};
  controller._needsFullReselect = false;
  controller._lastReason = 'initial';
  controller._lastFullUpdateAt = 0;
  controller._candidateEntries = [0, 1, 2, 3].map((id) => ({
    id,
    text: String(id),
    lines: [String(id)],
    x: 50,
    y: 50,
    widthPx: 1,
    heightPx: 1,
    worldRadius: 0,
    score: 100 - id,
    role: 'base',
  }));
  controller._visibleEntries = controller._candidateEntries.slice(0, 2);
  controller._lastVisibleSet = new Set([0, 1]);

  assert.equal(controller._reprojectVisibleUnsafe({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, 500), true);

  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [2]);
  assert.deepEqual(controller._candidateEntries.map((entry) => entry.id), [0, 1, 2, 3]);
  assert.equal(requestedRender, 0);

  assert.equal(controller._reprojectVisibleUnsafe({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, 620), true);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [2, 3]);
});

test('SvgLabelController rate-limits transition-pool vacancy fills across motion windows', () => {
  const uniforms = { viewport: { width: 500, height: 200 } };
  const controller = new SvgLabelController({
    size: { width: 500, height: 200 },
    renderer: { camera: { getUniforms: () => uniforms } },
    _picking: { gesture: { active: true } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
    stabilityMotionReplacementRatio: 0.5,
    stabilityMotionRefreshMs: 100,
  });
  controller._lastReason = 'camera';
  const retained = [0, 1, 2, 3].map((id) => ({
    id,
    text: `old ${id}`,
    lines: [`old ${id}`],
    x: -100,
    y: -100,
    widthPx: 20,
    heightPx: 10,
    score: 100,
    role: 'base',
  }));
  const fresh = [4, 5, 6, 7].map((id, index) => ({
    id,
    text: `new ${id}`,
    lines: [`new ${id}`],
    x: 40 + index * 60,
    y: 80,
    widthPx: 20,
    heightPx: 10,
    score: 90 - index,
    role: 'base',
  }));
  controller._visibleEntries = retained;
  controller._lastVisibleSet = new Set(retained.map((entry) => entry.id));

  let selected = controller._selectDisplayEntriesForReproject(
    retained.concat(fresh), [], 500, 200, 4, 4, 100,
  ).map((entry) => entry.id);
  assert.deepEqual(selected, [4, 5]);

  selected = controller._selectDisplayEntriesForReproject(
    retained.concat(fresh), [], 500, 200, 4, 4, 150,
  ).map((entry) => entry.id);
  assert.deepEqual(selected, [4, 5]);

  selected = controller._selectDisplayEntriesForReproject(
    retained.concat(fresh), [], 500, 200, 4, 4, 220,
  ).map((entry) => entry.id);
  assert.deepEqual(selected, [4, 5, 6, 7]);
});

test('SvgLabelController keeps retained labels sticky through camera collision crossings', () => {
  const uniforms = { viewport: { width: 240, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 240, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    collisionPaddingPx: 0,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
  });
  const retained = [
    { id: 0, text: 'old 0', lines: ['old 0'], x: 80, y: 50, widthPx: 40, heightPx: 10, score: 100 },
    { id: 1, text: 'old 1', lines: ['old 1'], x: 85, y: 50, widthPx: 40, heightPx: 10, score: 99 },
  ];
  const fresh = [
    { id: 2, text: 'new 2', lines: ['new 2'], x: 180, y: 50, widthPx: 40, heightPx: 10, score: 90 },
  ];
  controller._visibleEntries = retained;
  controller._lastVisibleSet = new Set([0, 1]);
  controller._lastReason = 'camera';
  controller._lastCameraMoveAt = 100;

  const selected = controller._selectDisplayEntriesForReproject(
    retained.concat(fresh), [], 240, 120, 4, 4, 100,
  ).map((entry) => entry.id);

  assert.ok(selected.includes(0));
  assert.ok(selected.includes(1));
});

test('SvgLabelController collision grid verifies rectangles instead of rejecting shared cells', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({
    maxVisible: 2,
    collisionCellPx: 18,
    collisionPaddingPx: 0,
  });
  const selected = controller._placeMotionCandidateEntries([
    { id: 0, text: 'a', lines: ['a'], x: 2, y: 10, widthPx: 2, heightPx: 4, score: 2 },
    { id: 1, text: 'b', lines: ['b'], x: 16, y: 10, widthPx: 2, heightPx: 4, score: 1 },
  ], [], 100, 100, 18, 2);

  assert.deepEqual(selected.map((entry) => entry.id), [0, 1]);
});

test('SvgLabelController accumulates ranking evidence before swapping during sustained camera movement', () => {
  const uniforms = { viewport: { width: 260, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 260, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
    _picking: { gesture: { active: true } },
  }, {});
  controller.setConfig({
    maxVisible: 2,
    collisionCellPx: 4,
    collisionPaddingPx: 0,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
    stabilityMotionRefreshMs: 200,
    stabilityMotionReplacementRatio: 0.5,
    stabilityScoreHalfLifeMs: 600,
    stabilityTemporalHysteresis: 0.03,
  });
  const retained = [
    { id: 0, text: 'old 0', lines: ['old 0'], x: 40, y: 50, widthPx: 30, heightPx: 10, score: 100 },
    { id: 1, text: 'old 1', lines: ['old 1'], x: 110, y: 50, widthPx: 30, heightPx: 10, score: 99 },
  ];
  const fresh = [
    { id: 2, text: 'new 2', lines: ['new 2'], x: 190, y: 50, widthPx: 30, heightPx: 10, score: 20 },
  ];
  controller._visibleEntries = retained;
  controller._lastVisibleSet = new Set([0, 1]);
  controller._lastReason = 'camera';
  controller._lastCameraMoveAt = 100;

  let selected = controller._selectDisplayEntriesForReproject(
    retained.concat(fresh), [], 260, 120, 4, 2, 100,
  ).map((entry) => entry.id);
  assert.deepEqual(selected, [0, 1]);

  const shifted = [
    { ...retained[0], score: 10 },
    { ...retained[1], score: 9 },
    { ...fresh[0], score: 180 },
  ];
  selected = controller._selectDisplayEntriesForReproject(
    shifted, [], 260, 120, 4, 2, 300,
  ).map((entry) => entry.id);
  assert.deepEqual(selected, [0, 1]);

  let admittedAt = null;
  for (const now of [700, 1100, 1500, 1900, 2300]) {
    selected = controller._selectDisplayEntriesForReproject(
      shifted, [], 260, 120, 4, 2, now,
    ).map((entry) => entry.id);
    if (selected.includes(2)) {
      admittedAt = now;
      break;
    }
  }

  assert.equal(selected.length, 2);
  assert.ok(admittedAt >= 700, 'challenger should need sustained evidence before admission');
  assert.ok(selected.includes(2));
  assert.equal(selected.filter((id) => id === 0 || id === 1).length, 1);
  assert.ok(controller.debugStats().totalTemporalReplacements >= 1);
});

test('SvgLabelController keeps the transition pool available during layout-update reprojection without displacing retained labels', () => {
  const positions = new Float32Array([
    -0.6, -0.6, 0,
    -0.3, -0.3, 0,
    0.3, 0.3, 0,
    0.6, 0.6, 0,
  ]);
  const network = {
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    scheduler: { requestRender() {} },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 2,
    stabilityPreserveLayoutMembership: true,
    stabilityTransitionPoolRefillRatio: 0.75,
  });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};
  controller._candidateEntries = [0, 1, 2, 3].map((id) => ({
    id,
    text: String(id),
    lines: [String(id)],
    x: 50,
    y: 50,
    widthPx: 1,
    heightPx: 1,
    worldRadius: 0,
    score: id >= 2 ? 100 : 1,
    role: 'base',
  }));
  controller._visibleEntries = controller._candidateEntries.slice(0, 2);
  controller._lastVisibleSet = new Set([0, 1]);
  controller._lastReason = 'layout-update';

  let placementIds = null;
  const originalSelect = controller._selectDisplayEntriesForReproject.bind(controller);
  controller._selectDisplayEntriesForReproject = (entries, ...args) => {
    placementIds = entries.map((entry) => entry.id);
    return originalSelect(entries, ...args);
  };

  assert.equal(controller._reprojectVisibleUnsafe({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, 500), true);

  assert.deepEqual(placementIds, [0, 1, 2, 3]);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [0, 1]);
  assert.deepEqual(controller._candidateEntries.map((entry) => entry.id), [0, 1, 2, 3]);
});

test('SvgLabelController full layout updates do not admit fresh ranked labels when retained labels remain', () => {
  const uniforms = { viewport: { width: 240, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 240, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityPreserveLayoutMembership: true,
  });
  controller._lastReason = 'layout-update';

  const candidates = [
    { id: 0, text: 'old 0', lines: ['old 0'], x: 20, y: 50, widthPx: 12, heightPx: 8, score: 10 },
    { id: 1, text: 'old 1', lines: ['old 1'], x: 60, y: 50, widthPx: 12, heightPx: 8, score: 10 },
    { id: 2, text: 'new 2', lines: ['new 2'], x: 100, y: 50, widthPx: 12, heightPx: 8, score: 100 },
    { id: 3, text: 'new 3', lines: ['new 3'], x: 140, y: 50, widthPx: 12, heightPx: 8, score: 100 },
  ];
  controller._visibleEntries = candidates.slice(0, 2);
  controller._lastVisibleSet = new Set([0, 1]);

  assert.deepEqual(
    controller._selectDisplayEntriesForFullUpdate(candidates, [], 500).map((entry) => entry.id),
    [0, 1],
  );
});

test('SvgLabelController keeps overlapping ranked labels in the transition pool', () => {
  const positions = new Float32Array([
    0, 0, 0,
    0, 0, 0,
    0, 0, 0,
    0, 0, 0,
  ]);
  const network = {
    nodeCount: 4,
    nodeIndices: new Uint32Array([0, 1, 2, 3]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { getUniforms: () => uniforms } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 2,
    stabilityTransitionPoolFactor: 2,
  });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};

  assert.equal(controller._runFullUpdateUnsafe(uniforms, 0, { progressive: false }), true);
  assert.equal(controller._candidateEntries.length, 4);
  assert.equal(controller._visibleEntries.length, 1);
});

test('SvgLabelController transition pool preserves spatial coverage beyond a dense score cluster', () => {
  const uniforms = { viewport: { width: 220, height: 140 } };
  const controller = new SvgLabelController({
    size: { width: 220, height: 140 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    collisionPaddingPx: 0,
    stabilityEnabled: true,
  });
  const dense = Array.from({ length: 12 }, (_, id) => ({
    id,
    x: 110,
    y: 70,
    radiusPx: 0,
    worldRadius: 0,
    score: 1000 - id,
  }));
  const spread = [
    [25, 25],
    [195, 25],
    [25, 115],
    [195, 115],
  ].map(([x, y], index) => ({
    id: 12 + index,
    x,
    y,
    radiusPx: 0,
    worldRadius: 0,
    score: 100 - index,
  }));
  const pool = controller._buildSpatiallyDiverseCandidatePool(dense.concat(spread), {
    sourceAccessors: [{ get: (id) => `node ${id}` }],
    candidateLimit: 12,
    visibleTarget: 4,
    width: 220,
    height: 140,
    fontSizePx: 12,
    collisionCellPx: 4,
  });

  assert.equal(pool.length, 12);
  assert.equal(pool.filter((entry) => entry.id >= 12).length, 3);
  controller._lastReason = 'initial';
  assert.equal(controller._selectDisplayEntriesForFullUpdate(pool, [], 0).length, 4);
});

test('SvgLabelController preserved soft layout updates do not repopulate a depleted visible set', () => {
  const uniforms = { viewport: { width: 600, height: 180 } };
  const controller = new SvgLabelController({
    size: { width: 600, height: 180 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 12,
    collisionCellPx: 4,
    collisionPaddingPx: 0,
    stabilityEnabled: true,
    stabilityPreserveLayoutMembership: true,
    stabilityFadeMs: 0,
    stabilityExitGraceMs: 0,
  });
  const makeRow = (idOffset, y) => Array.from({ length: 12 }, (_, index) => ({
    id: idOffset + index,
    text: `node ${idOffset + index}`,
    lines: [`node ${idOffset + index}`],
    x: 25 + index * 48,
    y,
    widthPx: 34,
    heightPx: 10,
    score: 100 - index,
    role: 'base',
  }));

  controller._lastReason = 'initial';
  const initial = controller._selectDisplayEntriesForFullUpdate(makeRow(0, 35), [], 0);
  assert.equal(initial.length, 12);
  controller._visibleEntries = [];
  controller._lastVisibleSet = new Set();
  controller._lastReason = 'layout-update';

  const recovered = controller._selectDisplayEntriesForFullUpdate(makeRow(100, 120), [], 500);
  assert.equal(recovered.length, 0);
  assert.equal(controller._stabilityEngine.minimumVisibleFloor(12), 8);
});

test('SvgLabelController does not refresh the ranked pool when rotation depletes visible candidates', () => {
  const positions = new Float32Array([
    -0.7, -0.7, 2,
    -0.3, -0.3, 2,
    0.3, -0.3, 2,
    0.4, 0.4, 0,
  ]);
  const network = {
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  let requestedRender = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    scheduler: { requestRender() { requestedRender += 1; } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 4,
    stabilityTransitionPoolFactor: 2,
    stabilityTransitionPoolRefillRatio: 0.75,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};
  controller._needsFullReselect = false;
  controller._lastReason = 'initial';
  controller._lastFullUpdateAt = 0;
  controller._candidateEntries = [0, 1, 2, 3].map((id) => ({
    id,
    text: String(id),
    lines: [String(id)],
    x: 50,
    y: 50,
    widthPx: 8,
    heightPx: 12,
    worldRadius: 0,
    score: 100 - id,
    role: 'base',
  }));
  controller._visibleEntries = controller._candidateEntries.slice();
  controller._lastVisibleSet = new Set([0, 1, 2, 3]);

  assert.equal(controller._reprojectVisibleUnsafe({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, 500), true);

  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [3]);
  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller._lastReason, 'initial');
  assert.equal(requestedRender, 0);
});

test('SvgLabelController does not request ranked refill during mild soft layout movement', () => {
  let requestedRender = 0;
  const controller = new SvgLabelController({
    _getRenderNetwork: () => ({ nodeCount: 100 }),
    scheduler: { requestRender() { requestedRender += 1; } },
  }, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 12,
    stabilityTransitionPoolRefillRatio: 0.75,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller._lastReason = 'layout-update';
  controller._needsFullReselect = false;
  controller._lastFullUpdateAt = 0;

  controller._maybeRequestTransitionPoolRefill(500, 6);

  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller._lastReason, 'layout-update');
  assert.equal(requestedRender, 0);
});

test('SvgLabelController does not schedule follow-up work after a full pool refill', () => {
  let requestedRender = 0;
  let scheduled = null;
  const controller = new SvgLabelController({
    _getRenderNetwork: () => ({ nodeCount: 100 }),
    scheduler: {
      requestRender() { requestedRender += 1; },
      scheduleTimeout(callback, delayMs) {
        scheduled = { callback, delayMs };
        return 1;
      },
      clearScheduledTimeout() {},
    },
  }, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 12,
    stabilityTransitionPoolRefillRatio: 0.75,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller._lastReason = 'transition-pool-refill';
  controller._lastFullUpdateAt = 500;
  controller._needsFullReselect = false;
  controller._maybeRequestTransitionPoolRefill(500, 4);
  assert.equal(scheduled, null);
  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller._lastReason, 'transition-pool-refill');
  assert.equal(requestedRender, 0);
});

test('SvgLabelController suppresses depleted refill during camera movement even with layout updates', () => {
  let requestedRender = 0;
  const controller = new SvgLabelController({
    _getRenderNetwork: () => ({ nodeCount: 100 }),
    _picking: {
      gesture: {
        active: true,
        lastCameraMoveAt: Number.NEGATIVE_INFINITY,
        lastWheelAt: Number.NEGATIVE_INFINITY,
      },
    },
    scheduler: { requestRender() { requestedRender += 1; } },
  }, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 12,
    stabilityTransitionPoolRefillRatio: 0.75,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller._lastReason = 'layout-update';
  controller._needsFullReselect = false;
  controller._lastFullUpdateAt = 0;

  controller._maybeRequestTransitionPoolRefill(500, 1);

  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller._lastReason, 'layout-update');
  assert.equal(requestedRender, 0);
});

test('SvgLabelController allows one depleted layout refill when membership preservation is disabled', () => {
  let requestedRender = 0;
  const controller = new SvgLabelController({
    _getRenderNetwork: () => ({ nodeCount: 100 }),
    scheduler: { requestRender() { requestedRender += 1; } },
  }, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 12,
    stabilityPreserveLayoutMembership: false,
    stabilityTransitionPoolRefillMs: 100,
  });
  controller._stabilityEngine.seedVisible(Array.from({ length: 12 }, (_, id) => ({
    id,
    x: id * 20,
    y: 20,
    widthPx: 10,
    heightPx: 8,
  })), 0);
  controller._lastReason = 'layout-update';
  controller._needsFullReselect = false;
  controller._lastFullUpdateAt = 0;

  controller._maybeRequestTransitionPoolRefill(500, 1);

  assert.equal(controller._needsFullReselect, true);
  assert.equal(controller._lastReason, 'transition-pool-refill');
  assert.equal(requestedRender, 1);
});

test('SvgLabelController does not refresh ranked labels while the transition pool is healthy', () => {
  const positions = new Float32Array([
    -0.6, -0.6, 0,
    -0.2, -0.2, 0,
    0.2, 0.2, 0,
    0.6, 0.6, 0,
  ]);
  const network = {
    nodeCount: 4,
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  let requestedRender = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    scheduler: { requestRender() { requestedRender += 1; } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 3,
    stabilityMotionRefreshMs: 300,
    stabilityTransitionPoolRefillRatio: 0.75,
  });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};
  controller._needsFullReselect = false;
  controller._lastReason = 'initial';
  controller._lastFullUpdateAt = 0;
  controller._candidateEntries = [0, 1, 2, 3].map((id) => ({
    id,
    text: String(id),
    lines: [String(id)],
    x: 20 + id * 20,
    y: 20 + id * 20,
    widthPx: 8,
    heightPx: 12,
    worldRadius: 0,
    score: 100 - id,
    role: 'base',
  }));
  controller._visibleEntries = controller._candidateEntries.slice();
  controller._lastVisibleSet = new Set([0, 1, 2, 3]);

  assert.equal(controller._reprojectVisibleUnsafe({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, 500), true);

  assert.equal(controller._visibleEntries.length, 3);
  assert.equal(controller._needsFullReselect, false);
  assert.equal(controller._lastReason, 'initial');
  assert.equal(requestedRender, 0);
});

test('SvgLabelController camera motion does not promote soft layout reselects into ranked refreshes', () => {
  const network = { nodeCount: 4 };
  let requestedRender = 0;
  const helios = {
    network,
    _getRenderNetwork: () => network,
    scheduler: { requestRender() { requestedRender += 1; } },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    source: '$id',
    maxVisible: 3,
    stabilityMotionRefreshMs: 200,
  });
  controller._needsFullReselect = true;
  controller._lastReason = 'layout-update';
  controller._lastFullUpdateAt = 0;

  assert.equal(controller.notifyCameraMove({ origin: 'interaction', action: 'rotate' }, 500), false);
  assert.equal(controller._lastReason, 'layout-update');
  assert.equal(controller._needsFullReselect, true);
  assert.equal(requestedRender, 0);
});

test('SvgLabelController preserves transition pool refill requests raised during update reprojection', () => {
  const network = {
    nodeCount: 200,
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: { camera: { getUniforms: () => uniforms } },
    scheduler: { requestRender() {} },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 8, maxUpdateFps: 20 });
  controller.group = { remove() {} };
  controller._runFullUpdate = () => {
    controller._visibleEntries = [{ id: 1, text: '1', lines: ['1'], x: 50, y: 50, worldRadius: 1, score: 1 }];
    controller._candidateEntries = controller._visibleEntries.slice();
    controller._lastVisibleSet = new Set([1]);
    return true;
  };

  assert.equal(controller.update({ timestamp: 0 }), true);
  controller._reprojectVisible = () => {
    controller.requestFullReselect('transition-pool-refill');
    return true;
  };
  uniforms = makeUniforms(0.25);
  assert.equal(controller.update({ timestamp: 100 }), true);

  assert.equal(controller._needsFullReselect, true);
  assert.equal(controller._lastReason, 'transition-pool-refill');
  controller.destroy();
});

test('SvgLabelController stable candidate ordering keeps retained labels until challengers clear the margin', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({
    stabilityEnabled: true,
    stabilityRetainedPriority: true,
    stabilityEnterHysteresis: 1.25,
  });
  controller._lastVisibleSet = new Set([1]);

  let ordered = controller._composeStableCandidateOrder([], [
    { id: 2, score: 110 },
    { id: 1, score: 100 },
  ], 0);
  assert.deepEqual(ordered.map((entry) => entry.id), [1, 2]);

  ordered = controller._composeStableCandidateOrder([], [
    { id: 2, score: 130 },
    { id: 1, score: 100 },
  ], 0);
  assert.deepEqual(ordered.map((entry) => entry.id), [2, 1]);

  controller.setConfig({ stabilityRetainedPriority: false });
  ordered = controller._composeStableCandidateOrder([], [
    { id: 2, score: 110 },
    { id: 1, score: 100 },
  ], 0);
  assert.deepEqual(ordered.map((entry) => entry.id), [2, 1]);
});

test('SvgLabelController uses weaker retained-label hysteresis during camera motion', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({
    stabilityEnabled: true,
    stabilityRetainedPriority: true,
    stabilityEnterHysteresis: 2,
    stabilityMotionHysteresis: 1.1,
  });
  controller._lastVisibleSet = new Set([1]);

  let ordered = controller._composeStableCandidateOrder([], [
    { id: 2, score: 150 },
    { id: 1, score: 100 },
  ], 0);
  assert.deepEqual(ordered.map((entry) => entry.id), [1, 2]);

  controller._lastReason = 'motion-pool-refresh';
  ordered = controller._composeStableCandidateOrder([], [
    { id: 2, score: 150 },
    { id: 1, score: 100 },
  ], 0);
  assert.deepEqual(ordered.map((entry) => entry.id), [2, 1]);
});

test('SvgLabelController temporal ranking replaces a bounded batch after sustained advantage', () => {
  const uniforms = { viewport: { width: 500, height: 200 } };
  const controller = new SvgLabelController({
    size: { width: 500, height: 200 },
    renderer: { camera: { getUniforms: () => uniforms } },
    _picking: { gesture: { active: true } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
    stabilityRetainedPriority: true,
    stabilityMotionHysteresis: 1,
    stabilityMotionReplacementRatio: 0.5,
    stabilityMotionRefreshMs: 200,
    stabilityScoreHalfLifeMs: 500,
    stabilityTemporalHysteresis: 0.02,
  });
  controller._lastReason = 'motion-pool-refresh';
  controller._lastVisibleSet = new Set([0, 1, 2, 3]);

  const candidates = [
    { id: 0, text: 'old 0', lines: ['old 0'], x: 20, y: 40, widthPx: 12, heightPx: 8, score: 250 },
    { id: 1, text: 'old 1', lines: ['old 1'], x: 60, y: 40, widthPx: 12, heightPx: 8, score: 250 },
    { id: 2, text: 'old 2', lines: ['old 2'], x: 100, y: 40, widthPx: 12, heightPx: 8, score: 250 },
    { id: 3, text: 'old 3', lines: ['old 3'], x: 140, y: 40, widthPx: 12, heightPx: 8, score: 250 },
    { id: 4, text: 'new 4', lines: ['new 4'], x: 20, y: 90, widthPx: 12, heightPx: 8, score: 100 },
    { id: 5, text: 'new 5', lines: ['new 5'], x: 60, y: 90, widthPx: 12, heightPx: 8, score: 100 },
    { id: 6, text: 'new 6', lines: ['new 6'], x: 100, y: 90, widthPx: 12, heightPx: 8, score: 100 },
    { id: 7, text: 'new 7', lines: ['new 7'], x: 140, y: 90, widthPx: 12, heightPx: 8, score: 100 },
  ];

  controller._visibleEntries = candidates.slice(0, 4);
  let selected = controller._selectDisplayEntriesForReproject(candidates, [], 500, 200, 4, 4, 0)
    .map((entry) => entry.id);
  assert.deepEqual(selected, [0, 1, 2, 3]);

  const shifted = candidates.map((entry) => ({
    ...entry,
    score: entry.id < 4 ? 80 : 300,
  }));
  let entered = [];
  let admittedAt = null;
  for (const now of [250, 500, 750, 1000, 1250, 1500]) {
    const before = new Set(selected);
    selected = controller._selectDisplayEntriesForReproject(shifted, [], 500, 200, 4, 4, now)
      .map((entry) => entry.id);
    entered = selected.filter((id) => !before.has(id));
    if (entered.length) {
      admittedAt = now;
      break;
    }
  }
  assert.ok(entered.length > 0, 'sustained stronger candidates should eventually enter');
  assert.ok(entered.length <= 2, 'the configured motion window should bound the replacement batch');
  selected = controller._selectDisplayEntriesForReproject(shifted, [], 500, 200, 4, 4, admittedAt + 50)
    .map((entry) => entry.id);
  const cumulativeEntered = selected.filter((id) => id >= 4);
  assert.ok(cumulativeEntered.length <= 2, 'the whole motion window must respect the batch limit');
  const afterBudgetSpent = selected;
  selected = controller._selectDisplayEntriesForReproject(shifted, [], 500, 200, 4, 4, admittedAt + 100)
    .map((entry) => entry.id);
  assert.deepEqual(selected, afterBudgetSpent, 'spent motion credit must not regenerate inside the same window');
  assert.ok(controller.debugStats().totalTemporalReplacements >= entered.length);

  const stickyController = new SvgLabelController({
    size: { width: 500, height: 200 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  stickyController.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
    stabilityRetainedPriority: true,
    stabilityMotionHysteresis: 1,
    stabilityMotionReplacementRatio: 0,
    stabilityScoreHalfLifeMs: 300,
    stabilityTemporalHysteresis: 0,
  });
  stickyController._lastReason = 'motion-pool-refresh';
  stickyController._lastVisibleSet = new Set([0, 1, 2, 3]);
  stickyController._visibleEntries = candidates.slice(0, 4);
  selected = stickyController._selectDisplayEntriesForReproject(candidates, [], 500, 200, 4, 4, 0)
    .map((entry) => entry.id);
  assert.deepEqual(selected, [0, 1, 2, 3]);
  selected = stickyController._selectDisplayEntriesForFullUpdate(shifted, [], 400).map((entry) => entry.id);
  assert.deepEqual(selected, [0, 1, 2, 3]);
});

test('SvgLabelController lifecycle rejects motion challengers below hysteresis', () => {
  const uniforms = { viewport: { width: 500, height: 200 } };
  const controller = new SvgLabelController({
    size: { width: 500, height: 200 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 4,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityDuringInteraction: true,
    stabilityMotionHysteresis: 2,
    stabilityMotionReplacementRatio: 0.5,
  });
  controller._lastReason = 'motion-pool-refresh';

  const candidates = [
    { id: 0, text: 'old 0', lines: ['old 0'], x: 20, y: 40, widthPx: 12, heightPx: 8, score: 100 },
    { id: 1, text: 'old 1', lines: ['old 1'], x: 60, y: 40, widthPx: 12, heightPx: 8, score: 100 },
    { id: 2, text: 'old 2', lines: ['old 2'], x: 100, y: 40, widthPx: 12, heightPx: 8, score: 100 },
    { id: 3, text: 'old 3', lines: ['old 3'], x: 140, y: 40, widthPx: 12, heightPx: 8, score: 100 },
    { id: 4, text: 'new 4', lines: ['new 4'], x: 20, y: 90, widthPx: 12, heightPx: 8, score: 150 },
    { id: 5, text: 'new 5', lines: ['new 5'], x: 60, y: 90, widthPx: 12, heightPx: 8, score: 150 },
  ];

  controller._visibleEntries = candidates.slice(0, 4);
  assert.deepEqual(
    controller._selectDisplayEntriesForReproject(candidates, [], 500, 200, 4, 4, 0)
      .map((entry) => entry.id),
    [0, 1, 2, 3],
  );
  assert.deepEqual(
    controller._selectDisplayEntriesForFullUpdate(candidates, [], 200)
      .map((entry) => entry.id),
    [0, 1, 2, 3],
  );
});

test('SvgLabelController exiting labels reserve collision space until fade completion', () => {
  const uniforms = { viewport: { width: 200, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 200, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 1,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityFadeMs: 500,
    stabilityMotionReplacementRatio: 1,
  });
  controller._lastReason = 'motion-pool-refresh';
  controller._visibleEntries = [
    { id: 0, text: 'old', lines: ['old'], x: 60, y: 40, widthPx: 40, heightPx: 16, score: 100 },
  ];

  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate([], [], 100), []);

  const candidate = [
    { id: 1, text: 'new', lines: ['new'], x: 60, y: 40, widthPx: 40, heightPx: 16, score: 300 },
  ];
  assert.deepEqual(
    controller._selectDisplayEntriesForFullUpdate(candidate, [], 200).map((entry) => entry.id),
    [],
  );
  assert.deepEqual(
    controller._selectDisplayEntriesForFullUpdate(candidate, [], 700).map((entry) => entry.id),
    [1],
  );
});

test('SvgLabelController cools removed labels before allowing re-entry', () => {
  const uniforms = { viewport: { width: 200, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 200, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 1,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityFadeMs: 100,
    stabilityExitGraceMs: 500,
    stabilityMotionReplacementRatio: 1,
  });
  controller._lastReason = 'motion-pool-refresh';
  const candidate = [
    { id: 0, text: 'label', lines: ['label'], x: 60, y: 40, widthPx: 40, heightPx: 16, score: 100 },
  ];

  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate(candidate, [], 0).map((entry) => entry.id), [0]);
  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate([], [], 10), []);
  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate(candidate, [], 150), []);
  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate(candidate, [], 520).map((entry) => entry.id), [0]);
});

test('SvgLabelController exposes internal label stability debug counters', () => {
  const uniforms = { viewport: { width: 200, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 200, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 2,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityFadeMs: 100,
  });

  const first = [
    { id: 0, text: 'zero', lines: ['zero'], x: 20, y: 40, widthPx: 12, heightPx: 8, score: 100 },
    { id: 1, text: 'one', lines: ['one'], x: 60, y: 40, widthPx: 12, heightPx: 8, score: 90 },
  ];
  const second = [
    { id: 1, text: 'one', lines: ['one'], x: 60, y: 40, widthPx: 12, heightPx: 8, score: 90 },
    { id: 2, text: 'two', lines: ['two'], x: 100, y: 40, widthPx: 12, heightPx: 8, score: 120 },
  ];

  assert.deepEqual(controller._selectDisplayEntriesForFullUpdate(first, [], 0).map((entry) => entry.id), [0, 1]);
  assert.deepEqual(
    controller._selectDisplayEntriesForFullUpdate(second, [], 200).map((entry) => entry.id).sort((a, b) => a - b),
    [1, 2],
  );

  const stats = controller.debugStats();
  assert.equal(stats.visibleIds.length, 2);
  assert.ok(stats.totalEntered >= 3);
  assert.ok(stats.totalExited >= 1);
  assert.ok(stats.recentUpdates.length >= 2);
  assert.ok(Number.isFinite(stats.lastDurationMs));
});

test('SvgLabelController caps large debug id arrays', () => {
  const uniforms = { viewport: { width: 20000, height: 120 } };
  const controller = new SvgLabelController({
    size: { width: 20000, height: 120 },
    renderer: { camera: { getUniforms: () => uniforms } },
  }, {});
  controller.setConfig({
    maxVisible: 300,
    collisionCellPx: 4,
    stabilityEnabled: true,
    stabilityFadeMs: 0,
  });
  const candidates = Array.from({ length: 300 }, (_, id) => ({
    id,
    text: String(id),
    lines: [String(id)],
    x: 20 + id * 60,
    y: 50,
    widthPx: 12,
    heightPx: 8,
    score: 1000 - id,
  }));

  assert.equal(controller._selectDisplayEntriesForFullUpdate(candidates, [], 0).length, 300);

  const stats = controller.debugStats();
  const last = stats.recentUpdates.at(-1);
  assert.equal(last.visibleCount, 300);
  assert.equal(last.visibleIds.length, 256);
  assert.equal(last.visibleIdsTruncated, true);
});

test('SvgLabelController can remove obsolete labels immediately despite fade config', () => {
  withMockSvgDocument(() => {
    const controller = new SvgLabelController({}, {});
    controller.group = new MockSvgElement('g');
    controller.setConfig({ stabilityEnabled: true, stabilityFadeMs: 500 });
    controller._visibleEntries = [
      { id: 1, text: 'one', lines: ['one'], x: 10, y: 10, worldRadius: 1, score: 1 },
      { id: 2, text: 'two', lines: ['two'], x: 20, y: 20, worldRadius: 1, score: 1 },
    ];
    controller._renderVisible({ immediate: true });
    const staleNode = controller._labelNodeById.get('base:1');

    controller._visibleEntries = [
      { id: 2, text: 'two', lines: ['two'], x: 20, y: 20, worldRadius: 1, score: 1 },
    ];
    controller._renderVisible({ immediate: true });

    assert.equal(controller._labelNodeById.has('base:1'), false);
    assert.equal(staleNode.style.display, 'none');
    assert.equal(staleNode.style.opacity, '');
    assert.equal(staleNode.style.transition, '');
    assert.equal(staleNode.dataset.nodeId, '');
    assert.equal(controller._fadeTimers.size, 0);
  });
});

test('SvgLabelController caps pooled hidden text nodes after churn', () => {
  withMockSvgDocument(() => {
    const controller = new SvgLabelController({}, {});
    controller.group = new MockSvgElement('g');
    controller.setConfig({ maxVisible: 2, stabilityEnabled: true, stabilityFadeMs: 0 });
    controller._visibleEntries = Array.from({ length: 40 }, (_, id) => ({
      id,
      text: String(id),
      lines: [String(id)],
      x: 10 + id,
      y: 10,
      worldRadius: 1,
      score: 1,
    }));
    controller._renderVisible({ immediate: true });
    assert.equal(controller._pool.length, 40);

    controller._visibleEntries = [];
    controller._renderVisible({ immediate: true });

    assert.equal(controller._labelNodeById.size, 0);
    assert.equal(controller._freeTextNodes.length, 14);
    assert.equal(controller._pool.length, 14);
    assert.equal(controller.group.children.length, 14);
  });
});

test('SvgLabelController progressively ranks huge graphs in cancellable chunks', async () => {
  const count = 100000;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = 2;
    positions[i * 3 + 1] = 2;
  }
  positions[(count - 1) * 3] = 0;
  positions[(count - 1) * 3 + 1] = 0;
  const nodeIndices = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) nodeIndices[i] = i;
  let bufferAccessCalls = 0;
  const network = {
    nodeCount: count,
    nodeIndices,
    withBufferAccess: (fn) => {
      bufferAccessCalls += 1;
      return fn();
    },
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: {
      camera: {
        zoom: 1,
        getUniforms: () => uniforms,
      },
    },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 4 });

  assert.equal(controller._runFullUpdate(uniforms, 0), false);
  assert.ok(controller._progressiveRankJob);
  assert.deepEqual(controller._visibleEntries, []);

  await waitForProgressiveLabels(controller);

  assert.equal(controller._progressiveRankJob, null);
  assert.ok(bufferAccessCalls > 2);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [count - 1]);
});

test('SvgLabelController cancels progressive ranking when label data changes', async () => {
  const count = 100000;
  const positions = new Float32Array(count * 3);
  const nodeIndices = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) nodeIndices[i] = i;
  let dataVersion = 0;
  const network = {
    nodeCount: count,
    nodeIndices,
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => dataVersion,
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: {
      camera: {
        zoom: 1,
        getUniforms: () => uniforms,
      },
    },
    scheduler: { requestRender() {} },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 4 });

  assert.equal(controller._runFullUpdate(uniforms, 0), false);
  assert.ok(controller._progressiveRankJob);
  dataVersion += 1;

  await waitForProgressiveLabels(controller, 5);

  assert.equal(controller._progressiveRankJob, null);
  assert.equal(controller._needsFullReselect, true);
  assert.deepEqual(controller._visibleEntries, []);
});

test('SvgLabelController lets motion progressive refresh finish across view drift', async () => {
  const count = 100000;
  const positions = new Float32Array(count * 3);
  const nodeIndices = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) nodeIndices[i] = i;
  const network = {
    nodeCount: count,
    nodeIndices,
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeVersion: () => 0,
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const makeUniforms = (panX) => ({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      panX, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  });
  let uniforms = makeUniforms(0);
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    renderer: {
      camera: {
        zoom: 1,
        getUniforms: () => uniforms,
      },
    },
    scheduler: { requestRender() {} },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, source: '$id', maxVisible: 4 });
  controller.group = { remove() {} };
  controller._renderVisible = () => {};
  controller._lastReason = 'motion-pool-refresh';
  controller._needsFullReselect = true;

  assert.equal(controller.update({ timestamp: 0 }), false);
  assert.ok(controller._progressiveRankJob);
  uniforms = makeUniforms(0.1);
  assert.equal(controller.update({ timestamp: 16 }), false);
  assert.ok(controller._progressiveRankJob);

  await waitForProgressiveLabels(controller);

  assert.equal(controller._progressiveRankJob, null);
  assert.equal(controller._needsFullReselect, false);
  assert.ok(controller._visibleEntries.length > 0);
});

test('SvgLabelController hovered-node selection mode projects only the hovered node', () => {
  const positions = new Float32Array([
    -0.5, -0.5, 0,
    0.25, 0.25, 0,
    0.75, 0.75, 0,
  ]);
  const network = {
    withBufferAccess: (fn) => fn(),
    get nodeIndices() {
      throw new Error('hovered-node mode should not iterate nodeIndices');
    },
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, selectionMode: 'hovered-node', source: '$id' });
  controller._hoveredNode = 1;

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [1]);
  assert.equal(controller._visibleEntries[0].text, '1');
});

test('SvgLabelController hovered-node GPU delegate path requests only the hovered node', async () => {
  const network = {
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => null,
  };
  const delegate = {
    getNodePositionView() {
      return null;
    },
  };
  const requested = [];
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'delegate', delegate }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    scheduler: { requestRender() {} },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
    async snapshotNodePositions(ids) {
      requested.push(Array.from(ids));
      return {
        ids: Uint32Array.from(ids),
        positions: new Float32Array([0.25, 0.25, 0]),
        count: ids.length,
        version: 1,
        source: 'test',
      };
    },
    async snapshotDelegatePositions() {
      throw new Error('hovered-node labels should not request a full delegate snapshot');
    },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({ enabled: true, selectionMode: 'hovered-node', source: '$id' });
  controller._hoveredNode = 1;
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };

  assert.equal(controller._runFullUpdate(uniforms, performance.now()), false);
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(controller._runFullUpdate(uniforms, performance.now() + 20), true);

  assert.deepEqual(requested, [[1]]);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController can combine selected-only labels with a separate hovered-node overlay', () => {
  const positions = new Float32Array([
    -0.5, -0.5, 0,
    0.0, 0.0, 0,
    0.5, 0.5, 0,
  ]);
  const nodeStates = new Uint32Array([2, 0, 0]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      if (name === '_helios_visuals_state') return { view: nodeStates };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    constructor: { STATES: { SELECTED: 2 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'selected-only',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 8,
  });
  controller._hoveredNode = 1;

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [0]);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController keeps selected-only delegate labels while resolving hovered-node overlay', async () => {
  const nodeStates = new Uint32Array([2, 0, 0]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_state') return { view: nodeStates };
      return null;
    },
  };
  const delegate = {
    getNodePositionView() {
      return null;
    },
  };
  const positionsById = new Map([
    [0, [-0.5, -0.5, 0]],
    [1, [0, 0, 0]],
  ]);
  const requested = [];
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'delegate', delegate }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    scheduler: { requestRender() {} },
    constructor: { STATES: { SELECTED: 2 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
    async snapshotNodePositions(ids) {
      requested.push(Array.from(ids));
      const packed = new Float32Array(ids.length * 3);
      for (let i = 0; i < ids.length; i += 1) {
        packed.set(positionsById.get(ids[i]) ?? [0, 0, 0], i * 3);
      }
      return {
        ids: Uint32Array.from(ids),
        positions: packed,
        count: ids.length,
        version: 1,
        source: 'test',
      };
    },
    async snapshotDelegatePositions() {
      throw new Error('selected-only hover labels should not request a full delegate snapshot');
    },
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'selected-only',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 8,
  });
  controller._hoveredNode = 1;
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };

  assert.equal(controller._runFullUpdate(uniforms, performance.now()), false);
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(controller._runFullUpdate(uniforms, performance.now() + 20), true);

  assert.deepEqual(
    requested
      .map((ids) => [...ids].sort((a, b) => a - b))
      .sort((a, b) => (a[0] ?? -1) - (b[0] ?? -1)),
    [[0], [1]],
  );
  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), [0]);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController hover overlay stays separate from regular labels', () => {
  const positions = new Float32Array([
    -0.5, -0.5, 0,
    0.0, 0.0, 0,
    0.5, 0.5, 0,
  ]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'hovered-node',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 8,
  });
  controller._hoveredNode = 1;

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  const visibleIds = controller._visibleEntries.map((entry) => entry.id);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1], 'hovered label should be visible as overlay');
  assert.ok(controller._visibleEntries.every((entry) => entry.role === 'base'), 'regular labels should remain base entries');
  assert.ok(controller._hoverEntries.every((entry) => entry.role === 'hover'), 'hover labels should remain overlay entries');
  assert.ok(visibleIds.includes(0) || visibleIds.includes(2), 'at least one regular label should remain visible');
});

test('SvgLabelController hover overlay does not count against regular label limit', () => {
  const positions = new Float32Array([
    -0.7, -0.7, 0,
    0.7, 0.7, 0,
    0.0, 0.7, 0,
  ]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'ranked',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 1,
  });
  controller._hoveredNode = 1;

  assert.equal(controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now()), true);

  assert.equal(controller._visibleEntries.length, 1);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController hover-only overlay update preserves regular label membership', () => {
  const positions = new Float32Array([
    -0.7, -0.7, 0,
    0.0, 0.0, 0,
    0.7, 0.7, 0,
  ]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'ranked',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 2,
  });
  const uniforms = {
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  };

  assert.equal(controller._runFullUpdate(uniforms, performance.now()), true);
  const before = controller._visibleEntries.map((entry) => entry.id);
  controller._hoveredNode = 1;

  assert.equal(controller._updateHoverOverlay(uniforms, performance.now() + 10), true);

  assert.deepEqual(controller._visibleEntries.map((entry) => entry.id), before);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1]);
});

test('SvgLabelController hover overlay allows overlap with regular labels', () => {
  const positions = new Float32Array([
    0.0, 0.0, 0,
    0.0, 0.0, 0,
    0.8, 0.8, 0,
  ]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'ranked',
    hoveredNodeEnabled: true,
    source: '$id',
    hoveredNodeSource: '$id',
    maxVisible: 8,
  });
  controller._hoveredNode = 1;

  assert.equal(controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now()), true);

  const visibleIds = controller._visibleEntries.map((entry) => entry.id);
  assert.deepEqual(controller._hoverEntries.map((entry) => entry.id), [1]);
  assert.ok(visibleIds.includes(0), 'regular label at the hover label position should remain visible');
  assert.ok(visibleIds.includes(2));
});

test('SvgLabelController selected-only space-aware mode applies regular collision culling to selected labels', () => {
  const positions = new Float32Array([
    0, 0, 0,
    0.01, 0, 0,
  ]);
  const nodeStates = new Uint32Array([2, 2]);
  const network = {
    nodeIndices: new Uint32Array([0, 1]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positions };
      if (name === '_helios_visuals_state') return { view: nodeStates };
      return null;
    },
  };
  const helios = {
    network,
    _getRenderNetwork: () => network,
    positions: () => ({ source: 'network', delegate: null }),
    size: { width: 100, height: 100 },
    renderer: { camera: { zoom: 1 } },
    constructor: { STATES: { SELECTED: 2 } },
    nodeSizeBase: () => 0,
    nodeSizeScale: () => 0,
    nodeOutlineWidthBase: () => 0,
    nodeOutlineWidthScale: () => 0,
    semanticZoomExponent: () => 0,
    _buildPositionDelegateContext: () => ({ network }),
  };
  const controller = new SvgLabelController(helios, {});
  controller.setConfig({
    enabled: true,
    selectionMode: 'selected-only',
    selectedOnlySpaceAware: true,
    source: '$id',
    maxVisible: 8,
  });

  const changed = controller._runFullUpdate({
    viewProjection: new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ]),
    viewport: { width: 100, height: 100 },
    mode: '2d',
    projectionType: 'orthographic',
    right: [1, 0, 0],
  }, performance.now());

  assert.equal(changed, true);
  assert.equal(controller._visibleEntries.length, 1);
});

test('SvgLabelController enables selected-only space-aware placement by default', () => {
  const controller = new SvgLabelController({}, {});
  assert.equal(controller.getConfig().selectedOnlySpaceAware, true);
});

test('SvgLabelController truncates single-line labels with maxChars', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({ maxChars: 5, maxRows: 1 });
  const formatted = controller._formatLabelText('abcdefg', 12);
  assert.ok(formatted);
  assert.deepEqual(formatted.lines, ['ab...']);
});

test('SvgLabelController wraps multi-line labels and appends ellipsis when clipped', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({ maxChars: 4, maxRows: 3 });
  const formatted = controller._formatLabelText('abcdefghijklm', 12);
  assert.ok(formatted);
  assert.deepEqual(formatted.lines, ['abcd', 'efgh', 'i...']);
});

test('SvgLabelController radius factor maps -1/0/1 to below/center/above', () => {
  const controller = new SvgLabelController({}, {});
  controller.setConfig({ offsetPx: 0, offsetRadiusFactor: 1 });
  assert.equal(controller._computeLabelScreenY(100, 20), 80);
  controller.setConfig({ offsetRadiusFactor: 0 });
  assert.equal(controller._computeLabelScreenY(100, 20), 100);
  controller.setConfig({ offsetRadiusFactor: -1 });
  assert.equal(controller._computeLabelScreenY(100, 20), 120);
});
