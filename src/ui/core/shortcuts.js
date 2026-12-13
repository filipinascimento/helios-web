/**
 * Keyboard shortcuts of commands: how a shortcut is written, which key event
 * it matches, how it is shown, and the listener that runs the command.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 8.
 */

const MODIFIERS = Object.freeze(['mod', 'ctrl', 'alt', 'shift', 'meta']);

// Key names that are written another way than `KeyboardEvent.key` gives them.
const KEY_ALIASES = Object.freeze({ space: ' ', esc: 'escape', del: 'delete', plus: '+' });

// How keys are shown. Letters and digits are shown as they are, in upper case.
const KEY_FACES = Object.freeze({
  ' ': 'Space', escape: 'Esc', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', enter: '↵', backspace: '⌫',
});
const MAC_MODIFIERS = Object.freeze({ ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘', mod: '⌘' });
const PC_MODIFIERS = Object.freeze({ ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Meta', mod: 'Ctrl' });

/**
 * @typedef {object} Shortcut
 * @property {boolean} mod - Ctrl, or Cmd on a Mac.
 * @property {boolean} ctrl
 * @property {boolean} alt
 * @property {boolean} shift
 * @property {boolean} meta
 * @property {string} key - The key as `KeyboardEvent.key` gives it, in lower case.
 */

/**
 * Whether the page runs on a Mac, an iPhone or an iPad, where the command
 * key takes the place of Ctrl.
 * @public
 * @param {{ userAgentData?: { platform?: string }, platform?: string, userAgent?: string } | null} [navigator] - Default: the navigator of the page.
 * @returns {boolean}
 */
export function isApplePlatform(navigator = globalThis.navigator) {
  const platform = navigator?.userAgentData?.platform || navigator?.platform || navigator?.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/**
 * Reads a shortcut: modifiers and one key, joined by `+`. The modifiers are
 * `Mod` (Ctrl, or Cmd on a Mac), `Ctrl`, `Alt`, `Shift` and `Meta`; the key
 * is named as `KeyboardEvent.key` names it (`S`, `F6`, `Delete`,
 * `ArrowLeft`), without regard to case. `Space`, `Esc`, `Del` and `Plus` are
 * read too.
 * @public
 * @param {string} text - `'Mod+S'`, `'Shift+F6'`, `'Delete'`.
 * @returns {Shortcut}
 * @throws {TypeError} For a text without a key, with two keys, or with a modifier named twice.
 * @example
 * parseShortcut('Mod+Shift+S');   // { mod: true, ctrl: false, alt: false, shift: true, meta: false, key: 's' }
 */
export function parseShortcut(text) {
  if (typeof text !== 'string' || !text.trim()) throw new TypeError('Helios UI: a shortcut is a text such as "Mod+S".');
  const shortcut = { mod: false, ctrl: false, alt: false, shift: false, meta: false, key: '' };
  // A "+" at the end is the key itself: "Mod++".
  const parts = text.trim() === '+' ? ['+'] : text.trim().replace(/\+\+$/, '+plus').split('+').map((part) => part.trim());
  for (const part of parts) {
    const name = part.toLowerCase();
    if (!name) throw new TypeError(`Helios UI: the shortcut "${text}" has an empty part.`);
    if (MODIFIERS.includes(name)) {
      if (shortcut[name]) throw new TypeError(`Helios UI: the shortcut "${text}" names ${part} twice.`);
      shortcut[name] = true;
    } else {
      if (shortcut.key) throw new TypeError(`Helios UI: the shortcut "${text}" has two keys. A shortcut is modifiers and one key.`);
      shortcut.key = KEY_ALIASES[name] ?? name;
    }
  }
  if (!shortcut.key) throw new TypeError(`Helios UI: the shortcut "${text}" has no key.`);
  return shortcut;
}

/**
 * One text for all the ways a shortcut can be written: `'mod+shift+s'`.
 * @public
 * @param {string | Shortcut} shortcut
 * @returns {string}
 */
export function shortcutId(shortcut) {
  const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  return [...MODIFIERS.filter((name) => parsed[name]), parsed.key === ' ' ? 'space' : parsed.key].join('+');
}

/**
 * Whether a key event is a shortcut: the key, and exactly its modifiers.
 * @public
 * @param {string | Shortcut} shortcut
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, shiftKey?: boolean }} event
 * @param {{ apple?: boolean }} [options] - `apple`: `Mod` is the command key. Default: by the platform.
 * @returns {boolean}
 */
export function matchesShortcut(shortcut, event, { apple = isApplePlatform() } = {}) {
  const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  if (typeof event?.key !== 'string' || event.key.toLowerCase() !== parsed.key) return false;
  const ctrl = parsed.ctrl || (parsed.mod && !apple);
  const meta = parsed.meta || (parsed.mod && apple);
  return Boolean(event.ctrlKey) === ctrl && Boolean(event.metaKey) === meta
    && Boolean(event.altKey) === parsed.alt && Boolean(event.shiftKey) === parsed.shift;
}

/**
 * A shortcut as the user reads it: "⌘S" on a Mac, "Ctrl+S" elsewhere.
 * @public
 * @param {string | Shortcut} shortcut
 * @param {{ apple?: boolean }} [options] - Default: by the platform.
 * @returns {string}
 * @example
 * formatShortcut('Mod+Shift+S', { apple: true });    // '⇧⌘S'
 * formatShortcut('Mod+Shift+S', { apple: false });   // 'Ctrl+Shift+S'
 */
export function formatShortcut(shortcut, { apple = isApplePlatform() } = {}) {
  const parsed = typeof shortcut === 'string' ? parseShortcut(shortcut) : shortcut;
  const key = KEY_FACES[parsed.key] ?? (parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key.charAt(0).toUpperCase() + parsed.key.slice(1));
  if (apple) {
    // In the order of the Mac's own menus: control, option, shift, command.
    const faces = ['ctrl', 'alt', 'shift', 'meta', 'mod'].filter((name) => parsed[name]).map((name) => MAC_MODIFIERS[name]);
    return [...new Set(faces), key].join('');
  }
  const faces = ['mod', 'ctrl', 'alt', 'shift', 'meta'].filter((name) => parsed[name]).map((name) => PC_MODIFIERS[name]);
  return [...new Set(faces), key].join('+');
}

/**
 * Whether keys pressed in an element are text or a value the user is
 * entering: a text field, a select, a slider, a spin button or an editable
 * element. A shortcut without `Mod` is not run there.
 * @public
 * @param {Element | null | undefined} element - The element that has the focus.
 * @returns {boolean}
 */
export function isTypingTarget(element) {
  if (!element || element.nodeType !== 1) return false;
  if (element.isContentEditable) return true;
  const tag = element.localName;
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') return !['button', 'checkbox', 'radio', 'submit', 'reset', 'image', 'file', 'color'].includes(element.type);
  const role = element.getAttribute('role');
  return role === 'textbox' || role === 'searchbox' || role === 'combobox' || role === 'slider' || role === 'spinbutton' || role === 'listbox';
}

// Whether a shortcut can be run while the user types: one with the main modifier, or a function key, which
// types nothing and which no field uses.
const FUNCTION_KEY = /^f([1-9]|1\d|2[0-4])$/;
const worksWhileTyping = (shortcut) => shortcut.mod || shortcut.ctrl || shortcut.meta || FUNCTION_KEY.test(shortcut.key);

/**
 * The shortcuts of the commands of one registry. It keeps the table of which
 * shortcut runs which command in step with the commands, and runs a command
 * when its shortcut is pressed inside an element it listens to.
 *
 * @public
 * @example
 * const shortcuts = new Shortcuts({ commands: ui.commands });
 * const stop = shortcuts.listen(workspace);
 * shortcuts.list();   // [{ shortcut: 'Mod+S', command: 'workspace.save', label: 'Save workspace', face: 'Ctrl+S' }]
 */
export class Shortcuts {
  #commands;
  #apple;
  #scopes;
  #table = null;          // id of a shortcut → { shortcut, parsed, command, label, scope }
  #stopCommands = null;
  #listening = new Map(); // target → the function that ends listening to it

  /**
   * @param {object} options
   * @param {{ entries(): Array<[string, object]>, subscribe?(callback: () => void): () => void, enabled?(id: string): boolean, run(id: string, argument?: unknown): unknown }} options.commands - The commands: a registry's collection.
   * @param {boolean} [options.apple] - Whether `Mod` is the command key. Default: by the platform.
   * @param {Record<string, (target: Element | null) => boolean>} [options.scopes] - The places a command's `shortcutScope` can name: each says whether the element that has the focus is in it. A shortcut whose scope is not listed is never heard.
   */
  constructor({ commands, apple = isApplePlatform(), scopes = {} }) {
    if (!commands || typeof commands.entries !== 'function' || typeof commands.run !== 'function') {
      throw new TypeError('Helios UI: shortcuts need the commands of a registry.');
    }
    this.#commands = commands;
    this.#apple = Boolean(apple);
    this.#scopes = { ...scopes };
    this.#stopCommands = commands.subscribe?.(() => { this.#table = null; }) ?? null;
  }

  /** Whether `Mod` is the command key. @returns {boolean} */
  get apple() { return this.#apple; }

  /**
   * Every binding, in the order of the commands: for a help view.
   * @returns {Array<{ shortcut: string, command: string, label: string, face: string, scope: string }>} `face` is the shortcut as the user reads it; `scope` is where it is heard, empty for everywhere.
   */
  list() {
    return [...this.#bindings().values()].map(({ shortcut, command, label, parsed, scope }) => ({
      shortcut, command, label, face: formatShortcut(parsed, { apple: this.#apple }), scope,
    }));
  }

  /**
   * The shortcut of a command as the user reads it, for a tooltip.
   * @param {string} id - A command id.
   * @returns {string} Empty for a command without a shortcut, and for one whose shortcut a later command took.
   */
  faceOf(id) {
    for (const binding of this.#bindings().values()) {
      if (binding.command === id) return formatShortcut(binding.parsed, { apple: this.#apple });
    }
    return '';
  }

  /**
   * The command a key event runs.
   * @param {KeyboardEvent} event
   * @returns {string | null} The command id, or `null`.
   */
  commandFor(event) {
    for (const binding of this.#bindings().values()) {
      if (matchesShortcut(binding.parsed, event, { apple: this.#apple })) return binding.command;
    }
    return null;
  }

  /**
   * Runs the command of a key event. Nothing runs while the user types,
   * unless the shortcut has `Mod`, `Ctrl` or `Meta` or is a function key
   * (`F6`); nothing runs outside
   * the place a command's `shortcutScope` names; nothing runs for a command
   * that is not enabled. The browser then keeps the key.
   * @param {KeyboardEvent} event
   * @returns {boolean} Whether a command ran. The default action of the event was then prevented.
   */
  handle(event) {
    if (event.defaultPrevented || event.isComposing) return false;
    let found = null;
    for (const binding of this.#bindings().values()) {
      if (matchesShortcut(binding.parsed, event, { apple: this.#apple })) { found = binding; break; }
    }
    if (!found) return false;
    const target = event.composedPath?.()[0] ?? event.target;
    if (!worksWhileTyping(found.parsed) && isTypingTarget(target)) return false;
    if (found.scope && this.#scopes[found.scope]?.(target ?? null) !== true) return false;
    if (typeof this.#commands.enabled === 'function' && this.#commands.enabled(found.command) === false) return false;
    event.preventDefault();
    // The command reports its own error; nothing is left unhandled here.
    Promise.resolve().then(() => this.#commands.run(found.command, event)).catch(() => {});
    return true;
  }

  /**
   * Hears the keys pressed inside an element, or in a document.
   * @param {EventTarget} target - The host element of a workspace, or a document.
   * @returns {() => void} Ends listening.
   */
  listen(target) {
    if (this.#listening.has(target)) return this.#listening.get(target);
    const onKey = (event) => { this.handle(event); };
    target.addEventListener('keydown', onKey);
    const stop = () => {
      target.removeEventListener('keydown', onKey);
      this.#listening.delete(target);
    };
    this.#listening.set(target, stop);
    return stop;
  }

  /** Ends everything: no element is listened to, and the commands are not followed. */
  destroy() {
    for (const stop of [...this.#listening.values()]) stop();
    this.#stopCommands?.();
    this.#stopCommands = null;
    this.#table = null;
  }

  // Built when it is asked for after the commands changed. A later command takes the shortcut of an earlier one.
  #bindings() {
    if (this.#table) return this.#table;
    const table = new Map();
    for (const [id, spec] of this.#commands.entries()) {
      for (const shortcut of [spec?.shortcut ?? []].flat()) {
        let parsed;
        try {
          parsed = parseShortcut(shortcut);
        } catch (error) {
          console.warn(`Helios UI: the command "${id}" has a shortcut that cannot be read. ${error.message}`);
          continue;
        }
        const key = this.#keyOf(parsed);
        const taken = table.get(key);
        if (taken && taken.command !== id) {
          console.warn(`Helios UI: the shortcut ${shortcut} of the command "${id}" is also the shortcut of "${taken.command}". It runs "${id}".`);
          table.delete(key);
        }
        table.set(key, { shortcut, parsed, command: id, label: typeof spec.label === 'string' && spec.label ? spec.label : id, scope: spec.shortcutScope ?? '' });
      }
    }
    this.#table = table;
    return table;
  }

  // On this platform "Mod+S" and "Ctrl+S" (or "Meta+S") are one shortcut.
  #keyOf(parsed) {
    const ctrl = parsed.ctrl || (parsed.mod && !this.#apple);
    const meta = parsed.meta || (parsed.mod && this.#apple);
    return shortcutId({ ...parsed, mod: false, ctrl, meta });
  }
}
