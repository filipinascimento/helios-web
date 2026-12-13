// The panels collection of a registry: docs/ui/spec/15_extending_and_reuse.md, section 7.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PanelCollection } from '../src/ui/core/panelCollection.js';
import { UIRegistry } from '../src/ui/core/registry.js';

const scene = () => ({
  id: 'scene',
  name: 'Scene & effects',
  shortName: 'Scene',
  width: 322,
  tabs: { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' },
  openTab: 'canvas',
  sections: { shading: { name: 'Shading', tab: 'canvas' }, occlusion: { name: 'Ambient occlusion', tab: 'canvas' }, camera: { name: 'Camera', tab: 'camera' } },
  render() {},
});
const group = (id) => ({ id, render: () => null });

test('the panels of a registry are a PanelCollection, with the methods of every collection', () => {
  const base = new UIRegistry();
  const registry = new UIRegistry({ parent: base });
  assert.ok(registry.panels instanceof PanelCollection);
  base.panels.register(scene());
  assert.equal(registry.panels.get('scene').name, 'Scene & effects');
  assert.deepEqual(registry.panels.ids(), ['scene']);
  // A panel that was not configured is the object that was registered.
  assert.equal(registry.panels.get('scene'), base.panels.get('scene'));
  assert.equal(registry.panels.configuration('scene'), null);
  assert.deepEqual(registry.panels.contributions('scene'), []);
  // The checks of a panel still run.
  assert.throws(() => registry.panels.register({ id: 'shading', name: 'Mine', render() {} }), /already the id of a section of the panel "scene"/);
});

test('extend: contributions are kept by panel and tab, inherited ones first, and leave with the function it returns', () => {
  const base = new UIRegistry();
  const registry = new UIRegistry({ parent: base });
  const other = new UIRegistry({ parent: base });
  base.panels.register(scene());
  const heard = [];
  registry.panels.subscribe((change) => heard.push(`${change.type}:${change.id}`));
  const removeBase = base.panels.extend('scene', { ...group('lab.base'), tab: 'canvas', after: 'shading' });
  const removeFog = registry.panels.extend('scene', { ...group('lab.fog'), tab: 'canvas', before: 'occlusion', requires: ['network'] });
  registry.panels.extend('scene', group('lab.first'));              // no tab: the first tab of the panel
  registry.panels.extend('scene', { ...group('lab.lens'), tab: 'camera' });
  assert.deepEqual(heard, ['extend:scene', 'extend:scene', 'extend:scene', 'extend:scene']);
  assert.deepEqual(registry.panels.contributions('scene', 'canvas').map((entry) => entry.id), ['lab.base', 'lab.fog', 'lab.first']);
  assert.deepEqual(registry.panels.contributions('scene', 'camera').map((entry) => entry.id), ['lab.lens']);
  assert.deepEqual(registry.panels.contributions('scene').map((entry) => entry.id), ['lab.base', 'lab.fog', 'lab.first', 'lab.lens']);
  // One registry only: the other workspace sees what the registry they share has.
  assert.deepEqual(other.panels.contributions('scene', 'canvas').map((entry) => entry.id), ['lab.base']);
  const fog = registry.panels.contributions('scene', 'canvas')[1];
  assert.deepEqual([fog.before, fog.requires, Object.isFrozen(fog)], ['occlusion', ['network'], true]);
  // An own contribution with the id of an inherited one takes its place.
  registry.panels.extend('scene', { ...group('lab.base'), tab: 'camera' });
  assert.deepEqual(registry.panels.contributions('scene', 'canvas').map((entry) => entry.id), ['lab.fog', 'lab.first']);
  assert.deepEqual(registry.panels.contributions('scene', 'camera').map((entry) => entry.id), ['lab.lens', 'lab.base']);
  // Removed, once.
  heard.length = 0;
  removeFog();
  removeFog();
  removeBase();
  assert.deepEqual(heard, ['extend:scene', 'extend:scene']);
  assert.deepEqual(registry.panels.contributions('scene', 'canvas').map((entry) => entry.id), ['lab.first']);
  assert.deepEqual(other.panels.contributions('scene'), []);
  // A panel that is not registered yet can be extended: the contribution waits for it.
  registry.panels.extend('lab.later', group('lab.early'));
  assert.deepEqual(registry.panels.contributions('lab.later', 'main').map((entry) => entry.id), ['lab.early']);
});

test('extend: a contribution is checked', () => {
  const { panels } = new UIRegistry();
  assert.throws(() => panels.extend('', group('a')), /needs the id of a panel/);
  assert.throws(() => panels.extend('scene', null), /is an object/);
  assert.throws(() => panels.extend('scene', { render() {} }), /needs an id/);
  assert.throws(() => panels.extend('scene', { id: 'lab.fog' }), /"lab.fog" to the panel "scene" needs a render function/);
  assert.throws(() => panels.extend('scene', { ...group('lab.fog'), after: 3 }), /"after" of the contribution "lab.fog"/);
  panels.extend('scene', group('lab.fog'));
  assert.throws(() => panels.extend('scene', group('lab.fog')), /already has a contribution "lab.fog"/);
});

test('views-view-06: configure hides and orders tabs, hides groups, renames and resizes, in one registry only', () => {
  const base = new UIRegistry();
  const registry = new UIRegistry({ parent: base });
  const other = new UIRegistry({ parent: base });
  base.panels.register(scene());
  const original = base.panels.get('scene');
  const heard = [];
  registry.panels.subscribe((change) => heard.push(`${change.type}:${change.id}`));
  const undo = registry.panels.configure('scene', {
    hiddenTabs: ['advanced'],
    hiddenGroups: ['occlusion'],
    tabOrder: ['camera', 'canvas'],
    width: 360,
    name: 'Look',
  });
  assert.deepEqual(heard, ['configure:scene']);
  const spec = registry.panels.get('scene');
  assert.deepEqual(Object.keys(spec.tabs), ['camera', 'canvas']);
  assert.deepEqual(Object.keys(spec.sections), ['shading', 'camera']);
  assert.deepEqual([spec.name, spec.shortName, spec.width, spec.openTab, spec.hiddenGroups], ['Look', 'Scene', 360, 'canvas', ['occlusion']]);
  assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.tabs));
  // The same object each time, so that what reads it sees no change where there is none.
  assert.equal(registry.panels.get('scene'), spec);
  assert.equal(registry.panels.list()[0], spec);
  assert.equal(registry.panels.entries()[0][1], spec);
  // The registered panel and the other workspace are untouched.
  assert.equal(base.panels.get('scene'), original);
  assert.equal(other.panels.get('scene'), original);
  assert.deepEqual(Object.keys(original.tabs), ['canvas', 'camera', 'advanced']);
  assert.deepEqual(registry.panels.configuration('scene'), { hiddenTabs: ['advanced'], hiddenGroups: ['occlusion'], tabOrder: ['camera', 'canvas'], width: 360, name: 'Look' });
  assert.equal(other.panels.configuration('scene'), null);

  // A second configuration adds to the first: lists are joined, the rest is replaced.
  const undoSecond = registry.panels.configure('scene', { hiddenGroups: ['shading'], width: 300, shortName: 'Lk' });
  const second = registry.panels.get('scene');
  assert.notEqual(second, spec);
  assert.deepEqual([second.width, second.shortName, second.hiddenGroups, Object.keys(second.sections)], [300, 'Lk', ['occlusion', 'shading'], ['camera']]);
  undoSecond();
  assert.deepEqual(registry.panels.get('scene').hiddenGroups, ['occlusion']);
  undo();
  undo();
  assert.equal(registry.panels.get('scene'), original);
  assert.equal(registry.panels.configuration('scene'), null);
  assert.deepEqual(heard, ['configure:scene', 'configure:scene', 'configure:scene', 'configure:scene']);
});

