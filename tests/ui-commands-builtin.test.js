// The built-in commands of a workspace: docs/ui/spec/08_bars_and_tools.md, section 8.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandCollection } from '../src/ui/core/commands.js';
import { provide } from '../src/ui/core/context.js';
import { Shortcuts } from '../src/ui/core/shortcuts.js';
import { resolveString } from '../src/ui/core/strings.js';
import { BUILTIN_TOOLS } from '../src/ui/components/bars/builtinTools.js';
import { RAIL_EXPANDED_KEY } from '../src/ui/components/bars/HeliosNavigationRail.js';
import { MemorySettings } from '../src/ui/core/settings/MemorySettings.js';
import { BUILTIN_COMMANDS, workspaceCommands } from '../src/ui/workspace/commands.js';
import { fakeHelios } from './ui-fake-helios.js';

// A workspace as the commands use it: its instance, its arrangement, its panels and its settings store.
function fakeWorkspace({ helios = fakeHelios() } = {}) {
  const calls = [];
  const state = { canUndo: false, open: [] };
  const written = new Map();
  const workspace = Object.assign(new EventTarget(), {
    calls,
    state,
    written,
    helios,
    arrangeable: true,
    arrangement: {
      get canUndo() { return state.canUndo; },
      undo() { calls.push(['undo']); },
      openKeys: () => [...state.open],
    },
    store: { entry: (key) => (key === 'scene.dimension' ? {} : undefined), set: (key, value) => written.set(key, value) },
    openArrangeDialog(panel) { calls.push(['openArrangeDialog', panel]); },
    resetArrangement() { calls.push(['resetArrangement']); },
    open(id, options) { calls.push(['open', id, options]); },
    focusNextPanel(step) { calls.push(['focusNextPanel', step]); return true; },
  });
  return workspace;
}

function commandsOf(workspace) {
  const commands = new CommandCollection();
  for (const spec of workspaceCommands(workspace)) commands.register(spec);
  return commands;
}

test('bars-commands-07: each built-in command is registered with its id, its name and its shortcut', () => {
  const commands = commandsOf(fakeWorkspace());
  const rows = BUILTIN_COMMANDS.map(({ id }) => {
    const { label, shortcut = null, shortcutScope = null, group } = commands.get(id);
    return [id, label, shortcut, shortcutScope, group];
  });
  assert.deepEqual(rows, [
    ['arrange.open', 'Arrange workspace', null, null, 'arrange'],
    ['arrange.reset', 'Reset arrangement', null, null, 'arrange'],
    ['arrange.undo', 'Undo arrangement', null, null, 'arrange'],
    ['rail.toggle', 'Expand or collapse navigation', null, null, 'workspace'],
    ['panel.open', 'Open panel', null, null, 'panel'],
    ['panel.next', 'Next panel', 'F6', null, 'panel'],
    ['panel.previous', 'Previous panel', 'Shift+F6', null, 'panel'],
    ['view.fit', 'Fit network', null, null, 'view'],
    ['view.zoom-in', 'Zoom in', null, null, 'view'],
    ['view.zoom-out', 'Zoom out', null, null, 'view'],
    ['view.layout-toggle', 'Run or pause layout', null, null, 'view'],
    ['view.dimension', 'Switch dimension', null, null, 'view'],
    ['workspace.save', 'Save workspace', 'Mod+S', null, 'workspace'],
    ['workspace.open', 'Open workspace', null, null, 'workspace'],
    ['workspace.new', 'New workspace', null, null, 'workspace'],
    ['network.generate', 'Generate network', null, null, 'network'],
    ['network.import-tables', 'Import tables', null, null, 'network'],
    ['network.open', 'Open network', 'Mod+O', null, 'network'],
    ['network.save', 'Save network', null, null, 'network'],
    ['selection.clear', 'Clear selection', 'Escape', 'canvas', 'selection'],
    ['selection.delete', 'Delete selection', ['Delete', 'Backspace'], 'canvas', 'selection'],
  ]);
  assert.equal(commands.ids().length, BUILTIN_COMMANDS.length);
  // The shortcuts, as a help view lists them.
  const shortcuts = new Shortcuts({ commands, apple: false });
  assert.deepEqual(shortcuts.list().map(({ shortcut, command, scope }) => [shortcut, command, scope]), [
    ['F6', 'panel.next', ''], ['Shift+F6', 'panel.previous', ''], ['Mod+S', 'workspace.save', ''], ['Mod+O', 'network.open', ''], ['Escape', 'selection.clear', 'canvas'],
    ['Delete', 'selection.delete', 'canvas'], ['Backspace', 'selection.delete', 'canvas'],
  ]);
  shortcuts.destroy();
  // The names are read from the strings that are given.
  const strings = { get: (key) => (key === 'command.view.fit' ? 'Ajustar' : undefined), has: (key) => key === 'command.view.fit' };
  const named = workspaceCommands(fakeWorkspace(), strings).find((command) => command.id === 'view.fit');
  assert.equal(named.label, 'Ajustar');
});

