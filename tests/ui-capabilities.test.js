// Capabilities: docs/ui/spec/01_architecture.md, section 8.3.
import assert from 'node:assert/strict';
import test from 'node:test';

import { CAPABILITIES, Capabilities } from '../src/ui/core/capabilities.js';

// An instance as the capabilities read it.
function instance({ editing = false, mode = '2d', network = {}, storage = { type: 'indexeddb' }, behaviors = ['selection'] } = {}) {
  const handlers = new Map();
  const state = { editing, mode, behaviors: new Set(behaviors) };
  return {
    state,
    handlers,
    network,
    storage,
    behaviors: { has: (id) => state.behaviors.has(id) },
    editing: () => state.editing,
    mode: () => state.mode,
    on(type, handler) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(handler);
      return () => handlers.get(type).delete(handler);
    },
    fire(type) { for (const handler of [...(handlers.get(type) ?? [])]) handler({ type }); },
    count() { return [...handlers.values()].reduce((sum, set) => sum + set.size, 0); },
  };
}

test('core-capabilities: without an instance only what the host allows is there', () => {
  const capabilities = new Capabilities();
  assert.deepEqual(Object.keys(capabilities.snapshot()), [...CAPABILITIES]);
  assert.deepEqual(capabilities.snapshot(), {
    helios: false, network: false, storage: false, editing: false, selection: false, files: true, sessions: false, documents: false, sync: false, export: false, '3d': false, debug: false,
  });
  assert.equal(capabilities.helios, null);
  assert.equal(capabilities.has('lab.gpu'), false);
  assert.equal(capabilities.allows(null), true);
  assert.equal(capabilities.allows([]), true);
  assert.equal(capabilities.allows(['files']), true);
  assert.equal(capabilities.allows(['files', 'helios']), false);
});

test('core-capabilities: they are read from the instance, and follow its events', () => {
  const helios = instance({ behaviors: ['selection', 'exporter'] });
  const capabilities = new Capabilities({ helios });
  assert.deepEqual(capabilities.snapshot(), {
    helios: true, network: true, storage: true, editing: false, selection: true, files: true, sessions: true, documents: false, sync: false, export: true, '3d': false, debug: false,
  });
  const heard = [];
  const stop = capabilities.subscribe(({ changed }) => heard.push(changed));
  helios.state.editing = true;
  helios.fire('editing:changed');
  assert.deepEqual(heard.splice(0), [['editing']]);
  assert.equal(capabilities.allows(['editing', 'selection']), true);
  // An event after which nothing changed tells nobody.
  helios.fire('editing:changed');
  assert.deepEqual(heard, []);
  helios.state.mode = '3d';
  helios.fire('mode:changed');
  assert.deepEqual(heard.splice(0), [['3d']]);
  helios.network = null;
  helios.fire('network:replaced');
  assert.deepEqual(heard.splice(0), [['network']]);
  // A behavior that is attached later has no event: refresh reads it.
  helios.state.behaviors.delete('exporter');
  helios.state.behaviors.delete('selection');
  assert.equal(capabilities.has('export'), true);
  assert.deepEqual(capabilities.refresh(), ['selection', 'export']);
  assert.deepEqual(heard.splice(0), [['selection', 'export']]);
  assert.deepEqual(capabilities.refresh(), []);
  stop();
  helios.state.mode = '2d';
  helios.fire('mode:changed');
  assert.deepEqual(heard, []);
  assert.equal(capabilities.has('3d'), false);
});

test('core-capabilities: a dummy storage is no storage, and sessions need storage', () => {
  const dummy = new Capabilities({ helios: instance({ storage: { type: 'dummy' } }), overrides: { sessions: true } });
  assert.deepEqual([dummy.has('storage'), dummy.has('sessions')], [false, false]);
  const real = new Capabilities({ helios: instance({ storage: { type: 'IndexedDB' } }) });
  assert.deepEqual([real.has('storage'), real.has('sessions')], [true, true]);
  real.set('sessions', false);
  assert.deepEqual([real.has('storage'), real.has('sessions')], [true, false]);
  const none = new Capabilities({ helios: instance({ storage: null }) });
  assert.equal(none.has('storage'), false);
});

test('core-capabilities: documents is what the scope says, and a host can only turn it off', () => {
  const capabilities = new Capabilities({ helios: instance() });
  const changes = [];
  capabilities.subscribe(({ changed }) => changes.push(changed));
  assert.equal(capabilities.has('documents'), false);
  // A host cannot claim a document model the scope does not have.
  capabilities.set('documents', true);
  assert.equal(capabilities.has('documents'), false);
  capabilities.documents = true;
  assert.deepEqual([capabilities.documents, capabilities.has('documents'), capabilities.allows(['files', 'documents'])], [true, true, true]);
  capabilities.set('documents', false);
  assert.equal(capabilities.has('documents'), false);
  capabilities.set('documents', null);
  assert.equal(capabilities.has('documents'), true);
  capabilities.documents = false;
  assert.equal(capabilities.has('documents'), false);
  assert.deepEqual(changes, [['documents'], ['documents'], ['documents'], ['documents']]);
  assert.equal(new Capabilities({ documents: true }).has('documents'), true);
});

