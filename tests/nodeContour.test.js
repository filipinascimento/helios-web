import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Helios, Mapper, NODE_SHAPES, NodeShape } from '../src/index.js';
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


test('the categorical shape mapper accepts named contours and defaults unseen categories to circles', () => {
  const mapper = new Mapper({ mode: 'node' });
  mapper.channel('shape').from('group').categorical([8, 4], [NodeShape.Star, 'y']).done();
  const shape = (group) => mapper.mapItem({ attributes: { group } }).shape;
  assert.equal(shape(4), 'wye');
  assert.equal(shape(8), 'star');
  assert.equal(shape(0), 'circle');
  assert.throws(() => mapper.channel('shape').from('group').categorical([2], ['by-id']).done(), RangeError);
});
