/**
 * Capabilities: what the Helios instance and the host make possible. A
 * panel, a tool or a command whose `requires` names a missing capability is
 * not shown.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 8.3.
 */

/** The names of the built-in capabilities. A host may add names of its own. */
export const CAPABILITIES = Object.freeze(['helios', 'network', 'storage', 'editing', 'selection', 'files', 'sessions', 'sync', 'export', '3d']);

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
    sync: false,
    export: present && helios.behaviors?.has?.('exporter') === true,
    '3d': present && typeof helios.mode === 'function' && helios.mode() === '3d',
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

  /**
   * @param {object} [options]
   * @param {object | null} [options.helios] - The Helios instance.
   * @param {Record<string, boolean> | null} [options.overrides] - Capabilities the host sets: `{ files: false }`.
   */
  constructor({ helios = null, overrides = null } = {}) {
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
    // Sessions need storage, whatever the host allows.
    for (const [name, value] of this.#overrides) values[name] = name === 'sessions' ? value && values.storage : value;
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
