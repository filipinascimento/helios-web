// The arrangement model: docs/ui/spec/07_docks_and_arrangement.md, section 2.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ArrangementModel, ARRANGEMENT_DOCKS, ARRANGEMENT_KEY, ARRANGEMENT_VERSION, MemorySettings, ROW_HEIGHT_MIN, UIRegistry,
  storeArrangement,
} from '../src/ui/index.js';

const render = () => {};

// The built-in panels of docs/ui/spec/05_panels.md, section 8.5: ids, widths and the sections that open as panels.
function builtinPanels(extra = []) {
  const registry = new UIRegistry();
  const panels = [
    { id: 'workspace', name: 'Workspace', width: 322 },
    { id: 'data', name: 'Network data', width: 390 },
    { id: 'inspect', name: 'Inspect & select', width: 322, tabs: { inspect: 'Inspector', filter: 'Filters' }, sections: { filters: { name: 'Filters', tab: 'filter' } } },
    { id: 'analyze', name: 'Analyze', width: 322 },
    { id: 'mapping', name: 'Mapping & style', width: 390 },
    { id: 'layout', name: 'Layout', width: 322 },
    { id: 'scene', name: 'Scene & effects', width: 322, tabs: { canvas: 'Scene', camera: 'Camera' }, sections: { shading: { name: 'Shading', tab: 'canvas' } } },
    { id: 'export', name: 'Export', width: 322 },
    ...extra,
  ];
  for (const panel of panels) registry.panels.register({ render, ...panel });
  return registry.panels;
}

// A model with a listener that records what it is told.
function watched(options) {
  const model = new ArrangementModel(options);
  const changes = [];
  model.subscribe((change) => changes.push({ operation: change.operation, keys: [...change.keys] }));
  return { model, changes, take: () => changes.splice(0) };
}

const DEFAULT_ENDS = { top: { left: true, right: true }, bottom: { left: true, right: true } };

test('a new model is empty, and its state has the shape of version 2', () => {
  const model = new ArrangementModel();
  assert.deepEqual(model.snapshot(), {
    version: ARRANGEMENT_VERSION,
    focus: null,
    docks: { left: [], right: [], top: [], bottom: [], float: [], external: [] },
    panels: {},
    sideWidths: {},
    rowHeights: {},
    rowEnds: DEFAULT_ENDS,
    pending: [],
  });
  assert.deepEqual(Object.keys(model.state.docks), [...ARRANGEMENT_DOCKS]);
  assert.equal(model.focus, null);
  assert.equal(model.canUndo, false);
  assert.throws(() => new ArrangementModel({ defaultDock: 'external' }), RangeError);
});

test('docks-model-01: open, close, move and reorder give the expected state and one change each', () => {
  const { model, take } = watched({ panels: builtinPanels() });

  // open: at the default dock, focused, with the width of its specification.
  assert.equal(model.open('data', { tab: 'nodes', pin: true }), true);
  assert.deepEqual(take(), [{ operation: 'open', keys: ['data'] }]);
  assert.deepEqual(model.state.docks.right, ['data']);
  assert.deepEqual(model.panel('data'), { key: 'data', tab: 'nodes', dock: 'right', pinned: true, width: 390 });
  assert.deepEqual(model.state.sideWidths, { right: 390 });
  assert.equal(model.focus, 'data');
  assert.equal(model.dockOf('data'), 'right');
  assert.equal(model.isOpen('data'), true);

  // open again: only what is given changes; the same again is no change.
  assert.equal(model.open('data', { tab: 'edges' }), true);
  assert.equal(model.panel('data').tab, 'edges');
  assert.equal(model.open('data', { tab: 'edges' }), false);
  assert.deepEqual(take(), [{ operation: 'open', keys: ['data'] }]);

  // open at a dock the caller names, for a panel without a remembered place.
  model.open('layout', { dock: 'top', pin: true });
  model.open('export', { dock: 'float', pin: true, x: 300, y: 120 });
  assert.deepEqual(take().map((change) => change.operation), ['open', 'open']);
  assert.deepEqual(model.keys('top'), ['layout']);
  assert.deepEqual(model.panel('export'), { key: 'export', tab: null, dock: 'float', pinned: true, width: 322, x: 300, y: 120 });

  // move: to another dock, pinned by the gesture.
  model.open('scene', { pin: true });
  take();
  assert.equal(model.move('scene', 'left', { pin: true }), true);
  assert.deepEqual(take(), [{ operation: 'move', keys: ['scene'] }]);
  assert.deepEqual([model.keys('left'), model.keys('right')], [['scene'], ['data']]);
  assert.equal(model.panel('scene').dock, 'left');
  // It opened beside a 390 pixel panel, took that width, and keeps it in the dock it is alone in.
  assert.deepEqual(model.state.sideWidths, { left: 390, right: 390 });

  // move within a dock: before another panel, or last.
  model.open('analyze', { dock: 'left', pin: true });
  model.open('workspace', { dock: 'left', pin: true });
  take();
  assert.deepEqual(model.keys('left'), ['scene', 'analyze', 'workspace']);
  assert.equal(model.move('workspace', 'left', { before: 'scene' }), true);
  assert.deepEqual(model.keys('left'), ['workspace', 'scene', 'analyze']);
  assert.equal(model.move('workspace', 'left', { before: 'scene' }), false, 'it is there already');
  assert.equal(model.move('workspace', 'left'), true, 'without "before": last');
  assert.deepEqual(model.keys('left'), ['scene', 'analyze', 'workspace']);
  assert.deepEqual(take().map((change) => change.operation), ['move', 'move']);

  // move to a window, at a point.
  assert.equal(model.move('analyze', 'float', { x: 40, y: 60 }), true);
  assert.deepEqual(model.keys('float'), ['export', 'analyze']);
  assert.deepEqual([model.panel('analyze').x, model.panel('analyze').y, model.panel('analyze').dock], [40, 60, 'float']);
  take();

  // reorder: one step, and nothing at the end.
  assert.equal(model.reorder('workspace', -1), true);
  assert.deepEqual(model.keys('left'), ['workspace', 'scene']);
  assert.deepEqual(take(), [{ operation: 'reorder', keys: ['workspace', 'scene'] }]);
  assert.equal(model.reorder('workspace', -1), false);
  assert.equal(model.reorder('scene', 1), false);
  assert.deepEqual(take(), []);
  assert.throws(() => model.reorder('scene', 2), RangeError);

  // close: the state stays; the focus goes to the shown panel opened last.
  model.setFocus('scene');
  take();
  assert.equal(model.close('scene'), true);
  assert.deepEqual(take(), [{ operation: 'close', keys: ['scene'] }]);
  assert.equal(model.isOpen('scene'), false);
  assert.equal(model.dockOf('scene'), null);
  assert.deepEqual(model.panel('scene'), { key: 'scene', tab: null, dock: 'left', pinned: true, width: 390 });
  assert.equal(model.focus, 'workspace', 'the one opened last');
  assert.equal(model.close('scene'), false);
  assert.deepEqual(take(), []);

  // A panel that is opened again is where it was, with what it had.
  model.open('scene', { dock: 'bottom' });
  assert.equal(model.dockOf('scene'), 'left', 'the remembered place wins over the one that is offered');
  assert.equal(model.panel('scene').pinned, true);
});

