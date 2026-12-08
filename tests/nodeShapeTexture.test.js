import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NodeShapeTexture } from '../src/rendering/resources/NodeShapeTexture.js';
import { recordAttributeRange } from '../src/rendering/resources/AttributeUploadRanges.js';
import { NODE_SHAPE_ATTRIBUTE } from '../src/pipeline/constants.js';

test('mapped shapes share one texture across frames and upload changed sparse rows directly', () => {
  const uploads = [];
  let allocations = 0;
  let version = 1;
  let reads = 0;
  // A nonzero view offset catches double-counting the WASM attribute base.
  const view = new Uint32Array(new ArrayBuffer(128), 12, 16);
  const network = {
    nodeCapacity: view.length,
    getNodeAttributeVersion: () => version,
    withBufferAccess: fn => fn(),
    getNodeAttributeBuffer() { reads++; return { view }; },
  };
  const gl = {
    getParameter: () => 4,
    createTexture() { allocations++; return {}; },
    activeTexture() {}, pixelStorei() {}, bindTexture() {}, texStorage2D() {}, texParameteri() {}, deleteTexture() {},
    texSubImage2D(target, level, x, y, width, height, format, type, data, offset) {
      assert.equal(data, view);
      uploads.push([x, y, width, height, offset]);
    },
  };
  const resource = new NodeShapeTexture({ type: 'webgl2', gl });
  resource.update(network);
  resource.update({ __heliosBaseNetwork: network });
  assert.equal(reads, 1);
  assert.deepEqual(uploads.splice(0), [[0, 0, 4, 4, 0]]);
  recordAttributeRange(network, 'node', NODE_SHAPE_ATTRIBUTE, ++version, 3, 7);
  resource.update(network);
  assert.equal(allocations, 1);
  assert.deepEqual(uploads, [[3, 0, 1, 1, 3], [0, 1, 4, 1, 4], [0, 2, 2, 1, 8]]);
});
