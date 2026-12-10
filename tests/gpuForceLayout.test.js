import test from 'node:test';
import assert from 'node:assert/strict';
import { Helios } from '../src/Helios.js';
import { StaticLayout, WorkerLayout } from '../src/layouts/Layout.js';
import { D3Force3DLayout } from '../src/layouts/d3force3dLayoutWorker.js';
import { GpuForceLayout, resolveGpuForceAutoTuning } from '../src/layouts/GpuForceLayout.js';
import { predictLayoutTuningOptions } from '../src/layouts/layoutTuningModel.generated.js';
import {
  applyComponentAwareInitialPositions,
  buildActiveComponentMetadata,
  buildComponentHaloTargets,
  buildGpuForceAdjacency,
  GpuForcePositionDelegate,
  resolveUmapEpochCount,
  warmStartUmapPositionsFromTopology,
} from '../src/delegates/GpuForcePositionDelegate.js';
import { PositionDelegate } from '../src/delegates/PositionDelegate.js';
import { buildSparklinePath } from '../src/ui/panels/LayoutPanel.js';

const ATTRIBUTE_TYPE = {
  String: 0,
  Boolean: 1,
  Float: 2,
};

function createStubNetwork() {
  return {
    nodeCapacity: 4,
    nodeIndices: new Uint32Array([0, 1, 2, 3]),
    edgeIndices: new Uint32Array([0, 1]),
    edgesView: new Uint32Array([0, 1, 1, 2]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({
      view: new Float32Array([
        0, 0, 0,
        1, 0, 0,
        2, 0, 0,
        3, 0, 0,
      ]),
    }),
  };
}

function createSizedStubNetwork(nodeCount) {
  const safeNodeCount = Math.max(0, Math.floor(Number(nodeCount) || 0));
  const nodeIndices = new Uint32Array(safeNodeCount);
  for (let i = 0; i < safeNodeCount; i += 1) {
    nodeIndices[i] = i;
  }
  return {
    ...createStubNetwork(),
    nodeCapacity: safeNodeCount,
    nodeIndices,
  };
}

function createUmapFlaggedNetwork({
  umap = true,
  edgeWeightAttribute = 'umap_weight',
  nodeMassAttribute = 'umap_mass',
  umapA = 1.7,
  umapB = 0.83,
  umapGamma = 1.25,
  umapNegativeSampleRate = 7,
  umapEpochs = 500,
} = {}) {
  const base = createStubNetwork();
  const numericAttributes = new Map([
    ['umap', { type: ATTRIBUTE_TYPE.Boolean, view: new Uint8Array([umap ? 1 : 0]) }],
    ['umap_a', { type: ATTRIBUTE_TYPE.Float, view: new Float32Array([umapA]) }],
    ['umap_b', { type: ATTRIBUTE_TYPE.Float, view: new Float32Array([umapB]) }],
    ['umap_gamma', { type: ATTRIBUTE_TYPE.Float, view: new Float32Array([umapGamma]) }],
    ['umap_negative_sample_rate', { type: ATTRIBUTE_TYPE.Float, view: new Float32Array([umapNegativeSampleRate]) }],
    ['umap_n_epochs', { type: ATTRIBUTE_TYPE.Float, view: new Float32Array([umapEpochs]) }],
  ]);
  const stringAttributes = new Map([
    ['umap_edge_weight_attr', edgeWeightAttribute],
    ['umap_node_mass_attr', nodeMassAttribute],
  ]);
  return {
    ...base,
    hasEdgeAttribute(name) {
      return name === edgeWeightAttribute;
    },
    hasNodeAttribute(name) {
      return name === nodeMassAttribute;
    },
    getNetworkAttributeInfo(name) {
      if (stringAttributes.has(name)) return { type: ATTRIBUTE_TYPE.String, dimension: 1 };
      if (numericAttributes.has(name)) return { type: numericAttributes.get(name).type, dimension: 1 };
      return null;
    },
    getNetworkAttributeBuffer(name) {
      const attribute = numericAttributes.get(name) ?? null;
      if (!attribute) return null;
      return { view: attribute.view };
    },
    getNetworkStringAttribute(name) {
      return stringAttributes.get(name) ?? null;
    },
  };
}

function createStubHelios() {
  const state = { source: 'network', delegate: null };
  let renderRequests = 0;
  let stopCalls = 0;
  let lastStopReason = null;
  return {
    scheduler: {
      requestRender: () => { renderRequests += 1; },
    },
    stopLayout(reason = 'user') {
      stopCalls += 1;
      lastStopReason = reason;
      return this;
    },
    positions(options) {
      if (arguments.length === 0) {
        return { ...state };
      }
      if (options?.source === 'delegate') {
        state.source = 'delegate';
        state.delegate = options.delegate ?? null;
      } else {
        state.source = 'network';
        state.delegate = options?.delegate ?? null;
      }
      return this;
    },
    getRenderRequests: () => renderRequests,
    getStopCalls: () => stopCalls,
    getLastStopReason: () => lastStopReason,
    getState: () => ({ ...state }),
  };
}

function createTopologyNetwork(positions) {
  const positionView = new Float32Array(positions);
  const nodeCount = Math.floor(positionView.length / 3);
  const nodeIndices = new Uint32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) {
    nodeIndices[i] = i;
  }
  const edgeCount = Math.max(0, nodeCount - 1);
  const edgeIndices = new Uint32Array(edgeCount);
  const edgesView = new Uint32Array(Math.max(1, edgeCount) * 2);
  for (let i = 0; i < edgeCount; i += 1) {
    edgeIndices[i] = i;
    edgesView[i * 2] = i;
    edgesView[i * 2 + 1] = i + 1;
  }

  return {
    nodeCapacity: nodeCount,
    nodeIndices,
    edgeIndices,
    edgesView,
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
}

function createWeightedTopologyNetwork({
  positions,
  edgeWeights = [2],
  nodeStrength = [2, 2],
  edgeWeightAttribute = 'w',
  strengthAttribute = '_helios_layout_strength',
} = {}) {
  const base = createTopologyNetwork(positions ?? [
    0, 0, 0,
    10, 0, 0,
  ]);
  const edgeWeightView = new Float32Array(edgeWeights);
  const nodeStrengthView = new Float32Array(nodeStrength);
  let strengthResolveCalls = 0;
  return {
    ...base,
    edgeCapacity: Math.max(edgeWeightView.length, base.edgeIndices.length),
    hasEdgeAttribute(name) {
      return name === edgeWeightAttribute;
    },
    getEdgeAttributeVersion(name) {
      return name === edgeWeightAttribute ? 3 : 0;
    },
    getNodeAttributeVersion(name) {
      return name === strengthAttribute ? 5 : base.getNodeAttributeBuffer(name)?.version ?? 0;
    },
    getNodeAttributeBuffer(name) {
      if (name === strengthAttribute) return { view: nodeStrengthView, version: 5 };
      return base.getNodeAttributeBuffer(name);
    },
    getEdgeAttributeBuffer(name) {
      if (name === edgeWeightAttribute) return { view: edgeWeightView, version: 3 };
      return base.getEdgeAttributeBuffer(name);
    },
    __heliosResolveLayoutStrengthAttribute(name = null) {
      assert.equal(name, edgeWeightAttribute);
      strengthResolveCalls += 1;
      return { name: strengthAttribute, version: 5, edgeWeightAttribute };
    },
    getStrengthResolveCalls: () => strengthResolveCalls,
  };
}

function createIsolatedTopologyNetwork(positions) {
  const positionView = new Float32Array(positions);
  const nodeCount = Math.floor(positionView.length / 3);
  const nodeIndices = new Uint32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) {
    nodeIndices[i] = i;
  }

  return {
    nodeCapacity: nodeCount,
    nodeIndices,
    edgeIndices: new Uint32Array(0),
    edgesView: new Uint32Array(0),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
}

function createFakeWebGPUDevice() {
  const writes = [];
  const dispatchCalls = [];
  const copyCalls = [];
  const clearCalls = [];
  const computePasses = [];
  const shaderModules = [];
  const bindGroupLayouts = [];
  const queue = {
    writeBuffer(buffer, offset, data, dataOffset = 0, size = undefined) {
      let copy = null;
      if (data instanceof Float32Array) {
        copy = new Float32Array(data);
      } else if (data instanceof Uint32Array) {
        copy = new Uint32Array(data);
      } else if (data instanceof ArrayBuffer) {
        const byteOffset = Math.max(0, dataOffset | 0);
        const byteLength = size == null ? Math.max(0, data.byteLength - byteOffset) : Math.max(0, size | 0);
        copy = new Uint8Array(data.slice(byteOffset, byteOffset + byteLength));
      } else if (ArrayBuffer.isView(data)) {
        const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        copy = new Uint8Array(bytes);
      }
      writes.push({ label: buffer?.label ?? null, offset, data: copy });
    },
    submit() {},
  };

  const device = {
    queue,
    createBuffer({ size, usage, label }) {
      return {
        size,
        usage,
        label,
        destroy() { this.destroyed = true; },
      };
    },
    createBindGroupLayout(descriptor = {}) {
      bindGroupLayouts.push(descriptor);
      return { descriptor };
    },
    createShaderModule(descriptor = {}) {
      shaderModules.push(descriptor.code ?? '');
      return {};
    },
    createPipelineLayout() { return {}; },
    createComputePipeline(descriptor) {
      return { descriptor, getBindGroupLayout: () => ({ descriptor }) };
    },
    createBindGroup(descriptor) { return { descriptor }; },
    createCommandEncoder() {
      return {
        beginComputePass({ label } = {}) {
          const record = { label, pipeline: null, bindGroup: null, dispatch: null };
          computePasses.push(record);
          return {
            setPipeline(pipeline) { record.pipeline = pipeline; },
            setBindGroup(_index, bindGroup) { record.bindGroup = bindGroup; },
            dispatchWorkgroups(x, y = 1, z = 1) {
              dispatchCalls.push({ x, y, z });
              record.dispatch = { x, y, z };
            },
            end() {},
          };
        },
        copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size) {
          copyCalls.push({
            sourceLabel: source?.label ?? null,
            sourceOffset,
            destinationLabel: destination?.label ?? null,
            destinationOffset,
            size,
          });
        },
        clearBuffer(buffer, offset, size) { clearCalls.push({ label: buffer.label, offset, size }); },
        finish() { return {}; },
      };
    },
  };

  return { device, writes, dispatchCalls, copyCalls, clearCalls, computePasses, shaderModules, bindGroupLayouts };
}

function countStorageBindings(descriptor = {}) {
  return (descriptor.entries ?? []).reduce((count, entry) => {
    const type = entry?.buffer?.type;
    return count + (type === 'storage' || type === 'read-only-storage' ? 1 : 0);
  }, 0);
}

function maxStorageBindings(descriptors = []) {
  return descriptors.reduce((maxCount, descriptor) => Math.max(maxCount, countStorageBindings(descriptor)), 0);
}

function writeDataAsFloat32(entry) {
  if (entry?.data instanceof Float32Array) return entry.data;
  if (entry?.data instanceof Uint8Array) {
    const bytes = entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength);
    return new Float32Array(bytes);
  }
  if (entry?.data instanceof ArrayBuffer) return new Float32Array(entry.data);
  return new Float32Array(0);
}

function createFakeWebGL2Context() {
  let textureId = 1;
  let texImageCalls = 0;
  let texSubImageCalls = 0;
  const gl = {
    MAX_TEXTURE_SIZE: 64,
    TEXTURE_2D: 0x0DE1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    CLAMP_TO_EDGE: 0x812F,
    NEAREST: 0x2600,
    UNPACK_ALIGNMENT: 0x0CF5,
    UNPACK_ROW_LENGTH: 0x0CF2,
    FLOAT: 0x1406,
    RGB32F: 0x8815,
    RGB: 0x1907,
    createTexture() {
      return { id: textureId += 1 };
    },
    deleteTexture() {},
    bindTexture() {},
    texParameteri() {},
    pixelStorei() {},
    texImage2D() { texImageCalls += 1; },
    texSubImage2D() { texSubImageCalls += 1; },
    getParameter(param) {
      if (param === this.MAX_TEXTURE_SIZE) return 64;
      return 0;
    },
  };
  return {
    gl,
    getTexImageCalls: () => texImageCalls,
    getTexSubImageCalls: () => texSubImageCalls,
  };
}

function createFakeWebGL2ComputeContext(maxTextureSize = 64) {
  let textureId = 1;
  let shaderId = 1;
  let programId = 1;
  let framebufferId = 1;
  let vaoId = 1;
  let texImageCalls = 0;
  let texSubImageCalls = 0;
  const texImagePayloads = [];
  const texSubImagePayloads = [];
  const readPixelsCalls = [];
  const uniformCalls = [];
  const shaderSources = [];
  let drawArraysCalls = 0;
  let currentFramebuffer = null;
  let currentProgram = null;
  let currentVao = null;
  let currentActiveTexture = 0x84C0;
  const viewport = new Int32Array([0, 0, 1, 1]);
  const enabledCaps = new Set([0x0B71, 0x0BE2]);
  const completeStatus = 0x8CD5;
  const gl = {
    MAX_TEXTURE_SIZE: 0x0D33,
    FRAMEBUFFER_BINDING: 0x8CA6,
    VERTEX_ARRAY_BINDING: 0x85B5,
    CURRENT_PROGRAM: 0x8B8D,
    VIEWPORT: 0x0BA2,
    ACTIVE_TEXTURE: 0x84E0,
    TEXTURE0: 0x84C0,
    TEXTURE_2D: 0x0DE1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    CLAMP_TO_EDGE: 0x812F,
    NEAREST: 0x2600,
    FLOAT: 0x1406,
    UNSIGNED_INT: 0x1405,
    RGBA32F: 0x8814,
    RGBA: 0x1908,
    R32UI: 0x8236,
    R32F: 0x822E,
    RED: 0x1903,
    RED_INTEGER: 0x8D94,
    COLOR_ATTACHMENT0: 0x8CE0,
    COLOR_ATTACHMENT1: 0x8CE1,
    COLOR_ATTACHMENT2: 0x8CE2,
    FRAMEBUFFER: 0x8D40,
    FRAMEBUFFER_COMPLETE: completeStatus,
    VERTEX_SHADER: 0x8B31,
    FRAGMENT_SHADER: 0x8B30,
    COMPILE_STATUS: 0x8B81,
    LINK_STATUS: 0x8B82,
    TRIANGLES: 0x0004,
    BLEND: 0x0BE2,
    DEPTH_TEST: 0x0B71,
    RGBA32UI: 0x8D70,
    createTexture() {
      return { id: textureId += 1 };
    },
    deleteTexture() {},
    bindTexture() {},
    texParameteri() {},
    texImage2D(...args) {
      texImageCalls += 1;
      texImagePayloads.push(args);
    },
    texSubImage2D(...args) {
      texSubImageCalls += 1;
      texSubImagePayloads.push(args);
    },
    createShader(type) { return { id: shaderId += 1, type }; },
    shaderSource(_shader, source) { shaderSources.push(source); },
    compileShader() {},
    getShaderParameter(_shader, param) {
      return param === this.COMPILE_STATUS;
    },
    getShaderInfoLog() { return ''; },
    deleteShader() {},
    createProgram() { return { id: programId += 1 }; },
    attachShader() {},
    linkProgram() {},
    getProgramParameter(_program, param) {
      return param === this.LINK_STATUS;
    },
    getProgramInfoLog() { return ''; },
    deleteProgram() {},
    getUniformLocation(_program, name) { return name; },
    createFramebuffer() { return { id: framebufferId += 1 }; },
    deleteFramebuffer() {},
    bindFramebuffer(_target, framebuffer) { currentFramebuffer = framebuffer ?? null; },
    framebufferTexture2D() {},
    drawBuffers() {},
    checkFramebufferStatus() { return completeStatus; },
    createVertexArray() { return { id: vaoId += 1 }; },
    bindVertexArray(vao) { currentVao = vao ?? null; },
    deleteVertexArray() {},
    viewport(x, y, width, height) {
      viewport[0] = x;
      viewport[1] = y;
      viewport[2] = width;
      viewport[3] = height;
    },
    useProgram(program) { currentProgram = program ?? null; },
    activeTexture(textureUnit) { currentActiveTexture = textureUnit; },
    uniform1i(location, value) { uniformCalls.push({ fn: 'uniform1i', location, value }); },
    uniform2i(location, x, y) { uniformCalls.push({ fn: 'uniform2i', location, value: [x, y] }); },
    uniform1ui(location, value) { uniformCalls.push({ fn: 'uniform1ui', location, value }); },
    uniform3f(location, x, y, z) { uniformCalls.push({ fn: 'uniform3f', location, value: [x, y, z] }); },
    uniform1f(location, value) { uniformCalls.push({ fn: 'uniform1f', location, value }); },
    drawArrays() { drawArraysCalls += 1; },
    getParameter(param) {
      if (param === this.MAX_TEXTURE_SIZE) return maxTextureSize;
      if (param === this.FRAMEBUFFER_BINDING) return currentFramebuffer;
      if (param === this.VERTEX_ARRAY_BINDING) return currentVao;
      if (param === this.CURRENT_PROGRAM) return currentProgram;
      if (param === this.VIEWPORT) return viewport;
      if (param === this.ACTIVE_TEXTURE) return currentActiveTexture;
      return 0;
    },
    isEnabled(cap) { return enabledCaps.has(cap); },
    enable(cap) { enabledCaps.add(cap); },
    disable(cap) { enabledCaps.delete(cap); },
    getExtension(name) {
      return name === 'EXT_color_buffer_float' ? {} : null;
    },
    readBuffer() {},
    readPixels(x, y, width, height, _format, _type, target) {
      readPixelsCalls.push({ x, y, width, height });
      if (target?.fill) {
        target.fill(0, 0, Math.max(0, width * height * 4));
      }
    },
  };
  return {
    gl,
    getTexImageCalls: () => texImageCalls,
    getTexImagePayloads: () => texImagePayloads.slice(),
    getTexSubImageCalls: () => texSubImageCalls,
    getTexSubImagePayloads: () => texSubImagePayloads.slice(),
    getReadPixelsCalls: () => readPixelsCalls.slice(),
    getDrawArraysCalls: () => drawArraysCalls,
    getShaderSources: () => shaderSources.slice(),
    getUniformCalls: () => uniformCalls.slice(),
  };
}

