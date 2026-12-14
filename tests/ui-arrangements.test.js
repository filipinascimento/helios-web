// Named arrangements: docs/ui/spec/07_docks_and_arrangement.md, section 9.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ARRANGEMENT_PLACES, ArrangementModel, BUILTIN_ARRANGEMENTS, UIRegistry,
  checkArrangementPanels, normalizeArrangementSpec, registerBuiltinArrangements, registerBuiltins, resolveArrangement,
} from '../src/ui/index.js';

const render = () => {};

function registryWithPanels() {
  const registry = registerBuiltins(new UIRegistry());
  for (const [id, name, more] of [
    ['workspace', 'Workspace', {}],
    ['data', 'Network data', { width: 390, tabs: { network: 'Network', nodes: 'Nodes' } }],
    ['inspect', 'Inspect & select', { tabs: { inspect: 'Inspector', filter: 'Filters' }, sections: { filters: { name: 'Filters', tab: 'filter' } } }],
    ['mapping', 'Mapping & style', { width: 390, tabs: { nodes: 'Nodes', edges: 'Edges' } }],
    ['export', 'Export', { tabs: { figure: 'Figure', data: 'Data' } }],
  ]) registry.panels.register({ id, name, render, ...more });
  return registry;
}

test('docks-arrangements-04: each row of the built-in table is what the registry gives for its id', () => {
  // The table of section 9: id, name, caption, and "key · tab · dock (width)" for each panel.
  const table = [
    ['explore', 'Explore', 'Mapping and style', [['mapping', 'nodes', 'right']]],
    ['inspect-data', 'Inspect data', 'Table and inspector', [['data', 'nodes', 'bottom', 560], ['inspect', 'inspect', 'right']]],
    ['design-figure', 'Design a figure', 'Mapping and figure preview', [['mapping', 'nodes', 'left', 390], ['export', 'figure', 'right']]],
    // docs/ui/spec/14_compatibility.md, section 2: the standard set of 0.12.
    ['classic', 'Classic', 'Every setting in two side docks', [
      ['scene', undefined, 'left'], ['data', undefined, 'left'], ['analyze', undefined, 'left'], ['mapping', undefined, 'left'], ['filters', undefined, 'left'],
      ['layout', undefined, 'right'], ['legends', undefined, 'right'], ['camera', undefined, 'right'], ['inspect', 'select', 'right'],
    ]],
  ];
  const registry = registerBuiltins(new UIRegistry());
  assert.deepEqual(registry.arrangements.ids(), table.map(([id]) => id));
  assert.deepEqual(BUILTIN_ARRANGEMENTS.map((spec) => spec.id), table.map(([id]) => id));
  for (const [id, name, caption, panels] of table) {
    const spec = registry.arrangements.get(id);
    assert.equal(spec.name, name);
    assert.equal(spec.caption, caption);
    assert.deepEqual(spec.panels.map((item) => [item.key, item.tab, item.dock, ...(item.width ? [item.width] : [])]), panels);
    assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.panels) && Object.isFrozen(spec.panels[0]), `${id} is frozen`);
  }
  // Registering the built-ins again keeps what a host put under one of their ids.
  registry.arrangements.set({ id: 'explore', name: 'Erkunden', panels: [{ key: 'workspace', dock: 'left' }] });
  registerBuiltinArrangements(registry);
  assert.equal(registry.arrangements.get('explore').name, 'Erkunden');
  // A child registry inherits them.
  assert.equal(new UIRegistry({ parent: registry }).arrangements.get('design-figure').name, 'Design a figure');
});

test('docks-arrangements-01: an arrangement of two panels pins both and gives the focus to the last', () => {
  const registry = registryWithPanels();
  const model = new ArrangementModel({ panels: registry.panels });
  model.open('workspace');
  model.apply(resolveArrangement(registry, 'inspect-data'));
  assert.deepEqual(model.keys('bottom'), ['data']);
  assert.deepEqual(model.keys('right'), ['inspect']);
  assert.deepEqual(['data', 'inspect'].map((key) => [model.panel(key).pinned, model.panel(key).tab]), [[true, 'nodes'], [true, 'inspect']]);
  assert.equal(model.panel('data').width, 560);
  assert.equal(model.focus, 'inspect');
  // One panel: not pinned.
  model.apply(resolveArrangement(registry, 'explore'));
  assert.deepEqual([model.openKeys(), model.panel('mapping').pinned, model.panel('mapping').tab], [['mapping'], false, 'nodes']);
  // The panels it closed remember where they were.
  assert.equal(model.panel('data').dock, 'bottom');
  assert.equal(model.undo(), true);
  assert.deepEqual(model.openKeys().sort(), ['data', 'inspect']);
});

