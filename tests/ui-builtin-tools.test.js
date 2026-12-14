// The built-in tools and what they do with an instance: docs/ui/spec/08_bars_and_tools.md, section 4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { provide } from '../src/ui/core/context.js';
import { UIRegistry } from '../src/ui/core/registry.js';
import { orderTools } from '../src/ui/core/toolSpec.js';
import { resolveString } from '../src/ui/core/strings.js';
import { BUILTIN_TOOLS, registerBuiltinTools } from '../src/ui/components/bars/builtinTools.js';
import {
  choosePointerTool, clearSelection, deleteSelection, fitActive, layoutRunning, pointerTool, selectionCount,
  shownDimension, switchDimension, toggleFit, toggleLayout, zoomView,
} from '../src/ui/components/bars/canvasActions.js';
import { fakeHelios } from './ui-fake-helios.js';

// What a toolbar gives the functions of a tool.
function toolContext(overrides = {}) {
  return { t: (key, params) => resolveString(null, key, params), state: {}, options: {}, settings: null, commands: null, refresh() {}, toolbar: null, ...overrides };
}

const read = (member, helios, context) => (typeof member === 'function' ? member(helios, context) : member);

test('bars-builtin-01: the registry holds the twelve tools with their ids, groups, orders, names and icons', () => {
  const registry = registerBuiltinTools(new UIRegistry());
  const helios = fakeHelios();
  const context = toolContext();
  const table = orderTools(registry.tools.entries()).map((spec) => [
    spec.id, spec.group, spec.order, read(spec.label, helios, context), read(spec.text ?? spec.icon, helios, context),
    spec.exclusive ?? (spec.menu ? 'menu' : spec.pressed ? 'toggle' : 'button'), (spec.requires ?? []).join(' '),
  ]);
  assert.deepEqual(table, [
    ['edit.delete', 'edit', 10, 'Delete selection', 'delete-selection', 'button', 'editing selection'],
    ['edit.add-node', 'edit', 20, 'Add node', 'add-node', 'pointer', 'editing'],
    ['edit.add-edge', 'edit', 30, 'Add edge', 'add-edge', 'pointer', 'editing'],
    ['select.lasso', 'select', 10, 'Lasso', 'lasso', 'pointer', 'selection'],
    ['select.rectangle', 'select', 20, 'Rectangle', 'rectangle', 'pointer', 'selection'],
    ['select.move', 'select', 30, 'Move nodes', 'move-nodes', 'pointer', ''],
    ['select.pointer', 'select', 40, 'Pointer', 'pointer', 'pointer', ''],
    ['view.dimension', 'view', 10, 'Dimension: 2D', '2D', 'menu', ''],
    ['view.fit', 'view', 20, 'Fit network', 'fit', 'toggle', ''],
    ['view.layout', 'view', 30, 'Pause layout', 'pause', 'button', ''],
    ['view.zoom-in', 'view', 40, 'Zoom in', 'plus', 'button', ''],
    ['view.zoom-out', 'view', 50, 'Zoom out', 'minus', 'button', ''],
  ]);
  assert.equal(BUILTIN_TOOLS.length, 12);
  assert.ok(BUILTIN_TOOLS.every((spec) => Object.isFrozen(spec)));
  // Every tool whose values change says what changes them.
  for (const spec of BUILTIN_TOOLS) {
    const dynamic = ['label', 'icon', 'text', 'hint', 'visible', 'enabled', 'pressed', 'busy'].some((name) => typeof spec[name] === 'function');
    if (dynamic) assert.ok(Array.isArray(spec.watch) && spec.watch.length > 0, `${spec.id} has a watch list`);
  }
  // A registry that has a tool of its own under a built-in id keeps it.
  const own = new UIRegistry();
  own.tools.register({ id: 'view.fit', group: 'view', label: 'Frame', run() {} });
  registerBuiltinTools(own);
  assert.equal(own.tools.get('view.fit').label, 'Frame');
  assert.equal(own.tools.entries().length, 12);
});

test('bars-builtin-02: one tool of the pointer set is the chosen one; an area tool and a graph tool exclude each other', () => {
  const helios = fakeHelios();
  const pointerSet = BUILTIN_TOOLS.filter((spec) => spec.exclusive === 'pointer');
  assert.deepEqual(pointerSet.map((spec) => spec.id), ['edit.add-node', 'edit.add-edge', 'select.lasso', 'select.rectangle', 'select.move', 'select.pointer']);
  const pressed = () => pointerSet.filter((spec) => spec.pressed(helios, toolContext())).map((spec) => spec.id);
  const run = (id) => pointerSet.find((spec) => spec.id === id).run(helios, null, toolContext());
  assert.deepEqual(pressed(), ['select.pointer']);
  run('select.lasso');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['lasso', 'pointer', ['select.lasso']]);
  run('edit.add-node');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['off', 'add-node', ['edit.add-node']]);
  run('select.rectangle');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['rectangle', 'pointer', ['select.rectangle']]);
  run('select.move');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['off', 'move-nodes', ['select.move']]);
  run('edit.add-edge');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['off', 'add-edge', ['edit.add-edge']]);
  run('select.pointer');
  assert.deepEqual([helios.state.area, helios.state.tool, pressed()], ['off', 'pointer', ['select.pointer']]);
  // The instance changes the tool itself (Escape, or editing was turned off): the set follows.
  helios.state.area = 'lasso';
  assert.equal(pointerTool(helios), 'lasso');
  assert.deepEqual(pressed(), ['select.lasso']);
  assert.throws(() => choosePointerTool(helios, 'brush'), RangeError);
  // An add tool while editing is disabled is the error of the instance.
  const locked = fakeHelios({ editing: false });
  assert.throws(() => choosePointerTool(locked, 'add-node'), /editing is disabled/);
  // Without a selection behavior the graph tools still work.
  const bare = fakeHelios({ selection: false });
  choosePointerTool(bare, 'move-nodes');
  assert.equal(pointerTool(bare), 'move-nodes');
});

