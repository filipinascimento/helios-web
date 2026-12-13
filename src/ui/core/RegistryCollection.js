/**
 * One collection of a registry: entries by id, with the entries of a parent
 * collection behind them.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 8.
 */

const HIDDEN = Symbol('helios.registry.hidden');

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

/**
 * One collection of a registry. Every collection has the same methods.
 *
 * A collection of specifications (`panels`, `tools`, `commands`, ...) takes
 * objects with an `id`: `register(spec)`. A keyed collection (`controls`,
 * `icons`, `strings`, `themes`) takes an id and a value: `register(id, value)`.
 *
 * @public
 * @template T
 */
export class RegistryCollection {
  #own = new Map();
  #listeners = new Set();
  #parent;
  #stopParent = null;
  #keyed;
  #prepare;

  /**
   * @param {string} name - The collection's name, used in error messages.
   * @param {{ parent?: RegistryCollection<T> | null, keyed?: boolean, entries?: Iterable<[string, T]>, prepare?: ((value: any, collection: RegistryCollection<T>) => T) | null }} [options] - `prepare` checks an entry before it is stored and returns what is stored; it throws for an entry that is not valid.
   */
  constructor(name, { parent = null, keyed = false, entries = null, prepare = null } = {}) {
    this.name = name;
    this.#parent = parent;
    this.#keyed = keyed;
    this.#prepare = prepare;
    for (const [id, value] of entries ?? []) this.#own.set(id, value);
  }

  #split(first, second, third) {
    if (this.#keyed || typeof first === 'string') {
      return { id: first, value: second, options: third ?? {} };
    }
    return { id: first?.id, value: first, options: second ?? {} };
  }

  #notify(change) {
    for (const listener of [...this.#listeners]) listener(change);
  }

  /**
   * Tells the subscribers of a change. For a collection that keeps more than
   * its entries (what was added to a panel, for example).
   * @protected
   * @param {{ type: string, id: string }} change
   */
  notify(change) {
    this.#notify(change);
  }

  /**
   * Adds an entry. Throws when the id exists in this registry, so that two
   * extensions that clash by accident are noticed. An id that exists only in
   * the parent registry is shadowed without an error.
   * @param {string | T} idOrSpec
   * @param {T | { replace?: boolean }} [valueOrOptions]
   * @param {{ replace?: boolean }} [options] - `replace: true` replaces on purpose.
   * @returns {() => void} Removes the entry, if it is still the one that was added.
   */
  register(idOrSpec, valueOrOptions, options) {
    const { id, value: given, options: resolved } = this.#split(idOrSpec, valueOrOptions, options);
    if (typeof id !== 'string' || !id) {
      throw new TypeError(`Helios UI: an entry of "${this.name}" needs an id.`);
    }
    if (given === undefined) throw new TypeError(`Helios UI: "${this.name}" entry "${id}" has no value.`);
    const existing = this.#own.get(id);
    const exists = this.#own.has(id) && existing !== HIDDEN;
    if (exists && !resolved.replace) {
      throw new Error(`Helios UI: "${id}" is already registered in "${this.name}". Pass { replace: true } or use set().`);
    }
    const value = this.#prepare ? this.#prepare(given, this) : given;
    // An entry that takes the place of a hidden one is a new entry: it comes after the ones that are there.
    if (existing === HIDDEN) this.#own.delete(id);
    this.#own.set(id, value);
    this.#notify({ type: exists ? 'replace' : 'register', id });
    return () => {
      if (this.#own.get(id) !== value) return;
      this.#own.delete(id);
      this.#notify({ type: 'unregister', id });
    };
  }

  /**
   * Adds or replaces an entry. A keyed collection also accepts one object of
   * several entries: `strings.set({ 'panel.close': 'Dismiss {name}' })`.
   * @param {string | T | Record<string, T>} idOrSpec
   * @param {T} [value]
   * @returns {() => void}
   */
  set(idOrSpec, value) {
    if (this.#keyed && value === undefined && isPlainObject(idOrSpec)) {
      const removers = Object.entries(idOrSpec).map(([id, entry]) => this.register(id, entry, { replace: true }));
      return () => removers.forEach((remove) => remove());
    }
    if (this.#keyed || typeof idOrSpec === 'string') return this.register(idOrSpec, value, { replace: true });
    return this.register(idOrSpec, { replace: true });
  }

  /**
   * The entry of an id, from this registry or the parent's.
   * @param {string} id
   * @returns {T | undefined}
   */
  get(id) {
    if (this.#own.has(id)) {
      const value = this.#own.get(id);
      return value === HIDDEN ? undefined : value;
    }
    return this.#parent?.get(id);
  }

  /**
   * @param {string} id
   * @returns {boolean}
   */
  has(id) {
    if (this.#own.has(id)) return this.#own.get(id) !== HIDDEN;
    return this.#parent?.has(id) ?? false;
  }

  /**
   * Every visible entry as `[id, value]`: own entries first, then inherited
   * ones, each in registration order.
   * @returns {Array<[string, T]>}
   */
  entries() {
    const result = [];
    for (const [id, value] of this.#own) {
      if (value !== HIDDEN) result.push([id, value]);
    }
    for (const [id, value] of this.#parent?.entries() ?? []) {
      if (!this.#own.has(id)) result.push([id, value]);
    }
    return result;
  }

  /** The visible entries' values. @returns {T[]} */
  list() {
    return this.entries().map(([, value]) => value);
  }

  /** The visible entries' ids. @returns {string[]} */
  ids() {
    return this.entries().map(([id]) => id);
  }

  /**
   * Removes an own entry, or hides an inherited one for this registry only.
   * @param {string} id
   * @returns {boolean} Whether a visible entry was removed.
   */
  unregister(id) {
    if (!this.has(id)) return false;
    if (this.#parent?.has(id)) this.#own.set(id, HIDDEN);
    else this.#own.delete(id);
    this.#notify({ type: 'unregister', id });
    return true;
  }

  /**
   * Gives the collection another parent: the collection whose entries it
   * inherits. Its own entries stay. The subscribers are told once, with
   * `{ type: 'inherit', id: '' }`: any inherited entry may have changed.
   * @param {RegistryCollection<T> | null} parent
   */
  inherit(parent) {
    const next = parent ?? null;
    if (next === this.#parent) return;
    this.#stopParent?.();
    this.#stopParent = null;
    this.#parent = next;
    if (this.#listeners.size === 0) return;
    this.#followParent();
    this.#notify({ type: 'inherit', id: '' });
  }

  #followParent() {
    if (!this.#parent || this.#stopParent) return;
    this.#stopParent = this.#parent.subscribe((change) => {
      if (!this.#own.has(change.id)) this.#notify(change);
    });
  }

  /**
   * Calls `callback({ type, id })` after any change, of this registry or the parent's.
   * (`'refresh'` is told by a collection that redraws on its own, `CommandCollection`.)
   * @param {(change: { type: 'register' | 'replace' | 'unregister' | 'inherit' | 'refresh', id: string }) => void} callback
   * @returns {() => void}
   */
  subscribe(callback) {
    if (typeof callback !== 'function') return () => {};
    this.#listeners.add(callback);
    this.#followParent();
    return () => {
      this.#listeners.delete(callback);
      if (this.#listeners.size === 0 && this.#stopParent) {
        this.#stopParent();
        this.#stopParent = null;
      }
    };
  }
}
