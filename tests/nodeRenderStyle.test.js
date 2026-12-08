import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NodeRenderStyle } from '../src/rendering/resources/NodeRenderStyle.js';
import { recordAttributeRange } from '../src/rendering/resources/AttributeUploadRanges.js';
import { NODE_RENDER_STYLE_ATTRIBUTE } from '../src/pipeline/constants.js';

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
  const resource = new NodeRenderStyle({ type: 'webgl2', gl });
  resource.update(network);
  resource.update({ __heliosBaseNetwork: network });
  assert.equal(reads, 1);
  assert.deepEqual(uploads.splice(0), [[0, 0, 4, 4, 0]]);
  recordAttributeRange(network, 'node', NODE_RENDER_STYLE_ATTRIBUTE, ++version, 3, 7);
  resource.update(network);
  assert.equal(allocations, 1);
  assert.deepEqual(uploads, [[3, 0, 1, 1, 3], [0, 1, 4, 1, 4], [0, 2, 2, 1, 8]]);
});

test('WebGPU keeps one storage buffer and group for sparse style updates', (t) => {
  const uploads = [];
  const buffers = [];
  const groups = [];
  const globals = { GPUBufferUsage: { STORAGE: 128, COPY_DST: 8 }, GPUShaderStage: { VERTEX: 1 } };
  for (const [key, value] of Object.entries(globals)) {
    if (key in globalThis) continue;
    globalThis[key] = value;
    t.after(() => { delete globalThis[key]; });
  }
  const gpu = {
    limits: { maxStorageBufferBindingSize: 65536 },
    createBindGroupLayout({ entries }) {
      assert.deepEqual(entries, [{ binding: 0, visibility: 1, buffer: { type: 'read-only-storage' } }]);
      return {};
    },
    createBuffer({ size, usage }) {
      assert.equal(usage, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const buffer = { size, destroy: t.mock.fn() };
      buffers.push(buffer);
      return buffer;
    },
    createBindGroup({ entries }) {
      assert.equal(entries[0].resource.buffer, buffers.at(-1));
      const group = {};
      groups.push(group);
      return group;
    },
    queue: { writeBuffer(buffer, offset, view) { uploads.push({ buffer, offset, view }); } },
  };
  let view = new Uint32Array(new ArrayBuffer(1024), 256, 64);
  let version = 1;
  const network = {
    get nodeCapacity() { return view.length; },
    getNodeAttributeVersion: () => version,
    withBufferAccess: fn => fn(),
    getNodeAttributeBuffer: () => ({ view }),
  };
  const resource = new NodeRenderStyle({ type: 'webgpu', device: gpu });
  resource.update(network);
  assert.equal(uploads[0].view, view);
  recordAttributeRange(network, 'node', NODE_RENDER_STYLE_ATTRIBUTE, ++version, 23, 1);
  resource.update(network);
  resource.update(network);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[1].offset, 23 * 4);
  assert.equal(uploads[1].view.buffer, view.buffer);
  assert.equal(uploads[1].view.byteOffset, view.byteOffset + 23 * 4);
  assert.equal(uploads[1].view.byteLength, 4);
  assert.equal(groups.length, 1);
  view = new Uint32Array(256);
  resource.update(network);
  assert.equal(groups.length, 2);
  assert.equal(buffers[0].destroy.mock.callCount(), 1);
  resource.destroy();
  assert.equal(buffers[1].destroy.mock.callCount(), 1);
});
