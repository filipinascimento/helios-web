// The panels collection: docs/ui/spec/05_panels.md, sections 7 and 8.1.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UIRegistry, normalizePanelSpec, panelTabs, usablePanelTabs, panelTabHasColumns, resolvePanel, MAIN_TAB,
  clampPanelWidth, normalizePanelDock, normalizePanelState, PANEL_DOCKS, PANEL_WIDTH_RANGE,
} from '../src/ui/index.js';

const render = () => {};

test('a panel specification gets its defaults: short name, group, one tab named after the panel', () => {
  const spec = normalizePanelSpec({ id: 'lab.counts', name: 'Counts', render });
  assert.equal(spec.shortName, 'Counts');
  assert.equal(spec.group, 'View');
  assert.deepEqual(spec.tabs, { [MAIN_TAB]: 'Counts' });
  assert.deepEqual(spec.sections, {});
  assert.deepEqual(spec.requires, []);
  assert.ok(Object.isFrozen(spec));
  assert.deepEqual(panelTabs(spec), [{ id: 'main', label: 'Counts' }]);
  const scene = normalizePanelSpec({
    id: 'scene', name: 'Scene & effects', shortName: 'Scene', group: 'View', icon: 'scene', width: 322,
    tabs: { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' },
    tabIcons: { canvas: 'scene-tab', camera: 'camera' },
    columns: { canvas: true },
    render,
  });
  assert.deepEqual(panelTabs(scene), [{ id: 'canvas', label: 'Scene', icon: 'scene-tab' }, { id: 'camera', label: 'Camera', icon: 'camera' }, { id: 'advanced', label: 'Rendering' }]);
  assert.equal(panelTabHasColumns(scene, 'canvas'), true);
  assert.equal(panelTabHasColumns(scene, 'camera'), false);
  assert.equal(panelTabHasColumns({ ...scene, columns: true }, 'camera'), true);
  assert.equal(panelTabHasColumns(spec, 'main'), false);
});

test('section 8.1: an entry that is not valid throws a TypeError that names the id, the tab or the section', () => {
  const cases = [
    [{ id: 'Scene', name: 'Scene', render }, /"Scene"/],
    [{ id: '9lives', name: 'Nine', render }, /"9lives"/],
    [{ id: 'has space', name: 'Space', render }, /"has space"/],
    [{ name: 'No id', render }, /panel id/],
    [{ id: 'scene', name: '', render }, /"scene" needs a name/],
    [{ id: 'scene', name: '   ', render }, /"scene" needs a name/],
    [{ id: 'scene', name: 'Scene' }, /"scene" needs a view, a render function or a schema/],
    [{ id: 'scene', name: 'Scene', render: 'no' }, /render of the panel "scene"/],
    [{ id: 'scene', name: 'Scene', view: {} }, /view of the panel "scene"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { 'Bad Tab': 'Bad' } }, /"Bad Tab"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { camera: '' } }, /tab "camera"/],
    [{ id: 'scene', name: 'Scene', render, tabs: {} }, /tabs of the panel "scene"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { canvas: 'Scene' }, sections: { shading: { tab: 'canvas' } } }, /section "shading"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { canvas: 'Scene' }, sections: { shading: { name: 'Shading', tab: 'nowhere' } } }, /section "shading".*"nowhere"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { canvas: 'Scene' }, sections: { scene: { name: 'Scene', tab: 'canvas' } } }, /section "scene"/],
    [{ id: 'scene', name: 'Scene', render, tabs: { canvas: 'Scene' }, openTab: 'camera' }, /"camera"/],
    [{ id: 'scene', name: 'Scene', render, width: -3 }, /width of the panel "scene"/],
    [null, /object or a view class/],
  ];
  for (const [spec, message] of cases) {
    assert.throws(() => normalizePanelSpec(spec), (error) => error instanceof TypeError && message.test(error.message), JSON.stringify(spec));
  }
  // The same checks run when the entry is registered, and nothing is stored.
  const registry = new UIRegistry();
  assert.throws(() => registry.panels.register({ id: 'scene', name: 'Scene' }), TypeError);
  assert.equal(registry.panels.has('scene'), false);
  // A schema is content too.
  registry.panels.register({ id: 'lab.settings', name: 'Settings', schema: { id: 'lab.settings', sections: [] } });
  assert.equal(registry.panels.get('lab.settings').tabs.main, 'Settings');
});

