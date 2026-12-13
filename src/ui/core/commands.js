/**
 * Commands: named actions that tools, buttons, menu items and shortcuts run,
 * so that one action has one implementation and one rule for when it is
 * enabled.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 8.
 */
import { RegistryCollection } from './RegistryCollection.js';
import { parseShortcut } from './shortcuts.js';

/**
 * @typedef {object} CommandSpec
 * @property {string} id - `'workspace.save'`. A host's ids start with its own prefix: `'lab.snapshot'`.
 * @property {string} [label] - Shown in menus and tooltips.
 * @property {string | string[]} [shortcut] - `'Mod+S'`: `Mod` is Ctrl, or Cmd on a Mac.
 * @property {() => boolean} [enabled] - Whether the command can run now. Default: always.
 * @property {(argument?: unknown) => (unknown | Promise<unknown>)} run - What it does. The argument is what the caller gave: the event of a shortcut, the object of a `panel.open`.
 * @property {string} [group] - A name commands are listed under.
 * @property {string} [shortcutScope] - Where the shortcut is heard, when that is not everywhere: `'canvas'` for a key that means something else in a panel (Escape, Delete). The command itself runs from anywhere.
 */

function fail(message) {
  throw new TypeError(`Helios UI: ${message}`);
}

/**
 * Checks a command before a registry stores it, and returns the copy that is stored.
 * @public
 * @param {CommandSpec} value
 * @returns {Readonly<CommandSpec>} A frozen copy.
 * @throws {TypeError} For a command without an id or without `run`, and for a shortcut that cannot be read.
 * @example
 * normalizeCommandSpec({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run: () => saveSnapshot() });
 */
export function normalizeCommandSpec(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('a command is an object: { id, label, run }.');
  const { id, label = '', shortcut, enabled, run, group, shortcutScope } = value;
  if (typeof id !== 'string' || !id) fail('a command has an id.');
  if (typeof run !== 'function') fail(`the command "${id}" has a function run.`);
  if (typeof label !== 'string') fail(`the label of the command "${id}" is a string.`);
  if (enabled !== undefined && typeof enabled !== 'function') fail(`enabled of the command "${id}" is a function that returns true or false.`);
  if (group !== undefined && typeof group !== 'string') fail(`the group of the command "${id}" is a string.`);
  if (shortcutScope !== undefined && typeof shortcutScope !== 'string') fail(`shortcutScope of the command "${id}" is a name, such as 'canvas'.`);
  const spec = { id, label, run };
  if (shortcut !== undefined && shortcut !== null) {
    const list = [shortcut].flat();
    for (const text of list) {
      try {
        parseShortcut(text);
      } catch (error) {
        fail(`the command "${id}" has a shortcut that cannot be read. ${String(error.message).replace(/^Helios UI: /, '')}`);
      }
    }
    spec.shortcut = Array.isArray(shortcut) ? Object.freeze([...list]) : shortcut;
  }
  if (enabled) spec.enabled = enabled;
  if (group) spec.group = group;
  if (shortcutScope) spec.shortcutScope = shortcutScope;
  return Object.freeze(spec);
}

/**
 * The `commands` collection of a registry. Besides what every collection
 * has, it runs commands and says whether one is enabled.
 *
 * A subscriber is told of commands that are registered, replaced and
 * removed, and of `refresh()`: a button that runs a command reads whether
 * the command is enabled again each time.
 *
 * A command that fails is reported to the listeners of `onError` of the
 * collection it was run through (a workspace shows an error notice), and
 * `run` rejects. With no listener the error is logged.
 *
 * @public
 * @extends {RegistryCollection<CommandSpec>}
 * @example
 * ui.commands.register({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run: () => saveSnapshot(helios) });
 * await ui.commands.run('view.fit');        // resolves when the command has finished
 * ui.commands.enabled('selection.delete');  // false when nothing is selected
 */
export class CommandCollection extends RegistryCollection {
  #watchers = new Set();
  #errorListeners = new Set();

  /**
   * @param {{ parent?: RegistryCollection<CommandSpec> | null }} [options]
   */
  constructor({ parent = null } = {}) {
    super('commands', { parent, prepare: normalizeCommandSpec });
  }

  /**
   * Whether a command can run now.
   * @param {string} id
   * @returns {boolean} `false` for an id that is not registered.
   */
  enabled(id) {
    const spec = this.get(id);
    if (!spec) return false;
    return typeof spec.enabled === 'function' ? spec.enabled() !== false : true;
  }

  /**
   * Runs a command.
   * @param {string} id
   * @param {unknown} [argument] - Given to the command's `run`.
   * @returns {Promise<boolean>} Resolves when the command has finished: `true` when it ran, `false` when it is not enabled. Rejects with the command's error, after the listeners of `onError` were told.
   * @throws {RangeError} The promise rejects with it for an id that is not registered.
   */
  async run(id, argument) {
    const spec = this.get(id);
    if (!spec) {
      throw new RangeError(`Helios UI: no command is registered as "${id}".`);
    }
    if (!this.enabled(id)) return false;
    try {
      await spec.run(argument);
    } catch (error) {
      // eslint-disable-next-line no-console
      if (!this.#errorListeners.size) console.error(error);
      for (const listener of [...this.#errorListeners]) listener(error, spec);
      throw error;
    }
    return true;
  }

  /**
   * Calls `listener(error, spec)` when a command that was run through this
   * collection threw, or its promise was rejected, before `run` rejects.
   * @param {(error: unknown, spec: CommandSpec) => void} listener
   * @returns {() => void} Ends listening.
   */
  onError(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#errorListeners.add(listener);
    return () => this.#errorListeners.delete(listener);
  }

  /**
   * Tells the subscribers that what `enabled` gives may have changed: after
   * the selection changed, editing was turned on, a document was saved.
   */
  refresh() {
    for (const watcher of [...this.#watchers]) watcher({ type: 'refresh', id: '' });
  }

  /**
   * Calls `callback({ type, id })` after a command was registered, replaced
   * or removed (in this registry or the parent's), and with
   * `{ type: 'refresh', id: '' }` after `refresh()`.
   * @param {(change: { type: 'register' | 'replace' | 'unregister' | 'inherit' | 'refresh', id: string }) => void} callback
   * @returns {() => void}
   */
  subscribe(callback) {
    const stop = super.subscribe(callback);
    if (typeof callback !== 'function') return stop;
    this.#watchers.add(callback);
    return () => {
      this.#watchers.delete(callback);
      stop();
    };
  }
}