test('docks-model-01: the sizes, the flags, the focus and the row ends', () => {
  const { model, take } = watched({ panels: builtinPanels() });
  model.open('scene', { pin: true });
  model.open('inspect', { pin: true });
  model.open('data', { dock: 'bottom', pin: true });
  model.open('export', { dock: 'float', pin: true });
  model.open('layout', { dock: 'float', pin: true });
  take();

  // resizeSide: the dock and every panel in it.
  assert.equal(model.resizeSide('right', 401.4), true);
  assert.deepEqual(take(), [{ operation: 'resizeSide', keys: ['scene', 'inspect'] }]);
  assert.deepEqual([model.state.sideWidths.right, model.panel('scene').width, model.panel('inspect').width], [401, 401, 401]);
  assert.equal(model.resizeSide('right', 401), false);
  assert.equal(model.resizeSide('right', 9000), true);
  assert.equal(model.state.sideWidths.right, 650);
  assert.equal(model.resizeSide('right', 10), true);
  assert.equal(model.state.sideWidths.right, 240);
  assert.equal(model.resizeSide('left', 300), false, 'a dock without panels has no width');
  assert.deepEqual(model.state.sideWidths, { right: 240 });
  assert.throws(() => model.resizeSide('top', 300), RangeError);
  assert.throws(() => model.resizeSide('left', 'wide'), TypeError);
  take();

  // resizeRow: at least 96; undefined returns to the content.
  assert.equal(model.resizeRow('bottom', 211.6), true);
  assert.deepEqual(take(), [{ operation: 'resizeRow', keys: ['data'] }]);
  assert.deepEqual(model.state.rowHeights, { bottom: 212 });
  assert.equal(model.resizeRow('bottom', 20), true);
  assert.equal(model.state.rowHeights.bottom, ROW_HEIGHT_MIN);
  assert.equal(model.resizeRow('bottom', undefined), true);
  assert.deepEqual(model.state.rowHeights, {});
  assert.equal(model.resizeRow('bottom', undefined), false);
  assert.equal(model.resizeRow('top', 300), true, 'a row keeps a height before a panel is in it');
  assert.throws(() => model.resizeRow('left', 100), RangeError);
  take();

  // resizeWindow and moveWindow: a floating panel only.
  assert.equal(model.resizeWindow('export', { width: 500, height: 300.4 }), true);
  assert.deepEqual(take(), [{ operation: 'resizeWindow', keys: ['export'] }]);
  assert.deepEqual([model.panel('export').width, model.panel('export').height], [500, 300]);
  assert.equal(model.resizeWindow('export', { height: null }), true);
  assert.equal('height' in model.panel('export'), false);
  assert.equal(model.resizeWindow('export', { width: 500 }), false);
  assert.equal(model.resizeWindow('scene', { width: 500 }), false, 'not a window');
  assert.throws(() => model.resizeWindow('export', { height: -4 }), TypeError);
  assert.equal(model.moveWindow('export', 12, 34), true);
  assert.deepEqual([model.panel('export').x, model.panel('export').y], [12, 34]);
  assert.equal(model.moveWindow('export', 12, 34), false);
  assert.equal(model.moveWindow('scene', 1, 2), false);
  assert.throws(() => model.moveWindow('export', NaN, 2), TypeError);
  assert.deepEqual(take().map((change) => change.operation), ['resizeWindow', 'moveWindow']);

  // setPinned, setTab, setCollapsed.
  assert.equal(model.setPinned('scene', false), true);
  assert.equal(model.setPinned('scene', false), false);
  assert.equal(model.setTab('scene', 'camera'), true);
  assert.equal(model.setTab('scene', 'camera'), false);
  assert.equal(model.setCollapsed('scene', true), true);
  assert.equal(model.setCollapsed('scene', true), false);
  assert.deepEqual(model.panel('scene'), { key: 'scene', tab: 'camera', dock: 'right', pinned: false, width: 240, collapsed: true });
  assert.equal(model.setCollapsed('scene', false), true);
  assert.equal('collapsed' in model.panel('scene'), false);
  assert.deepEqual(take(), [
    { operation: 'setPinned', keys: ['scene'] },
    { operation: 'setTab', keys: ['scene'] },
    { operation: 'setCollapsed', keys: ['scene'] },
    { operation: 'setCollapsed', keys: ['scene'] },
  ]);
  assert.equal(model.setPinned('analyze', true), false, 'a panel that is not open');
  assert.throws(() => model.setPinned('scene', 'yes'), TypeError);
  assert.throws(() => model.setTab('scene', ''), TypeError);

  // setFocus: a shown panel; a window comes to the front.
  assert.deepEqual(model.keys('float'), ['export', 'layout']);
  assert.equal(model.setFocus('export'), true);
  assert.deepEqual([model.focus, model.keys('float')], ['export', ['layout', 'export']]);
  assert.equal(model.setFocus('export'), false);
  assert.equal(model.setFocus('scene'), true);
  assert.equal(model.setFocus('analyze'), false, 'not open');
  assert.equal(model.setFocus(null), true);
  assert.equal(model.focus, null);
  assert.deepEqual(take(), [
    { operation: 'setFocus', keys: ['export'] },
    { operation: 'setFocus', keys: ['scene'] },
    { operation: 'setFocus', keys: [] },
  ]);

  // setRowEnd.
  assert.equal(model.setRowEnd('bottom', 'right', false), true);
  assert.deepEqual(model.state.rowEnds, { top: { left: true, right: true }, bottom: { left: true, right: false } });
  assert.equal(model.setRowEnd('bottom', 'right', false), false);
  assert.deepEqual(take(), [{ operation: 'setRowEnd', keys: [] }]);
  assert.throws(() => model.setRowEnd('left', 'right', true), RangeError);
  assert.throws(() => model.setRowEnd('top', 'bottom', true), RangeError);
  assert.throws(() => model.setRowEnd('top', 'left', 1), TypeError);
});

