/**
 * Capabilities: what the Helios instance and the host make possible. A
 * panel, a tool or a command whose `requires` names a missing capability is
 * not shown.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 8.3.
 */

/**
 * The names of the built-in capabilities. A host may add names of its own.
 * `debug` is off unless the host (or the engine option `debug`) sets it: it
 * shows the Diagnostics fold of the Workspace view on a page without documents.
 */
export const CAPABILITIES = Object.freeze(['helios', 'network', 'storage', 'editing', 'selection', 'files', 'sessions', 'documents', 'sync', 'export', '3d', 'debug']);

// The events of the instance after which a built-in capability may have changed.
const INSTANCE_EVENTS = Object.freeze(['editing:changed', 'mode:changed', 'network:replaced']);

// What the instance alone says. `files` is the host's to allow, and `sync` the host's to provide.
function readInstance(helios) {
  const present = Boolean(helios);
  const storage = present && Boolean(helios.storage) && String(helios.storage.type ?? '').toLowerCase() !== 'dummy';
  return {
    helios: present,
    network: present && Boolean(helios.network),
    storage,
    editing: present && typeof helios.editing === 'function' && helios.editing() === true,
    selection: present && helios.behaviors?.has?.('selection') === true,
    files: true,
    sessions: storage,
    // Decided by the scope, which knows whether it has a document model.
    documents: false,
    sync: false,
    export: present && helios.behaviors?.has?.('exporter') === true,
    '3d': present && typeof helios.mode === 'function' && helios.mode() === '3d',
    // The host's to set: `capabilities.set('debug', true)`.
    debug: false,
  };
}

/**
 * The capabilities of one workspace. They are read from the Helios instance,
 * and a host sets or overrides any of them. A subscriber is told the names
 * that changed.
 *
 * The built-in ones follow the instance's events `editing:changed`,
 * `mode:changed` and `network:replaced`. What has no event (a behavior that
 * is attached later, a storage manager that is replaced) is read again by
 * `refresh()`.
 *
 * `documents` says whether the scope has a document model (a
 * `DocumentController` in the context `documents`): the scope sets the
 * property `documents`, and a host can only turn the capability off.
 *
 * `debug` is `false` until the host sets it (`set('debug', true)`); the
 * engine option `debug` sets it. It shows the Diagnostics of the Workspace
 * view where the scope has no documents (file 14, section 4).
 *
 * `empty` is set by a workspace whose document has no network yet: the
 * instance still holds the network it had, and `network` reads `false`
 * whatever the instance and the host say.
 *
 * @public
 * @example
 * const capabilities = new Capabilities({ helios, overrides: { files: false } });
 * capabilities.has('editing');
 * capabilities.allows(['editing', 'selection']);
 * capabilities.subscribe(({ changed }) => { if (changed.includes('editing')) redraw(); });
 */
export class Capabilities {
  #helios = null;
  #overrides = new Map();
  #values = {};
  #listeners = new Set();
  #stops = [];
  #documents = false;
  #empty = false;

  /**
   * @param {object} [options]
   * @param {object | null} [options.helios] - The Helios instance.
   * @param {Record<string, boolean> | null} [options.overrides] - Capabilities the host sets: `{ files: false }`.
   * @param {boolean} [options.documents=false] - Whether the scope has a document model.
   */
  constructor({ helios = null, overrides = null, documents = false } = {}) {
    this.#documents = documents === true;
    for (const [name, value] of Object.entries(overrides ?? {})) {
      if (typeof value === 'boolean') this.#overrides.set(name, value);
    }
    this.#follow(helios);
    this.#values = this.#read();
  }

  /** The Helios instance the capabilities are read from, or `null`. @returns {object | null} */
  get helios() { return this.#helios; }

  /**
   * Reads the capabilities from another instance.
   * @param {object | null} helios
   */
  set helios(helios) {
    if ((helios ?? null) === this.#helios) return;
    this.#follow(helios);
    this.refresh();
  }

  /**
   * Whether a capability is there.
   * @param {string} name
   * @returns {boolean} `false` for a name nobody set.
   */
  /**
   * Whether the document that is shown has no network: `network` is `false`
   * then, though the instance holds the network of the document before.
   * @returns {boolean}
   */
  get empty() { return this.#empty; }

  set empty(value) {
    const next = value === true;
    if (next === this.#empty) return;
    this.#empty = next;
    this.refresh();
  }

  /** Whether the scope has a document model: what the capability `documents` reads. @returns {boolean} */
  get documents() { return this.#documents; }

  set documents(value) {
    const next = value === true;
    if (next === this.#documents) return;
    this.#documents = next;
    this.refresh();
  }

  has(name) {
    return this.#values[name] === true;
  }

  /**
   * Whether every capability of a list is there: what `requires` of a panel, a tool or a command asks.
   * @param {string[] | null | undefined} names - Nothing, or an empty list: `true`.
   * @returns {boolean}
   */
  allows(names) {
    for (const name of names ?? []) if (this.#values[name] !== true) return false;
    return true;
  }

  /**
   * Sets a capability, over what the instance says, or adds one of the host's own.
   * @param {string} name
   * @param {boolean | null | undefined} value - `null` or `undefined`: what the instance says again.
   * @throws {TypeError} For a name that is not a non-empty string, and for a value that is neither a boolean nor nothing.
   */
  set(name, value) {
    if (typeof name !== 'string' || !name) throw new TypeError('Helios UI: a capability has a name.');
    if (value == null) this.#overrides.delete(name);
    else if (typeof value === 'boolean') this.#overrides.set(name, value);
    else throw new TypeError(`Helios UI: the capability "${name}" is true or false.`);
    this.refresh();
  }

  /** Every capability by name. @returns {Record<string, boolean>} A copy. */
  snapshot() {
    return { ...this.#values };
  }

  /**
   * Reads everything again and tells the subscribers what changed.
   * @returns {string[]} The names that changed.
   */
  refresh() {
    const before = this.#values;
    const next = this.#read();
    const changed = [...new Set([...Object.keys(before), ...Object.keys(next)])].filter((name) => (before[name] === true) !== (next[name] === true));
    this.#values = next;
    if (changed.length) {
      for (const listener of [...this.#listeners]) listener({ changed });
    }
    return changed;
  }

  /**
   * Calls `listener({ changed })` after capabilities changed: `changed` holds their names.
   * @param {(change: { changed: string[] }) => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Ends following the instance. */
  destroy() {
    this.#follow(null);
    this.#listeners.clear();
  }

  #read() {
    const values = readInstance(this.#helios);
    values.documents = this.#documents;
    // Sessions need storage and documents a document model, whatever the host allows.
    const needs = { sessions: 'storage', documents: 'documents' };
    for (const [name, value] of this.#overrides) values[name] = needs[name] ? value && values[needs[name]] : value;
    // A document without a network: nothing of the network the instance still holds is offered.
    if (this.#empty) values.network = false;
    return values;
  }

  #follow(helios) {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#helios = helios ?? null;
    if (typeof helios?.on !== 'function') return;
    for (const type of INSTANCE_EVENTS) {
      const handler = () => this.refresh();
      const stop = helios.on(type, handler);
      this.#stops.push(typeof stop === 'function' ? stop : () => helios.off?.(type, handler));
    }
  }
}
