import test from 'node:test';
import assert from 'node:assert/strict';
import { weightedGpuTiming } from '../scripts/performance/gpu-timing.mjs';

test('benchmark GPU timers distinguish AO stages, respect query limits, and restore wrappers', async () => {
  globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, COPY_DST: 4, MAP_READ: 8 };
  globalThis.GPUMapMode = { READ: 1 };
  const descriptors = [], destroyed = [];
  class Encoder {
    beginRenderPass(d) { descriptors.push(d); return {}; }
    beginComputePass(d) { descriptors.push(d); return {}; }
    resolveQuerySet() {}
    copyBufferToBuffer() {}
    finish() { return {}; }
  }
  globalThis.GPUCommandEncoder = Encoder;
  const gpu = {
    features: new Set(['timestamp-query']),
    createQuerySet(d) { assert(d.count <= 4096); return { destroy: () => destroyed.push('query') }; },
    createBuffer(d) {
      const data = new ArrayBuffer(d.size), values = new BigUint64Array(data);
      for (let i = 0; i < values.length; i++) values[i] = BigInt(i) * 1000000n;
      return { mapAsync: async () => {}, getMappedRange: () => data, unmap() {}, destroy: () => destroyed.push('buffer') };
    },
    createCommandEncoder: () => new Encoder(), queue: { submit() {} },
  };
  const device = { device: gpu, beginFrame: () => new Encoder().beginRenderPass({ colorAttachments: [{ loadOp: 'clear' }] }) };
  const layer = {
    renderWeighted() {
      const encoder = new Encoder();
      encoder.beginRenderPass({ colorAttachments: [{ loadOp: 'clear' }] });
      encoder.beginRenderPass({ colorAttachments: [{ loadOp: 'load' }] });
    },
    ambientOcclusion: { render() {
      const encoder = new Encoder();
      encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { depthLoadOp: 'clear' } });
      for (let i = 0; i < 3; i++) encoder.beginComputePass({});
      encoder.beginRenderPass({ colorAttachments: [{ loadOp: 'load' }] });
    } },
  };
  const original = { beginFrame: device.beginFrame, weighted: layer.renderWeighted,
    ao: layer.ambientOcclusion.render, renderPass: Encoder.prototype.beginRenderPass, computePass: Encoder.prototype.beginComputePass };
  const timer = weightedGpuTiming(device, layer, 120);
  device.beginFrame(); layer.renderWeighted(); layer.ambientOcclusion.render();
  const result = await timer.finish();
  for (const role of ['mainPass', 'accumulation', 'resolve', 'aoPrepass', 'aoCompute', 'aoBlurHorizontal', 'aoBlurVertical', 'aoComposite']) {
    assert.deepEqual(result.raw[role], [1]);
  }
  assert.equal(descriptors.length, 8);
  descriptors.forEach((d, i) => assert.equal(d.timestampWrites.beginningOfPassWriteIndex, i * 2));
  assert.equal(device.beginFrame, original.beginFrame); assert.equal(layer.renderWeighted, original.weighted);
  assert.equal(layer.ambientOcclusion.render, original.ao);
  assert.equal(Encoder.prototype.beginRenderPass, original.renderPass); assert.equal(Encoder.prototype.beginComputePass, original.computePass);
  assert.deepEqual(destroyed.sort(), ['buffer', 'buffer', 'query']);
});
