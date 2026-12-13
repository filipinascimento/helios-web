import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { MemorySettings, HeliosStatesStore, resolveControlKind, CONTROL_KINDS } from '../src/ui/index.js';
import { HeliosStateManager } from '../src/state/HeliosStateManager.js';

const ENTRIES = {
  size: { type: 'number', default: 1, ui: { label: 'Size', controller: 'slider', min: 0, max: 4, step: 0.1 } },
  shaded: { type: 'boolean', default: false, ui: { label: 'Shaded', controller: 'toggle' } },
  mode: { type: 'string', default: 'auto', ui: { label: 'Mode', controller: 'select', options: ['off', 'auto'] } },
  tint: { type: 'array', default: [1, 1, 1], ui: { label: 'Tint', controller: 'color' } },
};

const STORES = {
  MemorySettings() {
    return new MemorySettings(Object.fromEntries(Object.entries(ENTRIES).map(([name, entry]) => [`demo.${name}`, entry])));
  },
  HeliosStatesStore() {
    const states = new HeliosStateManager();
    states.register(null, 'demo', ENTRIES);
    return new HeliosStatesStore(states);
  },
};

for (const [name, create] of Object.entries(STORES)) {
  test(`core-settings-06: ${name} meets the settings store contract`, () => {
    const store = create();

    // Reading
    assert.equal(store.get('demo.size'), 1);
    assert.equal(store.get('demo.shaded'), false);
    assert.deepEqual(store.status('demo.size'), { state: 'default', value: 1, default: 1 });
    assert.equal(store.status('demo').state, 'default');
    const entry = store.entry('demo.size');
    assert.equal(entry.type, 'number');
    assert.equal(entry.default, 1);
    assert.deepEqual({ ...entry.ui }, { label: 'Size', controller: 'slider', min: 0, max: 4, step: 0.1 });
    assert.deepEqual(store.entry('demo.mode').ui.options, [{ value: 'off', label: 'off' }, { value: 'auto', label: 'auto' }]);
    assert.equal(store.entry('demo.tint').type, 'vector');
    assert.equal(store.entry('demo.none'), null);
    assert.deepEqual(store.entries('demo').map(([key]) => key).sort(), ['demo.mode', 'demo.shaded', 'demo.size', 'demo.tint']);

    // Writing and following
    const exact = [];
    const prefix = [];
    const stopExact = store.subscribe('demo.size', (change) => exact.push(change));
    const stopPrefix = store.subscribe('demo', (change) => prefix.push(`${change.key}=${JSON.stringify(change.value)}`));
    store.set('demo.size', 2, { source: 'ui' });
    assert.equal(store.get('demo.size'), 2);
    assert.equal(exact.length, 1);
    assert.equal(exact[0].key, 'demo.size');
    assert.equal(exact[0].value, 2);
    assert.equal(exact[0].previous, 1);
    assert.equal(exact[0].source, 'ui');
    assert.deepEqual(prefix, ['demo.size=2']);
    assert.equal(store.status('demo.size').state, 'changed');
    assert.equal(store.status('demo').state, 'partial');
    assert.equal(store.status('demo.shaded').state, 'default');

    store.set('demo.size', 2, { source: 'ui' });
    assert.equal(exact.length, 1, 'writing the same value notifies nobody');

    // Transactions
    store.transaction(() => {
      store.set('demo.shaded', true);
      store.set('demo.tint', [0.5, 0.5, 0.5]);
    });
    assert.equal(store.get('demo.shaded'), true);
    assert.deepEqual([...store.get('demo.tint')], [0.5, 0.5, 0.5]);
    assert.equal(prefix.length, 3);

    // Reset
    store.reset('demo.size');
    assert.equal(store.get('demo.size'), 1);
    assert.equal(store.status('demo.size').state, 'default');
    assert.equal(exact.at(-1).value, 1);
    assert.equal(store.status('demo').state, 'partial');
    store.reset('demo');
    assert.equal(store.status('demo').state, 'default');
    assert.equal(store.get('demo.shaded'), false);
    assert.deepEqual([...store.get('demo.tint')], [1, 1, 1]);

    // Immediate subscription and unsubscription
    const immediate = [];
    const stopImmediate = store.subscribe('demo.mode', (change) => immediate.push(change.value), { immediate: true });
    assert.deepEqual(immediate, ['auto']);
    stopExact();
    stopPrefix();
    stopImmediate();
    const count = exact.length;
    store.set('demo.size', 3);
    assert.equal(exact.length, count);
  });
}