test('what an arrangement is checked for when it is registered, and what arrange takes', () => {
  assert.deepEqual([...ARRANGEMENT_PLACES], ['left', 'right', 'top', 'bottom', 'float']);
  const registry = registryWithPanels();
  const given = { id: 'lab.compare', name: 'Compare', panels: [{ key: 'data', dock: 'top', tab: 'nodes' }], rowHeights: { top: 240 }, rowEnds: { top: { left: false } } };
  registry.arrangements.register(given);
  const kept = registry.arrangements.get('lab.compare');
  // A frozen copy: what the host changes afterwards is not what is applied.
  given.panels[0].dock = 'bottom';
  assert.deepEqual(kept, { id: 'lab.compare', name: 'Compare', caption: '', panels: [{ key: 'data', dock: 'top', tab: 'nodes' }], rowHeights: { top: 240 }, rowEnds: { top: { left: false } } });
  assert.ok(Object.isFrozen(kept) && Object.isFrozen(kept.rowEnds.top));
  assert.equal(resolveArrangement(registry, 'lab.compare'), kept);
  const model = new ArrangementModel({ panels: registry.panels });
  model.apply(kept);
  assert.deepEqual([model.keys('top'), model.state.rowHeights.top, model.state.rowEnds.top], [['data'], 240, { left: false, right: true }]);

  for (const [value, Type, words] of [
    [null, TypeError, /an arrangement is an object/],
    [{ name: 'No id', panels: [] }, TypeError, /has an id/],
    [{ id: 'a', panels: [] }, TypeError, /"a" has a name/],
    [{ id: 'a', name: 'A', caption: 7, panels: [] }, TypeError, /caption/],
    [{ id: 'a', name: 'A' }, TypeError, /lists its panels/],
    [{ id: 'a', name: 'A', panels: [{ dock: 'left' }] }, TypeError, /has a key/],
    [{ id: 'a', name: 'A', panels: [{ key: 'data', dock: 'middle' }] }, RangeError, /"middle", which is not one of left, right, top, bottom, float/],
    [{ id: 'a', name: 'A', panels: [{ key: 'data', dock: 'left', tab: '' }] }, TypeError, /tab/],
  ]) {
    assert.throws(() => normalizeArrangementSpec(value), (error) => error instanceof Type && words.test(error.message) && error.message.startsWith('Helios UI: '), JSON.stringify(value));
  }
  assert.throws(() => registry.arrangements.register({ id: 'lab.bad', name: 'Bad', panels: 'data' }), TypeError);
  assert.equal(registry.arrangements.has('lab.bad'), false);
  assert.doesNotThrow(() => checkArrangementPanels([]));

  // An ad hoc arrangement needs neither an id nor a name.
  const adhoc = { panels: [{ key: 'mapping', dock: 'left' }] };
  assert.equal(resolveArrangement(registry, adhoc), adhoc);
  assert.throws(() => resolveArrangement(registry, 'lab.missing'), (error) => error instanceof RangeError && /Registered: explore, inspect-data, design-figure, classic, lab\.compare\./.test(error.message));
  assert.throws(() => resolveArrangement(null, 'explore'), (error) => error instanceof RangeError && /Registered: none\./.test(error.message));
  for (const value of [undefined, null, 7, ['explore']]) assert.throws(() => resolveArrangement(registry, value), TypeError);
});

test('a panel that opens beside the others: keepOthers leaves the panels that are not pinned open', () => {
  const registry = registryWithPanels();
  const model = new ArrangementModel({ panels: registry.panels });
  model.open('inspect');
  const changes = [];
  model.subscribe((change) => changes.push([change.operation, [...change.keys]]));
  assert.equal(model.open('filters', { dock: 'left', pin: true, keepOthers: true }), true);
  assert.deepEqual([model.keys('right'), model.keys('left'), model.panel('filters').pinned, model.focus], [['inspect'], ['filters'], true, 'filters']);
  assert.deepEqual(changes, [['open', ['filters']]]);
  // Without it, as before: the panel that is not pinned gives way.
  model.close('filters');
  model.open('mapping');
  assert.deepEqual(model.openKeys(), ['mapping']);
});

test('classic: the standard set of 0.12 in the two side docks, every panel pinned, the inspector at Selection', async () => {
  const { registerBuiltinViews } = await import('../src/ui/index.js');
  const registry = registerBuiltinViews(registerBuiltins(new UIRegistry()));
  const model = new ArrangementModel({ panels: registry.panels });
  model.open('workspace');
  model.apply(resolveArrangement(registry, 'classic'));
  assert.deepEqual(model.keys('left'), ['scene', 'data', 'analyze', 'mapping', 'filters']);
  assert.deepEqual(model.keys('right'), ['layout', 'legends', 'camera', 'inspect']);
  assert.deepEqual([model.keys('top'), model.keys('bottom'), model.keys('float')], [[], [], []]);
  assert.ok(model.openKeys().every((key) => model.panel(key).pinned), 'every panel is pinned');
  assert.equal(model.panel('inspect').tab, 'select');
  assert.equal(model.focus, 'inspect');
  assert.deepEqual(model.state.pending, []);
  // The three sections are panels of their own beside the panels they belong to.
  for (const [section, owner] of [['legends', 'mapping'], ['camera', 'scene'], ['filters', 'inspect']]) {
    assert.ok(Object.hasOwn(registry.panels.get(owner).sections, section), `${section} is a section of ${owner}`);
    assert.equal(model.isOpen(section) && model.isOpen(owner), true);
  }
  // Applied in a workspace without docks, every panel floats.
  const unframed = new ArrangementModel({ panels: registry.panels, framed: false });
  unframed.apply(resolveArrangement(registry, 'classic'));
  assert.equal(unframed.keys('float').length, 9);
});
