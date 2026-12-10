import test from 'node:test';
import assert from 'node:assert/strict';
import { ForceConstraintRows } from '../src/delegates/gpuForceConstraints.js';

test('a drag stages one exact unsigned ID and three floats even with 100,000 held nodes', () => {
  const pins = new Map();
  const base = 2 ** 24;
  for (let i = 0; i < 100_000; i++) pins.set(base + i, [i, 0, 0]);
  const rows = new ForceConstraintRows();
  const full = rows.update(pins);
  assert.equal(full.data.byteLength, 16 * pins.size);
  const selected = base + 53_717;
  pins.set(selected, [12.5, -9, 34]);
  pins.keys = () => { throw new Error('A partial update must only visit the changed nodes'); };
  const update = rows.update(pins, [selected]);
  assert.equal(update.data.byteLength, 16);
  assert.equal(update.data[0], selected);
  assert.deepEqual(Array.from(new Float32Array(update.data.buffer, 4)), [12.5, -9, 34]);
  assert.deepEqual(update.spans, [{ source: 0, dest: 53_717, count: 1 }]);
  assert.deepEqual([update.first, update.end], [53_717, 53_718]);
});

test('constraint membership replacement resets sparse row indices', () => {
  const rows = new ForceConstraintRows();
  rows.update(new Map([[17, [0, 0, 0]], [12, [2, 3, 4]]]));
  const pins = new Map([[12, [2, 3, 4]]]);
  assert.equal(rows.update(pins, [12]).full, true);
  assert.equal(rows.update(pins, [12]).first, 0);
  assert.deepEqual(rows.update(new Map()).data, new Uint32Array());
  assert.equal(rows.slots.size, 0);
});

test('invalid node constraints cannot silently become a node at the origin', () => {
  const rows = new ForceConstraintRows();
  for (const [id, point] of [[-1, [0, 0, 0]], [3, [1, 2]], [4, [1e300, 2, 3]], [5, [NaN, 1, 0]]]) {
    assert.throws(() => rows.update(new Map([[id, point]])), /node ID and three finite/);
  }
});