function approx(actual, expected, epsilon = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= epsilon, `expected ${actual} ~= ${expected}`);
}

test('GpuForceLayout exposes a PositionDelegate', async () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, { helios, mode: '2d' });

  assert.ok(layout.getPositionDelegate() instanceof PositionDelegate);
  await layout.initialize();
});

test('GpuForceLayout step requests render when GPU delegate advances', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, { helios, mode: '2d' });
  const updates = [];

  layout.positionDelegate.step = () => true;
  layout.setUpdateListener((payload) => updates.push(payload));

  layout.step(16);
  assert.equal(helios.getRenderRequests(), 1);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].delegateChanged, true);
});

test('GpuForceLayout with updateIntervalMs still steps every scheduler tick', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, {
    helios,
    mode: '2d',
    updateIntervalMs: 10_000,
  });
  let stepCalls = 0;
  layout.positionDelegate.step = () => {
    stepCalls += 1;
    return false;
  };
  layout.lastUpdate = performance.now();

  layout.step(16);
  assert.equal(stepCalls, 1);
});

test('WorkerLayout ignores updateIntervalMs gating and posts tick when scheduler ticks', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array([
      0, 0, 0,
      1, 0, 0,
      2, 0, 0,
      3, 0, 0,
    ]),
    withBufferAccess: (fn) => fn(),
  };
  const layout = new WorkerLayout(network, visuals, { updateIntervalMs: 10_000 });
  let posted = null;
  layout.worker = {
    postMessage: (message) => {
      posted = message;
    },
  };
  layout.pending = false;
  layout.lastUpdate = performance.now();

  layout.step();
  assert.equal(posted?.type, 'tick');
});

test('D3Force3DLayout ignores updateIntervalMs gating and posts tick when scheduler ticks', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array([
      0, 0, 0,
      1, 0, 0,
      2, 0, 0,
      3, 0, 0,
    ]),
    withBufferAccess: (fn) => fn(),
    seedMissingPositions: () => {},
  };
  const layout = new D3Force3DLayout(network, visuals, { updateIntervalMs: 10_000, mode: '2d' });
  let posted = null;
  layout.worker = {
    postMessage: (message) => {
      posted = message;
    },
  };
  layout.pending = false;
  layout.seededPositions = true;
  layout.lastUpdate = performance.now();

  layout.step();
  assert.equal(posted?.type, 'tick');
});

test('D3Force3DLayout posts an adopt-only tick immediately after position handoff', () => {
  const network = createStubNetwork();
  let seedCalls = 0;
  const visuals = {
    nodePositions: new Float32Array([
      0, 0, 0,
      1, 0, 0,
      2, 0, 0,
      3, 0, 0,
    ]),
    withBufferAccess: (fn) => fn(),
    seedMissingPositions: () => { seedCalls += 1; },
    markPositionsDirty: () => {},
  };
  const layout = new D3Force3DLayout(network, visuals, { mode: '3d' });
  let posted = null;
  layout.worker = {
    postMessage: (message) => {
      posted = message;
    },
  };
  layout.pending = false;
  layout.seededPositions = true;
  layout.completePositionHandoff(new Float32Array(visuals.nodePositions), { emitUpdate: false });

  layout.step();
  assert.equal(posted?.type, 'tick');
  assert.equal(posted?.adoptOnly, true);
  assert.equal(seedCalls, 0);

  posted = null;
  layout.pending = false;
  layout.step();
  assert.equal(posted?.adoptOnly, undefined);
});

test('D3Force3DLayout can adopt handoff alpha from the previous layout', () => {
  const layout = new D3Force3DLayout(createStubNetwork(), { nodePositions: new Float32Array(12) }, { mode: '3d' });

  layout.adoptHandoffState({ alpha: 0.125 });

  assert.equal(layout.settings.alpha, 0.125);
  assert.equal(layout.reheatAlpha, 0.125);
  assert.equal(layout.optionsDirty, true);
});

test('D3Force3DLayout can adopt handoff center from the previous layout snapshot', () => {
  const layout = new D3Force3DLayout(createStubNetwork(), { nodePositions: new Float32Array(12) }, { mode: '3d' });

  layout.adoptHandoffState({ center: [12, -8, 4] });

  assert.deepEqual(layout.settings.center, [12, -8, 4]);
  assert.equal(layout.optionsDirty, true);
});

test('WorkerLayout exposes shared parameter bindings for force and jitter layouts', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array(12),
    withBufferAccess: (fn) => fn(),
  };

  const forceLayout = new WorkerLayout(network, visuals, { layout: 'force3d' });
  const forceDescriptor = forceLayout.getParameterBindings();
  assert.equal(forceDescriptor.key, 'worker:force3d');
  assert.ok(forceDescriptor.dynamic);
  assert.ok(forceDescriptor.bindings.some((binding) => binding.key === 'kRepulsion'));

  const repulsionBinding = forceDescriptor.bindings.find((binding) => binding.key === 'kRepulsion');
  assert.equal(repulsionBinding.scale, 'log');
  assert.equal(repulsionBinding.notation, 'scientific');
  repulsionBinding.set(4.5);
  assert.equal(forceLayout.options.kRepulsion, 4.5);

  const dampingBinding = forceDescriptor.bindings.find((binding) => binding.key === 'damping');
  assert.equal(dampingBinding.label, 'Velocity retention');
  assert.match(dampingBinding.hint, /momentum/i);
  const gravityBinding = forceDescriptor.bindings.find((binding) => binding.key === 'kGravity');
  assert.equal(gravityBinding.inputMin, 0);

  const jitterLayout = new WorkerLayout(network, visuals, { layout: 'jitter', jitter: 2 });
  const jitterDescriptor = jitterLayout.getParameterBindings();
  assert.equal(jitterDescriptor.key, 'worker:jitter');
  assert.deepEqual(jitterDescriptor.bindings.map((binding) => binding.key), ['jitter']);
});

test('D3Force3DLayout exposes shared parameter bindings and can reheat alpha', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array(12),
    withBufferAccess: (fn) => fn(),
    seedMissingPositions: () => {},
  };

  const layout = new D3Force3DLayout(network, visuals, {});
  assert.equal(layout.settings.alphaDecay, 0.003);
  const descriptor = layout.getParameterBindings();
  assert.equal(descriptor.key, 'd3force3d');
  assert.ok(descriptor.bindings.some((binding) => binding.key === 'alphaCurrent'));
  assert.ok(descriptor.bindings.some((binding) => binding.key === 'autoStopAtAlphaMin'));
  const alphaCurrentBinding = descriptor.bindings.find((binding) => binding.key === 'alphaCurrent');
  assert.equal(alphaCurrentBinding.label, 'Temp.');
  assert.equal(alphaCurrentBinding.history.scale, 'log');
  assert.equal(alphaCurrentBinding.history.max, 1);
  assert.equal(alphaCurrentBinding.history.min(), layout.settings.alphaMin);

  for (const key of ['alphaDecay', 'alphaTarget', 'alphaMin']) {
    const binding = descriptor.bindings.find((entry) => entry.key === key);
    assert.match(binding.label, /^Temp\./);
    assert.equal(binding.scale, 'log');
    assert.equal(binding.notation, 'scientific');
    assert.equal(binding.inputMin, 0);
    assert.equal(binding.inputMax, 1);
  }

  layout.settings.alpha = 0.05;
  layout.reheat();
  assert.equal(layout.settings.alpha, 1);

  const forcesStrengthBinding = descriptor.bindings.find((binding) => binding.key === 'forcesStrength');
  layout.settings.alpha = 0.05;
  forcesStrengthBinding.set(2);
  assert.equal(layout.settings.forcesStrength, 2);
  assert.equal(layout.settings.alpha, 1);
});

test('D3Force3DLayout switches between 2D and 3D modes and seeds planar depth on 3D activation', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array([
      0, 0, 0,
      1, 0, 0,
      2, 0, 0,
      3, 0, 0,
    ]),
    withBufferAccess: (fn) => fn(),
    seedMissingPositions: () => {},
    markPositionsDirty: () => {},
  };

  const layout = new D3Force3DLayout(network, visuals, { mode: '2d', settings: { use2D: true } });
  layout.setSettings({ mode: '3d' });

  assert.equal(layout.options.mode, '3d');
  assert.equal(layout.settings.use2D, false);

  const zValues = [];
  for (let i = 2; i < visuals.nodePositions.length; i += 3) {
    zValues.push(visuals.nodePositions[i]);
  }
  assert.ok(zValues.some((value) => Math.abs(value) > 1e-9));
  const meanZ = zValues.reduce((sum, value) => sum + value, 0) / zValues.length;
  assert.ok(Math.abs(meanZ) < 1e-6);
});

test('Layout snapshot handoff writes both visuals and layout-network position buffers when they differ', () => {
  const networkPositions = new Float32Array([
    0, 0, 0,
    0, 0, 0,
  ]);
  const visualPositions = new Float32Array([
    9, 9, 9,
    9, 9, 9,
  ]);
  const network = {
    nodeIndices: new Uint32Array([0, 1]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: () => ({ view: networkPositions }),
  };
  const visuals = {
    nodePositions: visualPositions,
    withBufferAccess: (fn) => fn(),
    markPositionsDirty: () => {},
  };
  const layout = new StaticLayout(network, visuals);
  const snapshot = new Float32Array([
    1, 2, 3,
    4, 5, 6,
  ]);

  const wrote = layout.seedFromPositionSnapshot(snapshot);

  assert.equal(wrote, true);
  assert.deepEqual(Array.from(visualPositions), Array.from(snapshot));
  assert.deepEqual(Array.from(networkPositions), Array.from(snapshot));
});

test('GpuForceLayout exposes shared parameter bindings and can reheat alpha', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, { helios, mode: '2d', alpha: 0.75, tuningModel: false });
  assert.equal(layout.options.eta, 0.4);
  assert.equal(layout.options.damping, 0.82);
  assert.equal(layout.options.kGravity, 0.001);
  assert.equal(layout.options.alphaDecay, 0.003);
  assert.equal(layout.options.rotationDamping, 0.6);
  assert.equal(layout.options.layoutScheduling, 'auto');
  assert.equal(layout.options.layoutChunkCount, 2);
  const descriptor = layout.getParameterBindings();
  assert.equal(descriptor.key, 'gpu-force');
  assert.ok(descriptor.bindings.some((binding) => binding.key === 'alphaCurrent'));
  assert.ok(descriptor.bindings.some((binding) => binding.key === 'autoStopAtAlphaMin'));

  const repulsionBinding = descriptor.bindings.find((binding) => binding.key === 'kRepulsion');
  assert.equal(repulsionBinding.scale, 'log');
  assert.equal(repulsionBinding.notation, 'scientific');

  const dampingBinding = descriptor.bindings.find((binding) => binding.key === 'damping');
  assert.equal(dampingBinding.label, 'Velocity retention');
  assert.match(dampingBinding.hint, /momentum/i);
  const gravityBinding = descriptor.bindings.find((binding) => binding.key === 'kGravity');
  assert.equal(gravityBinding.inputMin, 0);

  const sampleCountBinding = descriptor.bindings.find((binding) => binding.key === 'sampleCount2D');
  assert.equal(sampleCountBinding.sliderMax, 256);
  assert.equal(sampleCountBinding.inputMax, null);
  layout.positionDelegate.alpha = 0.05;
  sampleCountBinding.set(128);
  assert.equal(layout.options.sampleCount2D, 128);
  assert.equal(layout.positionDelegate.alpha, 0.75);

  const sampleChurnBinding = descriptor.bindings.find((binding) => binding.key === 'sampleChurn');
  assert.equal(sampleChurnBinding.label, 'Sample churn');
  assert.equal(sampleChurnBinding.scale, undefined);
  assert.equal(sampleChurnBinding.min, 0);
  assert.equal(sampleChurnBinding.max, 1);
  assert.equal(sampleChurnBinding.inputMin, 0);
  assert.equal(sampleChurnBinding.inputMax, 1);
  assert.match(sampleChurnBinding.hint, /exact repulsion/i);
  layout.positionDelegate.alpha = 0.05;
  sampleChurnBinding.set(0.25);
  assert.equal(layout.options.sampleChurn, 0.25);
  assert.equal(layout.positionDelegate.alpha, 0.75);

  const schedulingBinding = descriptor.bindings.find((binding) => binding.key === 'layoutScheduling');
  assert.equal(schedulingBinding.type, 'select');
  assert.deepEqual(schedulingBinding.options.map((entry) => entry.value), ['auto', 'full', 'chunked']);
  schedulingBinding.set('chunked');
  assert.equal(layout.options.layoutScheduling, 'chunked');
  assert.equal(layout.positionDelegate.options.layoutScheduling, 'chunked');

  const chunkBinding = descriptor.bindings.find((binding) => binding.key === 'layoutChunkCount');
  assert.equal(chunkBinding.type, 'number');
  assert.equal(chunkBinding.min, 2);
  assert.equal(chunkBinding.max, 10);
  chunkBinding.set(6);
  assert.equal(layout.options.layoutChunkCount, 6);
  assert.equal(layout.positionDelegate.options.layoutChunkCount, 6);

  const componentForcesBinding = descriptor.bindings.find((binding) => binding.key === 'componentForces');
  assert.equal(componentForcesBinding.type, 'select');
  assert.deepEqual(componentForcesBinding.options.map((entry) => entry.value), ['auto', 'off', 'halo']);
  layout.positionDelegate.alpha = 0.05;
  componentForcesBinding.set('off');
  assert.equal(layout.options.componentForces, 'off');
  assert.equal(layout.positionDelegate.options.componentForces, 'off');
  assert.equal(layout.positionDelegate.alpha, 0.75);

  const outputScaleBinding = descriptor.bindings.find((binding) => binding.key === 'outputScale');
  assert.equal(outputScaleBinding.scale, 'log');
  assert.equal(outputScaleBinding.notation, 'scientific');
  assert.equal(outputScaleBinding.max, 100);

  const rotationDampingBinding = descriptor.bindings.find((binding) => binding.key === 'rotationDamping');
  assert.equal(rotationDampingBinding.label, 'Rotation damping');
  assert.equal(rotationDampingBinding.min, 0);
  assert.equal(rotationDampingBinding.max, 1);
  assert.equal(rotationDampingBinding.inputMin, 0);
  assert.equal(rotationDampingBinding.inputMax, 1);
  assert.match(rotationDampingBinding.hint, /rigid-body spin/i);
  layout.positionDelegate.alpha = 0.05;
  rotationDampingBinding.set(0.4);
  assert.equal(layout.options.rotationDamping, 0.4);
  assert.equal(layout.positionDelegate.alpha, 0.75);

  const alphaCurrentBinding = descriptor.bindings.find((binding) => binding.key === 'alphaCurrent');
  assert.equal(alphaCurrentBinding.label, 'Temp.');
  assert.equal(alphaCurrentBinding.history.scale, 'log');
  assert.equal(alphaCurrentBinding.history.max, 1);
  assert.equal(alphaCurrentBinding.history.min(), layout.options.alphaMin);

  for (const key of ['alphaDecay', 'alphaTarget', 'alphaMin']) {
    const binding = descriptor.bindings.find((entry) => entry.key === key);
    assert.match(binding.label, /^Temp\./);
    assert.equal(binding.scale, 'log');
    assert.equal(binding.notation, 'scientific');
    assert.equal(binding.inputMin, 0);
    assert.equal(binding.inputMax, 1);
  }

  layout.positionDelegate.alpha = 0.1;
  layout.reheat();
  assert.equal(layout.positionDelegate.alpha, 0.75);
});

test('GpuForceLayout requests full scheduling only during auto startup warmup', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = {
    ...createStubHelios(),
    renderer: { device: { type: 'webgpu', device: {} } },
    _isStartupLayoutWarmupActive: () => true,
  };
  const layout = new GpuForceLayout(network, visuals, {
    helios,
    mode: '2d',
    layoutScheduling: 'auto',
    tuningModel: false,
  });

  assert.equal(layout._buildDelegateContext(16).layoutSchedulingOverride, 'full');

  layout.setSettings({ layoutScheduling: 'chunked' });
  assert.equal(layout._buildDelegateContext(16).layoutSchedulingOverride, null);

  helios._isStartupLayoutWarmupActive = () => false;
  layout.setSettings({ layoutScheduling: 'auto' });
  assert.equal(layout._buildDelegateContext(16).layoutSchedulingOverride, null);
});

