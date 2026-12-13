// The deprecated 0.12 surface of HeliosUI, the parts that run without a page:
// docs/ui/spec/14_compatibility.md, sections 5, 6.2, 8 and 11, and
// docs/ui/spec/07_docks_and_arrangement.md, section 13 (docks-compat-02).
// Run with HeliosUI.deprecations = 'warn' and a spy on console.warn.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ArrangementModel, HeliosUI, UIRegistry } from '../src/ui/index.js';
import { ALL_PANELS, LEGACY_PANEL_NAMES, legacyPanelKey, legacyPanelList, legacyPanelName } from '../src/ui/compat/names.js';
import { restoreState, serializeState } from '../src/ui/compat/state.js';
import { MIGRATION_URL } from '../src/ui/compat/deprecate.js';

// Collects what console.warn is given while `run` runs.
function spyWarnings(run) {
  const seen = [];
  const original = console.warn;
  console.warn = (...args) => { seen.push(args.map(String).join(' ')); };
  try {
    run();
  } finally {
    console.warn = original;
  }
  return seen;
}

// --- tests/ui-attributes.test.js, lines 45 to 140, against the new class ---------------

test('compat-api-05 (Node half): accessor bindings write explicit persistence keys without an initial write', () => {
  HeliosUI.deprecations = 'warn';
  const registered = [];
  const writes = [];
  const helios = {
    _nodeSizeScale: 1,
    nodeSizeScale(value) {
      if (arguments.length > 0) this._nodeSizeScale = value;
      return this._nodeSizeScale;
    },
    uiBindingInfo(name) {
      assert.equal(name, 'nodeSizeScale');
      return { type: 'number', defaultValue: 1 };
    },
    on() {
      return () => {};
    },
    states: {
      register(owner, prefix, entries) {
        for (const [path, entry] of Object.entries(entries)) registered.push({ owner, prefix, path, entry });
        return () => {};
      },
      set(path, value, options) {
        writes.push({ path, value, options });
      },
      status() {
        return { hasOverride: false };
      },
      entry() {
        return null;
      },
    },
  };
  const ui = Object.create(HeliosUI.prototype);
  ui.helios = helios;
  ui._boundAttributesById = new Map();
  ui._controlCleanups = new Set();
  ui._heliosBindingUnsubscribe = null;
  ui._stateAccessorBindings = new WeakSet();

  let attribute;
  const warnings = spyWarnings(() => { attribute = ui.bindHeliosAccessor('nodeSizeScale', { persistenceDebounceMs: 0 }); });

  assert.equal(registered.at(-1).path, 'appearance.nodeStyle.sizeScale');
  assert.equal(registered.at(-1).entry.scope, 'network');
  assert.deepEqual(writes, []);

  attribute.write(2);

  assert.deepEqual(writes, [{
    path: 'appearance.nodeStyle.sizeScale',
    value: 2,
    options: {
      scope: 'network',
      source: 'ui',
      reason: 'control',
      autosave: undefined,
      applyBinding: false,
      debounceMs: 0,
      journal: false,
    },
  }]);
  assert.equal(helios.nodeSizeScale(), 2);
  // The attribute is the 0.12 class, kept in the fields the 0.12 class used.
  assert.equal(ui._boundAttributesById.get('helios.nodeSizeScale'), attribute);
  assert.deepEqual([attribute.id, attribute.label, attribute.type], ['helios.nodeSizeScale', 'Node Size Scale', 'number']);
  // compat-layer-02: one notice, which names the replacement.
  assert.equal(warnings.length <= 1, true);
  if (warnings.length) {
    assert.match(warnings[0], /^\[helios-web\] ui\.bindHeliosAccessor\(\) is deprecated and will be removed in 1\.0\. Use the settings key of the accessor/);
    assert.ok(warnings[0].endsWith(`See ${MIGRATION_URL}`));
  }
});

test('compat-api-05 (Node half): control registration does not rebaseline restored overrides', () => {
  HeliosUI.deprecations = 'warn';
  const registered = [];
  const helios = {
    states: {
      status(path) {
        assert.equal(path, 'layout.layoutType');
        return { hasOverride: true };
      },
      get() {
        return 'restored-layout';
      },
      entry() {
        return null;
      },
      register(owner, prefix, entries) {
        for (const [path, entry] of Object.entries(entries)) registered.push({ owner, prefix, path, entry });
        return () => {};
      },
    },
  };
  const ui = Object.create(HeliosUI.prototype);
  ui.helios = helios;

  spyWarnings(() => ui.registerStateControl('layout.layoutType', { scope: 'network', defaultValue: 'gpu-force' }));

  assert.equal(registered.at(-1).path, 'layout.layoutType');
  assert.equal(registered.at(-1).entry.default, 'restored-layout');
  assert.equal(registered.at(-1).entry.scope, 'network');
});

