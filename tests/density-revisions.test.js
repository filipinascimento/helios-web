import test from 'node:test';
import assert from 'node:assert/strict';
import { DensityLayer } from '../src/rendering/engine/DensityLayer.js';
import { NODE_STATE_ATTRIBUTE } from '../src/pipeline/constants.js';

function fixture() {
  const attributes = new Map([
    ['signal', { view: new Float32Array([1, 2, 3]), dimension: 1, version: 1 }],
    ['baseline', { view: new Float32Array([3, 2, 1]), dimension: 1, version: 1 }],
    [NODE_STATE_ATTRIBUTE, { view: new Uint32Array(3), dimension: 1, version: 1 }],
  ]);
  const network = {
    nodeCount: 3, nodeCapacity: 3, topology: { node: 1, edge: 1 },
    nodeIndices: Object.assign(new Uint32Array([0, 1, 2]), { version: '1:0' }),
    edgeIndices: Object.assign(new Uint32Array([0, 1]), { version: '1:0' }),
    edgesView: new Uint32Array([0, 1, 1, 2]),
    getTopologyVersions() { return this.topology; },
    hasNodeAttribute: (name) => attributes.has(name),
    getNodeAttributeBuffer: (name) => attributes.get(name),
  };
  const layer = new DensityLayer();
  layer.setConfig({ property: 'signal' });
  const compute = () => layer.computeWeights(network, layer.config);
  return { layer, network, attributes, compute };
}

const rounded = (values) => Array.from(values, (value) => +value.toFixed(6));

test('new density weights release inactive target records after graph replacement and empty transitions', () => {
  const { layer, network, compute } = fixture();
  compute();
  const target = {};
  layer._splatCache.set(target, [network]);
  compute();
  assert.equal(layer._splatCache.has(target), true, 'unchanged input retains accumulation');
  layer.computeWeights({ ...network }, layer.config);
  assert.equal(layer._splatCache.has(target), false, 'replaced graph releases even inactive modes');
  layer._splatCache.set(target, [network]);
  network.nodeIndices = Object.assign(new Uint32Array(), { version: 'empty' });
  network.nodeCount = 0;
  compute();
  assert.equal(layer._splatCache.has(target), false, 'empty graphs release records without a draw');
});

test('density reuses weights and indices across projection and composite changes', () => {
  const { layer, network, attributes, compute } = fixture();
  const first = compute();
  for (const settings of [
    { bandwidth: 40 }, { scaleWithZoom: true }, { qualityScale: 0.5 }, { colormap: 'interpolateViridis' },
    { weightScale: 500 }, { topographic: true }, { enabled: false }, { enabled: true },
    { epsilon: 1e-4, maskThreshold: 0.1, logRatioZScore: true, logRatioSupportCorrection: false },
  ]) {
    layer.setConfig(settings);
    const next = compute();
    assert.equal(next.weightVersion, first.weightVersion);
    assert.equal(next.weights, first.weights);
  }
  assert.equal(compute().colormapKey, 'interpolateViridis');
  attributes.set('position', { view: new Float32Array(9), version: 2 });
  assert.equal(compute().weightVersion, first.weightVersion, 'positions are not weight inputs');
  assert.equal(layer._weightCache.computed.nodeIndices, null, 'no full active-index view retained');
  assert.equal(layer._weightCache.focused, null);
  assert.equal(compute().nodeIndices, network.nodeIndices);
});

test('density updates property values, dimensions, storage, and network identity', () => {
  const { layer, network, attributes, compute } = fixture();
  let version = compute().weightVersion;
  const changed = () => {
    const result = compute();
    assert.ok(result.weightVersion > version);
    version = result.weightVersion;
    return result;
  };
  const signal = attributes.get('signal');
  signal.view[0] = 3;
  signal.version++;
  assert.deepEqual(rounded(changed().weights), [0.375, 0.25, 0.375]);
  signal.view = new Float32Array([0, 10, 2, 20, 2, 30]);
  signal.dimension = 2;
  assert.deepEqual(rounded(changed().weights), [0, 0.5, 0.5]);
  signal.view = new Float32Array([9, 9, 1, 10, 1, 20, 2, 30]).subarray(2);
  assert.deepEqual(rounded(changed().weights), [0.25, 0.25, 0.5]);
  const other = { ...network };
  assert.ok(layer.computeWeights(other, layer.config).weightVersion > version);
  attributes.delete('signal');
  assert.deepEqual(rounded(compute().weights), [0, 0, 0]);
  attributes.set('signal', { view: new Float32Array([1, 1, 1]), dimension: 1, version: 1 });
  assert.deepEqual(rounded(compute().weights), [0.333333, 0.333333, 0.333333]);
});

