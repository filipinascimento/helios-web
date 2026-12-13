/**
 * The settings store over `helios.states`: what binds a control to the engine.
 * Each method forwards to the state manager method of the same name.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 7.1.
 */
import { normalizeSettingEntry } from './MemorySettings.js';

/**
 * Adapts a Helios state manager to the `SettingsStore` interface.
 *
 * @public
 * @example
 * const settings = new HeliosStatesStore(helios.states);
 * settings.set('behaviors.appearance.nodeSizeScale', 2, { source: 'ui' });
 */
export class HeliosStatesStore {
  #states;

  /**
   * @param {object} states - `helios.states`, a `HeliosStateManager`.
   */
  constructor(states) {
    if (!states || typeof states.get !== 'function' || typeof states.subscribe !== 'function') {
      throw new TypeError('Helios UI: HeliosStatesStore needs a Helios state manager (helios.states).');
    }
    this.#states = states;
  }

  /** The state manager behind the store. */
  get states() { return this.#states; }

  /**
   * @param {string} key
   * @returns {unknown}
   */
  get(key) {
    return this.#states.get(key);
  }

  /**
   * @param {string} key
   * @param {unknown} value
   * @param {{ source?: string, reason?: string }} [options] - `source` defaults to `'ui'`.
   */
  set(key, value, options = {}) {
    this.#states.set(key, value, { source: 'ui', ...options });
  }

  /**
   * @param {string} keyOrPrefix
   */
  reset(keyOrPrefix) {
    this.#states.reset(keyOrPrefix, { source: 'ui', reason: 'reset' });
  }

  /**
   * @param {string} keyOrPrefix
   * @returns {{ state: 'default' | 'changed' | 'partial', value: unknown, default: unknown }}
   */
  status(keyOrPrefix) {
    const status = this.#states.status(keyOrPrefix);
    return { state: status.state, value: status.value, default: status.default ?? undefined };
  }

  /**
   * @param {string} key
   * @returns {object | null}
   */
  entry(key) {
    const entry = this.#states.entry(key);
    return entry ? normalizeSettingEntry(entry) : null;
  }

  /**
   * Registers an entry in the state manager. A value the session already holds
   * for the key is kept and applied.
   * @param {string} key
   * @param {object} entry - `{ type, default, scope?, persist?, ui? }`.
   * @param {{ owner?: object | null }} [options] - `owner`: an object the state manager files the entry under. A plain object without methods; a string is not accepted, because the state manager looks for a method of the owner named like the key.
   * @returns {() => void} Removes the entry.
   */
  register(key, entry, { owner = null } = {}) {
    if (owner !== null && typeof owner !== 'object') throw new TypeError('Helios UI: the owner of a state entry is an object.');
    return this.#states.register(owner, '', { [key]: entry });
  }

  /**
   * @param {string} [prefix]
   * @returns {Array<[string, object]>}
   */
  entries(prefix = '') {
    return this.#states.entriesFor(prefix).map(([key, entry]) => [key, normalizeSettingEntry(entry)]);
  }

  /**
   * @param {string} keyOrPrefix
   * @param {(change: { key: string, value: unknown, previous: unknown, source: string }) => void} callback
   * @param {{ immediate?: boolean }} [options]
   * @returns {() => void}
   */
  subscribe(keyOrPrefix, callback, options = {}) {
    if (typeof callback !== 'function') return () => {};
    const stop = this.#states.subscribe(keyOrPrefix, (value, detail = {}) => {
      const key = detail.key ?? keyOrPrefix;
      callback({
        key,
        value: Object.hasOwn(detail, 'newValue') ? detail.newValue : value,
        previous: detail.oldValue,
        source: detail.source ?? 'state',
        reason: detail.reason,
      });
    });
    if (options.immediate && this.#states.entry(keyOrPrefix)) {
      callback({ key: keyOrPrefix, value: this.#states.get(keyOrPrefix), previous: undefined, source: 'subscribe' });
    }
    return stop;
  }

  /**
   * @param {() => void} run
   */
  transaction(run) {
    this.#states.transaction({ source: 'ui' }, () => run());
  }
}