test('docks-model-02: opening a second panel closes an unpinned first one and keeps a pinned one', () => {
  const { model, take } = watched({ panels: builtinPanels() });
  model.open('workspace');
  model.open('scene');
  assert.deepEqual(model.openKeys(), ['scene']);
  assert.deepEqual(take().at(-1), { operation: 'open', keys: ['scene', 'workspace'] });
  assert.equal(model.panel('workspace').dock, 'right', 'the closed panel remembers its place');

  model.setPinned('scene', true);
  model.open('data', { dock: 'bottom' });
  assert.deepEqual(model.openKeys(), ['scene', 'data']);
  model.open('layout', { dock: 'float' });
  assert.deepEqual(model.openKeys(), ['scene', 'layout'], 'the unpinned panel in the row closed');
  // A panel that is open already closes nothing.
  model.open('scene', { tab: 'camera' });
  assert.deepEqual(model.openKeys(), ['scene', 'layout']);
  // A panel the host placed is not closed to make room.
  model.mount('inspect');
  model.open('export');
  assert.deepEqual(model.openKeys(), ['scene', 'export', 'inspect']);
  assert.equal(model.focus, 'export');
});

test('docks-model-03: the panels of a side dock have one width', () => {
  const { model } = watched({ panels: builtinPanels() });
  model.open('scene', { dock: 'right', pin: true });           // 322
  model.open('mapping', { dock: 'left', pin: true });          // 390, alone on the left
  assert.deepEqual(model.state.sideWidths, { left: 390, right: 322 });

  // Into a dock that holds a 322 pixel panel: both are 322.
  model.move('mapping', 'right');
  assert.deepEqual([model.panel('scene').width, model.panel('mapping').width], [322, 322]);
  assert.deepEqual(model.state.sideWidths, { right: 322 }, 'the dock that emptied has no width');

  // Into an empty dock: the dock takes the width of the panel.
  model.open('data', { dock: 'float', pin: true });            // 390
  model.move('data', 'left');
  assert.deepEqual(model.state.sideWidths, { left: 390, right: 322 });
  assert.equal(model.panel('data').width, 390);

  // A panel that leaves a dock keeps the width it had there.
  model.resizeSide('left', 500);
  model.move('data', 'float', { x: 10, y: 10 });
  assert.equal(model.panel('data').width, 500);
  // A panel that opens into a dock with panels takes the width too.
  model.open('layout', { dock: 'right', pin: true });
  assert.equal(model.panel('layout').width, 322);
});

test('docks-model-04: restore(snapshot()) is the identity, with all five places in use', () => {
  const { model } = watched({ panels: builtinPanels() });
  model.open('workspace', { dock: 'left', pin: true, tab: 'contents' });
  model.open('mapping', { dock: 'left', pin: true });
  model.open('scene', { dock: 'right', pin: true, tab: 'camera' });
  model.open('layout', { dock: 'top', pin: true });
  model.open('data', { dock: 'bottom', pin: true });
  model.open('export', { dock: 'float', pin: true, x: 400, y: 90 });
  model.mount('analyze');
  model.open('inspect');
  model.close('inspect');
  model.resizeSide('right', 338);
  model.resizeRow('bottom', 156);
  model.resizeWindow('export', { height: 420 });
  model.setRowEnd('top', 'left', false);
  model.setCollapsed('layout', true);
  model.setFocus('scene');
  const saved = model.snapshot();
  assert.deepEqual(saved.docks, { left: ['workspace', 'mapping'], right: ['scene'], top: ['layout'], bottom: ['data'], float: ['export'], external: ['analyze'] });
  assert.deepEqual(Object.keys(saved.panels).sort(), ['analyze', 'data', 'export', 'inspect', 'layout', 'mapping', 'scene', 'workspace']);

  // The snapshot is a copy: changing it changes nothing in the model.
  saved.docks.left.push('nothing');
  saved.panels.scene.tab = 'changed';
  assert.deepEqual(model.keys('left'), ['workspace', 'mapping']);
  assert.equal(model.panel('scene').tab, 'camera');

  const text = JSON.stringify(model.snapshot());
  const again = new ArrangementModel({ panels: builtinPanels() });
  assert.equal(again.restore(JSON.parse(text)), true);
  assert.deepEqual(again.snapshot(), JSON.parse(text));
  assert.equal(again.dockOf('analyze'), 'external');
  assert.equal(again.isOpen('inspect'), false);
  // And once more in the model that wrote it.
  model.restore(JSON.parse(text));
  assert.deepEqual(model.snapshot(), JSON.parse(text));
  // A value that is not an object changes nothing.
  assert.equal(model.restore(null), false);
  assert.equal(model.restore('left'), false);
  assert.deepEqual(model.snapshot(), JSON.parse(text));
});