test('the view commands act on the instance of the workspace, and are disabled without one', async () => {
  const workspace = fakeWorkspace();
  const { helios } = workspace;
  const commands = commandsOf(workspace);
  const names = () => helios.calls.splice(0).map(([name, value]) => [name, value]);
  assert.equal(await commands.run('view.fit'), true);
  assert.equal(helios.cameraControls().autoFit, false);
  helios.calls.length = 0;
  // The zoom factor: the default, the one a toolbar gives with its options, the one of the caller.
  await commands.run('view.zoom-in');
  await commands.run('view.zoom-in', { options: { zoomFactor: 1.5 } });
  await commands.run('view.zoom-out', { factor: 2 });
  await commands.run('view.zoom-out', new Event('keydown'));
  assert.deepEqual(names().filter(([name]) => name === 'zoomBy'), [['zoomBy', 1.25], ['zoomBy', 1.5], ['zoomBy', 0.5], ['zoomBy', 0.8]]);
  await commands.run('view.layout-toggle');
  assert.deepEqual(names(), [['stopLayout', undefined]]);
  // A dimension by name, as an object, or the other one.
  await commands.run('view.dimension', '3d');
  assert.equal(helios.mode(), '3d');
  assert.equal(workspace.written.get('scene.dimension'), '3d');
  await commands.run('view.dimension', { mode: '2d' });
  assert.equal(helios.mode(), '2d');
  await commands.run('view.dimension');
  assert.equal(helios.mode(), '3d');
  assert.equal(workspace.written.get('scene.dimension'), '3d');
  // Two choices in quick succession: one switch at a time, and the second stays.
  helios.calls.length = 0;
  await Promise.all([commands.run('view.dimension', '2d'), commands.run('view.dimension', '3d')]);
  assert.equal(helios.mode(), '3d');
  // Without an instance the view and selection commands are disabled and do not run.
  workspace.helios = null;
  for (const id of ['view.fit', 'view.zoom-in', 'view.zoom-out', 'view.layout-toggle', 'view.dimension', 'selection.clear', 'selection.delete']) {
    assert.equal(commands.enabled(id), false, id);
    assert.equal(await commands.run(id), false, id);
  }
});

test('the selection commands need a selection, and Delete needs editing; above 50 elements the workspace asks', async () => {
  const workspace = fakeWorkspace();
  const { helios } = workspace;
  const asked = [];
  provide(workspace, 'registry', { components: { get: () => ({ confirm: async (scope, options) => { asked.push([scope === workspace, options.heading]); return false; } }) } });
  const commands = commandsOf(workspace);
  assert.deepEqual([commands.enabled('selection.clear'), commands.enabled('selection.delete')], [false, false]);
  helios.selected.selectedNodes.add(1);
  assert.deepEqual([commands.enabled('selection.clear'), commands.enabled('selection.delete')], [true, true]);
  helios.state.editing = false;
  assert.deepEqual([commands.enabled('selection.clear'), commands.enabled('selection.delete')], [true, false]);
  helios.state.editing = true;
  assert.equal(await commands.run('selection.delete'), true);
  assert.equal(helios.calls.filter(([name]) => name === 'deleteSelection').length, 1);
  for (let id = 0; id < 60; id += 1) helios.selected.selectedNodes.add(id);
  await commands.run('selection.delete');
  // The dialog opens over the workspace; the answer was no.
  assert.deepEqual(asked, [[true, 'Delete selection']]);
  assert.equal(helios.calls.filter(([name]) => name === 'deleteSelection').length, 1);
  await commands.run('selection.clear');
  assert.equal(helios.selected.selectedNodes.size, 0);
  assert.equal(commands.enabled('selection.clear'), false);
});

