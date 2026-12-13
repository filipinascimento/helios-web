/**
 * The built-in commands of a workspace: what its tools, its buttons, its menus
 * and its shortcuts run. Each workspace has its own, bound to its instance,
 * its arrangement and its panels.
 *
 * Layer 5: workspace.
 */

import {
  DIMENSIONS, clearSelection, deleteSelection, selectionCount, switchDimension, toggleFit, toggleLayout, zoomView,
} from '../components/bars/canvasActions.js';
import { DEFAULT_ZOOM_FACTOR } from '../components/bars/builtinTools.js';
import { RAIL_EXPANDED_KEY } from '../components/bars/HeliosNavigationRail.js';
import { contextOf } from '../core/context.js';
import { resolveString } from '../core/strings.js';

/**
 * @typedef {object} BuiltinCommand
 * @property {string} id
 * @property {string} label - The key of its name in the strings.
 * @property {string | readonly string[]} [shortcut]
 * @property {string} [shortcutScope] - `'canvas'`: the shortcut is heard while the focus is on the graph.
 * @property {string} group
 */

/**
 * The built-in commands, as data: ids, names (keys of the strings), shortcuts
 * and groups. `workspaceCommands(workspace)` makes the commands themselves.
 * @type {readonly BuiltinCommand[]}
 * @public
 * @example
 * for (const { id, shortcut } of BUILTIN_COMMANDS) console.log(id, shortcut ?? '');
 */
export const BUILTIN_COMMANDS = Object.freeze([
  { id: 'arrange.open', label: 'arrange.workspace', group: 'arrange' },
  { id: 'arrange.reset', label: 'arrange.reset', group: 'arrange' },
  { id: 'arrange.undo', label: 'arrange.undo', group: 'arrange' },
  { id: 'rail.toggle', label: 'command.rail.toggle', group: 'workspace' },
  { id: 'panel.open', label: 'command.panel.open', group: 'panel' },
  { id: 'panel.next', label: 'command.panel.next', shortcut: 'F6', group: 'panel' },
  { id: 'panel.previous', label: 'command.panel.previous', shortcut: 'Shift+F6', group: 'panel' },
  { id: 'view.fit', label: 'command.view.fit', group: 'view' },
  { id: 'view.zoom-in', label: 'command.view.zoom-in', group: 'view' },
  { id: 'view.zoom-out', label: 'command.view.zoom-out', group: 'view' },
  { id: 'view.layout-toggle', label: 'command.view.layout-toggle', group: 'view' },
  { id: 'view.dimension', label: 'command.view.dimension', group: 'view' },
  { id: 'selection.clear', label: 'command.selection.clear', shortcut: 'Escape', shortcutScope: 'canvas', group: 'selection' },
  { id: 'selection.delete', label: 'selection.delete.heading', shortcut: Object.freeze(['Delete', 'Backspace']), shortcutScope: 'canvas', group: 'selection' },
].map((entry) => Object.freeze(entry)));

// The zoom factor of a command: the one it is given, the one of the toolbar whose tool ran it, or the default.
function factorOf(argument) {
  const given = argument?.factor ?? argument?.options?.zoomFactor;
  return Number.isFinite(given) && given > 1 ? given : DEFAULT_ZOOM_FACTOR;
}

/**
 * The built-in commands for one workspace, ready to register. A workspace
 * registers them in its own `commands` by itself; a host calls this to put
 * one back after it replaced it, or to wrap one.
 * @param {import('./HeliosWorkspace.js').HeliosWorkspace} workspace
 * @param {object | null} [strings] - The strings the names are read from. By default those of the workspace.
 * @returns {import('../core/commands.js').CommandSpec[]} In the order of `BUILTIN_COMMANDS`.
 * @public
 * @example
 * const fit = workspaceCommands(ui.element).find((command) => command.id === 'view.fit');
 * ui.commands.set({ ...fit, run: async (argument) => { await fit.run(argument); log('fit'); } });
 */
export function workspaceCommands(workspace, strings = contextOf(workspace, 'strings')) {
  const helios = () => workspace.helios ?? null;
  const has = () => Boolean(helios());
  const model = () => workspace.arrangement;
  // One switch of the dimension at a time for the commands of this workspace.
  const dimension = {};
  const actions = {
    'arrange.open': {
      enabled: () => workspace.arrangeable === true,
      run: (argument) => { workspace.openArrangeDialog(typeof argument?.panel === 'string' ? argument.panel : undefined); },
    },
    'arrange.reset': { run: () => { workspace.resetArrangement(); } },
    'arrange.undo': { enabled: () => model().canUndo, run: () => { model().undo(); } },
    // The state of the rail is a setting of the user: the rail follows the key, and so does a host's own rail.
    'rail.toggle': {
      enabled: () => Boolean(workspace.store),
      run: (argument) => {
        const store = workspace.store;
        const next = typeof argument?.expanded === 'boolean' ? argument.expanded : store.get(RAIL_EXPANDED_KEY) !== true;
        if (!store.entry?.(RAIL_EXPANDED_KEY)) {
          store.register?.(RAIL_EXPANDED_KEY, { type: 'boolean', default: false, scope: 'user', description: 'Whether the navigation rail shows names.' });
        }
        store.set(RAIL_EXPANDED_KEY, next, { source: 'ui' });
      },
    },
    'panel.open': {
      run: (argument) => {
        const { id, ...options } = typeof argument === 'string' ? { id: argument } : (argument ?? {});
        if (typeof id !== 'string' || !id) throw new TypeError('Helios UI: the command "panel.open" takes { id, tab } or the id of a panel.');
        workspace.open(id, options);
      },
    },
    'panel.next': { enabled: () => model().openKeys().length > 0, run: () => { workspace.focusNextPanel(1); } },
    'panel.previous': { enabled: () => model().openKeys().length > 0, run: () => { workspace.focusNextPanel(-1); } },
    'view.fit': { enabled: has, run: () => { toggleFit(helios()); } },
    'view.zoom-in': { enabled: has, run: (argument) => { zoomView(helios(), factorOf(argument)); } },
    'view.zoom-out': { enabled: has, run: (argument) => { zoomView(helios(), 1 / factorOf(argument)); } },
    'view.layout-toggle': { enabled: has, run: () => { toggleLayout(helios()); } },
    'view.dimension': {
      enabled: has,
      run: (argument) => {
        const given = typeof argument === 'string' ? argument : argument?.mode;
        // Without a dimension: the other one.
        const mode = DIMENSIONS.includes(given) ? given : (helios().mode() === '3d' ? '2d' : '3d');
        return switchDimension(helios(), mode, { state: dimension, settings: workspace.store });
      },
    },
    'selection.clear': { enabled: () => has() && selectionCount(helios()).total > 0, run: () => { clearSelection(helios()); } },
    'selection.delete': {
      enabled: () => has() && helios().editing() === true && selectionCount(helios()).total > 0,
      run: async () => { await deleteSelection(helios(), workspace); },
    },
  };
  return BUILTIN_COMMANDS.map(({ label, ...entry }) => ({ ...entry, label: resolveString(strings, label), ...actions[entry.id] }));
}