test('docks-model-05: a snapshot written by the mockup restores to the same panels, tabs, places, widths, row heights and row ends', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/arrangement-mockup.json', import.meta.url), 'utf8'));
  const written = fixture.arrangement;
  const { model, take } = watched({ panels: builtinPanels() });
  model.restore(written);
  assert.deepEqual(take().map((change) => change.operation), ['restore']);
  // The mockup's ids style, motion, output and explore are mapping, layout, export and inspect.
  const now = { style: 'mapping', motion: 'layout', output: 'export', explore: 'inspect' };
  const id = (key) => now[key] ?? key;

  // The same panels in the same places, in the order they had in the page.
  for (const [place, keys] of Object.entries(fixture.page)) {
    assert.deepEqual(model.keys(place === 'floats' ? 'float' : place), keys.map(id), place);
  }
  for (const panel of written.panels) {
    const state = model.panel(id(panel.key));
    assert.equal(state.tab, panel.tab, panel.key);
    assert.equal(state.dock, panel.dock, panel.key);
    assert.equal(state.pinned, panel.pinned, panel.key);
    assert.equal(state.width, panel.width, panel.key);
  }
  // One width for each side dock.
  for (const side of ['left', 'right']) {
    const first = written.panels.find((panel) => panel.dock === side);
    assert.equal(model.state.sideWidths[side], first.width, side);
  }
  assert.deepEqual(model.state.rowHeights, written.rowHeights);
  assert.deepEqual(model.state.rowEnds, written.rowEnds);
  assert.equal(model.focus, id(written.focus));
  // A panel the mockup had closed is remembered where it was.
  for (const panel of written.placements) {
    assert.equal(model.isOpen(panel.key), false, panel.key);
    assert.deepEqual([model.panel(panel.key).dock, model.panel(panel.key).tab], [panel.dock, panel.tab]);
  }
  // What the mockup kept beside the arrangement is not part of it.
  const saved = model.snapshot();
  assert.equal(saved.version, 2);
  assert.equal('settings' in saved || 'navExpanded' in saved || 'placements' in saved, false);
  // The older field for the height of the bottom row is read.
  const older = new ArrangementModel({ panels: builtinPanels() });
  older.restore({ panels: [{ key: 'data', tab: 'nodes', dock: 'bottom', pinned: true, width: 390 }], bottomHeight: 301 });
  assert.deepEqual(older.state.rowHeights, { bottom: 301 });
  // A dock name the mockup would not know is the right dock, as there.
  older.restore({ panels: [{ key: 'data', dock: 'middle' }] });
  assert.deepEqual(older.keys('right'), ['data']);
});

test('docks-model-06: apply then undo returns the previous state; a second undo does nothing', () => {
  const { model, take } = watched({ panels: builtinPanels() });
  model.open('workspace');
  model.setPinned('workspace', true);
  model.open('scene', { dock: 'left', tab: 'camera' });
  model.resizeRow('bottom', 200);
  const before = model.snapshot();
  take();

  assert.equal(model.apply({
    id: 'inspect-data',
    panels: [{ key: 'data', tab: 'nodes', dock: 'bottom', width: 560 }, { key: 'inspect', tab: 'inspect', dock: 'right' }],
  }), true);
  assert.deepEqual(take(), [{ operation: 'apply', keys: ['scene', 'workspace', 'inspect', 'data'] }]);
  assert.deepEqual(model.state.docks, { left: [], right: ['inspect'], top: [], bottom: ['data'], float: [], external: [] });
  assert.deepEqual(model.panel('data'), { key: 'data', tab: 'nodes', dock: 'bottom', pinned: true, width: 560 });
  assert.equal(model.panel('inspect').pinned, true, 'with more than one panel, each is pinned');
  assert.equal(model.focus, 'inspect', 'the last one');
  assert.deepEqual(model.state.rowHeights, { bottom: 200 }, 'what the arrangement does not name stays');
  // Panels the arrangement closed reopen where they were.
  assert.deepEqual([model.panel('scene').dock, model.panel('scene').tab], ['left', 'camera']);
  assert.equal(model.canUndo, true);

  assert.equal(model.undo(), true);
  assert.deepEqual(model.snapshot(), before);
  assert.deepEqual(take(), [{ operation: 'undo', keys: ['inspect', 'data', 'scene', 'workspace'] }]);
  assert.equal(model.canUndo, false);
  assert.equal(model.undo(), false);
  assert.deepEqual(take(), []);
  assert.deepEqual(model.snapshot(), before);

  // One panel alone is not pinned; a second apply remembers the state before it.
  model.apply({ panels: [{ key: 'workspace', tab: 'contents', dock: 'right' }] });
  assert.equal(model.panel('workspace').pinned, false);
  // The default positions and widths: nothing is remembered.
  model.apply({ panels: [{ key: 'workspace', dock: 'right' }], rowEnds: { top: { left: false } } }, { forget: true });
  assert.deepEqual(Object.keys(model.state.panels), ['workspace']);
  assert.deepEqual(model.state.rowHeights, {});
  assert.deepEqual(model.state.rowEnds, { top: { left: false, right: true }, bottom: { left: true, right: true } });
  model.undo();
  assert.equal(model.panel('scene').dock, 'left', 'undo brings back what the reset forgot');
  // restore() leaves undo as it is; clearUndo() forgets.
  model.apply({ panels: [] });
  assert.deepEqual(model.openKeys(), []);
  assert.equal(model.focus, null);
  model.restore(before);
  assert.equal(model.canUndo, true);
  model.clearUndo();
  assert.equal(model.undo(), false);

  // What an arrangement must be.
  assert.throws(() => model.apply(null), TypeError);
  assert.throws(() => model.apply({}), TypeError);
  assert.throws(() => model.apply({ panels: [{ dock: 'left' }] }), TypeError);
  assert.throws(() => model.apply({ panels: [{ key: 'scene', dock: 'middle' }] }), RangeError);
  assert.deepEqual(model.snapshot(), before, 'an arrangement that is refused changes nothing');
  // A panel that is not registered, or named twice, is skipped; one the host placed stays there.
  model.mount('analyze');
  model.apply({ panels: [{ key: 'lab.none', dock: 'left' }, { key: 'scene', dock: 'top' }, { key: 'scene', dock: 'left' }, { key: 'analyze', dock: 'left' }] });
  assert.deepEqual(model.state.docks, { left: [], right: [], top: ['scene'], bottom: [], float: [], external: ['analyze'] });
  // A whole state is taken as it is, and can be undone too.
  model.apply(before);
  assert.deepEqual(model.snapshot(), { ...before, docks: { ...before.docks } });
  model.undo();
  assert.deepEqual(model.keys('top'), ['scene']);
});

