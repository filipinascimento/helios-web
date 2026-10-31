import test from 'node:test';
import assert from 'node:assert/strict';
import { GraphLayerWebGL } from '../src/rendering/engine/GraphLayerWebGL.js';

function fixture(max = 4) {
  const calls = { allocations: 0, uploads: 0, limitQueries: 0, stateWrites: 0, sourceBuffers: [] };
  const storage = new Map();
  const constants = ['MAX_TEXTURE_SIZE', 'TEXTURE_2D', 'UNPACK_ALIGNMENT', 'UNPACK_ROW_LENGTH',
    'UNPACK_SKIP_PIXELS', 'UNPACK_SKIP_ROWS', 'UNPACK_FLIP_Y_WEBGL', 'R32F', 'RG32F', 'RGB32F',
    'RGBA32F', 'RED', 'RG', 'RGB', 'RGBA', 'R32UI', 'RG32UI', 'RED_INTEGER', 'RG_INTEGER',
    'FLOAT', 'UNSIGNED_INT'];
  const parameters = new Map([['UNPACK_ALIGNMENT', 8], ['UNPACK_ROW_LENGTH', 7],
    ['UNPACK_SKIP_PIXELS', 2], ['UNPACK_SKIP_ROWS', 3], ['UNPACK_FLIP_Y_WEBGL', false]]);
  const gl = Object.fromEntries(constants.map((name) => [name, name]));
  Object.assign(gl, {
    getParameter(key) { if (key === gl.MAX_TEXTURE_SIZE) { calls.limitQueries++; return max; } return parameters.get(key); },
    pixelStorei(key, value) { calls.stateWrites++; parameters.set(key, value); },
    bindTexture(_, texture) { this.texture = texture; },
    texImage2D(_, level, internalFormat, width, height, border, format, type, data) {
      assert.equal(data, null, 'allocate independently from content');
      calls.allocations++;
      const components = { RED: 1, RG: 2, RGB: 3, RGBA: 4, RED_INTEGER: 1, RG_INTEGER: 2 }[format];
      const ArrayType = type === gl.FLOAT ? Float32Array : Uint32Array;
      storage.set(this.texture, { width, height, components, data: new ArrayType(width * height * components) });
    },
    texSubImage2D(_, level, x, y, width, height, format, type, data) {
      assert.equal(parameters.get(gl.UNPACK_ALIGNMENT), 1);
      for (const name of ['UNPACK_ROW_LENGTH', 'UNPACK_SKIP_PIXELS', 'UNPACK_SKIP_ROWS']) assert.equal(parameters.get(name), 0);
      calls.uploads++;
      calls.sourceBuffers.push(data.buffer);
      const texture = storage.get(this.texture);
      for (let row = 0; row < height; row++) {
        const sourceRow = parameters.get(gl.UNPACK_FLIP_Y_WEBGL) ? height - row - 1 : row;
        const size = width * texture.components;
        texture.data.set(data.subarray(sourceRow * size, (sourceRow + 1) * size), ((y + row) * texture.width + x) * texture.components);
      }
    },
  });
  const layer = new GraphLayerWebGL();layer.gl = gl;
  return { layer, gl, calls, storage, parameters };
}

test('WebGL texture updates retain storage, direct rows, and restore pixel-store state', () => {
  const { layer, calls, storage, parameters } = fixture();
  const texture = {};const values = new Float32Array([1, 2, 3, 4, 5]);
  const initial = [...parameters];
  layer.uploadFloatTexture('data', texture, values, 1, 5, 1);
  assert.deepEqual([...storage.get(texture).data], [1, 2, 3, 4, 5, 0, 0, 0]);
  assert.equal(calls.sourceBuffers[0], values.buffer, 'complete rows use the original storage');
  assert.deepEqual([...parameters], initial);
  values[4] = 9;
  layer.uploadFloatTexture('data', texture, values, 1, 5, 2);
  assert.equal(calls.allocations, 1);
  assert.deepEqual([...storage.get(texture).data], [1, 2, 3, 4, 9, 0, 0, 0]);
  const uploads = calls.uploads;
  layer.uploadFloatTexture('data', texture, values, 1, 5, 2);
  assert.equal(calls.uploads, uploads);
  assert.equal(calls.limitQueries, 1);
  assert.equal(layer._uploadScratch.get('Float32Array').length, 4, 'only one row is packed');
});

