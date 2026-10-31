import test from 'node:test';
import assert from 'node:assert/strict';
import { createGraphWebGPUSources } from '../src/rendering/engine/shaders/graphWebGPUBase.js';
import { createGraphWebGLSources } from '../src/rendering/engine/shaders/graphWebGL.js';
import { GraphLayerWebGPU } from '../src/rendering/engine/GraphLayerWebGPU.js';
import { GraphLayerWebGL } from '../src/rendering/engine/GraphLayerWebGL.js';

test('2D visible node shaders omit sphere-depth varyings and explicit depth writes', () => {
  for (const shading of [false, true]) {
    const node = { cameraMode: '2d', shading };
    const gpu = createGraphWebGPUSources(4, { node }).NODE_WGSL;
    const gl = createGraphWebGLSources({ node });
    assert.doesNotMatch(gpu, /centerWorld|rightWorld|upWorld|viewDir|frag_depth/);
    assert.match(gpu, /let dist = length\(input.local\)/);
    assert.match(gpu, /outlineThreshold/);
    for (const key of ['NODE_VERTEX_SOURCE', 'NODE_FRAGMENT_SOURCE', 'NODE_DEPTH_FRAGMENT_SOURCE']) {
      assert.doesNotMatch(gl[key], /v_centerWorld|v_rightWorld|v_upWorld|v_viewDir|gl_FragDepth/);
    }
    assert.match(gl.NODE_FRAGMENT_SOURCE, /float dist = length\(v_local\)/);
    assert.match(gl.NODE_DEPTH_FRAGMENT_SOURCE, /packDepthToRGBA\(gl_FragCoord.z\)/);
  }
});

test('3D and dynamic nodes retain exact sphere depth and distinct camera-mode cache keys', () => {
  for (const cameraMode of ['3d', 'dynamic']) {
    assert.match(createGraphWebGPUSources(4, { node: { cameraMode } }).NODE_WGSL, /@builtin\(frag_depth\)/);
    assert.match(createGraphWebGLSources({ node: { cameraMode } }).NODE_FRAGMENT_SOURCE, /gl_FragDepth = depth \* 0.5 \+ 0.5/);
  }
  const gpu = new GraphLayerWebGPU(), gl = new GraphLayerWebGL();
  assert.notEqual(gpu.getNodeVariantKey(true, gpu.resolveNodeVariant(null, true)), gpu.getNodeVariantKey(true, gpu.resolveNodeVariant(null, false)));
  assert.notEqual(gl.getNodeVariantKey(gl.resolveNodeVariant(null, true)), gl.getNodeVariantKey(gl.resolveNodeVariant(null, false)));
});