test('GpuForceLayout seedFromNetworkPositions forwards explicit initial-position intent', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, {
    helios,
    mode: '2d',
    forceModel: 'umap',
  });
  let captured = null;
  layout.positionDelegate.resetDynamicStateFromNetwork = (context) => {
    captured = context;
    return layout.positionDelegate;
  };

  layout.seedFromNetworkPositions({ forceInitialPositions: true });
  assert.equal(captured.forceInitialPositions, true);
});

test('GpuForceLayout auto-stops at min temp by default and can be disabled', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, {
    helios,
    alphaMin: 0.001,
    autoStopAtAlphaMin: true,
  });
  layout.positionDelegate.step = () => {
    layout.positionDelegate.alpha = 0.001;
    return false;
  };

  layout.step(16);
  assert.equal(helios.getStopCalls(), 1);
  assert.equal(helios.getLastStopReason(), 'alpha-min');

  const heliosNoStop = createStubHelios();
  const layoutNoStop = new GpuForceLayout(network, visuals, {
    helios: heliosNoStop,
    alphaMin: 0.001,
    autoStopAtAlphaMin: false,
  });
  layoutNoStop.positionDelegate.step = () => {
    layoutNoStop.positionDelegate.alpha = 0.001;
    return false;
  };

  layoutNoStop.step(16);
  assert.equal(heliosNoStop.getStopCalls(), 0);
});

test('D3Force3DLayout auto-stops at min temp by default and can be disabled', () => {
  const network = createStubNetwork();
  const visuals = {
    nodePositions: new Float32Array(12),
    withBufferAccess: (fn) => fn(),
    markPositionsDirty: () => {},
  };
  const helios = createStubHelios();
  const layout = new D3Force3DLayout(network, visuals, {
    helios,
    settings: { alphaMin: 0.001, autoStopAtAlphaMin: true },
  });

  layout.handleMessage({
    type: 'positions',
    positions: new Float32Array(12),
    alpha: 0.001,
  });
  assert.equal(helios.getStopCalls(), 1);
  assert.equal(helios.getLastStopReason(), 'alpha-min');

  const heliosNoStop = createStubHelios();
  const layoutNoStop = new D3Force3DLayout(network, visuals, {
    helios: heliosNoStop,
    settings: { alphaMin: 0.001, autoStopAtAlphaMin: false },
  });

  layoutNoStop.handleMessage({
    type: 'positions',
    positions: new Float32Array(12),
    alpha: 0.001,
  });
  assert.equal(heliosNoStop.getStopCalls(), 0);
});

test('Helios.createLayout resolves gpu-force into GpuForceLayout', () => {
  const helios = Object.create(Helios.prototype);
  helios.network = createStubNetwork();
  helios.visuals = {};
  helios.options = { mode: '3d' };
  helios.debug = { log: () => {} };

  const layout = helios.createLayout({ type: 'gpu-force', options: { mode: '3d', tuningModel: false } });
  assert.ok(layout instanceof GpuForceLayout);
  assert.equal(layout.options.mode, '3d');
  assert.equal(layout.options.eta, 0.4);
  assert.equal(layout.options.kGravity, 0.001);
  assert.equal(layout.options.alphaDecay, 0.003);
});

test('resolveGpuForceAutoTuning scales GPU force defaults by log-sized node count', () => {
  const base = {
    maxNeighborsPerNode: 64,
    sampleCount2D: 64,
    sampleCount3D: 96,
    sampleChurn: 0,
    linkDistance: 1,
    minDistance: 0.15,
    kRepulsion: 1,
    kAttraction: 0.62,
    kGravity: 0.001,
    outputScale: 6.5,
  };

  assert.deepEqual(resolveGpuForceAutoTuning(10_000, base, { model: false }), base);
  const large = resolveGpuForceAutoTuning(1_000_000, base, { model: false });
  assert.equal(large.maxNeighborsPerNode, 20);
  assert.equal(large.sampleCount2D, 10);
  assert.equal(large.sampleCount3D, 10);
  approx(large.sampleChurn, 0.05);
  const mid = resolveGpuForceAutoTuning(100_000, base, { model: false });
  assert.equal(mid.maxNeighborsPerNode, 42);
  assert.equal(mid.sampleCount2D, 37);
  assert.equal(mid.sampleCount3D, 53);
  approx(mid.sampleChurn, 0.025);
});

test('layout tuning model predicts only finite clamped output scale', () => {
  const tuned = predictLayoutTuningOptions(createStubNetwork(), {
    hints: { nodeCount: 5, edgeCount: 7, avgDegree: 2.8 },
  });
  assert.deepEqual(Object.keys(tuned), ['outputScale']);
  assert.ok(Number.isFinite(tuned.outputScale));
  assert.ok(tuned.outputScale >= 4);
  assert.ok(tuned.outputScale <= 20);
  assert.deepEqual(
    tuned,
    predictLayoutTuningOptions(createStubNetwork(), {
      hints: { nodeCount: 5, edgeCount: 7, avgDegree: 2.8 },
    }),
  );
});

test('GPU force layout and delegate default to 3D mode', () => {
  const layout = new GpuForceLayout(createStubNetwork(), {}, {});
  assert.equal(layout.options.mode, '3d');
  assert.equal(layout.positionDelegate?.options?.mode, '3d');

  const delegate = new GpuForcePositionDelegate();
  assert.equal(delegate.options.mode, '3d');
});

test('GpuForceLayout applies layout tuning model by default and supports opt-out and custom models', () => {
  const autoLayout = new GpuForceLayout(createStubNetwork(), {}, { mode: '2d' });
  approx(autoLayout.options.linkDistance, 1);
  approx(autoLayout.options.minDistance, 0.15);
  approx(autoLayout.options.kRepulsion, 1);
  approx(autoLayout.options.kAttraction, 0.62);
  approx(autoLayout.options.kGravity, 0.001);
  assert.ok(Number.isFinite(autoLayout.options.outputScale));

  const disabledLayout = new GpuForceLayout(createStubNetwork(), {}, { mode: '2d', tuningModel: false });
  approx(disabledLayout.options.linkDistance, 1);
  approx(disabledLayout.options.minDistance, 0.15);
  approx(disabledLayout.options.kRepulsion, 1);
  approx(disabledLayout.options.kAttraction, 0.62);
  approx(disabledLayout.options.kGravity, 0.001);
  approx(disabledLayout.options.outputScale, 6.5);

  const explicitLayout = new GpuForceLayout(createStubNetwork(), {}, {
    mode: '2d',
    linkDistance: 1.25,
    minDistance: 0.2,
  });
  approx(explicitLayout.options.linkDistance, 1.25);
  approx(explicitLayout.options.minDistance, 0.2);

  const customLayout = new GpuForceLayout(createStubNetwork(), {}, {
    mode: '2d',
    tuningModel: () => ({ outputScale: 12 }),
  });
  approx(customLayout.options.linkDistance, 1);
  approx(customLayout.options.minDistance, 0.15);
  approx(customLayout.options.outputScale, 12);
});

test('Helios.createLayout auto-tunes gpu-force defaults for large graphs while preserving explicit overrides', () => {
  const helios = Object.create(Helios.prototype);
  helios.network = createSizedStubNetwork(1_000_000);
  helios.visuals = {};
  helios.options = { mode: '2d' };
  helios.debug = { log: () => {} };

  const autoLayout = helios.createLayout({ type: 'gpu-force', options: { mode: '2d' } });
  assert.equal(autoLayout.options.maxNeighborsPerNode, 20);
  assert.equal(autoLayout.options.sampleCount2D, 10);
  approx(autoLayout.options.sampleChurn, 0.05);

  const overriddenLayout = helios.createLayout({
    type: 'gpu-force',
    options: { mode: '2d', maxNeighborsPerNode: 31, sampleCount2D: 27 },
  });
  assert.equal(overriddenLayout.options.maxNeighborsPerNode, 31);
  assert.equal(overriddenLayout.options.sampleCount2D, 27);
  approx(overriddenLayout.options.sampleChurn, 0.05);
});

test('Helios.createLayout auto-enables UMAP gpu-force mode from graph metadata', () => {
  const helios = Object.create(Helios.prototype);
  helios.network = createUmapFlaggedNetwork();
  helios.visuals = {};
  helios.options = { mode: '2d' };
  helios.debug = { log: () => {} };

  const layout = helios.createLayout({ type: 'gpu-force', options: { mode: '2d' } });

  assert.ok(layout instanceof GpuForceLayout);
  assert.equal(layout.options.forceModel, 'umap');
  assert.equal(layout.options.edgeWeightAttribute, 'umap_weight');
  assert.equal(layout.options.nodeMassAttribute, 'umap_mass');
  assert.equal(layout.options.kRepulsion, 1);
  assert.equal(layout.options.kAttraction, 1);
  assert.equal(layout.options.kGravity, 0);
  approx(layout.options.outputScale, 24);
  approx(layout.options.linkDistance, 1);
  assert.equal(layout.options.skipTuningModel, true);
  approx(layout.options.umapA, 1.7);
  approx(layout.options.umapB, 0.83);
  approx(layout.options.umapGamma, 1.25);
  approx(layout.options.umapNegativeSampleRate, 7);
  approx(layout.options.umapEpochs, 500);
  assert.equal(layout.options.eta, 1);
  assert.equal(layout.options.alphaDecay, 0.0025);
  approx(layout.options.sampleChurn, 0.01);
});

test('Helios.createLayout keeps legacy linear gpu-force behavior unless UMAP is enabled', () => {
  const helios = Object.create(Helios.prototype);
  helios.network = createUmapFlaggedNetwork();
  helios.visuals = {};
  helios.options = { mode: '2d' };
  helios.debug = { log: () => {} };

  const layout = helios.createLayout({
    type: 'gpu-force',
    options: { mode: '2d', forceModel: 'linear', kRepulsion: 0.33, kAttraction: 0.44 },
  });

  assert.equal(layout.options.forceModel, 'linear');
  assert.equal(layout.options.skipTuningModel, true);
  assert.equal(layout.options.kRepulsion, 0.33);
  assert.equal(layout.options.kAttraction, 0.44);
});

test('GpuForceLayout can resync auto-tuned defaults when the layout network size changes', () => {
  const layout = new GpuForceLayout(createSizedStubNetwork(10_000), {}, { mode: '2d' });
  assert.equal(layout.options.maxNeighborsPerNode, 64);
  assert.equal(layout.options.sampleCount2D, 64);
  approx(layout.options.sampleChurn, 0);

  assert.equal(layout.syncAutoSettingsForNetwork(createSizedStubNetwork(1_000_000)), true);
  assert.equal(layout.options.maxNeighborsPerNode, 20);
  assert.equal(layout.options.sampleCount2D, 10);
  approx(layout.options.sampleChurn, 0.05);

  layout.setSettings({ sampleCount2D: 23 });
  assert.equal(layout.syncAutoSettingsForNetwork(createSizedStubNetwork(500_000)), true);
  assert.equal(layout.options.sampleCount2D, 23);
  assert.equal(layout.options.maxNeighborsPerNode, 27);
});

test('Helios.startLayout reheats the active layout before requesting ticks', () => {
  const helios = Object.create(Helios.prototype);
  let reheatCalls = 0;
  let setLayoutEnabledCalls = 0;
  let requestLayoutCalls = 0;
  helios.scheduler = {
    setLayoutEnabled(enabled, reason) {
      assert.equal(enabled, true);
      assert.equal(reason, 'user');
      setLayoutEnabledCalls += 1;
    },
    requestLayout(reason) {
      assert.equal(reason, 'user');
      requestLayoutCalls += 1;
    },
  };
  helios._layout = {
    reheat() {
      reheatCalls += 1;
    },
  };
  helios.debug = { log: () => {} };

  const result = helios.startLayout();
  assert.equal(result, helios);
  assert.equal(reheatCalls, 1);
  assert.equal(setLayoutEnabledCalls, 1);
  assert.equal(requestLayoutCalls, 1);
});

test('Helios wakes idle layouts without unpausing manually stopped layouts', () => {
  const helios = Object.create(Helios.prototype);
  const calls = [];
  let state = 'idle';
  helios.scheduler = {
    getLayoutState() {
      return state;
    },
    setLayoutEnabled(enabled, reason) {
      calls.push(['setLayoutEnabled', enabled, reason]);
      state = enabled ? 'running' : 'stopped';
    },
    requestLayout(reason) {
      calls.push(['requestLayout', reason]);
    },
  };

  assert.equal(helios._wakeLayoutIfIdle('filter'), true);
  assert.deepEqual(calls, [
    ['setLayoutEnabled', true, 'filter'],
    ['requestLayout', 'filter'],
  ]);

  calls.length = 0;
  state = 'stopped';
  assert.equal(helios._wakeLayoutIfIdle('filter'), false);
  assert.deepEqual(calls, []);
});

test('Helios resumes dynamic layouts after network replacement only when the previous layout auto-idled', () => {
  const helios = Object.create(Helios.prototype);
  const calls = [];
  let state = 'idle';
  helios._layout = {
    reheat(reason) {
      calls.push(['reheat', reason]);
    },
  };
  helios.scheduler = {
    getLayoutState() {
      return state;
    },
    setLayoutEnabled(enabled, reason) {
      calls.push(['setLayoutEnabled', enabled, reason]);
      state = enabled ? 'running' : 'stopped';
    },
    requestLayout(reason) {
      calls.push(['requestLayout', reason]);
    },
  };

  assert.equal(helios._resumeDynamicLayoutAfterNetworkReplace('idle', 'network-replaced'), true);
  assert.deepEqual(calls, [
    ['setLayoutEnabled', true, 'network-replaced'],
    ['requestLayout', 'network-replaced'],
    ['reheat', 'network-replaced'],
  ]);

  calls.length = 0;
  state = 'stopped';
  assert.equal(helios._resumeDynamicLayoutAfterNetworkReplace('stopped', 'network-replaced'), false);
  assert.deepEqual(calls, []);
});

test('Helios does not resume static layouts after network replacement', () => {
  const helios = Object.create(Helios.prototype);
  helios._layout = new StaticLayout(null, null);

  assert.equal(helios._resumeDynamicLayoutAfterNetworkReplace('idle', 'network-replaced'), false);
});

test('Helios activates delegate-backed layouts after network replacement before resuming them', () => {
  const helios = Object.create(Helios.prototype);
  const calls = [];
  let state = 'idle';
  helios._layout = {
    reheat(reason) {
      calls.push(['reheat', reason]);
    },
  };
  helios._enforcePositionSourcePolicy = (layout, options) => {
    calls.push(['enforcePositionSourcePolicy', layout, options]);
  };
  helios.scheduler = {
    setLayout(layout) {
      calls.push(['setLayout', layout]);
    },
    getLayoutState() {
      return state;
    },
    setLayoutEnabled(enabled, reason) {
      calls.push(['setLayoutEnabled', enabled, reason]);
      state = enabled ? 'running' : 'stopped';
    },
    requestLayout(reason) {
      calls.push(['requestLayout', reason]);
    },
  };
  helios._emitLayoutChanged = (layout) => {
    calls.push(['emitLayoutChanged', layout]);
  };

  helios._activateLayoutAfterNetworkReplace('idle', 'network-replaced');

  assert.deepEqual(calls, [
    ['enforcePositionSourcePolicy', helios._layout, { resetInterpolation: false }],
    ['setLayout', helios._layout],
    ['setLayoutEnabled', true, 'network-replaced'],
    ['requestLayout', 'network-replaced'],
    ['reheat', 'network-replaced'],
    ['emitLayoutChanged', helios._layout],
  ]);
});

test('graph filter mutation reheats and wakes an idle layout', () => {
  const helios = Object.create(Helios.prototype);
  const calls = [];
  let state = 'idle';
  helios.scheduler = {
    getLayoutState() {
      return state;
    },
    setLayoutEnabled(enabled, reason) {
      calls.push(['setLayoutEnabled', enabled, reason]);
      state = enabled ? 'running' : 'stopped';
    },
    requestLayout(reason) {
      calls.push(['requestLayout', reason]);
    },
    requestGeometry() {
      calls.push(['requestGeometry']);
    },
    requestRender() {
      calls.push(['requestRender']);
    },
  };
  helios._layout = {
    reheat(reason) {
      calls.push(['reheat', reason]);
      helios._wakeLayoutIfIdle(reason);
    },
  };
  helios._refreshGraphFilterNetworks = () => {};
  helios._syncLayoutNetworkFromFilter = () => false;
  helios._ensureGraphFilterState = () => ({ scope: 'render+layout' });
  helios.emit = () => {};
  helios.getGraphFilter = () => ({});

  helios._afterGraphFilterMutation('filter');

  assert.deepEqual(calls, [
    ['reheat', 'filter'],
    ['setLayoutEnabled', true, 'filter'],
    ['requestLayout', 'filter'],
    ['requestGeometry'],
    ['requestLayout', 'filter'],
    ['requestRender'],
  ]);
});