test('an accessor that has a setting is bound to the setting: reads and writes go through the state manager', () => {
  HeliosUI.deprecations = 'silent';
  const values = new Map([['appearance.nodeStyle.sizeScale', 1.5]]);   // the state manager reads an alias as its key
  const writes = [];
  const subscribers = [];
  const helios = {
    nodeSizeScale() { return 7; },
    states: {
      entry(path) {
        return path === 'appearance.nodeStyle.sizeScale' ? { key: 'behaviors.appearance.nodeSizeScale', type: 'number', default: 1, ui: { label: 'Node scale', sliderMin: 0, sliderMax: 3, step: 0.01 } } : null;
      },
      get(path, fallback) { return values.has(path) ? values.get(path) : fallback; },
      set(path, value, options) { writes.push({ path, value, source: options.source }); values.set(path, value); },
      subscribe(path, listener) { subscribers.push({ path, listener }); return () => {}; },
    },
  };
  const ui = Object.create(HeliosUI.prototype);
  ui.helios = helios;
  const attribute = ui.bindHeliosAccessor('nodeSizeScale');
  assert.equal(attribute.id, 'helios.nodeSizeScale');
  assert.equal(attribute.label, 'Node scale');
  assert.deepEqual(attribute.recommendedRange, { min: 0, max: 3 });
  assert.equal(attribute.value(), 1.5);
  const seen = [];
  attribute.subscribe((value) => seen.push(value), { immediate: false });
  attribute.write(2);
  assert.deepEqual(writes, [{ path: 'appearance.nodeStyle.sizeScale', value: 2, source: 'ui' }]);
  // A change from elsewhere (the engine) is told; one of the interface's own is not told twice.
  values.set('appearance.nodeStyle.sizeScale', 3);
  subscribers[0].listener(3, { source: 'program' });
  assert.deepEqual(seen, [2, 3]);
  // A behavior accessor without a setting is bound directly and stored under behaviors.<id>.<name>.
  const behavior = { id: 'lab', level(value) { if (arguments.length) this._level = value; return this._level ?? 4; }, on() { return () => {}; } };
  const registered = [];
  helios.states.register = (owner, prefix, entries) => { registered.push(...Object.keys(entries)); return () => {}; };
  const level = ui.bindBehaviorAccessor(behavior, 'level');
  assert.equal(level.value(), 4);
  assert.deepEqual(registered, ['behaviors.lab.level']);
  HeliosUI.deprecations = 'warn';
});

test('compat-layer-02 (state helpers): each name warns once and names its replacement; silent says nothing; throw throws', () => {
  const ui = Object.create(HeliosUI.prototype);
  ui.helios = { states: { register: () => () => {}, entry: () => null, status: () => ({}), set: () => {} } };
  HeliosUI.deprecations = 'warn';
  const warnings = spyWarnings(() => {
    ui.writeStateControl('lab.compat.value', 1);
    ui.writeStateControl('lab.compat.value', 2);
  });
  assert.deepEqual(warnings, [`[helios-web] ui.writeStateControl() is deprecated and will be removed in 1.0. Use ui.settings.set(path, value, options). See ${MIGRATION_URL}`]);
  HeliosUI.deprecations = 'silent';
  assert.deepEqual(spyWarnings(() => ui.registerStateControl('lab.compat.other', {})), []);
  HeliosUI.deprecations = 'throw';
  assert.throws(() => ui.registerStateControl('lab.compat.other', {}), /ui\.registerStateControl\(\) is deprecated and will be removed in 1\.0\. Use helios\.states\.register/);
  HeliosUI.deprecations = 'warn';
});

// --- compat-names-01, the data half ----------------------------------------------------

const EXPECTED_NAMES = {
  demo: ['scene', null, null, '0.12', false],
  scene: ['scene', null, null, '0.12', true],
  data: ['data', null, null, '0.12', true],
  mappers: ['mapping', null, null, '0.12', false],
  legends: ['mapping', 'legends', 'legends', '0.12', true],
  layout: ['layout', null, null, '0.12', true],
  camera: ['scene', 'camera', 'camera', '0.12', true],
  filter: ['inspect', 'filter', 'filters', '0.12', false],
  filters: ['inspect', 'filter', 'filters', '0.12', true],
  selection: ['inspect', 'select', null, '0.12', false],
  inspector: ['inspect', 'inspect', null, '0.12', false],
  metrics: ['analyze', null, null, '0.12', false],
  debug: ['workspace', 'debug', null, '0.12', false],
  explore: ['inspect', null, null, 'mockup', false],
  style: ['mapping', null, null, 'mockup', false],
  motion: ['layout', null, null, 'mockup', false],
  output: ['export', null, null, 'mockup', false],
  home: ['workspace', null, null, 'mockup', false],
  documents: ['workspace', null, null, 'mockup', false],
};

