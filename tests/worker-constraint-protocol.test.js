import assert from 'node:assert/strict';
import test from 'node:test';
import { WorkerLayout } from '../src/layouts/Layout.js';
import { D3Force3DLayout } from '../src/layouts/d3force3dLayoutWorker.js';

for (const Adapter of [WorkerLayout, D3Force3DLayout]) {
  test(`${Adapter.name} sends holds only when their values change`, () => {
    const network = {
      nodeIndices: Uint32Array.of(0, 1), edgeIndices: new Uint32Array(), edgesView: new Uint32Array(),
      getTopologyVersions: () => ({ node: 1, edge: 1 }), withBufferAccess: fn => fn(),
    };
    const positions = new Float32Array(6);
    const layout = new Adapter(network, { nodePositions: positions, withBufferAccess: fn => fn() });
    const messages = [];
    layout.worker = { postMessage: message => messages.push(message) };
    const tick = () => {
      layout.step();
      const message = messages.at(-1);
      layout.handleMessage({ type: 'positions', positions: message.positions });
      return message;
    };
    tick();
    const ordinary = tick();
    assert.deepEqual(Object.keys(ordinary).sort(), ['edges', 'nodeIndices', 'positions', 'timestamp', 'type']);
    assert.equal(messages.length, 2);
    const xyz = [1, 2, 3];
    const pins = new Map([[1, xyz]]);
    layout.setNodeConstraints(pins);
    layout.setNodeConstraints(pins, [1]);
    assert.equal(messages.length, 3);
    assert.deepEqual(messages[2].changes, [[1, [1, 2, 3]]]);
    for (let i = 0; i < 3; i++) assert.deepEqual(Object.keys(tick()).sort(), Object.keys(ordinary).sort());
    assert.equal(messages.length, 6);
    xyz[0] = 8;
    layout.setNodeConstraints(pins, [1]);
    assert.deepEqual(messages[6].changes, [[1, [8, 2, 3]]]);
    layout.setNodeConstraints(new Map());
    assert.deepEqual(messages[7].changes, [[1, null]]);
  });
}
