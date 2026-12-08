import test from 'node:test';
import assert from 'node:assert/strict';
import { recordAttributeRange, observeAttributeRange, attributeUploadRanges } from '../src/rendering/resources/AttributeUploadRanges.js';
import { WebGPUResourceCache } from '../src/rendering/resources/WebGPUResourceCache.js';
import { VisualAttributes } from '../src/pipeline/VisualAttributes.js';

test('logical dirty rows merge, retain exact predecessors, and support independent consumers', () => {
  const network = {};
  recordAttributeRange(network, 'node', 'state', 2, 3, 1);
  recordAttributeRange(network, 'node', 'state', 3, 4, 1);
  const change = observeAttributeRange(network, 'node', 'state', 3);
  assert.deepEqual(change, { baseVersion: 1, version: 3, ranges: [{ start: 3, count: 2 }], full: false });
  assert.equal(observeAttributeRange(network, 'node', 'state', 3), change);
  assert.equal(observeAttributeRange({ __heliosBaseNetwork: network }, 'node', 'state', 3), change);
  assert.deepEqual(attributeUploadRanges(change, 1, 3, 4, 400), [{ start: 12, count: 8 }]);
  assert.equal(attributeUploadRanges(change, 2, 3, 4, 400), null);
  recordAttributeRange(network, 'node', 'state', 4, 99, 1);
  const next = observeAttributeRange(network, 'node', 'state', 4);
  assert.equal(next.baseVersion, 3);
  assert.equal(attributeUploadRanges(next, 1, 4, 1, 100), null, 'a lagging consumer needs a full refresh');
  assert.equal(observeAttributeRange({}, 'node', 'state', 4), null, 'network identity isolates ranges');
});

test('unknown changes, version gaps, wraparound, fragmentation and dense edits preserve full writes', () => {
  const network = {};
  recordAttributeRange(network, 'node', 'state', 2, 0, 1);
  assert.equal(observeAttributeRange(network, 'node', 'state', 3), null);
  recordAttributeRange(network, 'node', 'state', 5, 0, 1);
  const gap = observeAttributeRange(network, 'node', 'state', 5);
  assert.equal(attributeUploadRanges(gap, 2, 5, 1, 100), null);
  recordAttributeRange(network, 'node', 'state', 1, 0, 1);
  assert.equal(attributeUploadRanges(observeAttributeRange(network, 'node', 'state', 1), Number.MAX_SAFE_INTEGER, 1, 1, 100), null);
  for (let i = 0; i < 17; i++) recordAttributeRange(network, 'edge', 'state', i + 2, i * 2, 1);
  assert.equal(observeAttributeRange(network, 'edge', 'state', 18), null);
  recordAttributeRange(network, 'node', 'dense', 2, 0, 50);
  const dense = observeAttributeRange(network, 'node', 'dense', 2);
  assert.equal(attributeUploadRanges(dense, 1, 2, 1, 100), null);
  assert.equal(attributeUploadRanges(dense, 1, 2, 4, 120), null, 'out of range is never clipped into a partial write');
});

test('WebGPU sparse attribute uploads preserve backing identity, topology and version safety', () => {
  const writes = [], cache = new WebGPUResourceCache(), network = {};
  const device = { createBuffer: () => ({ destroy() {} }) };
  const queue = { writeBuffer: (_buffer, offset, data) => writes.push({ offset, data: [...data] }) };
  const data = new Uint32Array(100);
  let version = 1;
  const upload = (view = data, extra = {}) => cache.uploadBuffer(device, queue, 'state', view,
    { version, count: 100, topologyVersion: 1, trackViewIdentity: true,
      attributeChange: observeAttributeRange(network, 'node', 'state', version), ...extra }, 136);
  upload(); data[7] = 9; version = 2; recordAttributeRange(network, 'node', 'state', version, 7, 1); upload();
  assert.deepEqual(writes.at(-1), { offset: 28, data: [9] });
  const count = writes.length; upload(); assert.equal(writes.length, count);
  data[10] = 6; version = 3; recordAttributeRange(network, 'node', 'state', version, 10, 1);
  upload(new Uint32Array(data)); assert.equal(writes.at(-1).data.length, 100, 'replacement storage refreshes all values');
  version = 4; recordAttributeRange(network, 'node', 'state', version, 11, 1); upload(data, { topologyVersion: 2 });
  assert.equal(writes.at(-1).data.length, 100);
  version = 6; recordAttributeRange(network, 'node', 'state', version, 12, 1); upload();
  assert.equal(writes.at(-1).data.length, 100, 'missing predecessor refreshes all values');
});

test('deferred producer bounds merge and an unbounded write dominates', () => {
  let version = 1;
  const network = { _nodeAttributes: new Map([['state', {}]]), bumpNodeAttributeVersion: () => ++version };
  const visuals = Object.assign(Object.create(VisualAttributes.prototype), { network, _bufferAccessDepth: 1,
    _pendingNodeAttributeBumps: new Set(), _pendingEdgeAttributeBumps: new Set(), _pendingAttributeRanges: new Map() });
  visuals._bumpAttributeRange('node', 'state', 3, 4); visuals._bumpAttributeRange('node', 'state', 7, 8);
  visuals.flushPendingAttributeBumps();
  assert.deepEqual(observeAttributeRange(network, 'node', 'state', 2).ranges, [{ start: 3, count: 5 }]);
  visuals._bumpAttributeRange('node', 'state', 3, 4); visuals.bumpNodeAttributes('state');
  visuals._bumpAttributeRange('node', 'state', 7, 8); visuals.flushPendingAttributeBumps();
  assert.equal(observeAttributeRange(network, 'node', 'state', 3), null);
});


test('WebGPU partial hints cannot survive WASM memory growth or shifted logical views', () => {
  const memory = new WebAssembly.Memory({ initial: 1 }), cache = new WebGPUResourceCache(), writes = [];
  const device = { createBuffer: () => ({ destroy() {} }) }, queue = { writeBuffer: (_, offset, data) => writes.push({ offset, bytes: data.byteLength }) };
  let view = new Uint32Array(memory.buffer, 0, 100);
  const upload = (version, change) => cache.uploadBuffer(device, queue, 'state', view,
    { version, count: 100, trackViewIdentity: true, attributeChange: change }, 136);
  upload(1); memory.grow(1); view = new Uint32Array(memory.buffer, 0, 100);
  upload(2, { baseVersion: 1, version: 2, ranges: [{ start: 4, count: 1 }] });
  assert.equal(writes.at(-1).bytes, 400);
  view = new Uint32Array(memory.buffer, 4, 100);
  upload(3, { baseVersion: 2, version: 3, ranges: [{ start: 4, count: 1 }] });
  assert.equal(writes.at(-1).bytes, 400);
});

test('fragmented endpoint pages merge nearby blocks while preserving distant gaps and the last partial texel page', () => {
  const ranges = Array.from({ length: 65 }, (_, i) => ({ start: 32 * i, count: 32 })).reverse();
  ranges.push({ start: 8192, count: 2 });
  const change = { baseVersion: 3, version: 4, paged: true, ranges };
  assert.deepEqual(attributeUploadRanges(change, 3, 4, 2, 16388), [
    { start: 0, count: 5120 }, { start: 16384, count: 4 },
  ]);
  const isolated = ranges.map((_, i) => ({ start: i * 2048, count: 32 }));
  assert.deepEqual(attributeUploadRanges({ ...change, ranges: isolated }, 3, 4, 2, 300000),
    isolated.map(({ start, count }) => ({ start: start * 2, count: count * 2 })));
});