test('Helios lists numeric 2D/3D node attributes for layout seeding and copies them into positions', () => {
  const positions = new Float32Array([
    0, 0, 0,
    1, 1, 1,
    2, 2, 2,
  ]);
  const planar = new Float32Array([
    10, 20,
    30, 40,
    50, 60,
  ]);
  const depth = new Float32Array([
    -1, -2, -3,
    -4, -5, -6,
    -7, -8, -9,
  ]);
  const degree = new Float32Array([1, 2, 3]);
  const network = {
    nodeIndices: new Uint32Array([0, 1, 2]),
    getNodeAttributeNames: () => ['embedding2d', 'embedding3d', 'degree', '_helios_visuals_position'],
    getNodeAttributeInfo: (name) => {
      switch (name) {
        case 'embedding2d':
          return { type: 2, dimension: 2, complex: false };
        case 'embedding3d':
          return { type: 2, dimension: 3, complex: false };
        case 'degree':
          return { type: 2, dimension: 1, complex: false };
        case '_helios_visuals_position':
          return { type: 2, dimension: 3, complex: false };
        default:
          return null;
      }
    },
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => {
      switch (name) {
        case 'embedding2d':
          return { view: planar };
        case 'embedding3d':
          return { view: depth };
        case '_helios_visuals_position':
          return { view: positions };
        default:
          return null;
      }
    },
  };
  let positionsDirty = 0;
  let nodeBumps = 0;
  let edgeBumps = 0;
  let geometryRequests = 0;
  let renderRequests = 0;
  let resetInterpolationCalls = 0;
  const seedInterpolationBaselines = [];
  const helios = Object.create(Helios.prototype);
  helios.network = network;
  helios.visuals = {
    ensureNodeAttribute: () => {},
    markPositionsDirty: () => { positionsDirty += 1; },
    bumpNodeAttributes: () => { nodeBumps += 1; },
    bumpEdgeAttributes: () => { edgeBumps += 1; },
  };
  helios.scheduler = {
    requestGeometry: () => { geometryRequests += 1; },
    requestRender: () => { renderRequests += 1; },
  };
  helios._interpolationRuntime = {
    lastRenderedPositions: null,
    layoutIntervalsMs: [{ dt: 16, ts: 100 }],
  };
  helios._resetInterpolationRuntime = (options = {}) => {
    resetInterpolationCalls += 1;
    assert.deepEqual(options, { keepLastRendered: false, keepIntervalHistory: true });
    helios._interpolationRuntime.lastRenderedPositions = null;
    return helios._interpolationRuntime;
  };
  let seedFromNetworkPositionsCalls = 0;
  helios._layout = {
    seedFromNetworkPositions: () => {
      seedFromNetworkPositionsCalls += 1;
      seedInterpolationBaselines.push(helios._interpolationRuntime.lastRenderedPositions);
    },
  };

  const choices = helios.getLayoutPositionAttributeChoices();
  assert.deepEqual(
    choices.map((entry) => entry.value),
    ['_helios_visuals_position', '$random', 'embedding2d', 'embedding3d'],
  );

  helios._interpolationRuntime.lastRenderedPositions = new Float32Array([
    99, 99, 99,
    88, 88, 88,
    77, 77, 77,
  ]);
  const wrotePlanar = helios.setLayoutPositionsFromNodeAttribute('embedding2d');
  assert.equal(wrotePlanar, true);
  assert.deepEqual(Array.from(positions), [
    10, 20, 0,
    30, 40, 0,
    50, 60, 0,
  ]);

  helios._interpolationRuntime.lastRenderedPositions = new Float32Array([
    66, 66, 66,
    55, 55, 55,
    44, 44, 44,
  ]);
  const wroteDepth = helios.setLayoutPositionsFromNodeAttribute('embedding3d');
  assert.equal(wroteDepth, true);
  assert.deepEqual(Array.from(positions), [
    -1, -2, -3,
    -4, -5, -6,
    -7, -8, -9,
  ]);

  helios._interpolationRuntime.lastRenderedPositions = new Float32Array([
    33, 33, 33,
    22, 22, 22,
    11, 11, 11,
  ]);
  const originalRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const wroteRandom = helios.setLayoutPositionsFromNodeAttribute('$random');
    assert.equal(wroteRandom, true);
  } finally {
    Math.random = originalRandom;
  }
  assert.deepEqual(Array.from(positions), [
    0, 0, 0,
    0, 0, 0,
    0, 0, 0,
  ]);

  assert.equal(positionsDirty, 3);
  assert.equal(nodeBumps, 3);
  assert.equal(edgeBumps, 0);
  assert.equal(geometryRequests, 3);
  assert.equal(renderRequests, 3);
  assert.equal(resetInterpolationCalls, 3);
  assert.deepEqual(seedInterpolationBaselines, [null, null, null]);
  assert.equal(seedFromNetworkPositionsCalls, 3);
});

test('buildSparklinePath stays blank until a second history sample arrives', () => {
  assert.equal(buildSparklinePath([], 120, 28, 'log', { min: 0.001, max: 1 }), '');
  const single = buildSparklinePath([0.5], 120, 28, 'log', { min: 0.001, max: 1 });
  assert.match(single, /^M 0 /);
  assert.doesNotMatch(single, /L /);
  const pair = buildSparklinePath([0.5, 0.25], 120, 28, 'log', { min: 0.001, max: 1 });
  assert.match(pair, /L /);
});

test('GpuForceLayout exposes UMAP-specific controls without altering linear defaults', () => {
  const network = createStubNetwork();
  const visuals = {};
  const helios = createStubHelios();
  const layout = new GpuForceLayout(network, visuals, {
    helios,
    forceModel: 'umap',
    mode: '2d',
    componentForces: 'halo',
    componentSeeding: true,
    componentGravity: true,
  });

  const descriptor = layout.getParameterBindings();
  const bindingKeys = descriptor.bindings.map((binding) => binding.key);

  assert.equal(descriptor.label, 'UMAP Force (GPU)');
  assert.equal(layout.options.componentForces, 'off');
  assert.equal(layout.options.componentSeeding, false);
  assert.equal(layout.options.componentGravity, false);
  assert.equal(layout.positionDelegate.options.componentForces, 'off');
  assert.equal(layout.positionDelegate.options.componentSeeding, false);
  assert.equal(layout.positionDelegate.options.componentGravity, false);
  assert.ok(bindingKeys.includes('umapA'));
  assert.ok(bindingKeys.includes('umapB'));
  assert.ok(bindingKeys.includes('umapGamma'));
  assert.ok(bindingKeys.includes('umapNegativeSampleRate'));
  assert.ok(!bindingKeys.includes('componentForces'));
  assert.ok(!bindingKeys.includes('sampleCount2D'));
  assert.ok(!bindingKeys.includes('linkDistance'));
  assert.ok(!bindingKeys.includes('minDistance'));
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapNegativeSampleRate')?.label, 'Negative sample rate');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapEpochCurrent')?.label, 'Epochs');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapEpochCurrent')?.type, 'display');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapEpochCurrent')?.history, undefined);
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'sampleChurn')?.label, 'Negative sample churn');
  assert.notEqual(descriptor.bindings.find((binding) => binding.key === 'umapA')?.type, 'display');
  assert.notEqual(descriptor.bindings.find((binding) => binding.key === 'umapB')?.type, 'display');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapNegativeSampleRate')?.type, 'number');
  assert.notEqual(descriptor.bindings.find((binding) => binding.key === 'umapGamma')?.type, 'display');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'outputScale')?.max, 100);
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'kRepulsion')?.label, 'Repulsion importance');
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'kAttraction')?.label, 'Attraction importance');
  assert.equal(layout.options.outputScale, 24);
  assert.equal(layout.options.alphaDecay, 0.0025);
  layout.setSettings({ componentForces: 'halo', componentSeeding: true, componentGravity: true });
  assert.equal(layout.options.componentForces, 'off');
  assert.equal(layout.options.componentSeeding, false);
  assert.equal(layout.options.componentGravity, false);
  assert.equal(layout.positionDelegate.options.componentForces, 'off');
  assert.equal(layout.positionDelegate.options.componentSeeding, false);
  assert.equal(layout.positionDelegate.options.componentGravity, false);
  layout.positionDelegate._webgl = { sampleFrame: 17 };
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapEpochCurrent')?.get?.(), 17);
  assert.equal(descriptor.bindings.find((binding) => binding.key === 'umapEpochCurrent')?.format?.(17.9), '17');
});

test('GpuForcePositionDelegate normalizes simulation seed positions while preserving visible output seeds', () => {
  const network = createTopologyNetwork([
    60, 0, 0,
    -60, 0, 0,
  ]);
  const { device, writes, bindGroupLayouts } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 6,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });

  const simSeed = writes.find((entry) => entry.label === 'layout:gpu-force:positions');
  const visibleSeed = writes.find((entry) => entry.label === 'layout:gpu-force:positions-output');
  const simSeedData = simSeed?.data instanceof Float32Array
    ? simSeed.data
    : new Float32Array(simSeed?.data?.buffer ?? new ArrayBuffer(0));
  const visibleSeedData = visibleSeed?.data instanceof Float32Array
    ? visibleSeed.data
    : new Float32Array(visibleSeed?.data?.buffer ?? new ArrayBuffer(0));
  assert.ok(simSeedData instanceof Float32Array);
  assert.ok(visibleSeedData instanceof Float32Array);

  approx(simSeedData[0], 10);
  approx(simSeedData[3], -10);
  approx(visibleSeedData[0], 60);
  approx(visibleSeedData[3], -60);
});

for (const useNative of [true, false]) test(
  `draw-order changes preserve force sampling across paused and running steps (native=${useNative})`, () => {
  const network = createTopologyNetwork([0, 0, 0, 20, 0, 0, 40, 0, 0, 60, 0, 0]);
  network.edgesView.set([3, 3], 4);
  network.nodeIndices.version = '1:0';
  network.edgeIndices.version = '1:0';
  const weights = new Float32Array([1, 2, 0.5]);
  let weightVersion = 1;
  const readEdgeAttribute = network.getEdgeAttributeBuffer;
  network.getEdgeAttributeBuffer = (name) => (name === 'weight'
    ? { view: weights, version: weightVersion }
    : readEdgeAttribute(name));
  network.getEdgeAttributeVersion = (name) => (name === 'weight' ? weightVersion : 1);
  network.__heliosSupportsForceTopology = useNative;
  let preparations = 0;
  network.__heliosPrepareForceTopology = () => {
    preparations += 1;
    return buildGpuForceAdjacency({ ...network, edgeWeightView: weights, useLinearScalarInputs: true, umapModel: false });
  };
  network.__heliosGetForceTopology = (packed) => packed;
  const { device, writes } = createFakeWebGPUDevice();
  const context = { network, backend: 'webgpu', device };
  const delegate = new GpuForcePositionDelegate({
    mode: '2d', componentForces: 'halo', componentSeeding: true, componentMetadataDebounceMs: 0,
    alphaDecay: 0, edgeWeightAttribute: 'weight',
  });
  assert.equal(delegate.step(context), true);
  const initial = delegate.getWebGPUPositionBuffer(context);
  const uploadCount = writes.length;
  const preparationsBeforePromotion = preparations;
  delegate.alpha = 0.3;

  network.nodeIndices.set([1, 2, 0, 3]);
  network.nodeIndices.version = '1:1';
  network.edgeIndices.set([1, 0]);
  network.edgeIndices.version = '1:1';
  delegate.prepareTopologyForBufferAccess(context);
  const paused = delegate.getWebGPUPositionBuffer(context);
  assert.equal(paused.buffer, initial.buffer);
  assert.equal(paused.version, initial.version);
  assert.equal(writes.length, uploadCount);
  assert.equal(preparations, preparationsBeforePromotion);

  assert.equal(delegate.step(context), true);
  assert.equal(preparations, preparationsBeforePromotion);
  assert.ok(!writes.slice(uploadCount).some(({ label }) => label === 'layout:gpu-force:active-ids'));
  const active = writes.findLast(({ label }) => label === 'layout:gpu-force:active-ids');
  assert.deepEqual([...new Uint32Array(active.data.buffer)], [0, 1, 2, 3]);
  assert.equal(delegate.alpha, 0.3);
  assert.ok(delegate.getWebGPUPositionBuffer(context).version > initial.version);

  const positionWritesBeforeEdit = writes.filter(({ label }) => label === 'layout:gpu-force:positions-output').length;
  network.edgeIndices.set([0, 1]);
  network.edgeIndices.version = '1:2';
  weights[0] = 3;
  weightVersion += 1;
  delegate.prepareTopologyForBufferAccess(context);
  delegate.getWebGPUPositionBuffer(context);
  const scalars = writes.findLast(({ label }) => label === 'layout:gpu-force:scalar-weights');
  assert.equal(scalars.offset, network.nodeCapacity * 4);
  assert.deepEqual([...writeDataAsFloat32(scalars)], [3, 2, 0.5]);
  assert.equal(preparations, preparationsBeforePromotion + (useNative ? 1 : 0));
  assert.equal(writes.filter(({ label }) => label === 'layout:gpu-force:positions-output').length, positionWritesBeforeEdit);
});

test('GpuForcePositionDelegate adds deterministic depth jitter for planar 3D seeds', () => {
  const network = createTopologyNetwork([
    60, 0, 0,
    -60, 0, 0,
    0, 40, 0,
  ]);
  const { device, writes, bindGroupLayouts } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '3d',
    center: [0, 0, 0],
    depth: 120,
    outputScale: 6,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });

  const visibleSeed = writes.find((entry) => entry.label === 'layout:gpu-force:positions-output');
  const visibleSeedData = visibleSeed?.data instanceof Float32Array
    ? visibleSeed.data
    : new Float32Array(visibleSeed?.data?.buffer ?? new ArrayBuffer(0));
  assert.ok(visibleSeedData instanceof Float32Array);
  const zValues = [visibleSeedData[2], visibleSeedData[5], visibleSeedData[8]];
  assert.ok(zValues.some((value) => Math.abs(value) > 1e-6));
  assert.ok(Math.abs(zValues[0] + zValues[1] + zValues[2]) < 1e-5);
});

test('GpuForcePositionDelegate default WebGPU linear path binds no scalar force sources', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
  ]);
  const { device, writes, shaderModules } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d' });

  delegate.onAttach({ network, backend: 'webgpu', device });

  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:neighbor-edges'));
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:scalar-weights'));
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
  assert.ok(!shaderModules.some((source) => source.includes('neighborEdges')));
  assert.ok(!shaderModules.some((source) => source.includes('scalarValues')));
  assert.ok(!shaderModules.some((source) => source.includes('componentHaloData')));
});

test('GpuForcePositionDelegate degree normalization uses endpoint degree without scalar sources', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
  ]);
  let strengthResolveCalls = 0;
  network.__heliosResolveLayoutStrengthAttribute = () => {
    strengthResolveCalls += 1;
    return { name: '_helios_layout_strength', version: 1 };
  };
  const { device, writes, shaderModules } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceNormalizationType: 'degree',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });

  assert.equal(strengthResolveCalls, 0);
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:neighbor-edges'));
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:scalar-weights'));
  assert.ok(shaderModules.some((source) => source.includes('endpointDegreeNorm') && source.includes('min(degree, otherDegree)')));
  const paramsWrite = writes.filter((entry) => entry.label === 'layout:gpu-force:params').at(-1);
  const params = new Uint32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  assert.equal(params[11], 1);
});

test('GpuForcePositionDelegate uploads Float32 weights and derived strength as separate GPU ranges', () => {
  const network = createWeightedTopologyNetwork({
    positions: [
      0, 0, 0,
      10, 0, 0,
    ],
    edgeWeights: [2],
    nodeStrength: [2, 2],
  });
  const { device, writes, shaderModules, computePasses } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceNormalizationType: 'strength',
    edgeWeightAttribute: 'w',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });

  assert.ok(network.getStrengthResolveCalls() > 0);
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:neighbor-edges'));
  const scalarWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:scalar-weights');
  assert.deepEqual(scalarWrites.map((entry) => [entry.offset, [...writeDataAsFloat32(entry)]]), [
    [0, [2, 2]],
    [8, [2]],
  ]);
  assert.equal(delegate._webgpu.scalarWeightsUpload.byteLength, 0);
  assert.equal(computePasses.filter((pass) => pass.label === 'layout:gpu-force:linear-scalars-sanitize').length, 1);
  assert.ok(shaderModules.some((source) => source.includes('endpointStrengthNorm') && source.includes('scalarValues[nodeCapacity + edgeId]')));
});

test('GpuForcePositionDelegate converts wider weights and clears missing planes on direct WebGPU uploads', () => {
  const network = createWeightedTopologyNetwork({
    edgeWeights: [2],
    nodeStrength: [2, 3],
  });
  const getEdgeAttributeBuffer = network.getEdgeAttributeBuffer.bind(network);
  let weight = new Float32Array([NaN]);
  network.getEdgeAttributeBuffer = (name) => (name === 'w'
    ? { view: weight, version: 1 }
    : getEdgeAttributeBuffer(name));
  const { device, writes, clearCalls, computePasses } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', edgeWeightAttribute: 'w' });
  const context = { network, backend: 'webgpu', device };
  delegate.onAttach(context);
  assert.equal(delegate._webgpu.scalarWeightsUpload.byteLength, 0);
  assert.deepEqual(clearCalls.find(({ label }) => label === 'layout:gpu-force:scalar-weights'), {
    label: 'layout:gpu-force:scalar-weights', offset: 0, size: 8,
  });
  assert.equal(computePasses.filter((pass) => pass.label === 'layout:gpu-force:linear-scalars-sanitize').length, 1);

  weight = new Float64Array([Infinity]);
  delegate.markTopologyDirty('test-attribute-edit');
  delegate.ensureSynchronized(context);
  const converted = writes.findLast((entry) => entry.label === 'layout:gpu-force:scalar-weights');
  assert.equal(converted.offset, 0);
  assert.deepEqual([...writeDataAsFloat32(converted)], [0, 0, 0]);
  assert.equal(delegate._webgpu.scalarWeightsUpload.byteLength, 12);
  assert.equal(computePasses.filter((pass) => pass.label === 'layout:gpu-force:linear-scalars-sanitize').length, 1);
});