test('density invalidates same-count render order and membership including empty transitions', () => {
  const { network, compute } = fixture();
  const first = compute();
  network.nodeIndices.set([2, 0, 1]);
  network.nodeIndices.version = '1:1';
  assert.deepEqual(rounded(compute().weights), [0.5, 0.166667, 0.333333]);
  assert.notEqual(compute().nodeIndexVersion, first.nodeIndexVersion);
  network.nodeIndices = Object.assign(new Uint32Array([0, 2]), { version: '2:0' });
  network.nodeCount = 2;
  assert.deepEqual(rounded(compute().weights), [0.25, 0.75]);
  network.nodeIndices = Object.assign(new Uint32Array(), { version: '3:0' });
  network.nodeCount = 0;
  assert.equal(compute().count, 0);
  network.nodeIndices = Object.assign(new Uint32Array([1, 2]), { version: '4:0' });
  network.nodeCount = 2;
  assert.deepEqual(rounded(compute().weights), [0.4, 0.6]);
});

test('density keeps selection priority, equal-size focus changes, and off-mode independence', () => {
  const { layer, attributes, compute } = fixture();
  const state = attributes.get(NODE_STATE_ATTRIBUTE);
  const first = compute();
  state.view.set([0, 4, 2]); state.version++;
  assert.deepEqual([...compute().nodeIndices], [2]);
  state.view.set([2, 4, 0]); state.version++;
  assert.deepEqual([...compute().nodeIndices], [0]);
  state.view.set([0, 4, 0]); state.version++;
  assert.deepEqual([...compute().nodeIndices], [1]);
  state.view.fill(0); state.version++;
  assert.deepEqual(rounded(compute().weights), rounded(first.weights));
  layer.setConfig({ interactionFilter: 'off' });
  const offVersion = compute().weightVersion;
  state.view[0] = 2; state.version++;
  assert.equal(compute().weightVersion, offVersion);
  layer.setConfig({ interactionFilter: 'selected' });
  assert.deepEqual([...compute().nodeIndices], [0]);
});

test('density preserves difference normalization and log-ratio totals with composite-only edits', () => {
  const { layer, attributes, compute } = fixture();
  layer.setConfig({ compareProperty: 'baseline' });
  attributes.get('signal').view.set([5, 2, 0]);
  assert.deepEqual(rounded(compute().weights), [-1, 0, 0.5]);
  layer.setConfig({ normalizeVs: true });
  assert.deepEqual(rounded(compute().weights), [-1, 0, 1]);
  layer.setConfig({ comparisonMode: 'logRatio' });
  let result = compute();
  assert.deepEqual(rounded(result.numeratorWeights), [0.714286, 0.285714, 0]);
  assert.deepEqual(rounded(result.denominatorWeights), [0.5, 0.333333, 0.166667]);
  assert.equal(result.numeratorTotal, 7);
  assert.equal(result.denominatorTotal, 6);
  const version = result.weightVersion;
  layer.setConfig({ logRatioRange: 5, logRatioColormap: 'interpolateRdBu' });
  result = compute();
  assert.equal(result.weightVersion, version);
  assert.deepEqual(result.valueDomain, [-5, 5]);
  assert.equal(result.colormapKey, 'interpolateRdBu');
  const baseline = attributes.get('baseline');
  baseline.view.fill(0); baseline.version++;
  assert.equal(compute().count, 0, 'zero baseline suppresses splats');
  baseline.view.set([1, 0, 1]); baseline.version++;
  assert.equal(compute().count, 3);
  layer.setConfig({ comparisonMode: 'difference', compareProperty: 'None' });
  assert.deepEqual(rounded(compute().weights), [0.714286, 0.285714, 0]);
});

test('degree invalidation includes endpoints, filtered edges, capacity, and unknown revisions', () => {
  const { layer, network, compute } = fixture();
  layer.setConfig({ property: 'Degree' });
  assert.deepEqual(rounded(compute().weights), [0.25, 0.5, 0.25]);
  network.edgesView.set([0, 2, 0, 2]); network.topology.edge++;
  assert.deepEqual(rounded(compute().weights), [0.5, 0, 0.5]);
  network.nodeIndices = Object.assign(new Uint32Array([2]), { version: '2:0' });
  network.nodeCount = 1;
  assert.deepEqual(rounded(compute().weights), [1], 'sparse ID addresses base capacity');
  network.edgeIndices = Object.assign(new Uint32Array([1]), { version: '2:0' });
  assert.deepEqual([...layer.getDegreeValues(network)], [1, 0, 1]);
  delete network.edgeIndices.version;
  network.edgesView.set([0, 2, 0, 1]);
  assert.deepEqual([...layer.getDegreeValues(network)], [1, 1, 0]);
  network.edgesView.set([0, 2, 1, 2]);
  assert.deepEqual([...layer.getDegreeValues(network)], [0, 1, 1]);
  network.getTopologyVersions = () => { throw new Error('unknown'); };
  assert.deepEqual([...layer.getDegreeValues(network)], [0, 1, 1]);
});