test('compat-names-01 (data): every name of section 6.2 resolves to the panel, section or tab of its row', () => {
  for (const [name, [id, tab, section, kind, current]] of Object.entries(EXPECTED_NAMES)) {
    const entry = legacyPanelName(name);
    assert.deepEqual([entry.id, entry.tab, entry.section, entry.kind, entry.current], [id, tab, section, kind, current], name);
    assert.equal(legacyPanelKey(name), section ?? id, name);
  }
  // `data` makes the Export and Workspace panels available.
  assert.deepEqual(legacyPanelName('data').also, ['export', 'workspace']);
  // The thirteen names of HeliosUIPanelName are all in the table.
  for (const name of ['camera', 'demo', 'scene', 'data', 'layout', 'legends', 'mappers', 'selection', 'inspector', 'metrics', 'filter', 'filters', 'debug']) {
    assert.ok(LEGACY_PANEL_NAMES.some((row) => row.name === name), name);
  }
  // The ids the 0.12 factories gave their panels.
  assert.deepEqual(['helios-ui-selection', 'helios-ui-camera', 'helios-ui-data'].map(legacyPanelKey), ['inspect', 'camera', 'data']);
  assert.equal(legacyPanelName('helios-ui-inspector').tab, 'inspect');
  // An id of this version, or of a host, is not an earlier name.
  assert.equal(legacyPanelName('mapping'), null);
  assert.equal(legacyPanelName('lab.notes'), null);
  assert.equal(legacyPanelKey('lab.notes'), 'lab.notes');
  // Every resolved id is a built-in view.
  const ids = ['workspace', 'data', 'inspect', 'analyze', 'mapping', 'layout', 'scene', 'export'];
  for (const row of LEGACY_PANEL_NAMES) assert.ok(ids.includes(row.id), row.name);
  assert.equal(legacyPanelName('selection').instead, "ui.open('inspect', { tab: 'select' })");
  assert.equal(legacyPanelName('filter').instead, "ui.open('filters')");
});

test('compat-names-01 (data): the option panels, of 0.12 and of this version', () => {
  for (const all of ALL_PANELS) assert.equal(legacyPanelList(all), null);
  assert.equal(legacyPanelList(undefined), null);
  assert.deepEqual(legacyPanelList('camera').map((item) => item.key), ['camera']);
  assert.deepEqual(legacyPanelList(['camera', 'layout', 'legends', 'selection', 'mappers', 'lab.notes', '', 7]).map((item) => [item.name, item.key, item.entry?.kind ?? null]), [
    ['camera', 'camera', '0.12'],
    ['layout', 'layout', '0.12'],
    ['legends', 'legends', '0.12'],
    ['selection', 'inspect', '0.12'],
    ['mappers', 'mapping', '0.12'],
    ['lab.notes', 'lab.notes', null],
  ]);
});

// --- compat-state-03: both shapes --------------------------------------------------------

// The built-in views as a registry knows them: ids, widths and the sections that open as panels.
function builtinPanels() {
  const registry = new UIRegistry();
  const render = () => {};
  const panels = [
    { id: 'workspace', name: 'Workspace', width: 322, tabs: { contents: 'Overview', history: 'History' } },
    { id: 'data', name: 'Network data', width: 390 },
    { id: 'inspect', name: 'Inspect & select', width: 322, tabs: { inspect: 'Inspector', select: 'Selection', filter: 'Filters' }, sections: { filters: { name: 'Filters', tab: 'filter' } } },
    { id: 'analyze', name: 'Analyze', width: 322 },
    { id: 'mapping', name: 'Mapping & style', width: 390, tabs: { nodes: 'Nodes', legends: 'Legends' }, sections: { legends: { name: 'Legends', tab: 'legends' } } },
    { id: 'layout', name: 'Layout', width: 322 },
    { id: 'scene', name: 'Scene & effects', width: 322, tabs: { canvas: 'Scene', camera: 'Camera' }, sections: { camera: { name: 'Camera', tab: 'camera' } } },
    { id: 'export', name: 'Export', width: 322 },
  ];
  for (const panel of panels) registry.panels.register({ render, ...panel });
  return registry.panels;
}

