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
import { acceptOf } from '../core/files.js';
import { resolveString } from '../core/strings.js';
import { openGenerateDialog, openImportTablesDialog, openNewWorkspaceDialog } from './createDialogs.js';
import { confirmNetworkLoad, confirmUnsyncedSession } from './networkConfirm.js';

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
export const BUILTIN_COMMANDS = Object.freeze(/* @__PURE__ */ [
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
  { id: 'workspace.save', label: 'command.workspace.save', shortcut: 'Mod+S', group: 'workspace' },
  { id: 'workspace.open', label: 'command.workspace.open', group: 'workspace' },
  { id: 'workspace.new', label: 'command.workspace.new', group: 'workspace' },
  { id: 'network.generate', label: 'command.network.generate', group: 'network' },
  { id: 'network.import-tables', label: 'command.network.importTables', group: 'network' },
  { id: 'network.open', label: 'command.network.open', shortcut: 'Mod+O', group: 'network' },
  { id: 'network.save', label: 'command.network.save', group: 'network' },
  { id: 'selection.clear', label: 'command.selection.clear', shortcut: 'Escape', shortcutScope: 'canvas', group: 'selection' },
  { id: 'selection.delete', label: 'selection.delete.heading', shortcut: Object.freeze(['Delete', 'Backspace']), shortcutScope: 'canvas', group: 'selection' },
].map((entry) => Object.freeze(entry)));

// The panel that saves a network, and the one that lists what was opened.
const EXPORT_PANEL = 'export';
const EXPORT_NETWORK_TAB = 'network';
const DATA_PANEL = 'data';
const DATA_NODES_TAB = 'nodes';

const allows = (workspace, capability) => workspace.capabilities.allows([capability]);
const documentsOf = (workspace) => contextOf(workspace, 'documents') ?? null;
// The ending of the workspace files of the design preview, which the library reads.
const STUDIO_WORKSPACE_ENDING = '.helios-workspace';

/**
 * Asks for a workspace file and opens it as a new document. Used by the command `workspace.open`.
 * @param {import('./HeliosWorkspace.js').HeliosWorkspace} workspace
 * @param {{ file?: File | Blob | null }} [argument] - `file`: a file that was chosen already; the chooser is not shown then.
 * @returns {Promise<boolean>} Whether a document was opened. `false` when the user chose no file.
 */
async function openWorkspaceFile(workspace, argument) {
  const helios = workspace.helios;
  const formats = typeof helios?.networkFileFormats === 'function' ? helios.networkFileFormats() : [];
  const accept = [acceptOf(formats), STUDIO_WORKSPACE_ENDING].filter(Boolean).join(',');
  const file = argument?.file ?? await contextOf(workspace, 'files')?.open({ accept, purpose: 'workspace' }) ?? null;
  if (!file) return false;
  await documentsOf(workspace).importFile(file);
  contextOf(workspace, 'notices')?.show(resolveString(contextOf(workspace, 'strings'), 'command.workspace.open.done'), { kind: 'success' });
  return true;
}
// Whether a panel is registered and may open in this workspace.
const hasPanel = (workspace, id) => Boolean((workspace.registry ?? contextOf(workspace, 'registry'))?.panels?.has(id)) && workspace.allows(id);

/**
 * Asks for a network file and shows it. Used by the command `network.open`.
 *
 * With a document model the file goes into the documents (`loadFile`) and
 * nothing is asked. Without one the network replaces the engine's session,
 * so the 0.12 questions are asked as its Load button asked them: "Open
 * Network" before the file chooser when the session has work that is not
 * synced (with the file's name when the file was given), and, should the
 * engine fail to sync the session it leaves, whether to go on anyway
 * (`loadNetwork`'s `confirmUnsyncedSession`).
 * @param {import('./HeliosWorkspace.js').HeliosWorkspace} workspace
 * @param {{ file?: File | Blob | null }} [argument] - `file`: a file that was chosen already (dropped on a panel, for example); the chooser is not shown then.
 * @returns {Promise<boolean>} Whether a network was opened. `false` when the user chose no file, one whose name is not that of a network file (a notice says so), or did not confirm.
 */