test('GpuForcePositionDelegate WebGPU strength normalization can combine with component halo', () => {
  const network = {
    ...createWeightedTopologyNetwork({
      positions: [
        100, 0, 0,
        101, 0, 0,
        102, 0, 0,
        200, 0, 0,
        201, 0, 0,
        240, 0, 0,
      ],
      edgeWeights: [2, 2, 3],
      nodeStrength: [4, 4, 4, 3, 3, 0],
    }),
    edgeIndices: new Uint32Array([0, 1, 2]),
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      3, 4,
    ]),
  };
  const { device, writes, shaderModules } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceNormalizationType: 'strength',
    edgeWeightAttribute: 'w',
    componentForces: 'halo',
    outputScale: 1,
    recenter: false,
    alphaDecay: 0,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });

  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:neighbor-edges'));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:scalar-weights'));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
  assert.ok(shaderModules.some((source) => (
    source.includes('componentHaloData')
    && source.includes('scalarValues[nodeCapacity + edgeId]')
    && source.includes('@group(0) @binding(12) var<uniform> params')
  )));

  const paramsWrite = writes.filter((entry) => entry.label === 'layout:gpu-force:params').at(-1);
  const paramsU32 = new Uint32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  const paramsF32 = new Float32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  assert.equal(paramsU32[11], 258);
  assert.equal(paramsU32[30], 0);
  approx(paramsF32[24], 0.02);
});

test('GpuForcePositionDelegate exposes WebGL2 texture resource when running on WebGL backend', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
  ]);
  const { gl, getTexImageCalls } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({ mode: '2d' });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const resource = delegate.getWebGLPositionTexture({ network, backend: 'webgl', gl });

  assert.ok(resource?.texture);
  assert.equal(resource.count, 3);
  assert.equal(resource.version, delegate.version);
  assert.ok(getTexImageCalls() > 0);
  assert.equal(delegate.getNodePositionView({ network, backend: 'webgl2', gl }), null);
});

test('GpuForcePositionDelegate WebGL2 strength specialization binds scalar textures', () => {
  const network = createWeightedTopologyNetwork({
    positions: [
      0, 0, 0,
      10, 0, 0,
    ],
    edgeWeights: [3],
    nodeStrength: [3, 3],
  });
  const { gl, getUniformCalls, getShaderSources, getTexImagePayloads, getTexSubImagePayloads } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceNormalizationType: 'strength',
    edgeWeightAttribute: 'w',
    recenter: false,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const changed = delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.equal(changed, true);
  assert.ok(getShaderSources().some((source) => source.includes('endpointStrengthNorm') && source.includes('fetchScalarEdge')));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_componentGravityScale' && call.value === 7));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_neighborEdges' && call.value === 8));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_scalarValues' && call.value === 9));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_forceNormalizationMode' && call.value === 2));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_sanitizeLinearScalars' && call.value === 1));
  assert.ok(getTexImagePayloads().some((args) => args[2] === gl.R32F));
  const floatUploads = getTexSubImagePayloads().filter((args) => args[6] === gl.RED && args[7] === gl.FLOAT);
  assert.deepEqual(floatUploads.slice(-2).map((args) => [args[2], args[3], [...args[8]]]), [[0, 0, [3, 3]], [2, 0, [3]]]);
  assert.equal(delegate._webgl._gpu._scalarValuesLinearScratch.byteLength, 0);
});

test('GpuForcePositionDelegate WebGL2 component halo binds target texture', () => {
  const network = {
    ...createTopologyNetwork([
      100, 0, 0,
      101, 0, 0,
      102, 0, 0,
      200, 0, 0,
      201, 0, 0,
      240, 0, 0,
    ]),
    edgeIndices: new Uint32Array([0, 1, 2]),
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      3, 4,
    ]),
  };
  const { gl, getUniformCalls, getShaderSources } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    componentForces: 'halo',
    outputScale: 1,
    recenter: false,
    alphaDecay: 0,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const changed = delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.equal(changed, true);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.ok(getShaderSources().some((source) => source.includes('fetchComponentHaloTarget')));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_componentHaloTarget' && call.value === 8));
  assert.ok(getUniformCalls().some((call) => call.location === 'u_componentHaloStrength' && Math.abs(call.value - 0.02) < 1e-9));
  assert.ok(!getUniformCalls().some((call) => call.location === 'u_neighborEdges'));
});

test('GpuForcePositionDelegate preserves dynamic positions across version-change topology syncs', async () => {
  const positionView = new Float32Array([
    60, 0, 0,
    -60, 0, 0,
  ]);
  let topologyVersion = 1;
  let activeNodeIndices = new Uint32Array([0, 1]);
  const network = {
    nodeCapacity: 2,
    get nodeIndices() {
      return activeNodeIndices;
    },
    edgeIndices: new Uint32Array([0]),
    edgesView: new Uint32Array([0, 1]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: topologyVersion, edge: topologyVersion }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: topologyVersion };
      if (name === '$index') return { version: topologyVersion };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: topologyVersion } : null),
  };

  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 6,
    sampleCount2D: 8,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const changed = delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  assert.equal(changed, true);
  const before = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  topologyVersion += 1;
  activeNodeIndices = new Uint32Array([0]);
  delegate.ensureSynchronized({ network, backend: 'webgl2', gl });
  const after = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.ok(before instanceof Float32Array);
  assert.ok(after instanceof Float32Array);
  assert.equal(before.length, after.length);
  approx(after[0], before[0], 1e-5);
  approx(after[1], before[1], 1e-5);
  approx(after[3], before[3], 1e-5);
  approx(after[4], before[4], 1e-5);
});

test('GpuForcePositionDelegate preserves dynamic XY positions when switching from 2D to 3D', async () => {
  const network = createTopologyNetwork([
    -60, -10, 0,
    -20, 15, 0,
    25, -5, 0,
    55, 10, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 8,
    recenter: false,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  const before = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  delegate.updateOptions({ mode: '3d' });
  delegate.ensureSynchronized({ network, backend: 'webgl2', gl });
  const after = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.ok(before instanceof Float32Array);
  assert.ok(after instanceof Float32Array);
  assert.equal(before.length, after.length);
  for (let i = 0; i < before.length; i += 3) {
    approx(after[i], before[i], 1e-5);
    approx(after[i + 1], before[i + 1], 1e-5);
  }
});

test('GpuForcePositionDelegate WebGL2 compute sync does not clear same-size textures when preserving dynamic state', () => {
  const positionView = new Float32Array([
    60, 0, 0,
    -60, 0, 0,
  ]);
  let topologyVersion = 1;
  const network = {
    nodeCapacity: 2,
    nodeIndices: new Uint32Array([0, 1]),
    edgeIndices: new Uint32Array([0]),
    edgesView: new Uint32Array([0, 1]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: topologyVersion, edge: topologyVersion }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: topologyVersion };
      if (name === '$index') return { version: topologyVersion };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: topologyVersion } : null),
  };

  const { gl, getTexImageCalls, getTexSubImagePayloads } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 6,
    sampleCount2D: 8,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const initialTexImageCalls = getTexImageCalls();
  const initialPayloadCount = getTexSubImagePayloads().length;
  assert.ok(initialTexImageCalls > 0);

  topologyVersion += 1;
  delegate.ensureSynchronized({ network, backend: 'webgl2', gl });

  const additionalPayloads = getTexSubImagePayloads().slice(initialPayloadCount);
  assert.equal(getTexImageCalls(), initialTexImageCalls);
  assert.equal(additionalPayloads.length, 5);
  for (const args of additionalPayloads) {
    assert.equal(args[6], gl.RED_INTEGER);
    assert.ok(args[8] instanceof Uint32Array);
  }
});

test('GpuForcePositionDelegate WebGL2 backend advances layout and updates snapshots', async () => {
  const network = createTopologyNetwork([
    60, 0, 0,
    -60, 0, 0,
  ]);
  const { gl, getTexImageCalls } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 6,
    sampleCount2D: 8,
  });
  delegate.onAttach({ network, backend: 'webgl2', gl });

  const resourceBefore = delegate.getWebGLPositionTexture({ network, backend: 'webgl2', gl });
  const before = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });
  const changed = delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  const resourceAfter = delegate.getWebGLPositionTexture({ network, backend: 'webgl2', gl });
  const after = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.equal(changed, true);
  assert.ok(before instanceof Float32Array);
  assert.ok(after instanceof Float32Array);
  assert.equal(before.length, after.length);
  assert.ok(resourceBefore?.texture);
  assert.ok(resourceAfter?.texture);
  assert.ok((resourceAfter?.meta?.version ?? 0) > (resourceBefore?.meta?.version ?? -1));
  assert.equal(delegate._webgl?._gpu?.sampleFrame, 1);
  assert.ok(getTexImageCalls() >= 2);
});

test('GpuForcePositionDelegate uses exact repulsion for small active sets', async () => {
  const network = createIsolatedTopologyNetwork([
    -20, 0, 0,
    0, 0, 0,
    20, 0, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const exactDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 3,
    recenter: false,
  });
  const sampledDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 64,
    recenter: false,
  });

  exactDelegate.onAttach({ network, backend: 'webgl2', gl });
  sampledDelegate.onAttach({ network, backend: 'webgl2', gl });
  exactDelegate._webgl.seed = 123;
  sampledDelegate._webgl.seed = 123;

  exactDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  sampledDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  const exactSnapshot = await exactDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });
  const sampledSnapshot = await sampledDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.ok(exactSnapshot instanceof Float32Array);
  assert.ok(sampledSnapshot instanceof Float32Array);
  assert.equal(exactSnapshot.length, sampledSnapshot.length);
  for (let i = 0; i < exactSnapshot.length; i += 1) {
    approx(exactSnapshot[i], sampledSnapshot[i], 1e-6);
  }
});

test('GpuForcePositionDelegate exact repulsion threshold overrides a smaller sample budget', async () => {
  const network = createIsolatedTopologyNetwork([
    -20, 0, 0,
    -10, 0, 0,
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const thresholdDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 2,
    exactRepulsionThreshold2D: 8,
    recenter: false,
  });
  const exactDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 8,
    recenter: false,
  });

  thresholdDelegate.onAttach({ network, backend: 'webgl2', gl });
  exactDelegate.onAttach({ network, backend: 'webgl2', gl });
  thresholdDelegate._webgl.seed = 123;
  exactDelegate._webgl.seed = 123;

  thresholdDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  exactDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  const thresholdSnapshot = await thresholdDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });
  const exactSnapshot = await exactDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.ok(thresholdSnapshot instanceof Float32Array);
  assert.ok(exactSnapshot instanceof Float32Array);
  assert.equal(thresholdSnapshot.length, exactSnapshot.length);
  for (let i = 0; i < thresholdSnapshot.length; i += 1) {
    approx(thresholdSnapshot[i], exactSnapshot[i], 5e-4);
  }
});

test('GpuForcePositionDelegate sampleChurn=0 preserves legacy sampled repulsion behavior', async () => {
  const network = createIsolatedTopologyNetwork([
    -30, 0, 0,
    -12, 7, 0,
    5, -4, 0,
    18, 9, 0,
    31, -6, 0,
    44, 3, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const legacyDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 2,
    exactRepulsionThreshold2D: 1,
    kAttraction: 0,
    kGravity: 0,
    damping: 0,
    recenter: false,
  });
  const explicitZeroDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 2,
    sampleChurn: 0,
    exactRepulsionThreshold2D: 1,
    kAttraction: 0,
    kGravity: 0,
    damping: 0,
    recenter: false,
  });

  legacyDelegate.onAttach({ network, backend: 'webgl2', gl });
  explicitZeroDelegate.onAttach({ network, backend: 'webgl2', gl });
  legacyDelegate._webgl.seed = 123;
  explicitZeroDelegate._webgl.seed = 123;

  legacyDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  explicitZeroDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  legacyDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  explicitZeroDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  const legacySnapshot = await legacyDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });
  const explicitZeroSnapshot = await explicitZeroDelegate.snapshotNodePositions({ network, backend: 'webgl2', gl });

  assert.equal(legacySnapshot.length, explicitZeroSnapshot.length);
  for (let i = 0; i < legacySnapshot.length; i += 1) {
    approx(legacySnapshot[i], explicitZeroSnapshot[i], 1e-6);
  }
});

test('GpuForcePositionDelegate sampleChurn progressively refreshes repulsion samples on WebGL2', async () => {
  const network = createIsolatedTopologyNetwork([
    -30, 0, 0,
    -12, 7, 0,
    5, -4, 0,
    18, 9, 0,
    31, -6, 0,
    44, 3, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const fixedDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 2,
    sampleChurn: 0,
    exactRepulsionThreshold2D: 1,
    kAttraction: 0,
    kGravity: 0,
    damping: 0,
    recenter: false,
  });
  const churnedDelegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount2D: 2,
    sampleChurn: 1,
    exactRepulsionThreshold2D: 1,
    kAttraction: 0,
    kGravity: 0,
    damping: 0,
    recenter: false,
  });

  fixedDelegate.onAttach({ network, backend: 'webgl2', gl });
  churnedDelegate.onAttach({ network, backend: 'webgl2', gl });
  fixedDelegate._webgl.seed = 123;
  churnedDelegate._webgl.seed = 123;
  fixedDelegate._resolveSampleDebugConfig = () => ({ every: 1, previewCount: 2 });
  churnedDelegate._resolveSampleDebugConfig = () => ({ every: 1, previewCount: 2 });
  const fixedDebug = [];
  const churnedDebug = [];
  fixedDelegate._emitSampleDebug = (_message, payload) => { fixedDebug.push(payload); };
  churnedDelegate._emitSampleDebug = (_message, payload) => { churnedDebug.push(payload); };

  fixedDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  churnedDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  fixedDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  churnedDelegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.equal(fixedDebug.length, 2);
  assert.equal(churnedDebug.length, 2);
  assert.equal(fixedDebug[0].changedSlotCount, 0);
  assert.equal(churnedDebug[0].changedSlotCount, 0);
  assert.equal(fixedDebug[1].changedSlotCount, 0);
  assert.ok(churnedDebug[1].changedSlotCount > 0);
});

test('GpuForcePositionDelegate uses mode-specific sampleCount when explicit sampleCount is unset', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '3d',
    center: [0, 0, 0],
    outputScale: 1,
    sampleCount3D: 32,
    recenter: false,
  });
  let captured = null;
  delegate._logSamplingTrace = (payload) => {
    captured = payload;
  };

  delegate.onAttach({ network, backend: 'webgl2', gl });
  delegate.ensureSynchronized({ network, backend: 'webgl2', gl });
  delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.ok(captured);
  assert.equal(captured.sampleCount, 32);
});

test('GpuForcePositionDelegate derives UMAP repulsion sampling from negative sample rate', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    forceModel: 'umap',
    sampleCount2D: 99,
    maxNeighborsPerNode: 64,
    umapNeighborCount: 12,
    umapNegativeSampleRate: 5,
    recenter: false,
  });
  let captured = null;
  delegate._logSamplingTrace = (payload) => {
    captured = payload;
  };

  delegate.onAttach({ network, backend: 'webgl2', gl });
  delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.ok(captured);
  assert.equal(captured.forceModel, 'umap');
  assert.equal(captured.sampleCount, 60);
});

test('resolveUmapEpochCount matches umap-learn defaults by graph size', () => {
  assert.equal(resolveUmapEpochCount(null, 2000), 500);
  assert.equal(resolveUmapEpochCount(undefined, 20000), 200);
  assert.equal(resolveUmapEpochCount(123, 2000), 123);
});

test('GpuForcePositionDelegate uses the regular alpha decay path for UMAP cooling', () => {
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceModel: 'umap',
    alpha: 1,
    alphaDecay: 0.1,
    alphaTarget: 0.2,
    alphaMin: 0.001,
    recenter: false,
  });
  let captured = null;
  delegate._markDirtyForBackend = () => {};
  delegate.ensureSynchronized = () => {};
  delegate._activeCount = 8;
  delegate._nodeCapacity = 8;
  delegate._webgl = {
    sampleFrame: 12,
    step(payload) {
      captured = payload;
      this.sampleFrame += 1;
      return true;
    },
  };

  const changed = delegate.step({ deltaMs: 16 });

  assert.equal(changed, true);
  assert.ok(captured);
  assert.equal(captured.forceModel, 'umap');
  assert.equal(captured.umapEpochs, 500);
  assert.ok(Math.abs(delegate.alpha - 0.92) < 1e-9);
  assert.ok(Math.abs(captured.kRepulsion - 0.92) < 1e-9);
  assert.ok(Math.abs(captured.kAttraction - 0.92) < 1e-9);
  assert.equal(delegate.getCompletedEpochs(), 13);
});

test('GpuForcePositionDelegate cools once per chunked WebGPU sweep', () => {
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    alpha: 1,
    alphaDecay: 0.1,
    alphaTarget: 0,
    alphaMin: 0.001,
    layoutScheduling: 'chunked',
    layoutChunkCount: 4,
  });
  const payloads = [];
  const chunkStates = [
    { enabled: true, sweepStart: true },
    { enabled: true, sweepStart: false },
    { enabled: true, sweepStart: false },
  ];
  delegate._markDirtyForBackend = () => {};
  delegate.ensureSynchronized = () => {};
  delegate._activeCount = 600_001;
  delegate._nodeCapacity = 10;
  delegate._webgpu = {
    sampleFrame: 0,
    peekChunkState() {
      return chunkStates[Math.min(payloads.length, chunkStates.length - 1)];
    },
    step(payload) {
      payloads.push(payload);
      return true;
    },
  };

  delegate.step({ deltaMs: 16 });
  delegate.step({ deltaMs: 16 });
  delegate.step({ deltaMs: 16 });

  assert.equal(payloads.length, 3);
  assert.ok(Math.abs(delegate.alpha - 0.9) < 1e-9);
  assert.ok(payloads.every((payload) => Math.abs(payload.kRepulsion - 0.9) < 1e-9));
  assert.ok(payloads.every((payload) => payload.layoutScheduling === 'chunked'));
  assert.ok(payloads.every((payload) => payload.layoutChunkCount === 4));
});

