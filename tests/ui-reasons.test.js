// What changed in an instance, as the reasons of a redraw: docs/ui/spec/11_views_project_and_data.md, section 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followReasons, INSTANCE_REASONS } from '../src/ui/core/reasons.js';

// Something with `on(type, handler)` that returns what ends the listening, like the instance and the network.
function emitter(extra = {}) {
  const handlers = new Map();
  return {
    ...extra,
    on(type, handler) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(handler);
      return () => handlers.get(type).delete(handler);
    },
    emit(type, detail) {
      for (const handler of [...(handlers.get(type) ?? [])]) handler({ type, detail });
    },
    count() {
      let total = 0;
      for (const set of handlers.values()) total += set.size;
      return total;
    },
  };
}

test('each event of the instance and of its network is told as its reason, with the detail of the event', () => {
  const network = emitter();
  const helios = emitter({ network });
  const told = [];
  const stop = followReasons(helios, (reason, detail) => told.push([reason, detail]));

  helios.emit('selection:changed', { nodes: 2 });
  helios.emit('mode:changed', { mode: '3d' });
  helios.emit('editing:changed', { enabled: true });
  network.emit('attribute:defined', { scope: 'node', name: 'Topic' });
  network.emit('attribute:removed', { scope: 'edge', name: 'weight' });
  network.emit('topology:changed', { nodes: 1 });
  assert.deepEqual(told, [
    ['selection', { nodes: 2 }],
    ['dimension', { mode: '3d' }],
    ['editing', { enabled: true }],
    ['attributes', { scope: 'node', name: 'Topic' }],
    ['attributes', { scope: 'edge', name: 'weight' }],
    ['topology', { nodes: 1 }],
  ]);
  // Every reason told is one of the list.
  assert.ok(told.every(([reason]) => INSTANCE_REASONS.includes(reason)));
  assert.deepEqual(INSTANCE_REASONS, ['network', 'attributes', 'topology', 'selection', 'dimension', 'editing']);

  // An attribute of the engine's own is not told, and neither is a change of values.
  told.length = 0;
  network.emit('attribute:defined', { scope: 'node', name: '_helios_visuals_position' });
  network.emit('attribute:changed', { scope: 'node', name: 'Topic' });
  assert.deepEqual(told, []);

  stop();
  helios.emit('selection:changed', {});
  network.emit('topology:changed', {});
  assert.deepEqual(told, []);
});

test('another network is followed in place of the one before', () => {
  const first = emitter();
  const second = emitter();
  const helios = emitter({ network: first });
  const told = [];
  followReasons(helios, (reason) => told.push(reason));

  helios.network = second;
  helios.emit('network:replaced', {});
  assert.deepEqual(told, ['network']);
  assert.equal(first.count(), 0);

  first.emit('topology:changed', {});
  second.emit('topology:changed', {});
  assert.deepEqual(told, ['network', 'topology']);

  // An instance may have no network for a while.
  helios.network = null;
  helios.emit('network:replaced', {});
  assert.equal(second.count(), 0);
  assert.deepEqual(told, ['network', 'topology', 'network']);
});

test('an instance is listened to once for all who follow it, and only while someone does', () => {
  const network = emitter();
  const helios = emitter({ network });
  assert.equal(helios.count() + network.count(), 0);

  const order = [];
  const stopFirst = followReasons(helios, () => order.push('first'));
  const listeners = helios.count() + network.count();
  assert.ok(listeners > 0);
  const stopSecond = followReasons(helios, () => order.push('second'));
  assert.equal(helios.count() + network.count(), listeners);

  helios.emit('selection:changed', {});
  assert.deepEqual(order, ['first', 'second']);

  stopFirst();
  stopFirst();
  assert.equal(helios.count() + network.count(), listeners);
  helios.emit('selection:changed', {});
  assert.deepEqual(order, ['first', 'second', 'second']);

  stopSecond();
  assert.equal(helios.count() + network.count(), 0);

  // Following again starts the listening again.
  const stopThird = followReasons(helios, () => order.push('third'));
  network.emit('topology:changed', {});
  assert.equal(order.at(-1), 'third');
  stopThird();
  assert.equal(helios.count() + network.count(), 0);
});

test('a signal ends the following; without an instance, or with a signal that has aborted, nothing is followed', () => {
  const helios = emitter({ network: emitter() });
  const told = [];
  const controller = new AbortController();
  followReasons(helios, (reason) => told.push(reason), controller.signal);
  helios.emit('editing:changed', {});
  controller.abort();
  helios.emit('editing:changed', {});
  assert.deepEqual(told, ['editing']);
  assert.equal(helios.count(), 0);

  assert.equal(typeof followReasons(null, () => {}), 'function');
  assert.equal(typeof followReasons(helios, null), 'function');
  followReasons(helios, () => told.push('late'), AbortSignal.abort());
  assert.equal(helios.count(), 0);
});

test('an instance whose `on` returns nothing is left with `off`', () => {
  const removed = [];
  const helios = {
    network: null,
    on() {},
    off(type) { removed.push(type); },
  };
  const stop = followReasons(helios, () => {});
  stop();
  assert.deepEqual(removed.sort(), ['editing:changed', 'mode:changed', 'network:replaced', 'selection:changed']);
});
