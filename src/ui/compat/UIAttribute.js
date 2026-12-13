// The attribute object of 0.12 (file 14, section 8): a value with a getter, an optional setter and
// subscribers, which the deprecated control factories and `bindHeliosAccessor` hand around. The new
// library binds a control to a state key instead; see docs/ui/settings-and-state.md.

function normalizeRange(range) {
  if (!range) return null;
  if (Array.isArray(range) && range.length >= 2) {
    const min = Number(range[0]);
    const max = Number(range[1]);
    if (Number.isFinite(min) && Number.isFinite(max)) return { min, max };
  }
  if (typeof range === 'object') {
    const min = Number(range.min);
    const max = Number(range.max);
    if (Number.isFinite(min) && Number.isFinite(max)) return { min, max };
  }
  return null;
}

/**
 * Observable UI attribute descriptor used to bind controls to Helios state.
 *
 * @deprecated Since 0.13; removed in 1.0. A control of the new library is bound to a settings key
 * (`key="…"`), or takes `value` and tells with the `helios-change` event.
 * @public
 * @apiSection User Interface
 * @param {object} options - Attribute descriptor.
 * @param {string} options.id - Stable attribute id.
 * @param {Function} options.get - Read callback.
 * @param {Function} [options.set] - Write callback.
 * @param {string} [options.label] - The label of the control; the id when not given.
 * @param {string} [options.type] - `'number'`, `'string'`, `'boolean'` or a name of the host's.
 * @param {boolean} [options.readOnly] - `true` when there is no setter.
 * @param {'onChange' | 'onCommit'} [options.updateMode] - When a control writes.
 * @param {number} [options.min]
 * @param {number} [options.max]
 * @param {number} [options.step]
 * @param {[number, number] | { min: number, max: number }} [options.domain] - The values the attribute accepts.
 * @param {[number, number] | { min: number, max: number }} [options.recommendedRange] - The values a slider offers.
 * @param {object} [options.meta] - Anything the host keeps with the attribute.
 */
export class UIAttribute {
  constructor(options) {
    if (!options?.id) throw new Error('UIAttribute requires an id');
    if (typeof options.get !== 'function') throw new Error('UIAttribute requires a get() function');
    const readOnly = Boolean(options.readOnly ?? (typeof options.set !== 'function'));
    this.id = options.id;
    this.label = options.label ?? options.id;
    this.type = options.type ?? 'unknown';
    this.readOnly = readOnly;
    this.updateMode = options.updateMode ?? 'onChange';
    this.get = options.get;
    this.set = readOnly ? null : options.set;
    this.min = options.min ?? null;
    this.max = options.max ?? null;
    this.step = options.step ?? null;
    this.domain = normalizeRange(options.domain);
    this.recommendedRange = normalizeRange(options.recommendedRange);
    this.meta = options.meta ?? {};
    this._listeners = new Set();
    this._lastValue = undefined;
    this._hasLast = false;
  }

  /**
   * Reads the value.
   * @returns {*}
   */
  value() {
    return this.get();
  }

  /**
   * Writes a value through the setter and tells the subscribers. Does nothing for a read-only attribute.
   * @param {*} value
   * @param {object} [context] - Passed to the setter.
   * @returns {void}
   */
  write(value, context) {
    if (this.readOnly || !this.set) return;
    this.set(value, context);
    this.notify();
  }

  /**
   * Reads the value and calls the subscribers when it differs from the last one they were given.
   * @returns {void}
   */
  notify() {
    const next = this.get();
    if (this._hasLast && Object.is(next, this._lastValue)) return;
    this._lastValue = next;
    this._hasLast = true;
    for (const listener of this._listeners) {
      listener(next);
    }
  }

  /**
   * Calls `listener` with the value when it changes.
   * @param {(value: *) => void} listener
   * @param {{ immediate?: boolean }} [options] - `immediate` (default `true`) calls it once now.
   * @returns {() => boolean} Stops the calls.
   */
  subscribe(listener, options = {}) {
    this._listeners.add(listener);
    if (options.immediate ?? true) {
      listener(this.get());
    }
    return () => this._listeners.delete(listener);
  }

  /**
   * @param {object} options - As the constructor, without `type`.
   * @returns {UIAttribute} An attribute of the type `'number'`.
   */
  static number(options) {
    return new UIAttribute({ ...options, type: 'number' });
  }

  /**
   * @param {object} options - As the constructor, without `type`.
   * @returns {UIAttribute} An attribute of the type `'string'`.
   */
  static string(options) {
    return new UIAttribute({ ...options, type: 'string' });
  }

  /**
   * @param {object} options - As the constructor, without `type`.
   * @returns {UIAttribute} An attribute of the type `'boolean'`.
   */
  static boolean(options) {
    return new UIAttribute({ ...options, type: 'boolean' });
  }
}