test('configure: what a parent registry configured is under what a workspace configures; a panel keeps a tab', () => {
  const base = new UIRegistry();
  const registry = new UIRegistry({ parent: base });
  base.panels.register(scene());
  base.panels.configure('scene', { hiddenTabs: ['advanced'], name: 'Scene' });
  registry.panels.configure('scene', { hiddenTabs: ['camera'], hiddenGroups: ['shading'] });
  const spec = registry.panels.get('scene');
  assert.deepEqual([Object.keys(spec.tabs), spec.name, spec.shortName, spec.hiddenGroups], [['canvas'], 'Scene', 'Scene', ['shading']]);
  assert.deepEqual(registry.panels.configuration('scene'), { hiddenTabs: ['advanced', 'camera'], name: 'Scene', hiddenGroups: ['shading'] });
  // Every tab hidden: the first stays. The tab a panel opens at follows.
  registry.panels.configure('scene', { hiddenTabs: ['canvas'] });
  const last = registry.panels.get('scene');
  assert.deepEqual([Object.keys(last.tabs), last.openTab], [['canvas'], 'canvas']);
  // A name that was also the rail label changes both.
  base.panels.register({ id: 'lab.one', name: 'One', render() {} });
  registry.panels.configure('lab.one', { name: 'Uno' });
  assert.deepEqual([registry.panels.get('lab.one').name, registry.panels.get('lab.one').shortName], ['Uno', 'Uno']);
  // Configured before it is registered.
  registry.panels.configure('lab.later', { width: 500 });
  registry.panels.register({ id: 'lab.later', name: 'Later', render() {} });
  assert.equal(registry.panels.get('lab.later').width, 500);
  // The panel is replaced: the configuration applies to the new one.
  registry.panels.set({ id: 'lab.later', name: 'Later still', render() {} });
  assert.deepEqual([registry.panels.get('lab.later').name, registry.panels.get('lab.later').width], ['Later still', 500]);
});

test('configure: the options are checked', () => {
  const { panels } = new UIRegistry();
  assert.throws(() => panels.configure('', {}), /needs the id of a panel/);
  assert.throws(() => panels.configure('scene', null), /is an object/);
  assert.throws(() => panels.configure('scene', { hiddenTabs: 'advanced' }), /"hiddenTabs" in the configuration of the panel "scene" is a list of ids/);
  assert.throws(() => panels.configure('scene', { tabOrder: [1] }), /"tabOrder"/);
  assert.throws(() => panels.configure('scene', { width: -3 }), /"width"/);
  assert.throws(() => panels.configure('scene', { name: ' ' }), /"name"/);
});
