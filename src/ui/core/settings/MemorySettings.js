/**
 * A settings store that keeps values in memory, for pages without Helios and
 * for tests. It follows the same contract as `HeliosStatesStore`.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 7.1.
 */
import { normalizeOptions } from '../options.js';
import { cloneSettingValue, settingValuesEqual } from './equality.js';

function inferType(value) {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'string';
  if (Array.isArray(value)) return 'vector';
  return 'object';
}

// An entry may give its options as a function, for a list that is known only
// when the entry is read: the layouts a renderer offers.
function readOptions(ui) {
  if (typeof ui.options === 'function') ui.options = ui.options();
  if (Array.isArray(ui.options)) ui.options = normalizeOptions(ui.options);
  return ui;
}

/**
 * Normalizes an entry description to the `SettingEntry` shape.
 * @param {object} entry
 * @param {{ keepOptionsFunction?: boolean }} [options] - `keepOptionsFunction` leaves `ui.options` as it is when it is a function, for a store that calls it on every read.
 * @returns {{ type: string, default: unknown, scope?: string, description?: string, ui: object }}
 */
export function normalizeSettingEntry(entry = {}, { keepOptionsFunction = false } = {}) {
  const ui = { ...(entry.ui ?? {}) };
  if (!keepOptionsFunction || typeof ui.options !== 'function') readOptions(ui);
  if (ui.description === undefined && typeof entry.description === 'string' && entry.description) ui.description = entry.description;
  const type = entry.type === 'array' ? 'vector' : (entry.type ?? inferType(entry.default));
  return { ...entry, type, default: entry.default, ui };
}

/**
 * A plain settings store.
 *
 * @public
 * @example
 * const settings = new MemorySettings({
 *   'demo.size': { type: 'number', default: 1, ui: { label: 'Size', min: 0, max: 4 } },
 * });
 * settings.set('demo.size', 2);
 * settings.status('demo.size').state;   // 'changed'
 */
export class MemorySettings {
  #entries = new Map();
  #values = new Map();
  #changed = new Set();
  #subscriptions = new Set();
  #batch = null;

  /**
   * @param {Record<string, object>} [entries] - Key to entry: `{ type, default, ui }`.
   * @param {Record<string, unknown>} [values] - Initial values that differ from the defaults.
   */
  constructor(entries = {}, values = {}) {
    for (const [key, entry] of Object.entries(entries)) this.register(key, entry);
    for (const [key, value] of Object.entries(values)) this.set(key, value, { source: 'restore' });
  }

