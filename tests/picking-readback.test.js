import test from 'node:test';
import assert from 'node:assert/strict';
import { WebGPUReadbackPool } from '../src/rendering/resources/WebGPUReadbackPool.js';
import { AttributeTracker, WebGPUAttributeRenderer } from '../src/rendering/AttributeTracker.js';

globalThis.GPUBufferUsage ??= { COPY_DST: 1, MAP_READ: 2, UNIFORM: 4, COPY_SRC: 8 };
globalThis.GPUMapMode ??= { READ: 1 };

function fixture(hold = false) {
  const buffers = [], pending = [];
  let submissions = 0, maps = 0;
  const gpu = {
    createBuffer({ size }) {
      const data = new Uint8Array(size);
      const buffer = { size, data, destroyed: 0, mapped: false,
        mapAsync() {
          maps++;
          if (!hold) { this.mapped = true; return Promise.resolve(); }
          return new Promise((resolve, reject) => {
            this.reject = reject;
            pending.push(() => { this.mapped = true; resolve(); });
          });
        },
        getMappedRange(offset = 0, size = data.length) { assert(this.mapped); return data.buffer.slice(offset, offset + size); },
        unmap() { assert(this.mapped); this.mapped = false; },
        destroy() { this.destroyed++; this.reject?.(new Error('disposed')); this.mapped = false; },
      };
      buffers.push(buffer); return buffer;
    },
    createCommandEncoder() {
      const copies = [];
      return { copyTextureToBuffer(source, destination, extent) {
        assert.equal(destination.offset % 256, 0); assert.equal(destination.bytesPerRow % 256, 0);
        copies.push({ source, destination, extent });
      }, finish() { return copies; } };
    },
    queue: { submit(commands) {
      submissions++;
      for (const { source, destination, extent } of commands.flat()) for (let row = 0; row < extent.height; row++) {
        const start = ((source.origin.y + row) * source.texture.width + source.origin.x) * 4;
        destination.buffer.data.set(source.texture.data.subarray(start, start + extent.width * 4),
          destination.offset + row * destination.bytesPerRow);
      }
    } },
  };
  const texture = { width: 3, data: Uint8Array.from({ length: 24 }, (_, i) => i) };
  const request = { texture, x: 1, y: 0, width: 2, height: 2 };
  return { gpu, texture, request, buffers, pending, counts: () => ({ submissions, maps }) };
}

test('batched readback snapshots regions before waiting, strips row padding, and reuses storage', async () => {
  const f = fixture(true), pool = new WebGPUReadbackPool(f.gpu);
  const pending = pool.read([f.request, { ...f.request, width: 1, height: 1 }]);
  f.texture.data.fill(255);
  f.pending.shift()();
  const result = await pending;
  assert.deepEqual([...result[0]], [4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 18, 19, 20, 21, 22, 23]);
  assert.deepEqual([...result[1]], [4, 5, 6, 7]);
  assert.deepEqual(f.counts(), { submissions: 1, maps: 1 });
  const next = pool.read([f.request]); f.pending.shift()(); await next;
  assert.equal(f.buffers.length, 1);
  assert.deepEqual([...result[1]], [4, 5, 6, 7], 'returned results do not alias recycled storage');
  pool.destroy(); assert.equal(f.buffers[0].destroyed, 1);
});

test('overlapping readbacks preserve every snapshot and retain at most four small buffers', async () => {
  const f = fixture(true), pool = new WebGPUReadbackPool(f.gpu);
  const requests = Array.from({ length: 12 }, (_, index) => {
    f.texture.data.fill(index);
    return pool.read([{ ...f.request, width: 1, height: 1 }]);
  });
  assert.equal(f.buffers.length, 12);
  for (const complete of f.pending.reverse()) complete();
  const results = await Promise.all(requests);
  results.forEach((result, index) => assert.deepEqual([...result[0]], [index, index, index, index]));
  assert.equal(pool.free.length, 4); assert.equal(pool.live.size, 4);
  assert.equal(f.buffers.filter((b) => b.destroyed === 1).length, 8);
  pool.destroy(); assert(f.buffers.every((b) => b.destroyed === 1));
});

test('failed maps and disposal release buffers and settle pending reads', async () => {
  const f = fixture(true), pool = new WebGPUReadbackPool(f.gpu);
  const rejected = assert.rejects(pool.read([f.request]), /map failed/);
  f.buffers[0].reject(new Error('map failed')); await rejected;
  assert.equal(pool.live.size, 0); assert.equal(pool.free.length, 0);
  const disposed = assert.rejects(pool.read([f.request]), /disposed/);
  pool.destroy(); await disposed;
  assert(f.buffers.every((b) => b.destroyed === 1));
  await assert.rejects(pool.read([f.request]), /disposed/);
});

test('large export readbacks are released instead of retained by the pointer pool', async () => {
  const f = fixture(), pool = new WebGPUReadbackPool(f.gpu);
  const texture = { width: 65, data: new Uint8Array(65 * 4 * 3).fill(91) };
  const [pixels] = await pool.read([{ texture, width: 65, height: 3 }]);
  assert.equal(pixels.length, 780); assert(pixels.every((v) => v === 91));
  assert.equal(pool.free.length, 0); assert.equal(f.buffers[0].destroyed, 1);
});