// What compat/state.js asks of an interface: its arrangement, its theme and setTheme.
function fakeInterface() {
  const ui = { arrangement: new ArrangementModel({ panels: builtinPanels() }), theme: 'dark', themes: [] };
  ui.setTheme = (name) => { ui.themes.push(name); ui.theme = name; };
  return ui;
}

// The reader of 0.12.1: HeliosUI.restoreState, PanelManager.restoreState and Panel.restoreState of 489f14a,
// over panels that record what they are told.
function restoreIn012(state, ids) {
  const panels = new Map(ids.map((id) => [id, { id, dock: 'free', position: { x: 0, y: 0 }, lastFreePosition: { x: 0, y: 0 }, width: null, collapsed: false }]));
  const dockLeft = [];
  const dockRight = [];
  const ui = { theme: 'light' };
  const panelRestore = (panel, panelState = {}) => {
    if (!panelState || typeof panelState !== 'object') return;
    if (panelState.lastFreePosition && typeof panelState.lastFreePosition === 'object') {
      panel.lastFreePosition = {
        x: Number.isFinite(panelState.lastFreePosition.x) ? Number(panelState.lastFreePosition.x) : panel.lastFreePosition.x,
        y: Number.isFinite(panelState.lastFreePosition.y) ? Number(panelState.lastFreePosition.y) : panel.lastFreePosition.y,
      };
    }
    if (Number.isFinite(panelState.width)) panel.width = Number(panelState.width);
    if (typeof panelState.dock === 'string' && panelState.dock.trim()) panel.dock = panelState.dock;
    if (panelState.position && typeof panelState.position === 'object') {
      panel.position = {
        x: Number.isFinite(panelState.position.x) ? Number(panelState.position.x) : panel.position.x,
        y: Number.isFinite(panelState.position.y) ? Number(panelState.position.y) : panel.position.y,
      };
    }
    if (Object.prototype.hasOwnProperty.call(panelState, 'collapsed')) panel.collapsed = panelState.collapsed === true;
  };
  // HeliosUI.restoreState
  if (!state || typeof state !== 'object') return { ui, panels, dockLeft, dockRight };
  if (typeof state.theme === 'string' && state.theme) ui.theme = state.theme;
  // PanelManager.restoreState
  const saved = state.panels && typeof state.panels === 'object' ? state.panels : {};
  for (const [id, panelState] of Object.entries(saved)) {
    const panel = panels.get(id);
    if (panel) panelRestore(panel, panelState);
  }
  const leftOrder = Array.isArray(state.dockOrder?.left) ? state.dockOrder.left : [];
  const rightOrder = Array.isArray(state.dockOrder?.right) ? state.dockOrder.right : [];
  for (const id of leftOrder) { const panel = panels.get(id); if (panel && panel.dock !== 'free') dockLeft.push(id); }
  for (const id of rightOrder) { const panel = panels.get(id); if (panel && panel.dock !== 'free') dockRight.push(id); }
  return { ui, panels, dockLeft, dockRight };
}

test('docks-compat-02: the state this version writes restores in the reader of 0.12.1', () => {
  const ui = fakeInterface();
  const model = ui.arrangement;
  model.open('scene', { dock: 'left', pin: true });
  model.open('camera', { dock: 'right', pin: true });
  model.open('inspect', { dock: 'right', pin: true, tab: 'select' });
  model.open('layout', { dock: 'float', pin: true, x: 120, y: 64 });
  model.setCollapsed('inspect', true);
  model.resizeSide('right', 360);
  // A factory made the Selection panel and the Camera panel: the 0.12 part names them by their 0.12 ids.
  const legacy = { inspect: 'helios-ui-selection', camera: 'helios-ui-camera' };
  const state = serializeState(ui, { legacyIdOf: (key) => legacy[key] ?? key });
  assert.equal(state.theme, 'dark');
  assert.equal(state.arrangement.version, 2);
  assert.deepEqual(state.interface, {});
  assert.deepEqual(Object.keys(state.panels), ['scene', 'helios-ui-camera', 'helios-ui-selection', 'layout']);
  assert.deepEqual(state.dockOrder, { left: ['scene'], right: ['helios-ui-camera', 'helios-ui-selection'] });
  assert.deepEqual(state.panels['helios-ui-selection'], { id: 'helios-ui-selection', dock: 'right', position: { x: 0, y: 0 }, lastFreePosition: { x: 0, y: 0 }, width: 360, collapsed: true });
  assert.deepEqual(state.panels.layout, { id: 'layout', dock: 'free', position: { x: 120, y: 64 }, lastFreePosition: { x: 120, y: 64 }, width: 322, collapsed: false });
  // Through JSON, as a session stores it, into the reader of 0.12.1.
  const read = restoreIn012(JSON.parse(JSON.stringify(state)), ['helios-ui-demo', 'helios-ui-camera', 'helios-ui-selection', 'helios-ui-layout']);
  assert.equal(read.ui.theme, 'dark');
  assert.deepEqual(read.dockRight, ['helios-ui-camera', 'helios-ui-selection']);
  assert.deepEqual(read.panels.get('helios-ui-selection'), { id: 'helios-ui-selection', dock: 'right', position: { x: 0, y: 0 }, lastFreePosition: { x: 0, y: 0 }, width: 360, collapsed: true });
  // A panel 0.12 does not have is passed over.
  assert.equal(read.panels.get('helios-ui-demo').dock, 'free');
});