test('bars-builtin-06: with Shift held the add tools remove: their names and icons say so', () => {
  const helios = fakeHelios();
  const context = toolContext();
  const node = BUILTIN_TOOLS.find((spec) => spec.id === 'edit.add-node');
  const edge = BUILTIN_TOOLS.find((spec) => spec.id === 'edit.add-edge');
  const face = (spec) => [spec.label(helios, context), spec.icon(helios, context), spec.hint(helios, context)];
  assert.deepEqual(face(node), ['Add node', 'add-node', 'Add node (hold Shift to remove)']);
  helios.state.tool = 'add-node';
  helios.state.removes = true;
  assert.deepEqual(face(node), ['Remove node', 'remove-node', 'Remove node']);
  // Shift belongs to the chosen tool only.
  assert.deepEqual(face(edge), ['Add edge', 'add-edge', 'Add edge (hold Shift to remove)']);
  helios.state.tool = 'add-edge';
  assert.deepEqual(face(edge), ['Remove edge', 'remove-edge', 'Remove edge']);
  helios.state.removes = false;
  assert.deepEqual(face(edge), ['Add edge', 'add-edge', 'Drag from the source node to the target (hold Shift and click to remove an edge)']);
});

test('the view tools: fit toggles and frames, the layout button follows the layout, zoom uses the factor of the toolbar', () => {
  const helios = fakeHelios();
  const tool = (id) => BUILTIN_TOOLS.find((spec) => spec.id === id);
  const context = toolContext();
  // Fit: pressed while automatic fit is on; pressing it turns it off, and on again with a frame.
  assert.equal(tool('view.fit').pressed(helios, context), true);
  tool('view.fit').run(helios, null, context);
  assert.equal(fitActive(helios), false);
  assert.deepEqual(helios.calls.splice(0), [['cameraControls', { autoFit: false, followTarget: false, targetNodeIndices: null }]]);
  assert.equal(toggleFit(helios), true);
  assert.deepEqual(helios.calls.splice(0), [
    ['cameraControls', { autoFit: true, followTarget: false, targetNodeIndices: null }],
    ['requestFrameNetwork', { animate: false, resetOrientation: false }],
  ]);
  // Layout (bars-builtin-05).
  assert.deepEqual([tool('view.layout').label(helios, context), tool('view.layout').icon(helios, context)], ['Pause layout', 'pause']);
  tool('view.layout').run(helios, null, context);
  assert.deepEqual([layoutRunning(helios), tool('view.layout').label(helios, context), tool('view.layout').icon(helios, context)], [false, 'Run layout', 'play']);
  assert.equal(toggleLayout(helios), true);
  helios.calls.splice(0);
  // Zoom: 1.25 and its inverse; automatic fit goes off first.
  tool('view.zoom-in').run(helios, null, context);
  tool('view.zoom-out').run(helios, null, context);
  assert.deepEqual(helios.calls.splice(0), [['cameraControls', { autoFit: false }], ['zoomBy', 1.25], ['zoomBy', 0.8]]);
  tool('view.zoom-in').run(helios, null, toolContext({ options: { zoomFactor: 2 } }));
  tool('view.zoom-out').run(helios, null, toolContext({ options: { zoomFactor: 2 } }));
  // A factor that would not zoom is not used.
  tool('view.zoom-in').run(helios, null, toolContext({ options: { zoomFactor: 1 } }));
  assert.deepEqual(helios.calls.splice(0), [['zoomBy', 2], ['zoomBy', 0.5], ['zoomBy', 1.25]]);
  assert.equal(zoomView(helios, 3), true);
});