test('core-settings: HeliosStatesStore refuses anything that is not a state manager', () => {
  assert.throws(() => new HeliosStatesStore(null), TypeError);
  assert.throws(() => new HeliosStatesStore({}), TypeError);
});

test('core-settings: the resolver follows the table of section 7.5', () => {
  const kind = (entry) => resolveControlKind(entry);
  assert.equal(kind({ type: 'boolean', ui: { controller: 'toggle' } }), 'switch');
  assert.equal(kind({ type: 'number', ui: { controller: 'slider' } }), 'value');
  assert.equal(kind({ type: 'number', ui: { controller: 'number' } }), 'number');
  assert.equal(kind({ type: 'string', ui: { controller: 'select' } }), 'select');
  assert.equal(kind({ type: 'string', ui: { controller: 'segmented' } }), 'segmented');
  assert.equal(kind({ type: 'array', ui: { controller: 'color' } }), 'color');
  assert.equal(kind({ type: 'string', ui: { controller: 'text' } }), 'text');
  assert.equal(kind({ type: 'array', ui: { controller: 'direction' } }), 'direction');
  assert.equal(kind({ type: 'boolean', ui: { controller: 'auto' } }), 'switch');
  assert.equal(kind({ type: 'number', ui: { controller: 'auto', min: 0, max: 1 } }), 'value');
  assert.equal(kind({ type: 'number', ui: { controller: 'auto' } }), 'number');
  // The ends of a slider are enough: a number with a least value and no greatest still gets one.
  assert.equal(kind({ type: 'number', ui: { controller: 'auto', min: 0, sliderMin: 0, sliderMax: 5 } }), 'value');
  assert.equal(kind({ type: 'number', ui: { controller: 'auto', min: 0, sliderMax: 5 } }), 'value');
  assert.equal(kind({ type: 'number', ui: { controller: 'auto', min: 0 } }), 'number');
  assert.equal(kind({ type: 'number', ui: { controller: 'auto', sliderMin: 2, sliderMax: 2 } }), 'number');
  assert.equal(kind({ type: 'string', ui: { controller: 'auto', options: ['a'] } }), 'select');
  assert.equal(kind({ type: 'enum', ui: { controller: 'auto', options: ['a'] } }), 'select');
  assert.equal(kind({ type: 'string', ui: { controller: 'auto' } }), 'text');
  assert.equal(kind({ type: 'object', ui: { controller: 'custom' } }), 'none');
  assert.equal(kind({ type: 'object', ui: { controller: 'object' } }), 'none');
  assert.equal(kind({ type: 'array', ui: { controller: 'auto' } }), 'none');
  assert.equal(kind({ type: 'object', ui: {} }), 'none');
  assert.equal(kind({ type: 'string', ui: { controller: 'lab-kind' } }), 'none');
  assert.equal(resolveControlKind({ type: 'string', ui: { controller: 'lab-kind' } }, () => true), 'lab-kind');
  assert.equal(kind(null), 'none');
});

test('core-settings: every entry of the pinned library resolves to a known kind or to none', () => {
  const entries = JSON.parse(readFileSync(new URL('../docs/ui/spec/reference/state-keys.json', import.meta.url), 'utf8'));
  assert.equal(entries.length, 176);
  const counts = {};
  for (const entry of entries) {
    const kind = resolveControlKind(entry);
    assert.ok(kind === 'none' || CONTROL_KINDS.includes(kind), `${entry.key} resolves to ${kind}`);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  assert.equal(counts.switch >= 33, true);
  assert.ok(counts.none >= 36, 'custom and object entries are left to dedicated editors');
});

test('core-settings: an entry may give its options as a function, read when the entry is read', () => {
  let list = ['static', 'force'];
  const settings = new MemorySettings({
    'demo.layout': { type: 'string', default: 'static', ui: { controller: 'select', options: () => list } },
  });
  assert.deepEqual(settings.entry('demo.layout').ui.options, [{ value: 'static', label: 'static' }, { value: 'force', label: 'force' }]);
  list = [{ value: 'static', label: 'Static (no layout)' }];
  assert.deepEqual(settings.entry('demo.layout').ui.options, [{ value: 'static', label: 'Static (no layout)' }]);
  assert.equal(resolveControlKind(settings.entry('demo.layout')), 'select');
});
