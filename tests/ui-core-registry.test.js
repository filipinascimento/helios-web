import assert from 'node:assert/strict';
import test from 'node:test';

import { UIRegistry, RegistryCollection, defaultRegistry, SPEC_COLLECTIONS, KEYED_COLLECTIONS } from '../src/ui/index.js';

// An entry that every collection accepts: a panel needs content (05, section 8.1), an arrangement its panels (07, section 9),
// a tool a group, a label and something to do, a command its function (08, sections 3 and 8), an analysis method its
// parameters and what draws its result (11, section 5.1), a channel method its engine type and its three functions
// (10, section 6).
const entry = (id, name) => ({
  id, name, render() {}, panels: [], group: 'lab', label: name, run() {},
  parameters: [], renderResult() { return []; },
  engineType: 'linear', applies() { return false; }, toConfig() { return {}; }, fromConfig() { return null; },
  generate() { return null; },
});
// A tool and a command are named by their label: the copy a registry keeps has the members of its kind only.
const nameOf = (spec) => spec.name ?? spec.label;

test('core-registry-06: every collection throws on a duplicate id, replaces on purpose and shadows the parent', () => {
  const parent = new UIRegistry();
  const registry = new UIRegistry({ parent });
  for (const name of SPEC_COLLECTIONS) {
    const collection = registry[name];
    assert.ok(collection instanceof RegistryCollection, name);
    parent[name].register(entry('base', 'Parent'));
    const remove = collection.register(entry('lab', 'First'));
    assert.throws(() => collection.register(entry('lab', 'Second')), /already registered/, name);
    collection.register(entry('lab', 'Second'), { replace: true });
    assert.equal(nameOf(collection.get('lab')), 'Second');
    collection.set(entry('lab', 'Third'));
    assert.equal(nameOf(collection.get('lab')), 'Third');
    remove();   // the entry it added is no longer the current one
    assert.equal(nameOf(collection.get('lab')), 'Third');
    collection.register(entry('base', 'Mine'));   // shadows the parent without an error
    assert.equal(nameOf(collection.get('base')), 'Mine');
    assert.equal(nameOf(parent[name].get('base')), 'Parent');
    assert.deepEqual(collection.ids(), ['lab', 'base']);
    assert.throws(() => collection.register({ name: 'No id' }), TypeError);
  }
  for (const name of KEYED_COLLECTIONS) {
    const collection = registry[name];
    parent[name].register('base', 'parent');
    collection.register('lab', 'first');
    assert.throws(() => collection.register('lab', 'second'), /already registered/, name);
    collection.register('lab', 'second', { replace: true });
    collection.set('lab', 'third');
    assert.equal(collection.get('lab'), 'third');
    collection.set({ lab: 'fourth', other: 'x' });
    assert.equal(collection.get('lab'), 'fourth');
    assert.equal(collection.get('other'), 'x');
    collection.register('base', 'mine');
    assert.equal(collection.get('base'), 'mine');
    assert.equal(parent[name].get('base'), 'parent');
  }
});

test('core-registry-05: subscribe fires once per register and unregister', () => {
  const parent = new UIRegistry();
  const registry = new UIRegistry({ parent });
  const changes = [];
  const stop = registry.panels.subscribe((change) => changes.push(`${change.type}:${change.id}`));
  const remove = registry.panels.register(entry('a', 'A'));
  registry.panels.unregister('a');
  remove();
  parent.panels.register(entry('inherited', 'Inherited'));
  registry.panels.register(entry('inherited', 'Shadow'));
  parent.panels.set(entry('inherited', 'Changed below the shadow'));
  assert.deepEqual(changes, ['register:a', 'unregister:a', 'register:inherited', 'register:inherited']);
  stop();
  registry.panels.register(entry('b', 'B'));
  assert.equal(changes.length, 4);
});

test('core-registry-02: unregistering an inherited entry hides it for that registry only', () => {
  const parent = new UIRegistry();
  parent.panels.register(entry('scene', 'Scene'));
  parent.panels.register(entry('data', 'Data'));
  const one = new UIRegistry({ parent });
  const two = new UIRegistry({ parent });
  assert.equal(one.panels.unregister('scene'), true);
  assert.equal(one.panels.has('scene'), false);
  assert.equal(one.panels.get('scene'), undefined);
  assert.deepEqual(one.panels.ids(), ['data']);
  assert.equal(two.panels.has('scene'), true);
  assert.equal(parent.panels.has('scene'), true);
  assert.equal(one.panels.unregister('scene'), false);
  one.panels.register(entry('scene', 'Back'));
  assert.equal(one.panels.get('scene').name, 'Back');
});

test('core-registry-01: an entry of one registry is not seen by a sibling', () => {
  const one = new UIRegistry({ parent: defaultRegistry });
  const two = new UIRegistry({ parent: defaultRegistry });
  one.panels.register(entry('lab.counts', 'Counts'));
  assert.equal(two.panels.has('lab.counts'), false);
  assert.equal(defaultRegistry.panels.has('lab.counts'), false);
});

test('a collection takes another parent: its own entries stay, the inherited ones change, and its subscribers hear it once', () => {
  const first = new UIRegistry();
  const second = new UIRegistry();
  first.commands.register({ id: 'lab.one', label: 'One', run() {} });
  second.commands.register({ id: 'lab.two', label: 'Two', run() {} });
  const own = new UIRegistry({ parent: first }).commands;
  own.register({ id: 'lab.mine', label: 'Mine', run() {} });
  const seen = [];
  const stop = own.subscribe((change) => seen.push([change.type, change.id]));
  assert.deepEqual(own.ids(), ['lab.mine', 'lab.one']);
  own.inherit(second.commands);
  assert.deepEqual(own.ids(), ['lab.mine', 'lab.two']);
  assert.deepEqual(seen.splice(0), [['inherit', '']]);
  // The same parent again changes nothing.
  own.inherit(second.commands);
  assert.deepEqual(seen, []);
  // It follows the new parent and no longer the old one.
  first.commands.register({ id: 'lab.late', label: 'Late', run() {} });
  second.commands.register({ id: 'lab.three', label: 'Three', run() {} });
  second.commands.refresh();
  assert.deepEqual(seen.splice(0), [['register', 'lab.three'], ['refresh', '']]);
  // Without a parent only its own entries are left.
  own.inherit(null);
  assert.deepEqual(own.ids(), ['lab.mine']);
  assert.deepEqual(seen.splice(0), [['inherit', '']]);
  stop();
  // Nobody listens: nothing is told, and the parent is followed again by the next subscriber.
  own.inherit(first.commands);
  assert.deepEqual(own.ids(), ['lab.mine', 'lab.one', 'lab.late']);
  const later = [];
  own.subscribe((change) => later.push(change.id));
  first.commands.unregister('lab.late');
  assert.deepEqual(later, ['lab.late']);
});
