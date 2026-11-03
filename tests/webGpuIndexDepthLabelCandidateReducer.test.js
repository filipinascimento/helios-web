import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WebGpuIndexDepthLabelCandidateReducer } from '../src/labels/WebGpuIndexDepthLabelCandidateReducer.js';

test('index/depth textures are retained by CSS extent, independent of DPR, and disposed on resize', () => {
  globalThis.GPUTextureUsage = { RENDER_ATTACHMENT: 16, TEXTURE_BINDING: 4 };
  const textures = [];
  const gpu = { limits: { maxTextureDimension2D: 2048 }, createTexture(descriptor) {
    const texture = { descriptor, destroyed: false, createView() { return { texture: this }; }, destroy() { this.destroyed = true; } };
    textures.push(texture); return texture;
  } };
  const reducer = new WebGpuIndexDepthLabelCandidateReducer(gpu);
  const initial = reducer._ensureTargets({ width: 1280, height: 720, devicePixelRatio: 2 });
  assert.deepEqual([initial.width, initial.height], [256, 144]);
  assert.equal(reducer._ensureTargets({ width: 1280, height: 720, devicePixelRatio: 1 }), initial);
  assert.equal(textures.length, 2);
  assert.deepEqual(textures.map(t => t.descriptor.format), ['r32uint','depth32float']);
  const resized = reducer._ensureTargets({ width: 720, height: 1280 });
  assert.notEqual(resized, initial);
  assert.ok(initial.index.destroyed && initial.depth.destroyed);
  assert.equal(textures.length, 4);
  reducer.destroy();
  assert.ok(textures.every(t => t.destroyed));
  delete globalThis.GPUTextureUsage;
});

test('index/depth rejects invalid sampling extents rather than silently changing quality', () => {
  for (const imageWidth of [0, 31, 2049, NaN, Infinity, 256.5]) {
    assert.throws(() => new WebGpuIndexDepthLabelCandidateReducer({}, { imageWidth }), RangeError);
  }
  const reducer = new WebGpuIndexDepthLabelCandidateReducer({ limits: { maxTextureDimension2D: 512 } });
  assert.throws(() => reducer._ensureTargets({ width: 1, height: 4 }), RangeError);
  reducer.destroy();
});