test('unversioned attributes and indices are recomputed rather than treated as unchanged', () => {
  const { attributes, network, compute } = fixture();
  const signal = attributes.get('signal');
  delete signal.version;
  const first = compute().weightVersion;
  signal.view.set([0, 0, 4]);
  assert.deepEqual(rounded(compute().weights), [0, 0, 1]);
  assert.ok(compute().weightVersion > first);
  signal.version = 1;
  delete network.nodeIndices.version;
  network.nodeIndices.set([2, 0, 1]);
  assert.deepEqual(rounded(compute().weights), [1, 0, 0]);
});

test('None disables only the comparison channel, not an actual primary attribute named None', () => {
  const { attributes, layer, compute } = fixture();
  const attribute = { view: new Float32Array([1, 2, 1]), version: 1, dimension: 1 };
  attributes.set('None', attribute);
  layer.setConfig({ property: 'None', compareProperty: 'None' });
  assert.deepEqual(rounded(compute().weights), [0.25, 0.5, 0.25]);
  attribute.view.set([0, 0, 1]); attribute.version++;
  assert.deepEqual(rounded(compute().weights), [0, 0, 1]);
});

test('WASM growth reacquires views and retains no old heap through density cache records', () => {
  const { network, layer, compute } = fixture();
  const memory = new WebAssembly.Memory({ initial: 1 });
  new Uint32Array(memory.buffer, 0, 3).set([0, 1, 2]);
  new Float32Array(memory.buffer, 16, 3).set([1, 2, 3]);
  Object.defineProperty(network, 'nodeIndices', {
    get: () => Object.assign(new Uint32Array(memory.buffer, 0, 3), { version: '1:0' }),
  });
  network.hasNodeAttribute = (name) => name === 'signal';
  network.getNodeAttributeBuffer = (name) => name === 'signal' ? ({
    view: new Float32Array(memory.buffer, 16, 3), dimension: 1, version: 1,
  }) : null;
  const first = compute();
  memory.grow(1);
  assert.equal(first.nodeIndices.byteLength, 0);
  const next = compute();
  assert.equal(next.nodeIndices.buffer, memory.buffer);
  assert.deepEqual(rounded(next.weights), [0.166667, 0.333333, 0.5]);
  assert.ok(next.weightVersion > first.weightVersion);
  assert.ok(layer._weightCache.dependencies.every((value) => !ArrayBuffer.isView(value)));
});

test('degree index initialization finishes heap growth before acquiring active views', () => {
  const { network, layer, compute } = fixture();
  const memory = new WebAssembly.Memory({ initial: 1 });
  new Uint32Array(memory.buffer, 0, 3).set([0, 1, 2]);
  new Uint32Array(memory.buffer, 32, 2).set([0, 1]);
  new Uint32Array(memory.buffer, 64, 4).set([0, 1, 1, 2]);
  let edgeCold = true;
  let nodeCold = true;
  Object.defineProperty(network, 'edgeIndices', { get() {
    if (edgeCold) { edgeCold = false; memory.grow(1); }
    return Object.assign(new Uint32Array(memory.buffer, 32, 2), { version: '1:0' });
  } });
  Object.defineProperty(network, 'nodeIndices', { get() {
    if (nodeCold) { nodeCold = false; memory.grow(1); }
    return Object.assign(new Uint32Array(memory.buffer, 0, 3), { version: '1:0' });
  } });
  Object.defineProperty(network, 'edgesView', {
    get: () => new Uint32Array(memory.buffer, 64, 4),
  });
  layer.setConfig({ property: 'Degree' });
  assert.deepEqual(rounded(compute().weights), [0.25, 0.5, 0.25]);
  assert.equal(compute().nodeIndices.buffer, memory.buffer);
});

test('WebGL weights upload only for changed data or texture identity; unknown versions still upload', () => {
  const { layer } = fixture();
  const uploads = [];
  layer.uploadWebGLFloatTexture = (...args) => { uploads.push(args); return { width: 3, height: 1 }; };
  layer.webgl.nodeWeightsTex = {};
  const weights = new Float32Array(3);
  const upload = (version) => layer.uploadWebGLWeightTexture(
    {}, 'nodeWeightsTex', 'nodeWeightsLayout', 'nodeWeightsMeta', weights, 3, version);
  upload(1); upload(1);
  assert.equal(uploads.length, 1);
  upload(2);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[1][3].width, 3, 'stable capacity reuses the texture allocation');
  layer.webgl.nodeWeightsTex = {};
  upload(2);
  assert.equal(uploads.length, 3);
  assert.equal(uploads[2][3].width, undefined, 'new texture needs storage');
  upload(undefined); upload(undefined);
  assert.equal(uploads.length, 5);
});