test('WebGL clears shortened views and preserves flipped full-texture row order', () => {
  const { layer, storage, parameters, gl } = fixture();const texture = {};
  layer.uploadFloatTexture('data', texture, new Float32Array(12).fill(9), 1, 11, 1);
  parameters.set(gl.UNPACK_FLIP_Y_WEBGL, true);
  layer.uploadFloatTexture('data', texture, new Float32Array([1, 2, 3, 4, 5, 6, 7]), 1, 11, 2);
  assert.deepEqual([...storage.get(texture).data], [0, 0, 0, 0, 5, 6, 7, 0, 1, 2, 3, 4]);
  assert.equal(parameters.get(gl.UNPACK_FLIP_Y_WEBGL), true);
  layer.uploadFloatTexture('data', texture, new Float32Array(), 1, 11, 3);
  assert.deepEqual([...storage.get(texture).data], new Array(12).fill(0));
});

test('WebGL storage and upload cache invalidate texture, dimensions, formats, and view identity', () => {
  const { layer, calls, storage } = fixture();let texture = {};let values = new Float32Array([1, 2, 3, 4]);
  layer.uploadFloatTexture('data', texture, values, 1, 4, 1);
  texture = {};layer.uploadFloatTexture('data', texture, values, 1, 4, 1);
  assert.equal(calls.allocations, 2, 'same source needs an upload into a new texture');
  values = new Float32Array([5, 6, 7, 8]);layer.uploadFloatTexture('data', texture, values, 1, 4, 1);
  assert.deepEqual([...storage.get(texture).data], [5, 6, 7, 8]);
  assert.equal(calls.allocations, 2);
  layer.uploadFloatTexture('data', texture, values, 2, 2, 1);
  assert.equal(calls.allocations, 3, 'format and dimension changes redefine storage');
  layer.uploadUintTexture('data', texture, new Uint32Array([9, 10, 11, 12]), 2, 2, 1);
  assert.equal(calls.allocations, 4, 'integer channels have distinct storage');
  assert.deepEqual([...storage.get(texture).data], [9, 10, 11, 12]);
});

test('WebGL uploads unknown revisions and restores pixel-store state after errors', () => {
  const { layer, gl, parameters, storage } = fixture();const texture = {};const values = new Float32Array([1, 2]);
  layer.uploadFloatTexture('data', texture, values, 1, 2, null);
  values[0] = 7;layer.uploadFloatTexture('data', texture, values, 1, 2, null);
  assert.equal(storage.get(texture).data[0], 7);
  const before = [...parameters];gl.texSubImage2D = () => { throw new Error('upload failed'); };
  assert.throws(() => layer.uploadFloatTexture('data', texture, values, 1, 2, 3), /upload failed/);
  assert.deepEqual([...parameters], before);
});

test('WebGL handles capacity changes, WASM growth, and shifted views without stale uploads', () => {
  const { layer, storage, calls } = fixture();const texture = {};
  const memory = new WebAssembly.Memory({ initial: 1 });
  let values = new Float32Array(memory.buffer, 0, 5);values.set([1, 2, 3, 4, 5]);
  layer.uploadFloatTexture('data', texture, values, 1, 5, 1);
  const before = values;memory.grow(1);values = new Float32Array(memory.buffer, 0, 5);values[0] = 99;
  assert.equal(before.byteLength, 0);
  layer.uploadFloatTexture('data', texture, values, 1, 5, 1);
  assert.equal(storage.get(texture).data[0], 99);
  assert.equal(calls.allocations, 1);
  new Float32Array(memory.buffer, 4, 5).set([10, 11, 12, 13, 14]);
  layer.uploadFloatTexture('data', texture, new Float32Array(memory.buffer, 4, 5), 1, 5, 1);
  assert.deepEqual([...storage.get(texture).data], [10, 11, 12, 13, 14, 0, 0, 0]);
  for (const [count, expectedAllocations] of [[6, 1], [9, 2], [3, 3]]) {
    layer.uploadFloatTexture('data', texture, new Float32Array(count).fill(count), 1, count, 2);
    assert.equal(calls.allocations, expectedAllocations);
    assert.deepEqual([...storage.get(texture).data].slice(0, count), new Array(count).fill(count));
  }
});

test('WebGL texture limits belong to their context and large padding scratch stays bounded', () => {
  const { layer, calls } = fixture(256);const texture = {};
  layer.uploadFloatTexture('data', texture, new Float32Array(60000).fill(1), 1, 60000, 1);
  assert.equal(layer._uploadScratch.get('Float32Array').length, 256);
  assert.equal(calls.limitQueries, 1);
  const second = fixture(2);layer.gl = second.gl;
  layer.uploadFloatTexture('data', {}, new Float32Array([1, 2, 3]), 1, 3, 1);
  assert.equal(second.calls.limitQueries, 1);
  assert.deepEqual(layer.getTextureLayout(3), { width: 2, height: 2 });
});


