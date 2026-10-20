import test from 'node:test';
import assert from 'node:assert/strict';
import { WebGPUResourceCache } from '../src/rendering/resources/WebGPUResourceCache.js';
import { WebGLResourceCache } from '../src/rendering/resources/WebGLResourceCache.js';

function fixture(backend) {
  const writes = [];
  const created = [];
  const createBuffer = (descriptor) => {
    const buffer = { descriptor, destroyed: false, destroy() { this.destroyed = true; } };
    created.push(buffer);
    return buffer;
  };
  if (backend === 'webgpu') {
    const cache = new WebGPUResourceCache();
    const device = { createBuffer };
    const queue = { writeBuffer: (buffer, offset, view) => writes.push({ buffer, offset, values: [...view] }) };
    return { cache, writes, created,
      upload: (view, meta) => cache.uploadBuffer(device, queue, 'data', view, meta, 136),
      destroy: () => cache.destroy() };
  }
  const cache = new WebGLResourceCache();
  const gl = { createBuffer, ARRAY_BUFFER: 1, DYNAMIC_DRAW: 2,
    bindBuffer(_target, buffer) { this.bound = buffer; },
    bufferData(_target, view) { writes.push({ buffer: this.bound, offset: 0, values: [...view] }); },
    deleteBuffer(buffer) { buffer.destroy(); } };
  return { cache, writes, created,
    upload: (view, meta) => cache.uploadArrayBuffer(gl, 'data', view, meta),
    destroy: () => cache.destroy(gl) };
}

for (const backend of ['webgpu', 'webgl']) {
  test(`${backend} cache distinguishes equal-sized backing buffers without retaining views`, () => {
    const f = fixture(backend);
    const meta = { version: 1, count: 2, trackViewIdentity: true };
    const first = new Float32Array([1, 2]);
    const buffer = f.upload(first, meta);
    f.upload(new Float32Array(first.buffer), meta);
    assert.equal(f.writes.length, 1, 'a fresh view of the same backing storage is unchanged');
    assert.equal(f.upload(new Float32Array([3, 4]), meta), buffer);
    assert.deepEqual(f.writes.map((entry) => entry.values), [[1, 2], [3, 4]]);
    for (const value of Object.values(f.cache.buffers.get('data'))) {
      assert.equal(ArrayBuffer.isView(value), false, 'cache metadata must not retain WASM views');
    }
  });

  test(`${backend} cache invalidates on byte offset, versions, topology, count, and empty transitions`, () => {
    const f = fixture(backend);
    const values = new Float32Array([1, 2, 3, 4]);
    let meta = { version: 1, topologyVersion: 1, count: 2, trackViewIdentity: true };
    f.upload(values.subarray(0, 2), meta);
    f.upload(values.subarray(2, 4), meta);
    for (const field of ['version', 'topologyVersion', 'count']) {
      meta = { ...meta, [field]: meta[field] + 1 };
      f.upload(values.subarray(2, 4), meta);
    }
    f.upload(new Float32Array(0), meta);
    f.upload(values.subarray(2, 4), meta);
    assert.equal(f.writes.length, 6);
    assert.deepEqual(f.writes[1].values, [3, 4]);
  });

  test(`${backend} cache refreshes unversioned data and uploads after WASM growth`, () => {
    const f = fixture(backend);
    const values = new Float32Array([1, 2]);
    f.upload(values, { trackViewIdentity: true });
    values[0] = 9;
    f.upload(values, { trackViewIdentity: true });
    assert.deepEqual(f.writes.at(-1).values, [9, 2]);
    const memory = new WebAssembly.Memory({ initial: 1, maximum: 2 });
    const meta = { version: 1, trackViewIdentity: true };
    f.upload(new Float32Array(memory.buffer, 0, 2), meta);
    memory.grow(1);
    const nextView = new Float32Array(memory.buffer, 0, 2);
    nextView[0] = 7;
    f.upload(nextView, meta);
    assert.deepEqual(f.writes.at(-1).values, [7, 0]);
    f.destroy();
    assert.equal(f.cache.buffers.size, 0);
    assert.ok(f.created.every((buffer) => buffer.destroyed));
  });
}

test('WebGPU dirty spans are used only when backing storage and mapping remain unchanged', () => {
  const f = fixture('webgpu');
  const values = new Float32Array([1, 2, 3, 4]);
  const meta = { version: 1, topologyVersion: 1, count: 4, trackViewIdentity: true };
  f.upload(values, meta);
  values[1] = 8;
  f.upload(values, { ...meta, version: 2, dirtyRange: { start: 1, count: 1 } });
  assert.equal(f.writes.at(-1).offset, 4);
  assert.deepEqual(f.writes.at(-1).values, [8]);
  f.upload(new Float32Array([4, 3, 2, 1]), { ...meta, version: 3, dirtyRange: { start: 1, count: 1 } });
  assert.equal(f.writes.at(-1).offset, 0);
  assert.deepEqual(f.writes.at(-1).values, [4, 3, 2, 1]);
  f.upload(new Float32Array(1000), { ...meta, version: 4 });
  assert.equal(f.created[0].destroyed, true);
  assert.equal(f.created.length, 2);
});
