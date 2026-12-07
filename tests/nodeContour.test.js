import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Helios, NODE_SHAPES } from '../src/index.js';
import { createGraphWebGLSources } from '../src/rendering/engine/shaders/graphWebGL.js';
import { createGraphWebGPUSources } from '../src/rendering/engine/shaders/graphWebGPUBase.js';

test('fixed shapes validate before storing changes and can be set before renderer initialization', () => {
  const h = Object.create(Helios.prototype);
  h._pendingGraphLayerProps = new Map();
  h._emitUIBindingChange = () => {};
  assert.equal(h.nodeShape(), 'circle');
  for (const shape of NODE_SHAPES) {
    assert.equal(h.nodeShape(shape), h);
    assert.equal(h.nodeShape(), shape);
  }
  assert.throws(() => h.nodeShape('unknown'), RangeError);
  assert.equal(h.nodeShape(), 'wye');
});

test('explicit circle reuses the default shader source on both backends', () => {
  assert.deepEqual(createGraphWebGPUSources(), createGraphWebGPUSources(4, { node: { shape: 'circle' } }));
  assert.deepEqual(createGraphWebGLSources(), createGraphWebGLSources({ node: { shape: 'circle' } }));
});