test('GpuForcePositionDelegate startup scheduling override forces full auto layout steps', () => {
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    alpha: 1,
    alphaDecay: 0.1,
    alphaTarget: 0,
    alphaMin: 0.001,
    layoutScheduling: 'auto',
    layoutChunkCount: 4,
  });
  const chunkStateCalls = [];
  const payloads = [];
  delegate._markDirtyForBackend = () => {};
  delegate.ensureSynchronized = () => {};
  delegate._activeCount = 600_001;
  delegate._nodeCapacity = 10;
  delegate._webgpu = {
    sampleFrame: 0,
    peekChunkState(options) {
      chunkStateCalls.push(options);
      return { enabled: false, sweepStart: true };
    },
    step(payload) {
      payloads.push(payload);
      return true;
    },
  };

  delegate.step({ deltaMs: 16, layoutSchedulingOverride: 'full' });

  assert.equal(delegate.options.layoutScheduling, 'auto');
  assert.equal(chunkStateCalls.length, 1);
  assert.equal(chunkStateCalls[0].layoutScheduling, 'full');
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].layoutScheduling, 'full');
  assert.equal(payloads[0].layoutChunkCount, 4);
});

test('GpuForcePositionDelegate does not fall back to CPU when WebGL texture compute is unavailable', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { gl } = createFakeWebGL2Context();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    recenter: false,
  });

  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => {
    warnings.push(args.join(' '));
  };

  try {
    delegate.onAttach({ network, backend: 'webgl', gl });
    delegate.ensureSynchronized({ network, backend: 'webgl', gl });
    const advanced = delegate.step({ network, backend: 'webgl', gl, deltaMs: 16 });
    assert.equal(advanced, false);
    assert.equal(delegate.getGpuPositionResource({ network, backend: 'webgl', gl }), null);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /WebGL gpu-force requires float texture compute support/);
  } finally {
    console.warn = originalWarn;
  }
});

test('warmStartUmapPositionsFromTopology separates disconnected components', () => {
  const nodeCapacity = 6;
  const activeIds = new Uint32Array([0, 1, 2, 3, 4, 5]);
  const neighborStarts = new Uint32Array([0, 2, 4, 6, 8, 10]);
  const neighborCounts = new Uint32Array([2, 2, 2, 2, 2, 2]);
  const neighbors = new Uint32Array([
    1, 2,
    0, 2,
    0, 1,
    4, 5,
    3, 5,
    3, 4,
  ]);
  const neighborWeights = new Float32Array(neighbors.length);
  neighborWeights.fill(1);
  const positions = new Float32Array([
    -24, -4, 0,
    -8, 12, 0,
    9, -15, 0,
    18, 6, 0,
    -14, 18, 0,
    5, -20, 0,
  ]);

  const applied = warmStartUmapPositionsFromTopology({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    neighborStarts,
    neighborCounts,
    neighbors,
    neighborWeights,
    positions,
    center: [0, 0, 0],
    radius: 120,
    mode: '2d',
    scratch: {},
  });

  assert.equal(applied, true);

  const clusters = [
    [0, 1, 2],
    [3, 4, 5],
  ];
  const centroids = clusters.map((cluster) => {
    let sumX = 0;
    let sumY = 0;
    for (const nodeId of cluster) {
      sumX += positions[nodeId * 3];
      sumY += positions[(nodeId * 3) + 1];
    }
    return {
      x: sumX / cluster.length,
      y: sumY / cluster.length,
    };
  });
  const centroidDistance = Math.hypot(
    centroids[0].x - centroids[1].x,
    centroids[0].y - centroids[1].y,
  );
  const meanRadius = clusters.reduce((total, cluster, index) => {
    let clusterRadius = 0;
    for (const nodeId of cluster) {
      clusterRadius += Math.hypot(
        positions[nodeId * 3] - centroids[index].x,
        positions[(nodeId * 3) + 1] - centroids[index].y,
      );
    }
    return total + (clusterRadius / cluster.length);
  }, 0) / clusters.length;

  assert.ok(centroidDistance > 40);
  assert.ok(centroidDistance > (meanRadius * 2));
});

test('buildActiveComponentMetadata labels active filtered weak components', () => {
  const nodeCapacity = 6;
  const activeIds = new Uint32Array([0, 1, 3, 4, 5]);
  const activeMask = new Uint32Array([1, 1, 0, 1, 1, 1]);
  const neighborStarts = new Uint32Array([0, 1, 2, 2, 2, 3]);
  const neighborCounts = new Uint32Array([1, 1, 0, 0, 1, 1]);
  const neighbors = new Uint32Array([1, 0, 5, 4]);

  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: {
      componentForces: 'halo',
      componentMainGravityScale: 1.5,
      componentSingletonGravityScale: 0.25,
    },
    scratch: {},
  });

  assert.equal(metadata.componentCount, 3);
  assert.equal(metadata.componentIds[0], metadata.componentIds[1]);
  assert.notEqual(metadata.componentIds[0], metadata.componentIds[3]);
  assert.equal(metadata.componentIds[4], metadata.componentIds[5]);
  assert.notEqual(metadata.componentIds[0], metadata.componentIds[4]);
  assert.equal(metadata.nodeComponentSize[3], 1);
  assert.equal(metadata.componentGravityEnabled, true);
  assert.equal(metadata.componentGravityScale[0], 1.5);
  assert.ok(metadata.componentGravityScale[3] < metadata.componentGravityScale[0]);
});

test('buildActiveComponentMetadata auto stays passive without a dominant component', () => {
  const nodeCapacity = 6;
  const activeIds = new Uint32Array([0, 1, 2, 3, 4, 5]);
  const activeMask = new Uint32Array([1, 1, 1, 1, 1, 1]);
  const neighborStarts = new Uint32Array([0, 1, 2, 3, 4, 5]);
  const neighborCounts = new Uint32Array([1, 1, 1, 1, 1, 1]);
  const neighbors = new Uint32Array([1, 0, 3, 2, 5, 4]);

  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: { componentForces: 'auto' },
    scratch: {},
  });

  assert.equal(metadata.componentCount, 3);
  assert.equal(metadata.largestComponentSize, 2);
  assert.equal(metadata.secondLargestComponentSize, 2);
  assert.equal(metadata.componentForcesActive, false);
  assert.equal(metadata.componentSeedingEnabled, false);
  assert.equal(metadata.componentGravityEnabled, false);
});

test('buildActiveComponentMetadata auto activates when one component is dominant', () => {
  const nodeCapacity = 10;
  const activeIds = new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const activeMask = new Uint32Array(10);
  activeMask.fill(1);
  const neighborStarts = new Uint32Array([0, 1, 3, 5, 7, 9, 11, 12, 12, 13]);
  const neighborCounts = new Uint32Array([1, 2, 2, 2, 2, 2, 1, 0, 1, 1]);
  const neighbors = new Uint32Array([
    1,
    0, 2,
    1, 3,
    2, 4,
    3, 5,
    4, 6,
    5,
    9,
    8,
  ]);

  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: { componentForces: 'auto' },
    scratch: {},
  });

  assert.equal(metadata.componentCount, 3);
  assert.equal(metadata.largestComponentSize, 7);
  assert.equal(metadata.secondLargestComponentSize, 2);
  assert.equal(metadata.componentForcesActive, true);
  assert.equal(metadata.componentSeedingEnabled, false);
  assert.equal(metadata.componentGravityEnabled, false);
});

test('buildActiveComponentMetadata ranks components by descending active size', () => {
  const nodeCapacity = 10;
  const activeIds = new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const activeMask = new Uint32Array(nodeCapacity);
  activeMask.fill(1);
  const neighborCounts = new Uint32Array([1, 2, 2, 1, 1, 2, 1, 1, 1, 0]);
  const neighborStarts = new Uint32Array(nodeCapacity);
  let cursor = 0;
  for (let i = 0; i < nodeCapacity; i += 1) {
    neighborStarts[i] = cursor;
    cursor += neighborCounts[i];
  }
  const neighbors = new Uint32Array(cursor);
  const write = new Uint32Array(neighborStarts);
  const addEdge = (a, b) => {
    neighbors[write[a]++] = b;
    neighbors[write[b]++] = a;
  };
  addEdge(0, 1);
  addEdge(1, 2);
  addEdge(2, 3);
  addEdge(4, 5);
  addEdge(5, 6);
  addEdge(7, 8);

  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: { componentForces: 'halo' },
    scratch: {},
  });

  const rankBySize = new Map();
  for (let nodeId = 0; nodeId < nodeCapacity; nodeId += 1) {
    rankBySize.set(metadata.nodeComponentSize[nodeId], metadata.nodeComponentRank[nodeId]);
  }

  assert.equal(metadata.componentCount, 4);
  assert.equal(rankBySize.get(4), 0);
  assert.equal(rankBySize.get(3), 1);
  assert.equal(rankBySize.get(2), 2);
  assert.equal(rankBySize.get(1), 3);
});

test('applyComponentAwareInitialPositions moves smaller components into a halo', () => {
  const nodeCapacity = 6;
  const activeIds = new Uint32Array([0, 1, 2, 3, 4, 5]);
  const activeMask = new Uint32Array([1, 1, 1, 1, 1, 1]);
  const neighborStarts = new Uint32Array([0, 2, 4, 6, 6, 7]);
  const neighborCounts = new Uint32Array([2, 2, 2, 0, 1, 1]);
  const neighbors = new Uint32Array([
    1, 2,
    0, 2,
    0, 1,
    5,
    4,
  ]);
  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: { componentForces: 'auto' },
    scratch: {},
  });
  const positions = new Float32Array([
    -2, 0, 0,
    0, 1, 0,
    2, 0, 0,
    3, 0, 0,
    4, 0, 0,
    5, 0, 0,
  ]);

  const applied = applyComponentAwareInitialPositions({
    positions,
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    componentIds: metadata.componentIds,
    componentRanks: metadata.componentRanks,
    componentSizes: metadata.componentSizes,
    componentCount: metadata.componentCount,
    largestComponentId: metadata.largestComponentId,
    center: [0, 0, 0],
    radius: 120,
    mode: '2d',
    scratch: {},
  });

  assert.equal(applied, true);
  const mainCentroidX = (positions[0] + positions[3] + positions[6]) / 3;
  const mainCentroidY = (positions[1] + positions[4] + positions[7]) / 3;
  const singletonDistance = Math.hypot(positions[9], positions[10]);
  const pairCentroidX = (positions[12] + positions[15]) / 2;
  const pairCentroidY = (positions[13] + positions[16]) / 2;
  assert.ok(Math.hypot(mainCentroidX, mainCentroidY) < 1e-5);
  assert.ok(singletonDistance > 40);
  assert.ok(Math.hypot(pairCentroidX, pairCentroidY) > 40);
});

test('buildComponentHaloTargets recenters the largest component and keeps singleton targets isotropic', () => {
  const nodeCapacity = 48;
  const activeIds = Uint32Array.from({ length: nodeCapacity }, (_, index) => index);
  const activeMask = new Uint32Array(nodeCapacity);
  activeMask.fill(1);
  const neighborCounts = new Uint32Array(nodeCapacity);
  for (let i = 0; i < 8; i += 1) {
    neighborCounts[i] = (i > 0 ? 1 : 0) + (i + 1 < 8 ? 1 : 0);
  }
  const neighborStarts = new Uint32Array(nodeCapacity);
  let cursor = 0;
  for (let i = 0; i < nodeCapacity; i += 1) {
    neighborStarts[i] = cursor;
    cursor += neighborCounts[i];
  }
  const neighbors = new Uint32Array(cursor);
  const write = new Uint32Array(neighborStarts);
  for (let i = 0; i + 1 < 8; i += 1) {
    neighbors[write[i]++] = i + 1;
    neighbors[write[i + 1]++] = i;
  }
  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    activeMask,
    neighborStarts,
    neighborCounts,
    neighbors,
    options: { componentForces: 'auto' },
    scratch: {},
  });
  assert.equal(metadata.componentForcesActive, true);

  const positions = new Float32Array(nodeCapacity * 3);
  const outputPositions = new Float32Array(nodeCapacity * 3);
  for (let nodeId = 0; nodeId < nodeCapacity; nodeId += 1) {
    const base = nodeId * 3;
    positions[base] = 240 + (nodeId * 0.5);
    positions[base + 1] = 80 + ((nodeId % 5) * 2);
    positions[base + 2] = 0;
    outputPositions[base] = positions[base];
    outputPositions[base + 1] = positions[base + 1];
    outputPositions[base + 2] = 0;
  }

  const halo = buildComponentHaloTargets({
    positions,
    outputPositions,
    nodeCapacity,
    activeIds,
    activeCount: activeIds.length,
    componentIds: metadata.componentIds,
    componentRanks: metadata.componentRanks,
    componentSizes: metadata.componentSizes,
    componentCount: metadata.componentCount,
    largestComponentId: metadata.largestComponentId,
    center: [0, 0, 0],
    radius: 160,
    outputScale: 1,
    mode: '2d',
    scratch: {},
  });

  assert.equal(halo.componentHaloEnabled, true);
  assert.equal(halo.componentHaloRecentered, true);

  let mainX = 0;
  let mainY = 0;
  let mainCount = 0;
  for (let nodeId = 0; nodeId < nodeCapacity; nodeId += 1) {
    if ((metadata.componentIds[nodeId] >>> 0) !== metadata.largestComponentId) continue;
    mainX += positions[nodeId * 3];
    mainY += positions[(nodeId * 3) + 1];
    mainCount += 1;
  }
  approx(mainX / mainCount, 0, 1e-5);
  approx(mainY / mainCount, 0, 1e-5);

  let cosSum = 0;
  let sinSum = 0;
  let angleCount = 0;
  for (let nodeId = 0; nodeId < nodeCapacity; nodeId += 1) {
    if ((metadata.componentIds[nodeId] >>> 0) === metadata.largestComponentId) continue;
    const x = halo.componentHaloTarget[nodeId * 3];
    const y = halo.componentHaloTarget[(nodeId * 3) + 1];
    const radius = Math.hypot(x, y);
    if (radius <= 1e-6) continue;
    cosSum += x / radius;
    sinSum += y / radius;
    angleCount += 1;
  }
  const rayleigh = Math.hypot(cosSum, sinSum) / Math.max(1, angleCount);
  assert.equal(angleCount, 40);
  assert.ok(rayleigh < 0.2, `expected isotropic halo targets, got Rayleigh ${rayleigh}`);
});

test('GpuForcePositionDelegate uploads component gravity for active filtered WebGPU components', () => {
  const positionView = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
    3, 0, 0,
    4, 0, 0,
    5, 0, 0,
  ]);
  const network = {
    nodeCapacity: 6,
    edgeCapacity: 3,
    nodeIndices: new Uint32Array([0, 1, 3, 4, 5]),
    edgeIndices: new Uint32Array([0, 1, 2]),
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      4, 5,
    ]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
  const { device, writes, bindGroupLayouts } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'halo',
    componentMainGravityScale: 1.5,
    componentSingletonGravityScale: 0.25,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.equal(delegate._componentCount, 3);
  assert.equal(delegate._componentGravityEnabled, true);
  assert.equal(delegate._componentHaloEnabled, true);

  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  const haloWrite = writes.find((entry) => entry.label === 'layout:gpu-force:component-halo-target');
  assert.ok(haloWrite?.data);
  const haloData = writeDataAsFloat32(haloWrite);
  assert.equal(haloData.length, 24);
  assert.equal(haloData[3], 1.5);
  assert.equal(haloData[7], 1.5);
  assert.ok(haloData[(3 * 4) + 3] < haloData[3]);
  assert.ok(maxStorageBindings(bindGroupLayouts) <= 10);

  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });
  const paramsWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:params');
  assert.ok(paramsWrite?.data instanceof Uint8Array);
  const params = new Uint32Array(
    paramsWrite.data.buffer.slice(
      paramsWrite.data.byteOffset,
      paramsWrite.data.byteOffset + paramsWrite.data.byteLength,
    ),
  );
  assert.equal(params[30], 1);
});