test('device loss releases retained and in-flight readback storage', async () => {
  const f = fixture(true);
  let loseDevice;
  f.gpu.lost = new Promise((resolve) => { loseDevice = resolve; });
  const pool = new WebGPUReadbackPool(f.gpu);
  const pending = pool.read([f.request]); f.pending.shift()(); await pending;
  const inFlight = assert.rejects(pool.read([f.request]), /disposed/);
  loseDevice({ reason: 'destroyed' });
  await inFlight;
  assert.equal(pool.live.size, 0); assert.equal(pool.free.length, 0);
  assert(f.buffers.every((b) => b.destroyed === 1));
  await assert.rejects(pool.read([f.request]), /disposed/);
});

test('picking batches IDs/depth, captures decoding formats and clamps DPR-scaled coordinates', async () => {
  let requests, finish;
  const device = { type: 'webgpu', format: 'bgra8unorm', readPixelsBatch(value) {
    requests = value; return new Promise((resolve) => { finish = resolve; });
  } };
  const tracker = new AttributeTracker({ device, size: { width: 4, height: 4, devicePixelRatio: 2 } });
  tracker.enable('index', 'index', { resolutionScale: 0.5, trackDepth: true });
  tracker.lastTargets = { node: { width: 4, height: 4 }, edge: { width: 4, height: 4 } };
  tracker.webgpu = { targetFormat: 'r32uint', depthColorFormat: 'rgba8unorm',
    depthTargets: { node: { texture: {} }, edge: { texture: {} } } };
  const result = tracker.pick(20, -3);
  assert.equal(requests.length, 4);
  assert(requests.every((r) => r.rect.x === 3 && r.rect.y === 0));
  tracker.webgpu.targetFormat = 'bgra8unorm'; tracker.webgpu.depthColorFormat = 'bgra8unorm';
  tracker.disable();
  finish([new Uint8Array([1, 0, 0, 2]), new Uint8Array([0, 0, 0, 128]),
    new Uint8Array([0, 0, 0, 0]), new Uint8Array([0, 0, 0, 64])]);
  const picked = await result;
  assert.equal(picked.node, 33554432); assert.equal(picked.edge, -1);
  assert(picked.nodeDepth > 0.49 && picked.nodeDepth < 0.51);
  assert(picked.edgeDepth > 0.24 && picked.edgeDepth < 0.26);
});

test('tracker uniforms and bindings retain storage but invalidate for replaced resources and devices', () => {
  const buffers = [], groups = [];
  const gpu = { createBuffer({ size }) { const b = { size, destroy() { this.destroyed = true; } }; buffers.push(b); return b; },
    createBindGroup(desc) { const group = { ...desc }; groups.push(group); return group; } };
  const renderer = new WebGPUAttributeRenderer({}, null, null); renderer.device = { device: gpu };
  const first = renderer.ensureUniform('camera', 192), layout = {}, bindings = { camera: 0 };
  first.floats[3] = 4;
  const group = renderer.getBufferBindGroup('node', layout, bindings, { camera: first.buffer });
  assert.equal(renderer.ensureUniform('camera', 192), first);
  first.floats[3] = 8;
  assert.equal(renderer.getBufferBindGroup('node', layout, bindings, { camera: first.buffer }), group);
  assert.notEqual(renderer.getBufferBindGroup('node', layout, bindings, { camera: {} }), group);
  renderer.device = { device: { ...gpu } };
  assert.notEqual(renderer.ensureUniform('camera', 192), first);
  assert(first.buffer.destroyed); assert.equal(buffers.length, 2);
  renderer.destroy(); assert(buffers[1].destroyed);
});

test('tracking parameters and draws share a submission with exact byte offsets', async () => {
  const copies = [], events = [];
  const bytes = new ArrayBuffer(12);
  const upload = { getMappedRange: () => bytes, unmap: () => events.push('unmap'), destroy: () => events.push('destroy') };
  const gpu = {
    createBuffer(options) {
      assert.equal(options.size, 12);
      assert.equal(options.mappedAtCreation, true);
      assert.equal(options.usage, GPUBufferUsage.COPY_SRC);
      return upload;
    },
    queue: { submit: () => events.push('submit') },
  };
  const renderer = Object.create(WebGPUAttributeRenderer.prototype);
  renderer.device = { device: gpu };
  renderer.runner = { async run(passes) { for (const pass of passes) await pass(); } };
  const encoder = {
    copyBufferToBuffer: (src, start, dst, offset, size) => { assert.equal(events[0], 'unmap'); assert.equal(src, upload); copies.push([start, dst, offset, size]); },
    finish: () => ({}),
  };
  const words = Uint32Array.of(0xffffffff, 0xdeadbeef, 0x7fc01234, 7);
  const uniforms = [{ buffer: 'camera', view: new DataView(words.buffer, 4, 8) }, { buffer: 'globals', view: new DataView(words.buffer, 12, 4) }];
  await renderer.runTrackingPasses(encoder, [() => events.push('draw')], uniforms);
  assert.deepEqual([...new Uint32Array(bytes)], [...words.slice(1)]);
  assert.deepEqual(copies, [[0, 'camera', 0, 8], [8, 'globals', 0, 4]]);
  assert.deepEqual(events, ['unmap', 'draw', 'submit', 'destroy']);
  events.length = 0;
  await renderer.runTrackingPasses(encoder, [() => events.push('draw')], uniforms);
  assert.deepEqual(events, ['draw', 'submit']);
  events.length = 0;
  words[1] = 9;
  await assert.rejects(renderer.runTrackingPasses(encoder, [() => { throw new Error('draw failure'); }], uniforms), /draw failure/);
  assert.deepEqual(events, ['unmap', 'destroy']);
});