test('compat-state-03: the state object of 0.12.1 restores, and the state of this version restores here', () => {
  const ui = fakeInterface();
  // The 0.12 shape, as 0.12.1 wrote it for the standard panels (positions, corner docks, collapsed flags, widths).
  const old = {
    theme: 'light',
    panels: {
      'helios-ui-data': { id: 'helios-ui-data', dock: 'top-left', position: { x: 16, y: 16 }, lastFreePosition: { x: 16, y: 16 }, width: 340, collapsed: false },
      'helios-ui-demo': { id: 'helios-ui-demo', dock: 'top-left', position: { x: 16, y: 220 }, lastFreePosition: { x: 16, y: 220 }, width: 340, collapsed: false },
      'helios-ui-metrics': { id: 'helios-ui-metrics', dock: 'bottom-left', position: { x: 16, y: 340 }, lastFreePosition: { x: 16, y: 340 }, width: 340, collapsed: true },
      'helios-ui-layout': { id: 'helios-ui-layout', dock: 'top-right', position: { x: 900, y: 16 }, lastFreePosition: { x: 900, y: 16 }, width: 300, collapsed: false },
      'helios-ui-camera': { id: 'helios-ui-camera', dock: 'free', position: { x: 420, y: 90 }, lastFreePosition: { x: 420, y: 90 }, width: 280, collapsed: false },
      'helios-ui-selection': { id: 'helios-ui-selection', dock: 'top-right', position: { x: 900, y: 300 }, lastFreePosition: { x: 900, y: 300 }, width: 300, collapsed: true },
    },
    dockOrder: { left: ['helios-ui-demo', 'helios-ui-data', 'helios-ui-metrics'], right: ['helios-ui-selection', 'helios-ui-layout'] },
    interface: { dockSide: 'left', mode: 'desktop' },
  };
  assert.equal(restoreState(ui, old), true);
  assert.deepEqual(ui.themes, ['light']);
  const model = ui.arrangement;
  assert.deepEqual(model.keys('left'), ['scene', 'data', 'analyze']);
  assert.deepEqual(model.keys('right'), ['inspect', 'layout']);
  assert.deepEqual(model.keys('float'), ['camera']);
  assert.deepEqual([model.panel('camera').x, model.panel('camera').y], [420, 90]);
  assert.equal(model.panel('analyze').collapsed, true);
  assert.equal(model.panel('inspect').collapsed, true);
  // The Selection panel is the Inspect & select panel at its Selection tab.
  assert.equal(model.panel('inspect').tab, 'select');
  assert.equal(model.state.sideWidths.left, 340);
  assert.equal(model.state.sideWidths.right, 300);

  // The state of this version: the arrangement is read, and the 0.12 part beside it is not.
  const written = serializeState(ui);
  const other = fakeInterface();
  assert.equal(restoreState(other, JSON.parse(JSON.stringify(written))), true);
  assert.deepEqual(other.arrangement.snapshot(), model.snapshot());
  assert.deepEqual(other.themes, ['light']);
  // A theme that is shown already is set again, as a restore: it becomes a choice, which the theme read from the
  // page does not replace (tests/rendering-options.spec.js). What is not an object changes nothing.
  assert.equal(restoreState(other, { theme: 'light' }), true);
  assert.deepEqual(other.themes, ['light', 'light']);
  assert.equal(restoreState(other, null), false);
  assert.equal(restoreState(other, 'state'), false);
  // An id the interface gave a panel itself (the `id` option of a factory) is read through keyOf.
  const third = fakeInterface();
  restoreState(third, { panels: { 'lab-mapping': { dock: 'left' } }, dockOrder: { left: ['lab-mapping'] } }, { keyOf: (id) => (id === 'lab-mapping' ? 'mapping' : null) });
  assert.deepEqual(third.arrangement.keys('left'), ['mapping']);
});
