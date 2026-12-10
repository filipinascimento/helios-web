import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork from 'helios-network';
import { Helios } from '../src/Helios.js';
import { NodeMoveController } from '../src/editing/NodeMoveController.js';
import { VisualAttributes } from '../src/pipeline/VisualAttributes.js';
import { NODE_POSITION_ATTRIBUTE } from '../src/pipeline/constants.js';

async function fixture(t) {
  const network = await HeliosNetwork.create();
  t.after(() => network.dispose());
  network.addNodes(3);
  const visuals = new VisualAttributes(network);
  visuals.withBufferAccess(() => visuals.nodePositions.set([2, 5, 0, 4, 1, 0, 8, 3, 0]));
  const helios = { network, editing: () => true, scheduler: { getLayoutState: () => 'stopped' } };
  const moves = new NodeMoveController(helios);
  const off = network.on('nodes:removed', ({ detail }) => moves.removed(detail.indices));
  t.after(off);
  const row = id => network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer(NODE_POSITION_ATTRIBUTE).view.subarray(id * 3, id * 3 + 3)));
  return { network, helios, moves, row };
}

test('translates a group from its starting coordinates; cancelling restores only its original pins', async t => {
  const { moves, row } = await fixture(t);
  const single = await moves.begin([0]);
  single.move([1, 2, 3]);
  single.finish(true);
  assert.deepEqual(row(0), [3, 7, 3]);
  const group = await moves.begin([1, 0]);
  group.move([10, 20, 0]);
  group.move([11, 23, 0]);
  assert.deepEqual(row(0), [14, 30, 3]);
  assert.deepEqual(row(1), [15, 24, 0]);
  assert.deepEqual(row(2), [8, 3, 0]);
  group.cancel();
  assert.deepEqual(row(0), [3, 7, 3]);
  assert.deepEqual(row(1), [4, 1, 0]);
  assert.deepEqual([...moves.pins.keys()], [0]);
  const release = await moves.begin([0]);
  release.move([-3, 0, 0]);
  release.finish(false);
  assert.deepEqual(row(0), [0, 7, 3]);
  assert.equal(moves.pins.size, 0);
});

test('a deleted and recycled ID never inherits the earlier pin or an asynchronous drag', async t => {
  const { moves, helios, network } = await fixture(t);
  const pin = await moves.begin([1]);
  pin.finish(true);
  let read;
  helios._layout = { readNodePositions: () => new Promise(resolve => { read = resolve; }), setNodeConstraints() {} };
  const pending = moves.begin([0, 1]);
  network.removeNodes([1]);
  assert.equal(network.addNodes(1)[0], 1);
  read(new Float32Array([0, 0, 0, 1, 1, 1]));
  assert.equal(await pending, null);
  assert.equal(moves.pins.size, 0);
});

test('GPU drags read once per gesture and mirror the final positions into the graph', async t => {
  const { moves, helios, row } = await fixture(t);
  let reads = 0;
  const updates = [];
  helios._layout = {
    async readNodePositions(ids) { reads++; assert.deepEqual([...ids], [2]); return Float32Array.of(10, 11, 12); },
    setNodeConstraints(pins) { updates.push(new Map(pins)); },
  };
  const drag = await moves.begin([2]);
  drag.move([1, 3, 5]);
  assert.deepEqual(updates.at(-1).get(2), [11, 14, 17]);
  assert.deepEqual(row(2), [10, 11, 12]);
  drag.finish(true);
  assert.deepEqual(row(2), [11, 14, 17]);
  assert.equal(reads, 1);
  assert.equal(await Helios.prototype._beginNodeMove.call({ editing: () => false }, [0]), null);
});