test('bars-canvas-05: two choices of a dimension in quick succession end in the second, with one switch at a time', async () => {
  const helios = fakeHelios();
  const state = {};
  const seen = [];
  const settings = { entries: new Map([['scene.dimension', {}]]), written: [], entry(key) { return this.entries.get(key) ?? null; }, set(key, value) { this.written.push([key, value]); } };
  const changed = () => seen.push([shownDimension(helios, state), state.switching === true]);
  const first = switchDimension(helios, '3d', { state, changed, settings });
  assert.equal(shownDimension(helios, state), '3d');   // shown at once
  assert.equal(state.switching, true);
  const second = switchDimension(helios, '2d', { state, changed, settings });
  const third = switchDimension(helios, '3d', { state, changed, settings });
  await Promise.all([first, second, third]);
  assert.equal(helios.mode(), '3d');
  assert.deepEqual(state, { wanted: null, switching: false });
  // One switch ran: the choice in between never started one.
  assert.deepEqual(helios.calls.filter(([name]) => name === 'setMode'), [['setMode', '3d']]);
  assert.deepEqual(settings.written, [['scene.dimension', '3d']]);
  assert.deepEqual(seen.at(-1), ['3d', false]);
  // A choice that differs from where the switch arrives is applied after it.
  const back = switchDimension(helios, '2d', { state });
  switchDimension(helios, '3d', { state });
  switchDimension(helios, '2d', { state });
  await back;
  assert.equal(helios.mode(), '2d');
  // A call made while a switch runs settles when the view has its choice, not before: what waits for it (the
  // reset of the Scene panel's mark) reads the dimension after it.
  const started = switchDimension(helios, '3d', { state });
  let settled = false;
  const during = switchDimension(helios, '2d', { state }).then(() => { settled = true; });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(state.switching, true);
  await during;
  assert.equal(helios.mode(), '2d');
  assert.deepEqual(state, { wanted: null, switching: false });
  await started;
  await assert.rejects(switchDimension(helios, '4d', { state }), RangeError);
  // The tool: its face is the dimension that was chosen, and it is busy while the switch runs.
  const tool = BUILTIN_TOOLS.find((spec) => spec.id === 'view.dimension');
  const context = toolContext({ settings });
  const items = tool.menu(helios, context);
  assert.deepEqual(items.map((item) => [item.id, item.type, item.label, item.checked]), [['2d', 'radio', '2D', true], ['3d', 'radio', '3D', false]]);
  const running = items[1].run();
  assert.deepEqual([tool.text(helios, context), tool.label(helios, context), tool.busy(helios, context)], ['3D', 'Dimension: 3D', true]);
  await running;
  assert.deepEqual([tool.text(helios, context), tool.busy(helios, context), helios.mode()], ['3D', false, '3d']);
});

test('two records that switch the dimension at once both end, with at most one switch each', async () => {
  // The mode changes at the start of a switch, as it does where no position delegate is read first, or at its end.
  for (const early of [true, false]) {
    const helios = fakeHelios({ earlyMode: early });
    const tool = {};
    const command = {};
    const first = switchDimension(helios, '3d', { state: tool });
    await new Promise((resolve) => setTimeout(resolve, 1));
    const second = switchDimension(helios, '2d', { state: command });
    await Promise.all([first, second]);
    const switches = helios.calls.filter(([name]) => name === 'setMode').map(([, mode]) => mode);
    // Neither record switches again for the other: they would never end.
    assert.deepEqual(switches, early ? ['3d', '2d'] : ['3d'], `early: ${early}`);
    assert.deepEqual([tool.switching, tool.wanted, command.switching, command.wanted], [false, null, false, null]);
  }
});

test('deleting the selection asks above 50 elements; clearing it reports whether there was one', async () => {
  const helios = fakeHelios();
  const asked = [];
  const answer = { value: true };
  // An element of a scope: it provides the registry whose dialog asks. The text is that of the default strings.
  const owner = new EventTarget();
  provide(owner, 'registry', { components: { get: () => ({ confirm: async (scope, options) => { asked.push(options); return answer.value; } }) } });
  assert.equal(await deleteSelection(helios, owner), false);   // nothing selected
  for (let id = 0; id < 3; id += 1) helios.selected.selectedNodes.add(id);
  helios.selected.selectedEdges.add(7);
  assert.deepEqual(selectionCount(helios), { nodes: 3, edges: 1, total: 4 });
  assert.equal(await deleteSelection(helios, owner), true);
  assert.deepEqual([asked.length, helios.calls.filter(([name]) => name === 'deleteSelection').length], [0, 1]);
  for (let id = 0; id < 60; id += 1) helios.selected.selectedNodes.add(id);
  answer.value = false;
  assert.equal(await deleteSelection(helios, owner), false);
  assert.deepEqual(asked.splice(0), [{
    heading: 'Delete selection',
    message: 'Delete the selected 60 nodes and 1 edge? Deleting a node also removes all of its connected edges.',
    confirmLabel: 'Delete',
    danger: true,
  }]);
  assert.equal(helios.calls.filter(([name]) => name === 'deleteSelection').length, 1);
  answer.value = true;
  helios.selected.selectedNodes.clear();
  for (let id = 0; id < 51; id += 1) helios.selected.selectedEdges.add(id);
  assert.equal(await deleteSelection(helios, owner), true);
  assert.equal(asked[0].message, 'Delete the selected 51 edges?');
  // The tool is shown only while something is selected.
  const tool = BUILTIN_TOOLS.find((spec) => spec.id === 'edit.delete');
  assert.equal(tool.visible(helios, toolContext()), true);
  assert.equal(clearSelection(helios), true);
  assert.equal(tool.visible(helios, toolContext()), false);
  assert.equal(clearSelection(helios), false);
  assert.equal(selectionCount(null).total, 0);
});