test('tabRequires: the capabilities of a tab are checked and kept, and usablePanelTabs lists the tabs a scope can use', () => {
  const render = () => {};
  const tabs = { figure: 'Figure', network: 'Network', workspace: 'Workspace' };
  const spec = normalizePanelSpec({ id: 'lab.export', name: 'Export', tabs, tabIcons: { figure: 'export' }, tabRequires: { network: ['files'], workspace: ['files', 'documents'] }, render });
  assert.deepEqual(spec.tabRequires, { network: ['files'], workspace: ['files', 'documents'] });
  assert.ok(Object.isFrozen(spec.tabRequires) && Object.isFrozen(spec.tabRequires.workspace));
  assert.deepEqual(normalizePanelSpec({ id: 'lab.plain', name: 'Plain', render }).tabRequires, {});
  const scope = (names) => ({ allows: (needs) => needs.every((name) => names.includes(name)) });
  assert.deepEqual(usablePanelTabs(spec, scope(['files', 'documents'])).map((tab) => tab.id), ['figure', 'network', 'workspace']);
  assert.deepEqual(usablePanelTabs(spec, scope(['files'])), [{ id: 'figure', label: 'Figure', icon: 'export' }, { id: 'network', label: 'Network' }]);
  assert.deepEqual(usablePanelTabs(spec, scope([])).map((tab) => tab.id), ['figure']);
  // Without capabilities every tab is listed, as panelTabs lists them.
  assert.deepEqual(usablePanelTabs(spec), panelTabs(spec));
  // A panel keeps a tab: when none can be used, the first stays.
  const gated = normalizePanelSpec({ id: 'lab.gated', name: 'Gated', tabs, tabRequires: { figure: ['x'], network: ['x'], workspace: ['x'] }, render });
  assert.deepEqual(usablePanelTabs(gated, scope([])).map((tab) => tab.id), ['figure']);
  for (const [tabRequires, message] of [
    [['files'], /tab capabilities of the panel "lab.bad"/],
    [{ missing: ['files'] }, /capabilities for the tab "missing"/],
    [{ figure: 'files' }, /capabilities of the tab "figure"/],
    [{ figure: [''] }, /capabilities of the tab "figure"/],
  ]) {
    assert.throws(() => normalizePanelSpec({ id: 'lab.bad', name: 'Bad', tabs, tabRequires, render }), (error) => error instanceof TypeError && message.test(error.message), JSON.stringify(tabRequires));
  }
  // A view class names them with a static member.
  class Gated { static id = 'lab.view'; static title = 'View'; static tabs = { one: 'One', two: 'Two' }; static tabRequires = { two: ['editing'] }; }
  assert.deepEqual(normalizePanelSpec(Gated).tabRequires, { two: ['editing'] });
});

test('a view class registers through its static members', () => {
  class CountsView {
    static id = 'lab.counts';
    static title = 'Counts';
    static shortName = 'Count';
    static group = 'Data';
    static icon = 'analyze';
    static tabs = { all: 'All', hubs: 'Hubs' };
    static sections = { top: { name: 'Top ten', tab: 'hubs' } };
    static columns = { all: true };
    static width = 390;
    static resolveTab(tab) { return tab === 'old' ? 'hubs' : tab; }
  }
  const registry = new UIRegistry();
  registry.panels.register(CountsView);
  const spec = registry.panels.get('lab.counts');
  assert.equal(spec.view, CountsView);
  assert.equal(spec.name, 'Counts');
  assert.equal(spec.shortName, 'Count');
  assert.equal(spec.group, 'Data');
  assert.equal(spec.width, 390);
  assert.deepEqual(Object.keys(spec.tabs), ['all', 'hubs']);
  assert.equal(spec.resolveTab('old'), 'hubs');
  assert.deepEqual(resolvePanel(registry.panels, 'top'), { spec, section: 'top' });
});

