// Tools: docs/ui/spec/08_bars_and_tools.md, section 3.
import assert from 'node:assert/strict';
import test from 'node:test';

import { UIRegistry } from '../src/ui/core/registry.js';
import { CommandCollection } from '../src/ui/core/commands.js';
import { normalizeToolSpec, orderTools } from '../src/ui/core/toolSpec.js';

test('bars-tool: a tool is checked when it is registered, and a frozen copy with the members of a tool is kept', () => {
  const run = () => {};
  const label = (helios) => (helios ? 'Hide legends' : 'Show legends');
  const pressed = () => true;
  const given = {
    id: 'lab.legends', group: 'view', order: 25, icon: 'legends', label, pressed, run, watch: ['behaviors.legends.enabled', 'camera:change'],
    requires: ['helios'], exclusive: '', extra: 1,
  };
  const kept = normalizeToolSpec(given);
  assert.deepEqual(kept, { id: 'lab.legends', group: 'view', label, icon: 'legends', order: 25, requires: ['helios'], watch: ['behaviors.legends.enabled', 'camera:change'], pressed, run });
  assert.ok(Object.isFrozen(kept) && Object.isFrozen(kept.watch) && Object.isFrozen(kept.requires));
  assert.notEqual(kept.watch, given.watch);
  // Each way of doing something is enough by itself.
  for (const doing of [{ run }, { command: 'view.fit' }, { menu: () => [] }, { render: () => null }]) {
    assert.equal(normalizeToolSpec({ id: 'a', group: 'view', label: 'A', ...doing }).id, 'a');
  }
  assert.equal(normalizeToolSpec({ id: 'a', group: 'view', label: 'A', text: '2D', menu: () => [], menuOrientation: 'horizontal' }).menuOrientation, 'horizontal');
  for (const [value, words] of [
    [null, /a tool is an object/],
    [{ group: 'view', label: 'A', run }, /has an id/],
    [{ id: 'a', label: 'A', run }, /"a" has a group/],
    [{ id: 'a', group: 'view', run }, /"a" has a label/],
    [{ id: 'a', group: 'view', label: '', run }, /"a" has a label/],
    [{ id: 'a', group: 'view', label: 7, run }, /label of the tool "a" is a string, or a function/],
    [{ id: 'a', group: 'view', label: 'A', icon: 3, run }, /icon of the tool/],
    [{ id: 'a', group: 'view', label: 'A' }, /"a" does nothing: give it run, command, menu or render/],
    [{ id: 'a', group: 'view', label: 'A', run: 'fit' }, /run of the tool "a" is a function/],
    [{ id: 'a', group: 'view', label: 'A', run, pressed: true }, /pressed of the tool "a" is a function/],
    [{ id: 'a', group: 'view', label: 'A', run, order: 'first' }, /order of the tool "a" is a number/],
    [{ id: 'a', group: 'view', label: 'A', run, watch: 'camera:change' }, /watch of the tool "a" is a list of names/],
    [{ id: 'a', group: 'view', label: 'A', run, requires: [3] }, /requires of the tool "a" is a list of names/],
    [{ id: 'a', group: 'view', label: 'A', run, exclusive: true }, /exclusive of the tool "a" is a name/],
    [{ id: 'a', group: 'view', label: 'A', menu: () => [], menuOrientation: 'diagonal' }, /menuOrientation/],
  ]) {
    assert.throws(() => normalizeToolSpec(value), (error) => error instanceof TypeError && words.test(error.message) && error.message.startsWith('Helios UI: '), JSON.stringify(value));
  }
});

test('bars-tool-05: tools are shown group by group, by order and then by registration', () => {
  const registry = new UIRegistry();
  const tool = (id, group, order) => ({ id, group, label: id, run() {}, ...(order === undefined ? {} : { order }) });
  for (const spec of [
    tool('view.zoom-in', 'view', 40), tool('view.fit', 'view', 20), tool('select.pointer', 'select', 40), tool('lab.second', 'view'),
    tool('view.layout', 'view', 30), tool('lab.first', 'lab'), tool('lab.legends', 'view', 25), tool('lab.third', 'view'), tool('select.lasso', 'select', 10),
  ]) registry.tools.register(spec);
  const ids = (options) => orderTools(registry.tools.entries(), options).map((spec) => spec.id);
  // Every tool: the groups in the order they first appear.
  assert.deepEqual(ids(), ['view.fit', 'lab.legends', 'view.layout', 'view.zoom-in', 'lab.second', 'lab.third', 'select.lasso', 'select.pointer', 'lab.first']);
  assert.deepEqual(ids({ groups: ['select', 'view'] }), ['select.lasso', 'select.pointer', 'view.fit', 'lab.legends', 'view.layout', 'view.zoom-in', 'lab.second', 'lab.third']);
  assert.deepEqual(ids({ groups: ['lab', 'nothing'] }), ['lab.first']);
  assert.deepEqual(ids({ ids: ['view.layout', 'lab.missing', 'select.lasso'] }), ['view.layout', 'select.lasso']);
  assert.deepEqual(ids({ groups: [] }), []);
});

test('bars-tool, bars-commands: a registry checks its tools, and its commands are a command collection over the parent\'s', async () => {
  const parent = new UIRegistry();
  const registry = new UIRegistry({ parent });
  assert.throws(() => registry.tools.register({ id: 'lab.nothing', group: 'view', label: 'Nothing' }), /does nothing/);
  assert.equal(registry.tools.has('lab.nothing'), false);
  assert.ok(registry.commands instanceof CommandCollection);
  assert.throws(() => registry.commands.register({ id: 'lab.nothing' }), /has a function run/);
  const ran = [];
  parent.commands.register({ id: 'view.fit', label: 'Fit network', run: () => { ran.push('fit'); } });
  assert.equal(registry.commands.enabled('view.fit'), true);
  assert.equal(await registry.commands.run('view.fit'), true);
  assert.deepEqual(ran, ['fit']);
});