test('GpuForcePositionDelegate default component halo uploads target without scalar gravity', () => {
  const positionView = new Float32Array([
    100, 0, 0,
    101, 0, 0,
    102, 0, 0,
    200, 0, 0,
    201, 0, 0,
    240, 0, 0,
  ]);
  const network = {
    nodeCapacity: 6,
    edgeCapacity: 3,
    nodeIndices: new Uint32Array([0, 1, 2, 3, 4, 5]),
    edgeIndices: new Uint32Array([0, 1, 2]),
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      3, 4,
    ]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
  const { device, writes, shaderModules, bindGroupLayouts } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'halo',
    alphaDecay: 0,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });

  assert.equal(delegate._componentCount, 3);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  const haloWrite = writes.find((entry) => entry.label === 'layout:gpu-force:component-halo-target');
  assert.ok(haloWrite?.data);
  const haloTargets = writeDataAsFloat32(haloWrite);
  assert.equal(haloTargets.length, 24);
  assert.equal(haloTargets[3], 1);
  assert.equal(haloTargets[7], 1);
  assert.ok(shaderModules.some((source) => source.includes('componentHaloData')));
  assert.ok(!shaderModules.some((source) => source.includes('componentGravityScale')));
  assert.ok(maxStorageBindings(bindGroupLayouts) <= 10);

  const seedWrite = writes.find((entry) => entry.label === 'layout:gpu-force:positions');
  assert.ok(seedWrite?.data);
  const seed = seedWrite?.data instanceof Float32Array
    ? seedWrite.data
    : new Float32Array(
      seedWrite.data.buffer.slice(
        seedWrite.data.byteOffset,
        seedWrite.data.byteOffset + seedWrite.data.byteLength,
      ),
    );
  approx((seed[0] + seed[3] + seed[6]) / 3, 0, 1e-5);

  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });
  const paramsWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:params');
  const params = new Uint32Array(
    paramsWrite.data.buffer.slice(
      paramsWrite.data.byteOffset,
      paramsWrite.data.byteOffset + paramsWrite.data.byteLength,
    ),
  );
  const floats = new Float32Array(
    paramsWrite.data.buffer.slice(
      paramsWrite.data.byteOffset,
      paramsWrite.data.byteOffset + paramsWrite.data.byteLength,
    ),
  );
  assert.equal(params[30], 0);
  approx(floats[24], 0.02, 1e-6);
});

test('GpuForcePositionDelegate componentForces off skips component gravity upload', () => {
  const network = createIsolatedTopologyNetwork([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
  ]);
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'off',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.equal(delegate._componentGravityEnabled, false);
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));

  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });
  const paramsWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:params');
  const params = new Uint32Array(
    paramsWrite.data.buffer.slice(
      paramsWrite.data.byteOffset,
      paramsWrite.data.byteOffset + paramsWrite.data.byteLength,
    ),
  );
  assert.equal(params[30], 0);
});

test('GpuForcePositionDelegate disables component force options for UMAP', () => {
  const delegate = new GpuForcePositionDelegate({
    forceModel: 'umap',
    componentForces: 'halo',
    componentSeeding: true,
    componentGravity: true,
  });

  assert.equal(delegate.options.componentForces, 'off');
  assert.equal(delegate.options.componentSeeding, false);
  assert.equal(delegate.options.componentGravity, false);

  delegate.updateOptions({
    componentForces: 'halo',
    componentSeeding: true,
    componentGravity: true,
  });
  assert.equal(delegate.options.componentForces, 'off');
  assert.equal(delegate.options.componentSeeding, false);
  assert.equal(delegate.options.componentGravity, false);
});

test('GpuForcePositionDelegate UMAP path skips component WebGPU resources', () => {
  const network = createWeightedTopologyNetwork({
    positions: [
      0, 0, 0,
      10, 0, 0,
    ],
    edgeWeights: [0.75],
    edgeWeightAttribute: 'umap_weight',
  });
  const { device, writes, shaderModules } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    forceModel: 'umap',
    edgeWeightAttribute: 'umap_weight',
    nodeMassAttribute: null,
    outputScale: 1,
    recenter: false,
    componentForces: 'halo',
    componentSeeding: true,
    componentGravity: true,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });

  assert.equal(delegate._componentGravityEnabled, false);
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:scalar-weights'));
  const umapShader = shaderModules.find((source) => source.includes('@binding(9) var<storage, read> scalarWeights'));
  assert.ok(umapShader);
  assert.ok(!umapShader.includes('componentGravityScale'));
  assert.ok(!umapShader.includes('componentHaloData'));
  assert.ok(umapShader.includes('@binding(10) var<uniform> params'));

  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });
  const paramsWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:params');
  assert.ok(paramsWrite?.data instanceof Uint8Array);
  const params = new Uint32Array(
    paramsWrite.data.buffer.slice(
      paramsWrite.data.byteOffset,
      paramsWrite.data.byteOffset + paramsWrite.data.byteLength,
    ),
  );
  assert.equal(params[30], 0);
});

test('GpuForcePositionDelegate changing componentForces preserves WebGPU positions', () => {
  const network = createIsolatedTopologyNetwork([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
    3, 0, 0,
  ]);
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'off',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.equal(delegate._componentGravityEnabled, false);
  const initialOutputWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length;

  delegate.updateOptions({ componentForces: 'halo' });
  delegate.ensureSynchronized({ network, backend: 'webgpu', device });

  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.equal(
    writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length,
    initialOutputWrites,
  );
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
});

test('GpuForcePositionDelegate preserves WebGPU positions when an active filter splits components', () => {
  const positionView = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
    3, 0, 0,
    4, 0, 0,
    5, 0, 0,
  ]);
  let nodeIndexVersion = 1;
  let activeNodeIndices = new Uint32Array([0, 1, 2, 3, 4, 5]);
  activeNodeIndices.version = nodeIndexVersion;
  const edgeIndices = new Uint32Array([0, 1, 2, 3, 4]);
  edgeIndices.version = 1;
  const network = {
    nodeCapacity: 6,
    edgeCapacity: 5,
    get nodeIndices() {
      return activeNodeIndices;
    },
    edgeIndices,
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      2, 3,
      3, 4,
      4, 5,
    ]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: nodeIndexVersion };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'auto',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.equal(delegate._componentCount, 1);
  const initialOutputWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length;

  nodeIndexVersion += 1;
  activeNodeIndices = new Uint32Array([0, 1, 2, 4, 5]);
  activeNodeIndices.version = nodeIndexVersion;
  delegate.ensureSynchronized({ network, backend: 'webgpu', device });

  assert.equal(delegate._componentCount, 2);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  const outputWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output');
  assert.equal(outputWrites.length, initialOutputWrites);
  assert.ok(!writes.some((entry) => entry.label === 'layout:gpu-force:component-gravity-scale'));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
});

test('GpuForcePositionDelegate rebuilds component metadata when active edge filters split a bridge', () => {
  const positionView = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
    3, 0, 0,
    4, 0, 0,
    5, 0, 0,
  ]);
  let edgeIndexVersion = 1;
  let activeEdgeIndices = new Uint32Array([0, 1, 2, 3, 4]);
  activeEdgeIndices.version = edgeIndexVersion;
  const network = {
    nodeCapacity: 6,
    edgeCapacity: 5,
    nodeIndices: new Uint32Array([0, 1, 2, 3, 4, 5]),
    get edgeIndices() {
      return activeEdgeIndices;
    },
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      2, 3,
      3, 4,
      4, 5,
    ]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: edgeIndexVersion } : null),
  };
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'halo',
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.equal(delegate._componentCount, 1);
  const initialOutputWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length;

  edgeIndexVersion += 1;
  activeEdgeIndices = new Uint32Array([0, 1, 3, 4]);
  activeEdgeIndices.version = edgeIndexVersion;
  delegate.ensureSynchronized({ network, backend: 'webgpu', device });

  assert.equal(delegate._componentCount, 2);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.equal(
    writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length,
    initialOutputWrites,
  );
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
});

test('GpuForcePositionDelegate debounces over-budget component metadata after active filter changes', async () => {
  const positionView = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
    3, 0, 0,
    4, 0, 0,
    5, 0, 0,
  ]);
  let nodeIndexVersion = 1;
  let activeNodeIndices = new Uint32Array([0, 1, 2, 3, 4, 5]);
  activeNodeIndices.version = nodeIndexVersion;
  const edgeIndices = new Uint32Array([0, 1, 2, 3, 4]);
  edgeIndices.version = 1;
  const network = {
    nodeCapacity: 6,
    edgeCapacity: 5,
    get nodeIndices() {
      return activeNodeIndices;
    },
    edgeIndices,
    edgesView: new Uint32Array([
      0, 1,
      1, 2,
      2, 3,
      3, 4,
      4, 5,
    ]),
    withBufferAccess: (fn) => fn(),
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer: (name) => {
      if (name === '_helios_visuals_position') return { view: positionView, version: 1 };
      if (name === '$index') return { version: nodeIndexVersion };
      return null;
    },
    getEdgeAttributeBuffer: (name) => (name === '$index' ? { version: 1 } : null),
  };
  const { device, writes } = createFakeWebGPUDevice();
  const layoutRequests = [];
  let renderRequests = 0;
  const scheduler = {
    requestLayout(reason) {
      layoutRequests.push(reason);
    },
    requestRender() {
      renderRequests += 1;
    },
  };
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: false,
    componentForces: 'auto',
    componentMetadataDebounceMs: 5,
    componentMetadataMaxSyncMs: 1,
  });

  delegate.onAttach({ network, backend: 'webgpu', device, scheduler });
  assert.equal(delegate._componentCount, 1);
  delegate._componentMetadataLastSyncMs = 10;
  const initialOutputWrites = writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length;

  nodeIndexVersion += 1;
  activeNodeIndices = new Uint32Array([0, 1, 2, 4, 5]);
  activeNodeIndices.version = nodeIndexVersion;
  delegate.ensureSynchronized({ network, backend: 'webgpu', device, scheduler });

  assert.equal(delegate._componentCount, 0);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, false);
  assert.ok(delegate._componentMetadataDebounceTimer != null);
  assert.equal(
    writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length,
    initialOutputWrites,
  );

  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(layoutRequests, ['component-metadata-debounce']);
  assert.equal(renderRequests, 1);
  delegate.ensureSynchronized({ network, backend: 'webgpu', device, scheduler });

  assert.equal(delegate._componentCount, 2);
  assert.equal(delegate._componentGravityEnabled, false);
  assert.equal(delegate._componentHaloEnabled, true);
  assert.equal(
    writes.filter((entry) => entry.label === 'layout:gpu-force:positions-output').length,
    initialOutputWrites,
  );
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:component-halo-target'));
  delegate.dispose();
});

test('GpuForcePositionDelegate treats component metadata budget changes as topology options', () => {
  const delegate = new GpuForcePositionDelegate({
    componentMetadataDebounceMs: 120,
    componentMetadataMaxSyncMs: 16,
  });
  delegate._topologyDirty = false;
  delegate._componentMetadataDebounceTimer = setTimeout(() => {}, 1000);

  delegate.updateOptions({ componentMetadataDebounceMs: 0 });

  assert.equal(delegate._topologyDirty, true);
  assert.equal(delegate._topologyDirtyReason, 'options');
  assert.equal(delegate._componentMetadataDebounceTimer, null);

  delegate._topologyDirty = false;
  delegate.updateOptions({ componentMetadataMaxSyncMs: 8 });

  assert.equal(delegate._topologyDirty, true);
  assert.equal(delegate._topologyDirtyReason, 'options');
  delegate.dispose();
});

test('GpuForcePositionDelegate reads edgesView after position buffer lookup during topology sync', () => {
  const positionView = new Float32Array([
    0, 0, 0,
    1, 0, 0,
    2, 0, 0,
  ]);
  const staleEdgesView = new Uint32Array([0, 0, 0, 0]);
  const freshEdgesView = new Uint32Array([0, 1, 1, 2]);
  const network = {
    nodeCapacity: 3,
    nodeIndices: new Uint32Array([0, 1, 2]),
    edgeIndices: new Uint32Array([0, 1]),
    edgesView: staleEdgesView,
    withBufferAccess(fn) {
      return fn();
    },
    getTopologyVersions: () => ({ node: 1, edge: 1 }),
    getNodeAttributeBuffer(name) {
      if (name === '_helios_visuals_position') {
        this.edgesView = freshEdgesView;
        return { view: positionView, version: 1 };
      }
      if (name === '$index') return { version: 1 };
      return null;
    },
    getEdgeAttributeBuffer(name) {
      if (name === '$index') return { version: 1 };
      return null;
    },
  };
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({ mode: '2d' });

  delegate.onAttach({ network, backend: 'webgl2', gl });

  assert.deepEqual(Array.from(delegate._topologyScratch.neighborCounts.subarray(0, 3)), [1, 2, 1]);
});

test('GpuForcePositionDelegate recenters active nodes around the configured center', async () => {
  const network = createIsolatedTopologyNetwork([
    10, 5, 0,
    20, 5, 0,
    30, 5, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    kRepulsion: 0,
    kAttraction: 0,
    kGravity: 0,
    damping: 0,
    recenter: true,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  const snapshot = await delegate.snapshotNodePositions({ network, backend: 'webgl2', gl });
  assert.ok(snapshot instanceof Float32Array);

  const centroidX = (snapshot[0] + snapshot[3] + snapshot[6]) / 3;
  const centroidY = (snapshot[1] + snapshot[4] + snapshot[7]) / 3;
  approx(centroidX, 0, 1e-6);
  approx(centroidY, 0, 1e-6);
});

test('GpuForcePositionDelegate WebGL2 narrow position readback batches a row span', async () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { gl, getReadPixelsCalls } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  await delegate.snapshotNodePositionsById({ network, backend: 'webgl2', gl }, [2, 0]);

  const reads = getReadPixelsCalls();
  assert.deepEqual(
    reads.map((entry) => [entry.x, entry.y, entry.width, entry.height]),
    [[0, 0, 3, 1]],
  );
});

test('GpuForcePositionDelegate WebGL2 sparse readback is bounded by touched texture rows', async () => {
  const positions = new Float32Array(70 * 3);
  const network = createTopologyNetwork(positions);
  const { gl, getReadPixelsCalls } = createFakeWebGL2ComputeContext();
  const recordReadPixels = gl.readPixels.bind(gl);
  gl.readPixels = (x, y, width, height, format, type, target) => {
    recordReadPixels(x, y, width, height, format, type, target);
    for (let pixel = 0; pixel < width; pixel += 1) {
      const offset = pixel * 4;
      target[offset] = x + pixel;
      target[offset + 1] = y;
      target[offset + 2] = 100 + x + pixel;
      target[offset + 3] = 1;
    }
  };
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  const result = await delegate.snapshotNodePositionsById(
    { network, backend: 'webgl2', gl },
    [65, 1, 67, 66],
  );

  const reads = getReadPixelsCalls();
  assert.deepEqual(
    reads.map((entry) => [entry.x, entry.y, entry.width, entry.height]),
    [[1, 0, 1, 1], [1, 1, 3, 1]],
  );
  assert.equal(delegate._webgl._gpu._sparseReadbackScratch.length, 12);
  assert.deepEqual(Array.from(result.positions), [
    1, 1, 101,
    1, 0, 101,
    3, 1, 103,
    2, 1, 102,
  ]);
});

test('GpuForcePositionDelegate tiles large WebGPU dispatches across dimensions', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
  ]);
  const { device, dispatchCalls } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '3d',
    outputScale: 1,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  const backend = delegate._webgpu;
  assert.ok(backend);
  backend.nodeCapacity = 6_000_000;
  backend.activeCount = 1;

  const advanced = backend.step({
    mode: '3d',
    center: [0, 0, 0],
    recenter: false,
    sampleCount: 1,
    exactRepulsionThreshold: 1,
    maxNeighborsPerNode: 1,
    outputScale: 1,
    linkDistance: 1,
    kRepulsion: 0.01,
    kAttraction: 0.01,
    kGravity: 0.001,
    eta: 0.01,
    damping: 0.9,
    maxStep: 1,
    minDistance: 0.1,
    dt: 1 / 60,
  });

  assert.equal(advanced, true);
  assert.ok(dispatchCalls.length >= 1);
  assert.ok(dispatchCalls[0].x <= 65535);
  assert.ok(dispatchCalls[0].y >= 2);
});

test('GpuForcePositionDelegate resolves WebGPU chunk scheduling by option and threshold', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
  ]);
  const { device } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });

  delegate.onAttach({ network, backend: 'webgpu', device });
  const backend = delegate._webgpu;
  assert.ok(backend);
  backend.nodeCapacity = 600_000;

  backend.activeCount = 500_000;
  assert.equal(backend.peekChunkState({ layoutScheduling: 'auto', layoutChunkCount: 4 }).enabled, false);

  backend.activeCount = 500_001;
  const autoChunk = backend.peekChunkState({ layoutScheduling: 'auto', layoutChunkCount: 4 });
  assert.equal(autoChunk.enabled, true);
  assert.equal(autoChunk.count, 150_000);

  const explicitFull = backend.peekChunkState({ layoutScheduling: 'full', layoutChunkCount: 4 });
  assert.equal(explicitFull.enabled, false);

  backend.activeCount = 10;
  const explicitChunked = backend.peekChunkState({ layoutScheduling: 'chunked', layoutChunkCount: 6 });
  assert.equal(explicitChunked.enabled, true);
  assert.equal(explicitChunked.count, 100_000);
});