test('panels-section-07: a section id is a panel id: it resolves to its owner, and it cannot clash with a panel or another section', () => {
  const parent = new UIRegistry();
  const registry = new UIRegistry({ parent });
  parent.panels.register({
    id: 'scene', name: 'Scene & effects', render,
    tabs: { canvas: 'Scene', camera: 'Camera' },
    sections: { shading: { name: 'Shading', tab: 'canvas' }, camera: { name: 'Camera', tab: 'camera' } },
  });
  registry.panels.register({ id: 'data', name: 'Network data', render });
  const scene = registry.panels.get('scene');
  assert.deepEqual(resolvePanel(registry.panels, 'scene'), { spec: scene, section: null });
  assert.deepEqual(resolvePanel(registry.panels, 'shading'), { spec: scene, section: 'shading' });
  assert.deepEqual(resolvePanel(registry.panels, 'camera'), { spec: scene, section: 'camera' });
  assert.equal(resolvePanel(registry.panels, 'nothing'), null);
  assert.equal(resolvePanel(null, 'scene'), null);
  // A panel with the id of a section.
  assert.throws(() => registry.panels.register({ id: 'shading', name: 'Shading', render }), (error) => error instanceof TypeError && /"shading"/.test(error.message) && /"scene"/.test(error.message));
  // A section with the id of a panel.
  assert.throws(() => registry.panels.register({ id: 'lab', name: 'Lab', render, sections: { data: { name: 'Data', tab: 'main' } } }), (error) => error instanceof TypeError && /"data"/.test(error.message));
  // A section that another panel has.
  assert.throws(() => registry.panels.register({ id: 'lab', name: 'Lab', render, sections: { camera: { name: 'Camera', tab: 'main' } } }), (error) => error instanceof TypeError && /"camera"/.test(error.message));
  assert.equal(registry.panels.has('lab'), false);
  // Replacing a panel keeps its own sections without a clash.
  registry.panels.register({ id: 'scene', name: 'My scene', render, sections: { shading: { name: 'Shading', tab: 'main' } } });
  assert.equal(resolvePanel(registry.panels, 'shading').spec.name, 'My scene');
  assert.equal(resolvePanel(parent.panels, 'shading').spec.name, 'Scene & effects');
});

test('panels-state-02: the 0.12 shape of a saved panel gives a floating panel at that position', () => {
  assert.deepEqual(normalizePanelState({ position: { x: 40, y: 80 }, dock: 'free', width: 900, collapsed: true }),
    { dock: 'float', width: 650, x: 40, y: 80, collapsed: true });
  // lastFreePosition is read when there is no position.
  assert.deepEqual(normalizePanelState({ lastFreePosition: { x: 5, y: 6 }, dock: 'left', width: 300, collapsed: false }),
    { dock: 'left', width: 300, x: 5, y: 6, collapsed: false });
  // The shape of section 9 passes through; unknown fields and values that are not valid are left out.
  const state = { key: 'scene', tab: 'camera', dock: 'bottom', pinned: true, width: 322, x: 10, y: 20, height: 240, collapsed: false };
  assert.deepEqual(normalizePanelState(state), state);
  assert.deepEqual(normalizePanelState({ key: '', tab: 7, dock: 'middle', pinned: 'yes', width: -4, x: 3, height: 'tall', collapsed: 1, junk: true }), {});
  assert.deepEqual(normalizePanelState({ tab: null, height: null }), { tab: null, height: null });
  assert.deepEqual(normalizePanelState(null), {});
  assert.deepEqual(normalizePanelState('left'), {});
});

test('panels-panel-07: a width is limited to 240 to 650 pixels, and a dock is one of the known docks', () => {
  assert.deepEqual(PANEL_WIDTH_RANGE, { min: 240, max: 650 });
  assert.equal(clampPanelWidth(100), 240);
  assert.equal(clampPanelWidth(900), 650);
  assert.equal(clampPanelWidth(321.6), 322);
  assert.deepEqual([...PANEL_DOCKS], ['left', 'right', 'top', 'bottom', 'float', 'sheet', 'external']);
  assert.equal(normalizePanelDock('free'), 'float');
  assert.equal(normalizePanelDock('bottom'), 'bottom');
  assert.equal(normalizePanelDock('middle'), null);
  assert.equal(normalizePanelDock(undefined), null);
});
