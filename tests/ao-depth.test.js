import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { AmbientOcclusionWebGPU } from '../src/rendering/engine/AmbientOcclusionWebGPU.js';

test('AO pipelines keep depth and coverage fragments with no color targets', () => {
  const descriptors = [], device = {
    createRenderPipeline(d) { descriptors.push(d); return { d }; },
    createPipelineLayout(d) { return d; },
  };
  const layer = new GraphLayerWebGPU();
  layer.device = { device, format: 'bgra8unorm' };
  layer.baseDepthStencil = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' };
  layer.getNodeModule = () => ({}); layer.resolveNodeBindings = () => ({ layout: {} });
  const depth = layer.getNodePipeline(true, {}, { depthOnly: true });
  assert.equal(depth.d.fragment.entryPoint, 'nodeDepthFragment');
  assert.deepEqual(depth.d.fragment.targets, []);
  assert.equal(depth.d.depthStencil.depthWriteEnabled, true);
  assert.equal(layer.getNodePipeline(true, {}, { depthOnly: true }), depth);
  const color = layer.getNodePipeline(true, {});
  assert.notEqual(color, depth); assert.equal(color.d.fragment.targets.length, 1);
  layer.resolveEdgeBindings = () => ({ layout: {} });
  layer.createEdgePipelines('ao-depth', undefined, {}, layer.baseDepthStencil, 'edgeDepthFragment', true, {}, true);
  for (const d of descriptors.slice(2)) {
    assert.deepEqual(d.fragment.targets, []); assert.equal(d.fragment.entryPoint, 'edgeDepthFragment');
    assert.equal(d.depthStencil.depthWriteEnabled, true);
  }
});

test('AO full-resolution allocation retains only depth and recreates it on resize', () => {
  globalThis.GPUTextureUsage ??= { RENDER_ATTACHMENT: 1, TEXTURE_BINDING: 2, STORAGE_BINDING: 4, COPY_SRC: 8 };
  const textures = [];
  const gpu = { createTexture(d) { const t = { ...d, destroyed: 0, destroy() { this.destroyed++; } }; textures.push(t); return t; } };
  const ao = new AmbientOcclusionWebGPU({ device: gpu, depthFormat: 'depth24plus' });
  const quality = { resolutionScale: 0.5 };
  ao.ensureTextures(640, 480, 'bgra8unorm', quality);
  assert.equal(textures.length, 4); assert.equal(textures[0].format, 'depth24plus');
  assert(textures.every((t) => t.format !== 'bgra8unorm'));
  ao.ensureTextures(640, 480, 'bgra8unorm', quality); assert.equal(textures.length, 4);
  ao.ensureTextures(800, 600, 'bgra8unorm', quality); assert.equal(textures.length, 8);
  assert(textures.slice(0, 4).every((t) => t.destroyed === 1));
  ao.destroy(); assert(textures.every((t) => t.destroyed === 1));
});