test('GpuForcePositionDelegate WebGPU chunked layout dispatches partial ranges and advances epoch per sweep', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
  ]);
  const { device, dispatchCalls, copyCalls, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    layoutScheduling: 'chunked',
    layoutChunkCount: 3,
    recenter: false,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  const backend = delegate._webgpu;
  assert.ok(backend);
  assert.ok(backend.outputScaleParamsBuffer.size >= 80);
  backend.nodeCapacity = 10;
  backend.activeCount = 600_001;

  const stepOptions = {
    mode: '2d',
    center: [0, 0, 0],
    recenter: false,
    sampleCount: 1,
    exactRepulsionThreshold: 1,
    maxNeighborsPerNode: 1,
    outputScale: 1,
    linkDistance: 1,
    kRepulsion: 0.01,
    kAttraction: 0.01,
    kGravity: 0.001,
    eta: 0.01,
    damping: 0.9,
    maxStep: 1,
    minDistance: 0.1,
    dt: 1 / 60,
    layoutScheduling: 'chunked',
    layoutChunkCount: 3,
  };

  assert.equal(backend.step(stepOptions), true);
  assert.equal(backend.sampleFrame, 0);
  assert.equal(backend.layoutChunkOffset, 4);
  assert.equal(dispatchCalls.at(-1).x, 1);
  let paramsWrite = writes.filter((entry) => entry.label === 'layout:gpu-force:params').at(-1);
  let params = new Uint32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  assert.equal(params[28], 0);
  assert.equal(params[29], 4);
  assert.ok(!copyCalls.some((entry) => entry.destinationLabel === 'layout:gpu-force:positions'));
  assert.deepEqual(copyCalls.at(-1), {
    sourceLabel: 'layout:gpu-force:scratch-positions',
    sourceOffset: 0,
    destinationLabel: 'layout:gpu-force:positions-output',
    destinationOffset: 0,
    size: 48,
  });

  assert.equal(backend.step(stepOptions), true);
  assert.equal(backend.sampleFrame, 0);
  assert.equal(backend.layoutChunkOffset, 8);
  paramsWrite = writes.filter((entry) => entry.label === 'layout:gpu-force:params').at(-1);
  params = new Uint32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  assert.equal(params[28], 4);
  assert.equal(params[29], 4);

  assert.equal(backend.step(stepOptions), true);
  assert.equal(backend.sampleFrame, 1);
  assert.equal(backend.layoutChunkOffset, 0);
  paramsWrite = writes.filter((entry) => entry.label === 'layout:gpu-force:params').at(-1);
  params = new Uint32Array(paramsWrite.data.buffer, paramsWrite.data.byteOffset, paramsWrite.data.byteLength / 4);
  assert.equal(params[28], 8);
  assert.equal(params[29], 2);
  assert.ok(!copyCalls.some((entry) => (
    entry.sourceLabel === 'layout:gpu-force:scratch-positions'
    && entry.destinationLabel === 'layout:gpu-force:positions'
  )));
  assert.deepEqual(copyCalls.at(-1), {
    sourceLabel: 'layout:gpu-force:scratch-positions',
    sourceOffset: 96,
    destinationLabel: 'layout:gpu-force:positions-output',
    destinationOffset: 96,
    size: 24,
  });
});

test('GpuForcePositionDelegate WebGPU narrow position readback copies only requested nodes', async () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { device, copyCalls } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });

  delegate.onAttach({ network, backend: 'webgpu', device });
  await delegate.snapshotNodePositionsById({ network, backend: 'webgpu', device }, [2, 0, 2]);

  const partialCopies = copyCalls.filter((entry) => entry.destinationLabel === 'layout:gpu-force:positions-readback');
  assert.deepEqual(
    partialCopies.map((entry) => [entry.sourceOffset, entry.destinationOffset, entry.size]),
    [[24, 0, 12], [0, 12, 12], [24, 24, 12]],
  );
});

test('one-shot node dragging rejects missing GPU readback resources without populating display caches', async () => {
  const network = createTopologyNetwork([1, 2, 3]);
  const { device } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d' });
  const context = { network, backend: 'webgpu', device };
  delegate.onAttach(context);
  await assert.rejects(delegate.readNodePositions(context, [0]), /mappable staging buffer/);
  assert.equal(delegate._sparseReadbackCache.size, 0);
  delegate._webgpu.outputPositionBuffer = null;
  await assert.rejects(delegate.readNodePositions(context, [0]), /position storage is unavailable/);
});

test('GpuForcePositionDelegate returns cached sparse readbacks during deferred interaction policy', async () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { device } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });
  let renderRequests = 0;
  const scheduler = { requestRender: () => { renderRequests += 1; } };
  const context = { network, backend: 'webgpu', device };

  delegate.onAttach({ ...context, scheduler });
  const exact = await delegate.snapshotNodePositionsById(context, [2, 0]);
  delegate.bumpVersion();
  const cached = await delegate.snapshotNodePositionsById(context, [2, 0], {
    preferCached: true,
    deferReadback: true,
  });

  assert.equal(cached.cached, true);
  assert.equal(cached.stale, true);
  assert.match(cached.source, /cache$/);
  assert.deepEqual(Array.from(cached.positions), Array.from(exact.positions));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    renderRequests,
    1,
    'the attached Scheduler wakes rendering when the deferred refresh becomes current',
  );
});

test('GpuForcePositionDelegate sparse CPU centroid ignores unreadable ids', async () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 4, 0,
    30, 0, 0,
  ]);
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });
  const context = { network };

  delegate.onAttach(context);

  const mixed = await delegate.snapshotNodeCentroidById(context, [2, 999]);
  assert.equal(mixed.count, 1);
  assert.deepEqual(Array.from(mixed.centroid), [20, 4, 0]);

  const missing = await delegate.snapshotNodeCentroidById(context, [999]);
  assert.equal(missing.count, 0);
  assert.deepEqual(Array.from(missing.centroid), [0, 0, 0]);
});

test('GpuForcePositionDelegate WebGPU sparse centroid skips copy work for unreadable ids', async () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
    30, 0, 0,
  ]);
  const { device, copyCalls } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });
  const context = { network, backend: 'webgpu', device };

  delegate.onAttach(context);

  const mixed = await delegate.snapshotNodeCentroidById(context, [2, 999]);
  const partialCopies = copyCalls.filter((entry) => entry.destinationLabel === 'layout:gpu-force:positions-readback');

  assert.equal(mixed.count, 1);
  assert.deepEqual(
    partialCopies.map((entry) => [entry.sourceOffset, entry.destinationOffset, entry.size]),
    [[24, 0, 12]],
  );

  const missing = await delegate.snapshotNodeCentroidById(context, [999]);
  assert.equal(missing.count, 0);
  assert.equal(copyCalls.filter((entry) => entry.destinationLabel === 'layout:gpu-force:positions-readback').length, 1);
});

test('GpuForcePositionDelegate WebGPU large centroid uses compute reduction', async () => {
  const network = createSizedStubNetwork(300);
  const { device, dispatchCalls, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({ mode: '2d', outputScale: 1 });
  const ids = Uint32Array.from({ length: 300 }, (_, index) => index);

  delegate.onAttach({ network, backend: 'webgpu', device });
  await delegate.snapshotNodeCentroidById({ network, backend: 'webgpu', device }, ids);

  assert.ok(dispatchCalls.some((entry) => entry.x === 2));
  assert.ok(writes.some((entry) => entry.label === 'layout:gpu-force:centroid-ids'));
});

test('GpuForcePositionDelegate uploads rotation damping into the WebGPU recenter pass', () => {
  const network = createTopologyNetwork([
    -10, 0, 0,
    10, 0, 0,
  ]);
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: true,
    rotationDamping: 0.35,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });

  const recenterWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:recenter-params');
  assert.ok(recenterWrite?.data instanceof Uint8Array);
  const floats = new Float32Array(
    recenterWrite.data.buffer.slice(
      recenterWrite.data.byteOffset,
      recenterWrite.data.byteOffset + recenterWrite.data.byteLength,
    ),
  );
  approx(floats[8], 0.35, 1e-6);
});

test('GpuForcePositionDelegate specializes away WebGPU rotation damping work when disabled', () => {
  const network = createTopologyNetwork([
    -10, 0, 0,
    10, 0, 0,
  ]);
  const { device, writes } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: true,
    rotationDamping: 0,
  });

  delegate.onAttach({ network, backend: 'webgpu', device });
  delegate.step({ network, backend: 'webgpu', device, deltaMs: 16 });

  const recenterWrite = writes.findLast((entry) => entry.label === 'layout:gpu-force:recenter-params');
  assert.ok(recenterWrite?.data instanceof Uint8Array);
  assert.equal(recenterWrite.data.byteLength, 8 * 4);
});

test('GPU recenter reuses bounded scratch and refreshes bindings across buffer and membership changes', () => {
  const { device, computePasses, writes } = createFakeWebGPUDevice();
  device.limits = { maxComputeWorkgroupsPerDimension: 200 };
  const delegate = new GpuForcePositionDelegate({ mode: '3d', componentForces: 'off' });
  const network = createSizedStubNetwork(1024);
  delegate.onAttach({ network, backend: 'webgpu', device });
  const backend = delegate._webgpu;
  const resizeActiveIds = (count) => {
    backend.activeCount = count;
    backend._ensureBuffer('activeIdsBuffer', count * 4, backend.storageUsage, 'test-active-ids');
  };
  const encode = (rotationDamping) => {
    const start = computePasses.length;
    assert.equal(backend._encodeRecenter(device.createCommandEncoder(), {
      center: [7, -4, 11], mode: '3d', rotationDamping, parallel: true,
    }), true);
    return computePasses.slice(start);
  };
  const first = encode(0);
  assert.deepEqual(first.map((pass) => pass.pipeline.descriptor.compute.entryPoint), [
    'centerPart', 'centerFinish', 'applyCorrection',
  ]);
  const smallScratch = backend.recenterPartialsBuffer;
  const correction = backend.recenterCorrectionBuffer;
  assert.equal(smallScratch.size, 16 * 16);
  assert.equal(encode(0.3)[0].bindGroup, first[0].bindGroup);

  const oldIds = backend.activeIdsBuffer;
  resizeActiveIds(50000);
  const grown = encode(0.3);
  assert.deepEqual(grown.map((pass) => pass.pipeline.descriptor.compute.entryPoint), [
    'centerPart', 'centerFinish', 'torquePart', 'torqueFinish', 'applyCorrection',
  ]);
  assert.deepEqual(grown.map((pass) => pass.dispatch.x), [200, 1, 200, 1, 200]);
  assert.equal(smallScratch.destroyed, true);
  assert.equal(oldIds.destroyed, true);
  assert.equal(backend.recenterPartialsBuffer.size, 200 * 16);
  assert.equal(grown[0].bindGroup.descriptor.entries[2].resource.buffer, backend.activeIdsBuffer);
  assert.equal(grown[0].bindGroup.descriptor.entries[4].resource.buffer, backend.recenterPartialsBuffer);

  resizeActiveIds(7);
  const shrunk = encode(0);
  assert.deepEqual(shrunk.map((pass) => pass.dispatch.x), [1, 1, 1]);
  assert.equal(shrunk[0].bindGroup, grown[0].bindGroup);
  const params = writes.findLast((entry) => entry.label === 'layout:gpu-force:recenter-params').data;
  assert.deepEqual([...new Uint32Array(params.buffer, 0, 4)], [7, 1, 1, 0]);
  backend._ensureBuffer('positionBuffer', backend.positionBuffer.size + 12, backend.storageUsage, 'replacement-positions');
  backend._ensureBuffer('velocityBuffer', backend.velocityBuffer.size + 12, backend.storageUsage, 'replacement-velocities');
  backend._ensureBuffer('recenterParamsBuffer', 80, backend.uniformUsage, 'replacement-params');
  const replacementEntries = encode(0)[0].bindGroup.descriptor.entries;
  assert.equal(replacementEntries[0].resource.buffer, backend.positionBuffer);
  assert.equal(replacementEntries[1].resource.buffer, backend.velocityBuffer);
  assert.equal(replacementEntries[3].resource.buffer, backend.recenterParamsBuffer);
  resizeActiveIds(0);
  assert.deepEqual(encode(0.3), []);
  resizeActiveIds(8191);
  backend._encodeRecenter(device.createCommandEncoder(), { center: [0, 0, 0], mode: '2d', rotationDamping: 0 });
  assert.equal(computePasses.at(-1).pipeline.descriptor.compute.entryPoint, 'main');
  resizeActiveIds(8192);
  backend._encodeRecenter(device.createCommandEncoder(), { center: [0, 0, 0], mode: '2d', rotationDamping: 0 });
  assert.equal(computePasses.at(-1).pipeline.descriptor.compute.entryPoint, 'applyCorrection');
  delegate.dispose();
  assert.equal(correction.destroyed, true);
});

test('full WebGPU sweeps swap only simulation buffers and keep one publication copy', () => {
  const network = createSizedStubNetwork(100);
  const { device, computePasses, copyCalls } = createFakeWebGPUDevice();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d', recenter: false, outputScale: 1, componentForces: 'off', layoutScheduling: 'full',
  });
  const context = { network, backend: 'webgpu', device, deltaMs: 16 };
  delegate.onAttach(context);
  const backend = delegate._webgpu;
  const position = backend.positionBuffer;
  const velocity = backend.velocityBuffer;
  const scratchPosition = backend.scratchPositionBuffer;
  const scratchVelocity = backend.scratchVelocityBuffer;
  const published = backend.getPositionBuffer();
  for (let epoch = 0; epoch < 3; epoch += 1) {
    assert.equal(delegate.step(context), true);
    assert.equal(backend.positionBuffer, epoch % 2 ? position : scratchPosition);
    assert.equal(backend.velocityBuffer, epoch % 2 ? velocity : scratchVelocity);
    assert.equal(backend.getPositionBuffer(), published);
  }
  const passBindings = computePasses.map((pass) => pass.bindGroup);
  assert.equal(passBindings[0], passBindings[2]);
  assert.notEqual(passBindings[0], passBindings[1]);
  assert.equal(passBindings[0].descriptor.entries[2].resource.buffer, scratchPosition);
  assert.equal(passBindings[1].descriptor.entries[2].resource.buffer, position);
  assert.deepEqual(copyCalls.map(({ sourceLabel, destinationLabel, size }) => [sourceLabel, destinationLabel, size]), [
    [scratchPosition.label, published.label, 1200],
    [position.label, published.label, 1200],
    [scratchPosition.label, published.label, 1200],
  ]);
  const encodeOutput = backend._encodeOutputUpdate;
  backend._encodeOutputUpdate = () => false;
  assert.equal(backend.step({ mode: '2d', recenter: false, outputScale: 1, layoutScheduling: 'full' }), false);
  assert.equal(backend.positionBuffer, scratchPosition);
  assert.equal(backend.velocityBuffer, scratchVelocity);
  assert.equal(backend.getPositionBuffer(), published);
  backend._encodeOutputUpdate = encodeOutput;
});

test('GpuForcePositionDelegate skips angular reduction on WebGL2 when rotation damping is disabled', () => {
  const network = createTopologyNetwork([
    -10, 0, 0,
    10, 0, 0,
  ]);
  const { gl } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    outputScale: 1,
    recenter: true,
    rotationDamping: 0,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });
  let angularReductionCalls = 0;
  delegate._webgl._gpu._runAngularReduction = (...args) => {
    angularReductionCalls += 1;
    return null;
  };

  delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });

  assert.equal(angularReductionCalls, 0);
});

test('GpuForcePositionDelegate uses shader-driven WebGL2 layout when float render targets are available', () => {
  const network = createTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
  ]);
  const { gl, getDrawArraysCalls, getTexImageCalls } = createFakeWebGL2ComputeContext();
  const delegate = new GpuForcePositionDelegate({
    mode: '2d',
    center: [0, 0, 0],
    outputScale: 1,
    recenter: false,
  });

  delegate.onAttach({ network, backend: 'webgl2', gl });

  assert.equal(delegate._webgl?.getExecutionMode?.(), 'gpu');
  assert.ok(getTexImageCalls() > 0);

  const changed = delegate.step({ network, backend: 'webgl2', gl, deltaMs: 16 });
  assert.equal(changed, true);
  assert.ok(getDrawArraysCalls() >= 1);
});

test('GpuForcePositionDelegate uploads full topology texture rows and a partial last row', () => {
  const network = createIsolatedTopologyNetwork([
    0, 0, 0,
    10, 0, 0,
    20, 0, 0,
  ]);
  const { gl, getTexImagePayloads, getTexSubImagePayloads } = createFakeWebGL2ComputeContext(2);
  const delegate = new GpuForcePositionDelegate({ mode: '2d', recenter: false });
  delegate.onAttach({ network, backend: 'webgl2', gl });

  const allocations = getTexImagePayloads().filter((args) => args[2] === gl.R32UI);
  assert.equal(allocations.length, 5);
  assert.ok(allocations.every((args) => args[8] === null));
  const uploads = getTexSubImagePayloads().filter((args) => args[6] === gl.RED_INTEGER);
  assert.equal(uploads.length, 8);
  for (let i = 0; i < uploads.length; i += 2) {
    assert.deepEqual(uploads[i].slice(2, 6), [0, 0, 2, 1]);
    assert.deepEqual(uploads[i + 1].slice(2, 6), [0, 1, 1, 1]);
    assert.equal(uploads[i][8].length, 2);
    assert.equal(uploads[i + 1][8].length, 1);
  }
});

test('force layout reports an unsupported binding count before dispatching an invalid pipeline', () => {
  const { device, dispatchCalls } = createFakeWebGPUDevice();
  device.limits = { ...device.limits, maxStorageBuffersPerShaderStage: 8 };
  const network = createTopologyNetwork([1, 0, 0, -1, 0, 0]);
  const delegate = new GpuForcePositionDelegate({ mode: '2d', componentForces: 'off' });
  delegate.onAttach({ network, backend: 'webgpu', device });
  assert.throws(() => delegate._webgpu._ensurePipeline(false, true), /requires 9 storage buffers.*allows 8/);
  assert.equal(dispatchCalls.length, 0);
  assert.equal(delegate.getCompletedEpochs(), 0);
  delegate.dispose();
});