test('core-capabilities: the host sets, overrides and adds capabilities', () => {
  const helios = instance();
  const capabilities = new Capabilities({ helios, overrides: { files: false, sync: true, 'lab.gpu': true, ignored: 'yes' } });
  assert.deepEqual([capabilities.has('files'), capabilities.has('sync'), capabilities.has('lab.gpu'), capabilities.has('ignored')], [false, true, true, false]);
  const heard = [];
  capabilities.subscribe(({ changed }) => heard.push(changed));
  capabilities.set('files', true);
  capabilities.set('editing', true);
  capabilities.set('lab.gpu', false);
  assert.deepEqual(heard.splice(0), [['files'], ['editing'], ['lab.gpu']]);
  // An override holds while the instance says otherwise.
  helios.fire('editing:changed');
  assert.equal(capabilities.has('editing'), true);
  assert.deepEqual(heard, []);
  // Without the override the instance is asked again.
  capabilities.set('editing', null);
  assert.equal(capabilities.has('editing'), false);
  assert.deepEqual(heard.splice(0), [['editing']]);
  capabilities.set('files', undefined);
  assert.equal(capabilities.has('files'), true);
  assert.deepEqual(heard.splice(0), []);
  assert.throws(() => capabilities.set('', true), TypeError);
  assert.throws(() => capabilities.set('files', 'no'), (error) => error instanceof TypeError && /"files" is true or false/.test(error.message));
});

test('core-capabilities: another instance is followed in place of the first, and destroy follows nothing', () => {
  const first = instance({ editing: true });
  const second = instance({ mode: '3d', behaviors: [] });
  const capabilities = new Capabilities({ helios: first });
  assert.equal(first.count(), 3);
  const heard = [];
  capabilities.subscribe(({ changed }) => heard.push(changed));
  capabilities.helios = second;
  assert.equal(capabilities.helios, second);
  assert.deepEqual([first.count(), second.count()], [0, 3]);
  assert.deepEqual(heard.splice(0), [['editing', 'selection', '3d']]);
  capabilities.helios = second;
  assert.deepEqual(heard, []);
  capabilities.helios = null;
  assert.deepEqual(heard.splice(0), [['helios', 'network', 'storage', 'sessions', '3d']]);
  assert.equal(second.count(), 0);
  capabilities.helios = first;
  heard.length = 0;
  capabilities.destroy();
  assert.equal(first.count(), 0);
  capabilities.refresh();
  assert.deepEqual(heard, []);
});

test('core-capabilities: an empty document turns network off, whatever the instance and the host say', () => {
  const capabilities = new Capabilities({ helios: instance({}), overrides: { network: true } });
  assert.equal(capabilities.has('network'), true);
  assert.equal(capabilities.empty, false);
  const heard = [];
  capabilities.subscribe(({ changed }) => heard.push(changed));
  capabilities.empty = true;
  assert.equal(capabilities.empty, true);
  assert.equal(capabilities.has('network'), false);
  assert.equal(capabilities.has('helios'), true);
  assert.deepEqual(heard.splice(0), [['network']]);
  // The same value again tells nobody.
  capabilities.empty = true;
  assert.deepEqual(heard, []);
  capabilities.empty = false;
  assert.equal(capabilities.has('network'), true);
  assert.deepEqual(heard, [['network']]);
});

test('core-capabilities: debug is off until the host sets it, and is told like any other', () => {
  assert.ok(CAPABILITIES.includes('debug'));
  const helios = instance();
  const capabilities = new Capabilities({ helios });
  assert.equal(capabilities.has('debug'), false);
  // No event of the instance turns it on.
  for (const type of ['editing:changed', 'mode:changed', 'network:replaced']) helios.fire(type);
  assert.equal(capabilities.has('debug'), false);
  const heard = [];
  capabilities.subscribe(({ changed }) => heard.push(changed));
  capabilities.set('debug', true);
  assert.deepEqual([capabilities.has('debug'), capabilities.allows(['debug', 'storage'])], [true, true]);
  capabilities.set('debug', null);
  assert.equal(capabilities.has('debug'), false);
  assert.deepEqual(heard, [['debug'], ['debug']]);
  // Given with the overrides of the scope, as the engine option will give it.
  assert.equal(new Capabilities({ helios, overrides: { debug: true } }).has('debug'), true);
});