test('the arrangement and panel commands call the workspace', async () => {
  const workspace = fakeWorkspace();
  const commands = commandsOf(workspace);
  await commands.run('arrange.open');
  await commands.run('arrange.open', { panel: 'data' });
  // An event, as a shortcut or a tool gives it, names no panel.
  await commands.run('arrange.open', new Event('click'));
  await commands.run('arrange.reset');
  assert.deepEqual(workspace.calls.splice(0), [['openArrangeDialog', undefined], ['openArrangeDialog', 'data'], ['openArrangeDialog', undefined], ['resetArrangement']]);
  workspace.arrangeable = false;
  assert.equal(commands.enabled('arrange.open'), false);
  // Undo while there is something to return to.
  assert.equal(await commands.run('arrange.undo'), false);
  workspace.state.canUndo = true;
  assert.equal(await commands.run('arrange.undo'), true);
  assert.deepEqual(workspace.calls.splice(0), [['undo']]);
  await commands.run('panel.open', { id: 'inspect', tab: 'inspect', pin: true });
  await commands.run('panel.open', 'data');
  assert.deepEqual(workspace.calls.splice(0), [['open', 'inspect', { tab: 'inspect', pin: true }], ['open', 'data', {}]]);
  // `focus: true` (the rail asks for it) moves keyboard focus into the panel once it is drawn; `focus` is not an option of `open`.
  const focused = [];
  const panel = { isConnected: true, updateComplete: Promise.resolve(), focusPanel: () => focused.push('scene') };
  const open = workspace.open;
  workspace.open = (id, options) => { open.call(workspace, id, options); return panel; };
  await commands.run('panel.open', { id: 'scene', focus: true });
  await commands.run('panel.open', { id: 'scene' });
  workspace.open = open;
  assert.deepEqual([workspace.calls.splice(0), focused], [[['open', 'scene', {}], ['open', 'scene', {}]], ['scene']]);
  // A command that fails tells who listens for errors, and rejects.
  const failed = [];
  commands.onError((error, spec) => failed.push(spec.id));
  await assert.rejects(commands.run('panel.open'), /takes \{ id, tab, focus \}/);
  assert.deepEqual(failed, ['panel.open']);
  // The panel cycle needs an open panel.
  assert.deepEqual([commands.enabled('panel.next'), commands.enabled('panel.previous')], [false, false]);
  workspace.state.open = ['data'];
  await commands.run('panel.next');
  await commands.run('panel.previous');
  assert.deepEqual(workspace.calls.splice(0), [['focusNextPanel', 1], ['focusNextPanel', -1]]);
});

test('rail.toggle writes the setting the rail follows, as an edit of the user', async () => {
  const workspace = fakeWorkspace();
  const store = new MemorySettings();
  const writes = [];
  workspace.store = store;
  const commands = commandsOf(workspace);
  assert.equal(RAIL_EXPANDED_KEY, 'ui.rail.expanded');
  // The key is the rail's: a workspace that never showed a rail registers it with the first run.
  assert.equal(store.entry(RAIL_EXPANDED_KEY), null);
  await commands.run('rail.toggle');
  store.subscribe(RAIL_EXPANDED_KEY, (change) => writes.push(change.source));
  assert.deepEqual([store.get(RAIL_EXPANDED_KEY), store.entry(RAIL_EXPANDED_KEY).scope], [true, 'user']);
  await commands.run('rail.toggle');
  assert.equal(store.get(RAIL_EXPANDED_KEY), false);
  // The state can be named; an event, as a shortcut or a tool gives it, names none.
  await commands.run('rail.toggle', { expanded: false });
  assert.equal(store.get(RAIL_EXPANDED_KEY), false);
  await commands.run('rail.toggle', { expanded: true });
  await commands.run('rail.toggle', new Event('click'));
  assert.equal(store.get(RAIL_EXPANDED_KEY), false);
  assert.ok(writes.length >= 3 && writes.every((source) => source === 'ui'));
  // A workspace without a settings store has nothing to write to.
  workspace.store = null;
  assert.equal(commands.enabled('rail.toggle'), false);
});

test('in a workspace the dimension tool switches through the command: it shows the choice and is busy until the last switch ended', async () => {
  const workspace = fakeWorkspace();
  const { helios } = workspace;
  const commands = commandsOf(workspace);
  const tool = BUILTIN_TOOLS.find((spec) => spec.id === 'view.dimension');
  let refreshed = 0;
  const context = { t: (key, params) => resolveString(null, key, params), state: {}, options: {}, settings: null, commands, refresh() { refreshed += 1; }, toolbar: null };
  const shown = () => [tool.text(helios, context), tool.busy(helios, context)];
  const [two, three] = tool.menu(helios, context);
  const first = three.run();
  assert.deepEqual(shown(), ['3D', true]);
  // A second choice while the first switch runs: the command applies it after, and the tool stays busy.
  const second = two.run();
  assert.deepEqual(shown(), ['2D', true]);
  // The second choice settles when the view has it, with the switch that was running, and not before.
  let settled = false;
  second.then(() => { settled = true; });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  assert.deepEqual(shown(), ['2D', true]);
  await second;
  assert.equal(helios.mode(), '2d');
  await first;
  assert.deepEqual(shown(), ['2D', false]);
  assert.deepEqual([helios.mode(), context.state.wanted, context.state.pending], ['2d', null, 0]);
  assert.deepEqual(helios.calls.filter(([name]) => name === 'setMode').map(([, mode]) => mode), ['3d', '2d']);
  // The choice counts as a change of the user: the command wrote it to the settings.
  assert.equal(workspace.written.get('scene.dimension'), '2d');
  assert.ok(refreshed >= 4);
  // A command that fails is reported where the commands are; the tool is not left busy.
  const failed = [];
  commands.onError((error) => failed.push(error.message));
  helios.setMode = async () => { throw new Error('The view could not switch.'); };
  await three.run();
  assert.deepEqual([failed, shown()], [['The view could not switch.'], ['2D', false]]);
});