async function openNetworkFile(workspace, argument) {
  const helios = workspace.helios;
  const files = contextOf(workspace, 'files');
  const strings = contextOf(workspace, 'strings');
  const formats = typeof helios.networkFileFormats === 'function' ? helios.networkFileFormats() : [];
  const given = argument?.file ?? null;
  const documents = contextOf(workspace, 'documents');
  const model = typeof documents?.loadFile === 'function';
  if (!model && !given && !(await confirmNetworkLoad(workspace))) return false;
  const file = given ?? await files?.open({ accept: acceptOf(formats), purpose: 'network' }) ?? null;
  if (!file) return false;
  const name = typeof file.name === 'string' ? file.name : '';
  const format = (typeof helios.networkFileFormat === 'function' ? helios.networkFileFormat(name) : null) ?? argument?.format ?? null;
  if (!format) {
    // The user's choice, not a fault of the program: said in a notice, and nothing changes.
    contextOf(workspace, 'notices')?.show(resolveString(strings, 'command.network.open.unknown', { name: name || '?' }), { kind: 'warning' });
    return false;
  }
  if (model) await documents.loadFile(file, format);
  else {
    if (given && !(await confirmNetworkLoad(workspace, { sourceName: name || null }))) return false;
    await helios.loadNetwork(file, {
      format,
      showLoadingOverlay: true,
      confirmUnsyncedSession: (detail) => confirmUnsyncedSession(workspace, { ...detail, sourceName: name || null }),
    });
  }
  if (hasPanel(workspace, DATA_PANEL)) workspace.open(DATA_PANEL, { tab: DATA_NODES_TAB });
  contextOf(workspace, 'notices')?.show(resolveString(strings, 'command.network.open.done', { name: name || format }), { kind: 'success' });
  return true;
}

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
  // With a network to act on: a document without one keeps the instance and offers nothing of what it holds.
  const shown = () => has() && workspace.empty !== true;
  const model = () => workspace.arrangement;
  // One switch of the dimension at a time for the commands of this workspace.
  const dimension = {};
  const actions = {
    'arrange.open': {
      enabled: () => workspace.arrangeable === true && workspace.empty !== true,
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
        const { id, focus = false, ...options } = typeof argument === 'string' ? { id: argument } : (argument ?? {});
        if (typeof id !== 'string' || !id) throw new TypeError('Helios UI: the command "panel.open" takes { id, tab, focus } or the id of a panel.');
        const panel = workspace.open(id, options);
        // `focus`: keyboard focus moves into the panel, as when the user pressed its button in the rail.
        if (focus !== true || !panel) return undefined;
        // Once the panel and its tab bar are drawn, so that the selected tab takes it.
        return Promise.resolve(panel.updateComplete).then(() => panel.tabBar?.updateComplete).then(() => {
          if (panel.isConnected) panel.focusPanel();
        });
      },
    },
    'panel.next': { enabled: () => model().openKeys().length > 0, run: () => { workspace.focusNextPanel(1); } },
    'panel.previous': { enabled: () => model().openKeys().length > 0, run: () => { workspace.focusNextPanel(-1); } },
    'view.fit': { enabled: shown, run: () => { toggleFit(helios()); } },
    'view.zoom-in': { enabled: shown, run: (argument) => { zoomView(helios(), factorOf(argument)); } },
    'view.zoom-out': { enabled: shown, run: (argument) => { zoomView(helios(), 1 / factorOf(argument)); } },
    'view.layout-toggle': { enabled: shown, run: () => { toggleLayout(helios()); } },
    'view.dimension': {
      enabled: has,
      run: async (argument) => {
        const given = typeof argument === 'string' ? argument : argument?.mode;
        // Without a dimension: the other one.
        const before = helios().mode();
        const mode = DIMENSIONS.includes(given) ? given : (before === '3d' ? '2d' : '3d');
        await switchDimension(helios(), mode, { state: dimension, settings: workspace.store });
        // The engine writes the key itself when the view switches, so the store reports no write of the
        // interface and the document would not hear of the change: it is told.
        if (helios().mode() !== before) documentsOf(workspace)?.markChanged?.('dimension');
      },
    },
    // The document that is shown is saved, and a notice says so. While a save runs the command waits for it.
    'workspace.save': {
      enabled: () => typeof documentsOf(workspace)?.save === 'function' && documentsOf(workspace).current() !== null,
      run: async () => {
        await documentsOf(workspace).save();
        contextOf(workspace, 'notices')?.show(resolveString(contextOf(workspace, 'strings'), 'documents.saved'), { kind: 'success', id: 'workspace.save' });
      },
    },
    // A workspace file of the user becomes a new document.
    'workspace.open': {
      enabled: () => allows(workspace, 'files') && typeof documentsOf(workspace)?.importFile === 'function',
      run: async (argument) => { await openWorkspaceFile(workspace, argument); },
    },
    // The dialogs that make a network or a document.
    'workspace.new': {
      enabled: () => typeof documentsOf(workspace)?.newDocument === 'function',
      run: async () => { await openNewWorkspaceDialog(workspace); },
    },
    'network.generate': {
      enabled: () => Boolean(workspace.helios) && (contextOf(workspace, 'registry')?.generators?.ids?.().length ?? 0) > 0,
      run: async () => { await openGenerateDialog(workspace); },
    },
    'network.import-tables': {
      enabled: () => Boolean(workspace.helios) && allows(workspace, 'files'),
      run: async () => { await openImportTablesDialog(workspace); },
    },
    // A network file of the user replaces the shown network: through the documents of the workspace when it
    // has them, so that the work before it is kept, else straight into the instance.
    'network.open': {
      enabled: () => has() && allows(workspace, 'files') && typeof helios().loadNetwork === 'function',
      run: async (argument) => { await openNetworkFile(workspace, argument); },
    },
    // Saving a network is a tab of the Export panel.
    'network.save': {
      enabled: () => shown() && allows(workspace, 'files') && hasPanel(workspace, EXPORT_PANEL),
      run: () => { workspace.open(EXPORT_PANEL, { tab: EXPORT_NETWORK_TAB }); },
    },
    'selection.clear': { enabled: () => shown() && selectionCount(helios()).total > 0, run: () => { clearSelection(helios()); } },
    'selection.delete': {
      enabled: () => shown() && helios().editing() === true && selectionCount(helios()).total > 0,
      run: async () => { await deleteSelection(helios(), workspace); },
    },
  };
  return BUILTIN_COMMANDS.map(({ label, ...entry }) => ({ ...entry, label: resolveString(strings, label), ...actions[entry.id] }));
}