test('WebGL avoids redundant pixel-store writes when upload state is already canonical', () => {
  const { layer, calls, parameters, gl } = fixture();
  parameters.set(gl.UNPACK_ALIGNMENT, 1);
  for (const key of [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS]) parameters.set(key, 0);
  layer.uploadFloatTexture('data', {}, new Float32Array([1, 2, 3, 4]), 1, 4, 1);
  assert.equal(calls.stateWrites, 0);
});

test('WebGL partial spans preserve row boundaries, padding, integer precision and pixel-store state', () => {
  for (const flipped of [false, true]) for (const components of [1, 2]) {
    const { layer, storage, parameters, gl, calls } = fixture(8), texture = {};
    parameters.set(gl.UNPACK_FLIP_Y_WEBGL, flipped);
    const values = new Uint32Array(31 * components).fill(4000000000);
    layer.uploadUintTexture('state', texture, values, components, 31, 1);
    const prior = [...parameters], before = calls.uploads;
    values.fill(33554433, 7 * components, 18 * components);
    const change = { baseVersion: 1, version: 2, ranges: [{ start: 7, count: 11 }] };
    layer.uploadUintTexture('state', texture, values, components, 31, 2, change);
    assert.equal(calls.uploads - before, 3, 'head/full row/tail only');
    const actual = [...storage.get(texture).data];
    const expected = new Uint32Array(32 * components); expected.set(values);
    const rows = Array.from({ length: 4 }, (_, row) => [...expected.subarray(row * 8 * components, (row + 1) * 8 * components)]);
    assert.deepEqual(actual, (flipped ? rows.reverse() : rows).flat());
    assert.deepEqual([...parameters], prior);
    // An unreported version is a full upload, even with identical capacity.
    values[0] = 42; const previous = calls.uploads;
    layer.uploadUintTexture('state', texture, values, components, 31, 4, change);
    assert(calls.uploads > previous);
    assert.equal(storage.get(texture).data[flipped ? 24 * components : 0], 42);
  }
});

test('identical WebGL sources share contents while independent changes detach safely', () => {
  const { layer, storage, calls } = fixture(8);
  const node = {}, ownedA = {}, ownedB = {}, values = new Float32Array(32).fill(1);
  layer._ownedEdgeSourceTextures = { edgeWidthSource: ownedA, edgeOpacitySource: ownedB };
  layer.nodeTextures.sizes = node;
  layer.uploadFloatTexture('nodeSizes', node, values, 1, 32, 1);
  const uploads = calls.uploads;
  layer.uploadSharedNodeSource('nodeEdgeWidths', 'edgeWidthSource', values, 1, 32, 1);
  layer.uploadSharedNodeSource('nodeEdgeOpacities', 'edgeOpacitySource', values, 1, 32, 1);
  assert.equal(layer.nodeTextures.edgeWidthSource, node); assert.equal(layer.nodeTextures.edgeOpacitySource, node);
  assert.equal(calls.uploads, uploads);
  const custom = new Float32Array(32).fill(2);
  layer.uploadSharedNodeSource('nodeEdgeWidths', 'edgeWidthSource', custom, 1, 32, 1);
  assert.equal(layer.nodeTextures.edgeWidthSource, ownedA);
  assert.equal(layer.nodeTextures.edgeOpacitySource, node);
  assert.equal(storage.get(node).data[0], 1); assert.equal(storage.get(ownedA).data[0], 2);
  layer.uploadSharedNodeSource('nodeEdgeOpacities', 'edgeOpacitySource', custom, 1, 32, 1);
  assert.equal(layer.nodeTextures.edgeOpacitySource, ownedA);
  // Overwrite the old shared physical texture via its owner's channel.
  const newer = new Float32Array(32).fill(3);
  layer.uploadSharedNodeSource('nodeEdgeWidths', 'edgeWidthSource', newer, 1, 32, 1);
  layer.uploadSharedNodeSource('nodeEdgeOpacities', 'edgeOpacitySource', custom, 1, 32, 1);
  assert.equal(layer.nodeTextures.edgeOpacitySource, ownedB, 'stale slot metadata cannot validate overwritten storage');
  assert.equal(storage.get(ownedB).data[0], 2); assert.equal(storage.get(ownedA).data[0], 3);
});


test('shared and detached WebGL textures are deleted exactly once, including repeated destruction', () => {
  const { layer, gl } = fixture(); const a = {}, b = {}, c = {}, deleted = [];
  gl.deleteTexture = (texture) => deleted.push(texture);
  layer.nodeTextures.sizes = a; layer.nodeTextures.edgeWidthSource = a;
  layer.nodeTextures.edgeOpacitySource = b; layer.edgeTextures.colors = c;
  layer._ownedEdgeSourceTextures = { edgeWidthSource: b, edgeOpacitySource: c };
  layer.destroy(); layer.destroy();
  assert.deepEqual(new Set(deleted), new Set([a, b, c])); assert.equal(deleted.length, 3);
});
