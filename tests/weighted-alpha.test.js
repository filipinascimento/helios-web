import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { GraphLayerWebGL } from '../src/rendering/engine/GraphLayerWebGL.js';
import { Helios } from '../src/Helios.js';

// Resource lifecycle tests complement the real-GPU numerical and filter/color
// tests. They fail if a duplicate attachment or CPU upload is reintroduced.
test('weighted WebGPU owns one floating-point texture and replaces it only on resize', (t) => {
  const oldUsage = globalThis.GPUTextureUsage;
  globalThis.GPUTextureUsage = { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, COPY_SRC: 4 };
  t.after(() => { globalThis.GPUTextureUsage = oldUsage; });
  const textures = [];
  const gpu = { createTexture(descriptor) { const texture = { ...descriptor, destroyed: 0,
    destroy() { this.destroyed++; } }; textures.push(texture); return texture; } };
  const layer = new GraphLayerWebGPU();
  assert.equal(layer.ensureWeightedTextures(gpu, 1280, 720), true);
  for (let i = 0; i < 10; i++) assert.equal(layer.ensureWeightedTextures(gpu, 1280, 720), true);
  assert.equal(textures.length, 1);
  assert.equal(textures[0].format, 'rgba16float');
  assert.equal(layer.weightedTextures.weight, undefined);
  assert.equal(layer.ensureWeightedTextures(gpu, 1920, 1080), true);
  assert.equal(textures.length, 2); assert.equal(textures[0].destroyed, 1);
  layer.destroy(); assert.equal(textures[1].destroyed, 1);
});

function webglFixture(complete = true) {
  const counts = { textures: 0, images: 0, deletedTextures: 0, deletedFramebuffers: 0, deletedDepth: 0, attachments: [] };
  const gl = Object.fromEntries(['TEXTURE_2D', 'TEXTURE_MIN_FILTER', 'TEXTURE_MAG_FILTER', 'LINEAR', 'CLAMP_TO_EDGE',
    'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'RGBA16F', 'RGBA', 'HALF_FLOAT', 'RENDERBUFFER', 'DEPTH_COMPONENT24',
    'FRAMEBUFFER', 'COLOR_ATTACHMENT0', 'DEPTH_ATTACHMENT', 'FRAMEBUFFER_COMPLETE'].map((s) => [s, s]));
  Object.assign(gl, {
    createFramebuffer: () => ({}), createRenderbuffer: () => ({}), createTexture: () => { counts.textures++; return {}; },
    bindTexture() {}, texParameteri() {}, bindRenderbuffer() {}, renderbufferStorage() {}, bindFramebuffer() {},
    framebufferRenderbuffer() {}, framebufferTexture2D(...args) { counts.attachments.push(args[1]); },
    texImage2D(...args) { counts.images++; assert.equal(args.at(-1), null, 'GPU-only render target, no CPU pixel array'); },
    drawBuffers(buffers) { assert.deepEqual(buffers, [gl.COLOR_ATTACHMENT0]); },
    checkFramebufferStatus: () => complete ? gl.FRAMEBUFFER_COMPLETE : 'incomplete',
    deleteFramebuffer() { counts.deletedFramebuffers++; }, deleteTexture() { counts.deletedTextures++; },
    deleteRenderbuffer() { counts.deletedDepth++; },
  });
  const layer = new GraphLayerWebGL(); layer.gl = gl; layer.weightedSupported = true;
  return { layer, counts };
}

test('weighted WebGL allocates no CPU pixel buffer and reuses one attachment', () => {
  const { layer, counts } = webglFixture();
  assert.equal(layer.ensureWeightedTargets(1280, 720), true);
  for (let i = 0; i < 10; i++) assert.equal(layer.ensureWeightedTargets(1280, 720), true);
  assert.equal(counts.textures, 1); assert.equal(counts.images, 1);
  assert.deepEqual(counts.attachments, ['COLOR_ATTACHMENT0']);
  assert.equal(layer.weightedWeight, undefined);
  layer.ensureWeightedTargets(1920, 1080);
  assert.equal(counts.textures, 2); assert.equal(counts.deletedTextures, 1);
  layer.destroyWeightedTargets();
  assert.equal(counts.deletedTextures, 2); assert.equal(counts.deletedFramebuffers, 2); assert.equal(counts.deletedDepth, 2);
});

test('incomplete weighted framebuffer releases its local allocations', (t) => {
  t.mock.method(console, 'warn', () => {});
  const { layer, counts } = webglFixture(false);
  assert.equal(layer.ensureWeightedTargets(1280, 720), false);
  assert.equal(counts.deletedTextures, 1); assert.equal(counts.deletedFramebuffers, 1); assert.equal(counts.deletedDepth, 1);
  assert.equal(layer.weightedFramebuffer, null);
});

test('logical weight diagnostics alias color alpha and physical resources are not duplicated', () => {
  const h = Object.create(Helios.prototype);
  const color = { format: 'rgba16float' };
  h.renderer = { device: { type: 'webgpu' }, graphLayer: {
    weightedTextures: { color, width: 1280, height: 720 }, counters: { weightedAttachmentRenders: 7 },
  } };
  const info = h.getFramebufferInformation();
  assert.deepEqual(info['render.weighted.webgpu.weight'], {
    type: 'webgpu', width: 1280, height: 720, format: 'rgba16float',
    aliasOf: 'render.weighted.webgpu.color', channel: 'a', version: 7,
  });
  const physical = h.getFramebufferVersionsByRefMap();
  assert.equal(physical.size, 1); assert.equal(physical.get(color), 7);
  assert.equal(h.getFramebufferVersions()['render.weighted.webgpu.weight'], 7);
});