  /**
   * Adds or replaces an entry. A value the key already holds (set before the
   * entry was known, as a restored session does) is kept.
   * @param {string} key
   * @param {object} entry - `{ type, default, ui }`.
   * @returns {() => void} Removes the entry.
   */
  register(key, entry) {
    const normalized = normalizeSettingEntry(entry, { keepOptionsFunction: true });
    this.#entries.set(key, normalized);
    if (!this.#changed.has(key)) this.#values.set(key, cloneSettingValue(normalized.default));
    return () => {
      this.#entries.delete(key);
      this.#values.delete(key);
      this.#changed.delete(key);
    };
  }

  /**
   * @param {string} key
   * @returns {unknown}
   */
  get(key) {
    return this.#values.has(key) ? this.#values.get(key) : this.#entries.get(key)?.default;
  }

  /**
   * Writes a value. A key with no entry gets one, inferred from the value.
   * @param {string} key
   * @param {unknown} value
   * @param {{ source?: string, reason?: string }} [options]
   */
  set(key, value, options = {}) {
    // `inferred` marks an entry that only stands in until the key is registered.
    if (!this.#entries.has(key)) this.#entries.set(key, normalizeSettingEntry({ default: null, type: inferType(value), inferred: true }));
    const entry = this.#entries.get(key);
    const previous = this.get(key);
    const isDefault = settingValuesEqual(value, entry.default);
    const wasChanged = this.#changed.has(key);
    if (settingValuesEqual(previous, value) && wasChanged === !isDefault) return;
    this.#values.set(key, value);
    if (isDefault && options.source === 'reset') this.#changed.delete(key);
    else if (isDefault && !wasChanged) this.#changed.delete(key);
    else this.#changed.add(key);
    this.#emit({ key, value, previous, source: options.source ?? 'api', reason: options.reason });
  }

  /**
   * Returns a key, or every key under a prefix, to its default.
   * @param {string} keyOrPrefix
   */
  reset(keyOrPrefix) {
    this.transaction(() => {
      for (const key of this.#matching(keyOrPrefix)) {
        const entry = this.#entries.get(key);
        const previous = this.get(key);
        const wasChanged = this.#changed.delete(key);
        const value = cloneSettingValue(entry.default);
        this.#values.set(key, value);
        if (wasChanged || !settingValuesEqual(previous, value)) {
          this.#emit({ key, value, previous, source: 'reset', reason: 'reset' });
        }
      }
    });
  }

  /**
   * @param {string} keyOrPrefix
   * @returns {{ state: 'default' | 'changed' | 'partial', value: unknown, default: unknown }}
   */
  status(keyOrPrefix) {
    const entry = this.#entries.get(keyOrPrefix);
    const exact = this.#changed.has(keyOrPrefix);
    let children = 0;
    const prefix = `${keyOrPrefix}.`;
    for (const key of this.#changed) if (key.startsWith(prefix)) children += 1;
    return {
      state: exact ? 'changed' : (children > 0 ? 'partial' : 'default'),
      value: entry ? this.get(keyOrPrefix) : undefined,
      default: entry ? entry.default : undefined,
    };
  }

  /**
   * @param {string} key
   * @returns {object | null}
   */
  entry(key) {
    const entry = this.#entries.get(key);
    return entry ? { ...entry, ui: readOptions({ ...entry.ui }) } : null;
  }

  /**
   * @param {string} [prefix]
   * @returns {Array<[string, object]>}
   */
  entries(prefix = '') {
    return this.#matching(prefix).map((key) => [key, this.entry(key)]);
  }

  /**
   * Calls `callback({ key, value, previous, source })` when the key, or a key under the prefix, changes.
   * @param {string} keyOrPrefix
   * @param {(change: { key: string, value: unknown, previous: unknown, source: string }) => void} callback
   * @param {{ immediate?: boolean }} [options]
   * @returns {() => void}
   */
  subscribe(keyOrPrefix, callback, options = {}) {
    if (typeof callback !== 'function') return () => {};
    const subscription = { target: keyOrPrefix, callback };
    this.#subscriptions.add(subscription);
    if (options.immediate && this.#entries.has(keyOrPrefix)) {
      callback({ key: keyOrPrefix, value: this.get(keyOrPrefix), previous: undefined, source: 'subscribe' });
    }
    return () => this.#subscriptions.delete(subscription);
  }

  /**
   * Runs several writes and notifies subscribers once they are all done.
   * @param {() => void} run
   */
  transaction(run) {
    if (this.#batch) {
      run();
      return;
    }
    this.#batch = [];
    try {
      run();
    } finally {
      const changes = this.#batch;
      this.#batch = null;
      for (const change of changes) this.#deliver(change);
    }
  }

  /**
   * The values that differ from their defaults, for saving.
   * @returns {Record<string, unknown>}
   */
  snapshot() {
    return Object.fromEntries([...this.#changed].map((key) => [key, cloneSettingValue(this.get(key))]));
  }

  #matching(keyOrPrefix) {
    if (!keyOrPrefix) return [...this.#entries.keys()];
    const prefix = `${keyOrPrefix}.`;
    return [...this.#entries.keys()].filter((key) => key === keyOrPrefix || key.startsWith(prefix));
  }

  #emit(change) {
    if (this.#batch) this.#batch.push(change);
    else this.#deliver(change);
  }

  #deliver(change) {
    for (const subscription of [...this.#subscriptions]) {
      const { target } = subscription;
      if (!target || change.key === target || change.key.startsWith(`${target}.`)) subscription.callback(change);
    }
  }
}