test('docks-model-08: a panel whose id is not registered is kept through restore and snapshot, and opens when it is registered', () => {
  const extension = [{ id: 'lab.counts', name: 'Counts', width: 300 }, { id: 'lab.notes', name: 'Notes' }];
  const withExtension = new ArrangementModel({ panels: builtinPanels(extension) });
  withExtension.open('scene', { pin: true });
  withExtension.open('lab.counts', { dock: 'left', pin: true, tab: 'main' });
  withExtension.open('lab.notes', { dock: 'bottom', pin: true });
  withExtension.open('workspace');
  withExtension.close('workspace');
  const saved = withExtension.snapshot();

  // An installation without the extension: the two panels are not shown, and nothing of them is lost.
  const panels = builtinPanels();
  const { model, take } = watched({ panels });
  model.restore(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(model.openKeys(), ['scene']);
  assert.deepEqual(model.state.pending.map((entry) => [entry.key, entry.dock, entry.pinned]), [['lab.counts', 'left', true], ['lab.notes', 'bottom', true]]);
  assert.equal(model.isOpen('lab.counts'), false);
  assert.throws(() => model.open('lab.counts'), /no panel "lab.counts" is registered/);
  const written = model.snapshot();
  assert.deepEqual(written.pending, [saved.panels['lab.counts'], saved.panels['lab.notes']]);
  // A second round without the extension keeps them still.
  const round = new ArrangementModel({ panels });
  round.restore(JSON.parse(JSON.stringify(written)));
  assert.deepEqual(round.snapshot(), written);

  // The extension registers one panel later: it opens with the state it was saved with.
  take();
  assert.deepEqual(model.adoptPending(), []);
  panels.register({ id: 'lab.counts', name: 'Counts', width: 300, render });
  assert.deepEqual(model.adoptPending(), ['lab.counts']);
  assert.deepEqual(take(), [{ operation: 'adopt', keys: ['lab.counts'] }]);
  assert.deepEqual(model.panel('lab.counts'), saved.panels['lab.counts']);
  assert.deepEqual(model.keys('left'), ['lab.counts']);
  assert.deepEqual(model.state.pending.map((entry) => entry.key), ['lab.notes']);
  assert.equal(model.focus, 'scene', 'a panel that arrives late does not take the focus');

  // With the extension installed from the start, the saved file opens both again.
  const back = new ArrangementModel({ panels: builtinPanels(extension) });
  back.restore(JSON.parse(JSON.stringify(model.snapshot())));
  assert.deepEqual(back.state.docks, saved.docks);
  assert.deepEqual(back.state.pending, []);
  assert.deepEqual(back.panel('lab.notes'), saved.panels['lab.notes']);

  // A closed panel that is not registered keeps its state too, and top-level fields of a newer build survive.
  const newer = { ...saved, panels: { ...saved.panels, 'lab.closed': { key: 'lab.closed', tab: 'b', dock: 'left', pinned: false, width: 300, later: true } }, groups: [{ id: 'g1' }], docks: { ...saved.docks, left: [], bottom: [] } };
  delete newer.panels['lab.counts'];
  delete newer.panels['lab.notes'];
  const old = new ArrangementModel({ panels: builtinPanels() });
  old.restore(JSON.parse(JSON.stringify(newer)));
  const kept = old.snapshot();
  assert.deepEqual(kept.groups, [{ id: 'g1' }]);
  assert.deepEqual(kept.panels['lab.closed'], newer.panels['lab.closed']);
});

test('the shape of 0.12 is read: dock modes, the order of the side docks, free positions', () => {
  const panels = builtinPanels([{ id: 'legend', name: 'Legend' }, { id: 'notes', name: 'Notes' }]);
  const { model } = watched({ panels });
  model.restore({
    theme: 'dark',
    panels: {
      scene: { id: 'scene', dock: 'top-right', position: { x: 900, y: 16 }, lastFreePosition: { x: 40, y: 50 }, width: 300, collapsed: false },
      layout: { id: 'layout', dock: 'right', position: { x: 0, y: 0 }, lastFreePosition: null, width: 360, collapsed: true },
      data: { id: 'data', dock: 'bottom-left', position: { x: 0, y: 0 }, lastFreePosition: null, width: 280, collapsed: false },
      legend: { id: 'legend', dock: 'free', position: { x: 210, y: 140 }, lastFreePosition: { x: 210, y: 140 }, width: 260, collapsed: false },
      notes: { id: 'notes', dock: 'left', position: { x: 0, y: 0 }, lastFreePosition: null, width: 280, collapsed: false },
      'old-panel': { id: 'old-panel', dock: 'right', position: { x: 0, y: 0 }, width: 300, collapsed: false },
    },
    dockOrder: { left: ['notes', 'data'], right: ['layout', 'scene', 'gone'] },
    interface: { mode: 'desktop' },
  });
  assert.deepEqual(model.state.docks, { left: ['notes', 'data'], right: ['layout', 'scene'], top: [], bottom: [], float: ['legend'], external: [] });
  // The width of a side dock is the width of its first panel.
  assert.deepEqual(model.state.sideWidths, { left: 280, right: 360 });
  assert.deepEqual(model.panel('layout'), { key: 'layout', tab: null, dock: 'right', pinned: true, width: 360, x: 0, y: 0, collapsed: true });
  assert.equal(model.panel('scene').width, 360);
  assert.deepEqual(model.panel('legend'), { key: 'legend', tab: null, dock: 'float', pinned: true, width: 260, x: 210, y: 140 });
  // A panel of 0.12 that has no registered id here waits.
  assert.deepEqual(model.state.pending.map((entry) => [entry.key, entry.dock, entry.pinned]), [['old-panel', 'right', true]]);
  const saved = model.snapshot();
  assert.equal('theme' in saved || 'dockOrder' in saved || 'interface' in saved, false);
});

test('earlier ids, sections that open as panels, and arguments that are refused', () => {
  const panels = builtinPanels();
  const { model, take } = watched({ panels });
  // An earlier id names the panel it became.
  model.open('style', { pin: true });
  assert.deepEqual(model.openKeys(), ['mapping']);
  assert.equal(model.isOpen('style'), true);
  assert.equal(model.resolveKey('motion'), 'layout');
  assert.equal(model.resolveKey('lab.none'), 'lab.none');
  // A host that registers the earlier id itself has its own panel.
  panels.register({ id: 'output', name: 'My output', render });
  assert.equal(model.resolveKey('output'), 'output');
  // A section that opens as a panel has a place of its own.
  model.open('shading', { dock: 'left', pin: true });
  assert.equal(model.dockOf('shading'), 'left');
  assert.equal(model.panel('shading').width, 322, 'the width of the panel it belongs to');

  // A panel the host placed: no focus, no place among the shown ones.
  take();
  assert.equal(model.mount('scene', { tab: 'camera' }), true);
  assert.equal(model.mount('scene', { tab: 'camera' }), false);
  assert.deepEqual(take(), [{ operation: 'mount', keys: ['scene'] }]);
  assert.equal(model.dockOf('scene'), 'external');
  assert.equal(model.setFocus('scene'), false);
  assert.equal(model.move('scene', 'right'), true, 'it can be brought into a dock');
  assert.equal(model.mount('scene'), true, 'and placed by the host again');
  assert.equal(model.focus, 'shading');
  assert.equal(model.close('scene'), true);
  assert.equal(model.panel('scene').dock, 'external');
  model.open('scene');
  assert.equal(model.dockOf('scene'), 'right', 'opened by the workspace, it goes to the default dock');

  assert.throws(() => model.open(''), TypeError);
  assert.throws(() => model.open(7), TypeError);
  assert.throws(() => model.open('lab.none'), /no panel "lab.none" is registered/);
  assert.throws(() => model.open('scene', { dock: 'external' }), RangeError);
  assert.throws(() => model.open('scene', { tab: 3 }), TypeError);
  assert.throws(() => model.move('scene', 'sheet'), RangeError);
  assert.throws(() => model.keys('middle'), RangeError);
  assert.equal(model.move('analyze', 'left'), false, 'a panel that is not open is not moved');

  // Without a registry every id is taken.
  const loose = new ArrangementModel();
  loose.open('anything.at-all');
  assert.deepEqual(loose.panel('anything.at-all'), { key: 'anything.at-all', tab: null, dock: 'right', pinned: false, width: 322 });
});

test('a listener that stopped is not called, and one that is added during a change waits for the next', () => {
  const model = new ArrangementModel();
  const calls = [];
  const stop = model.subscribe((change) => {
    calls.push(change.operation);
    assert.equal(change.state, model.state);
  });
  model.open('a');
  stop();
  model.open('b');
  assert.deepEqual(calls, ['open']);
  assert.equal(typeof model.subscribe('not a function'), 'function');
});

test('storage (rule 5): the arrangement is kept in ui.arrangement, written once per turn, and read back when the key changes', () => {
  const settings = new MemorySettings();
  const writes = [];
  const runs = [];
  const model = new ArrangementModel({ panels: builtinPanels() });
  let emptied = 0;
  const binding = storeArrangement(model, settings, { schedule: (run) => runs.push(run), empty: () => { emptied += 1; } });
  const turn = () => { for (const run of runs.splice(0)) run(); };
  settings.subscribe(ARRANGEMENT_KEY, (change) => writes.push(change.value));

  // The key is registered for the workspace, and holds nothing yet: the workspace is asked for its own arrangement.
  assert.deepEqual([settings.entry(ARRANGEMENT_KEY).type, settings.entry(ARRANGEMENT_KEY).scope, settings.get(ARRANGEMENT_KEY)], ['object', 'workspace', null]);
  assert.equal(emptied, 1);

  // Several changes in one turn are one write.
  model.open('scene', { pin: true });
  model.open('data', { dock: 'bottom', pin: true });
  model.resizeSide('right', 400);
  assert.deepEqual([writes.length, runs.length], [0, 1]);
  turn();
  assert.equal(writes.length, 1);
  assert.deepEqual(settings.get(ARRANGEMENT_KEY), model.snapshot());
  // What is stored is a copy.
  model.setTab('scene', 'camera');
  assert.equal(settings.get(ARRANGEMENT_KEY).panels.scene.tab, null);
  turn();
  assert.equal(settings.get(ARRANGEMENT_KEY).panels.scene.tab, 'camera');
  assert.equal(writes.length, 2);
  // A turn without a difference writes nothing.
  model.setFocus('scene');
  model.setFocus('data');
  turn();
  assert.equal(writes.length, 2);

  // docks-resizer-03: a gesture is stored once, when it ends; a gesture that ends where it began is not stored.
  const end = model.hold();
  assert.equal(model.held, true);
  model.resizeSide('right', 410);
  model.resizeSide('right', 420);
  turn();
  assert.deepEqual([writes.length, runs.length], [2, 0]);
  end();
  end();
  assert.equal(model.held, false);
  turn();
  assert.equal(writes.length, 3);
  assert.equal(settings.get(ARRANGEMENT_KEY).sideWidths.right, 420);
  const cancel = model.hold();
  model.resizeSide('right', 500);
  model.resizeSide('right', 420);
  cancel();
  turn();
  assert.equal(writes.length, 3);

  // A session that is loaded writes the key: the model follows, and writes nothing back.
  const other = new ArrangementModel({ panels: builtinPanels() });
  other.open('mapping', { dock: 'left', pin: true });
  const loaded = other.snapshot();
  settings.set(ARRANGEMENT_KEY, loaded, { source: 'restore' });
  assert.deepEqual(model.snapshot(), loaded);
  turn();
  assert.equal(writes.length, 4, 'only the write of the session itself');
  // A session without an arrangement asks the workspace again.
  settings.set(ARRANGEMENT_KEY, null, { source: 'restore' });
  assert.equal(emptied, 2);

  // flush() writes at once; after release() nothing is written or read.
  model.open('layout', { dock: 'top', pin: true });
  binding.flush();
  assert.deepEqual(settings.get(ARRANGEMENT_KEY).docks.top, ['layout']);
  binding.release();
  model.close('layout');
  turn();
  assert.deepEqual(settings.get(ARRANGEMENT_KEY).docks.top, ['layout']);
  settings.set(ARRANGEMENT_KEY, loaded);
  assert.equal(model.isOpen('layout'), false);
  assert.equal(model.isOpen('mapping'), true, 'the model was left as it was');

  // A store that holds an arrangement already: the model starts from it.
  const stored = new MemorySettings({ [ARRANGEMENT_KEY]: { type: 'object', default: null } }, { [ARRANGEMENT_KEY]: loaded });
  const started = new ArrangementModel({ panels: builtinPanels() });
  let asked = 0;
  storeArrangement(started, stored, { empty: () => { asked += 1; } });
  assert.deepEqual(started.keys('left'), ['mapping']);
  assert.equal(asked, 0);
});

test('docks-model-07: the model reaches nothing of the page', () => {
  const source = readFileSync(new URL('../src/ui/components/docks/ArrangementModel.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.deepEqual([...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]), ['../../core/arrangementSpec.js', '../../core/panelSpec.js']);
  // What it imports reaches nothing of the page either.
  for (const file of ['arrangementSpec.js', 'panelSpec.js']) {
    const imported = readFileSync(new URL(`../src/ui/core/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.deepEqual(imported.match(/\b(document|window|globalThis)\./g), null, file);
  }
  // The words of its messages aside, the code names nothing of a page.
  const code = source.replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/`(?:[^`\\]|\\.)*`/g, '``');
  assert.deepEqual(code.match(/\b(document|window|globalThis|HTMLElement|Element|navigator|requestAnimationFrame|localStorage)\b/g), null);
});

test('a model without docks: every panel that would stand in a dock floats', () => {
  const model = new ArrangementModel({ panels: builtinPanels(), framed: false });
  // A panel opens in a window, also when a dock is named.
  model.open('scene');
  model.open('layout', { dock: 'right', pin: true });
  model.open('data', { dock: 'bottom', pin: true, x: 40, y: 60 });
  assert.deepEqual(model.state.docks, { left: [], right: [], top: [], bottom: [], float: ['layout', 'data'], external: [] });
  assert.deepEqual([model.panel('data').dock, model.panel('data').x, model.panel('data').y], ['float', 40, 60]);
  assert.deepEqual(model.state.sideWidths, {}, 'no side dock has a width');
  // A move to a dock is a move among the windows.
  assert.equal(model.move('layout', 'left'), true, 'to the end of the windows');
  assert.deepEqual(model.keys('float'), ['data', 'layout']);
  assert.equal(model.move('layout', 'top'), false, 'where it is already');
  assert.equal(model.moveWindow('layout', 10, 20), true, 'and the window is remembered');
  // A panel the host placed keeps its place.
  model.mount('inspect', { tab: 'filter' });
  assert.equal(model.dockOf('inspect'), 'external');

  // An arrangement that was saved with docks is shown in windows, in the order of the docks.
  const framed = new ArrangementModel({ panels: builtinPanels() });
  framed.open('workspace', { dock: 'left', pin: true });
  framed.open('scene', { dock: 'right', pin: true, tab: 'camera' });
  framed.open('data', { dock: 'bottom', pin: true });
  framed.open('export', { dock: 'float', pin: true, x: 300, y: 200 });
  framed.resizeSide('right', 400);
  const saved = framed.snapshot();
  model.restore(saved);
  assert.deepEqual(model.state.docks, { left: [], right: [], top: [], bottom: [], float: ['workspace', 'scene', 'data', 'export'], external: [] });
  assert.deepEqual(model.state.sideWidths, {});
  assert.equal(model.panel('scene').tab, 'camera');
  assert.equal(model.panel('scene').width, 400, 'the width it had is kept for the window');
  assert.deepEqual([model.panel('export').x, model.panel('export').y], [300, 200]);
  assert.equal(model.focus, 'export');
  // A named arrangement and a pending panel are placed the same way.
  model.apply({ panels: [{ key: 'layout', dock: 'left' }, { key: 'analyze', dock: 'top' }] });
  assert.deepEqual(model.state.docks.float, ['layout', 'analyze']);
  const late = new ArrangementModel({ panels: builtinPanels(), framed: false });
  late.restore({ version: ARRANGEMENT_VERSION, docks: { right: ['lab.notes'] }, panels: { 'lab.notes': { key: 'lab.notes', dock: 'right', pinned: true } } });
  assert.deepEqual(late.state.pending.map((item) => [item.key, item.dock]), [['lab.notes', 'right']], 'what was saved is kept as it was');
  late.panels = builtinPanels([{ id: 'lab.notes', name: 'Notes' }]);
  assert.deepEqual(late.adoptPending(), ['lab.notes']);
  assert.equal(late.dockOf('lab.notes'), 'float');
  // The default place of a model without docks is a window; a side dock cannot be asked for by default either.
  assert.equal(new ArrangementModel({ framed: false, defaultDock: 'right' }).open('anything'), true);
});

test('allows: a panel that may not be placed waits like one that is not registered, and opens once it may', () => {
  const panels = builtinPanels();
  const studio = new ArrangementModel({ panels });
  studio.apply({ panels: [{ key: 'workspace', dock: 'left' }, { key: 'layout', dock: 'right' }] });
  const saved = studio.snapshot();

  // A viewer: no panel may open. What was saved waits, and is written back as it was.
  let allowed = [];
  const viewer = new ArrangementModel({ panels });
  assert.equal(viewer.allows, null);
  viewer.allows = (id) => allowed.includes(id);
  viewer.restore(saved);
  assert.deepEqual(viewer.openKeys(), []);
  assert.deepEqual(viewer.state.pending.map((item) => [item.key, item.dock]), [['workspace', 'left'], ['layout', 'right']]);
  assert.throws(() => viewer.open('layout'), /no panel "layout" is registered/);
  // A named arrangement places only the panels that may open.
  viewer.apply({ panels: [{ key: 'mapping', dock: 'left' }] });
  assert.deepEqual(viewer.openKeys(), []);

  const back = new ArrangementModel({ panels });
  back.restore(viewer.snapshot());
  assert.deepEqual(back.openKeys().sort(), ['layout', 'workspace']);

  // The list of the host grows: the panel that waited opens where it was.
  viewer.restore(saved);
  allowed = ['layout'];
  assert.deepEqual(viewer.adoptPending(), ['layout']);
  assert.equal(viewer.dockOf('layout'), 'right');
  assert.deepEqual(viewer.state.pending.map((item) => item.key), ['workspace']);

  assert.throws(() => { viewer.allows = 'layout'; }, TypeError);
  viewer.allows = null;
  assert.deepEqual(viewer.adoptPending(), ['workspace']);
});

test('the panel names and ids of 0.12 are earlier ids: a saved state that names them opens their panels, at their tabs', () => {
  const panels = builtinPanels();
  const { model } = watched({ panels });
  // A version 2 state written with 0.12 names (as a host's code may have built one).
  model.restore({
    version: 2,
    focus: 'metrics',
    docks: { left: ['demo', 'mappers'], right: ['metrics'], top: [], bottom: [], float: [], external: [] },
    panels: { demo: { key: 'demo', dock: 'left', width: 300 }, mappers: { key: 'mappers', dock: 'left' }, metrics: { key: 'metrics', dock: 'right', collapsed: true } },
  });
  assert.deepEqual([model.keys('left'), model.keys('right'), model.focus, model.state.pending], [['scene', 'mapping'], ['analyze'], 'analyze', []]);
  assert.equal(model.panel('analyze').collapsed, true);
  // The 0.12 shape: a Selection panel and a Debug panel open at their tabs; a corner dock is a side dock.
  model.restore({
    panels: {
      'helios-ui-selection': { id: 'helios-ui-selection', dock: 'top-right', position: { x: 16, y: 960 }, width: null, collapsed: false },
      'helios-ui-debug': { id: 'helios-ui-debug', dock: 'right', position: { x: 16, y: 420 }, width: 320, collapsed: true },
      'helios-ui-filter': { id: 'helios-ui-filter', dock: 'bottom-left', position: { x: 16, y: 250 }, width: null, collapsed: false },
    },
    dockOrder: { left: ['helios-ui-filter'], right: ['helios-ui-debug', 'helios-ui-selection'] },
  });
  assert.deepEqual([model.keys('left'), model.keys('right'), model.state.pending], [['filters'], ['workspace', 'inspect'], []]);
  assert.deepEqual([model.panel('inspect').tab, model.panel('workspace').tab, model.panel('filters').tab], ['select', 'debug', null]);
  // A 0.12 panel that says its tab keeps it.
  model.restore({ panels: { 'helios-ui-inspector': { dock: 'right', tab: 'states' } }, dockOrder: {} });
  assert.equal(model.panel('inspect').tab, 'states');
});
