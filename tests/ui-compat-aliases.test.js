// The panel names and ids of 0.12 and of the design mockup: docs/ui/spec/14_compatibility.md, section 6.2.
// Each resolves, through the aliases of the arrangement model and the views' resolveTab, to the panel, section or
// tab of its row, with the built-in views registered as they are in a workspace.
import assert from 'node:assert/strict';
import test from 'node:test';

import { HeliosUIPanelName } from '../src/apiValues.js';
import {
  ArrangementModel, HeliosInspectView, HeliosWorkspaceView, PANEL_ID_ALIASES, PANEL_TAB_ALIASES,
  UIRegistry, registerBuiltinViews,
} from '../src/ui/index.js';

// The table of section 6.2: the name, its kind, the id (panel or section) it opens, and the tab that panel is asked for.
const NAMES = [
  ['demo', '0.12', 'scene', null],
  ['scene', '0.12', 'scene', null],
  ['data', '0.12', 'data', null],
  ['mappers', '0.12', 'mapping', null],
  ['legends', '0.12', 'legends', null],
  ['layout', '0.12', 'layout', null],
  ['camera', '0.12', 'camera', null],
  ['filter', '0.12', 'filters', null],
  ['filters', '0.12', 'filters', null],
  ['selection', '0.12', 'inspect', 'select'],
  ['inspector', '0.12', 'inspect', 'inspect'],
  ['metrics', '0.12', 'analyze', null],
  ['debug', '0.12', 'workspace', 'debug'],
  ['explore', 'mockup', 'inspect', null],
  ['style', 'mockup', 'mapping', null],
  ['motion', 'mockup', 'layout', null],
  ['output', 'mockup', 'export', null],
  ['home', 'mockup', 'workspace', null],
  ['documents', 'mockup', 'workspace', null],
];

// The panel ids 0.12 gave its panels (src/ui/HeliosUI.js and src/ui/panels/*.js at 489f14a), as its saved state
// and its sessions hold them.
const IDS = [
  ['helios-ui-demo', 'scene', null],
  ['helios-ui-data', 'data', null],
  ['helios-ui-mappers', 'mapping', null],
  ['helios-ui-layout', 'layout', null],
  ['helios-ui-legends', 'legends', null],
  ['helios-ui-camera', 'camera', null],
  ['helios-ui-selection', 'inspect', 'select'],
  ['helios-ui-inspector', 'inspect', 'inspect'],
  ['helios-ui-filter', 'filters', null],
  ['helios-ui-metrics', 'analyze', null],
  ['helios-ui-debug', 'workspace', 'debug'],
];

const sectionOwner = { legends: 'mapping', camera: 'scene', filters: 'inspect' };

function builtinModel() {
  const registry = registerBuiltinViews(new UIRegistry());
  return { registry, model: new ArrangementModel({ panels: registry.panels }) };
}

// The tab a name asks of its panel: what the workspace does in `open(id)` when no tab is given.
const tabOf = (model, name) => (Object.hasOwn(PANEL_TAB_ALIASES, name) && model.resolveKey(name) !== name ? PANEL_TAB_ALIASES[name] : null);

test('every panel name of 14 section 6.2 resolves to the panel or section, and the tab, of its row', () => {
  const { registry, model } = builtinModel();
  for (const [name, , id, tab] of NAMES) {
    assert.equal(model.resolveKey(name), id, name);
    assert.equal(tabOf(model, name), tab, `the tab of ${name}`);
    // What it resolves to is registered: a panel, or a section of one.
    if (sectionOwner[id]) assert.ok(Object.hasOwn(registry.panels.get(sectionOwner[id]).sections, id), `${id} is a section of ${sectionOwner[id]}`);
    else assert.ok(registry.panels.has(id), `${id} is a panel`);
  }
  // Every value of the deprecated constant is a name of the table.
  assert.deepEqual(Object.values(HeliosUIPanelName).filter((name) => !NAMES.some(([listed]) => listed === name)), []);
  assert.equal(Object.values(HeliosUIPanelName).length, 13);
});

test('every panel id of 0.12 resolves to the panel or section, and the tab, it became', () => {
  const { model } = builtinModel();
  for (const [key, id, tab] of IDS) {
    assert.equal(PANEL_ID_ALIASES[key], id, key);
    assert.equal(model.resolveKey(key), id, key);
    assert.equal(tabOf(model, key), tab, `the tab of ${key}`);
  }
});

test('the tabs a 0.12 name asks for are tabs the view shows, and the 0.12 tab names are mapped by resolveTab', () => {
  const { registry } = builtinModel();
  for (const [name, , id, tab] of [...NAMES, ...IDS.map(([key, target, asked]) => [key, '0.12', target, asked])]) {
    if (!tab) continue;
    const spec = registry.panels.get(id);
    const resolved = spec.resolveTab ? spec.resolveTab(tab, {}) : tab;
    assert.ok(Object.hasOwn(spec.tabs, resolved), `${name}: ${id} has the tab ${resolved}`);
  }
  // The names of section 6.1 ("the inspect view at the tab selection / inspector") as tab ids of the view.
  assert.deepEqual(['selection', 'inspector', 'select', 'inspect', 'filter', 'states', 'other'].map((tab) => HeliosInspectView.resolveTab(tab)),
    ['select', 'inspect', 'select', 'inspect', 'filter', 'states', 'other']);
  assert.equal(HeliosWorkspaceView.resolveTab('debug', {}), 'history');
});

test('an alias is used only while its own id is not registered and its target is', () => {
  const { registry, model } = builtinModel();
  // A host's own panel under a 0.12 name is that panel.
  registry.panels.register({ id: 'metrics', name: 'Lab metrics', render: () => {} });
  assert.equal(model.resolveKey('metrics'), 'metrics');
  assert.equal(tabOf(model, 'metrics'), null);
  // Without the target the name stays itself (and a saved state keeps it pending).
  registry.panels.unregister('mapping');
  assert.equal(model.resolveKey('mappers'), 'mappers');
  assert.equal(model.resolveKey('helios-ui-mappers'), 'helios-ui-mappers');
  // The section of a panel that is gone is gone too.
  assert.equal(model.resolveKey('helios-ui-legends'), 'helios-ui-legends');
  // A model without a registry takes every id as it is.
  const bare = new ArrangementModel();
  assert.equal(bare.resolveKey('helios-ui-selection'), 'helios-ui-selection');
});

test('opening by a 0.12 name opens the panel it became; the tab of a name that is a tab is the tab the workspace asks for', () => {
  const { model } = builtinModel();
  assert.equal(model.open('mappers', { pin: true }), true);
  assert.equal(model.open('helios-ui-legends', { dock: 'left', pin: true }), true);
  assert.equal(model.open('selection', { tab: tabOf(model, 'selection'), pin: true }), true);
  assert.deepEqual([model.keys('right'), model.keys('left')], [['mapping', 'inspect'], ['legends']]);
  assert.equal(model.panel('inspect').tab, 'select');
  // The second 0.12 name of the same panel shows its own tab in the same panel.
  model.open('helios-ui-inspector', { tab: tabOf(model, 'helios-ui-inspector') });
  assert.deepEqual([model.openKeys().filter((key) => key === 'inspect').length, model.panel('inspect').tab], [1, 'inspect']);
  assert.equal(model.isOpen('helios-ui-selection'), true);
});
