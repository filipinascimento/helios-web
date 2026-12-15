import { setInternal } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { modeSwitchStyles } from './HeliosModeSwitch.styles.js';
import { normalizeOptions, optionIndex } from '../../core/options.js';

/**
 * One switch with two named states, for a choice between two modes where
 * both names should stay visible: 2D and 3D, Orbit and Pan.
 *
 * The stored value is the option's value, never a boolean. A change may take
 * time (a camera transition); the control is then `busy`, and a choice made
 * meanwhile is applied when the running change settles.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-mode-switch label="Dimension" options='[["2d","2D"],["3d","3D"]]' key="scene.dimension"></helios-mode-switch>
 */
export class HeliosModeSwitch extends HeliosControl {
  static tag = 'helios-mode-switch';

  static styles = [modeSwitchStyles];

  static properties = {
    /** Exactly two options: the first is the off state, the second the on state. */
    options: { type: Array, attribute: 'options', default: null },
    /** The value of one of the two options. */
    value: { type: Object, attribute: 'value' },
  };

  /**
   * Checks and normalizes the two options.
   * @param {unknown} options
   * @returns {[import('./options.js').ControlOption, import('./options.js').ControlOption]}
   * @throws {TypeError} When there are not exactly two options.
   */
  static pair(options) {
    const list = normalizeOptions(options);
    if (list.length !== 2) throw new TypeError(`Helios UI: a mode switch takes exactly two options; it was given ${Array.isArray(options) ? options.length : 'none'}.`);
    return /** @type {any} */ (list);
  }

  #thumb;
  #names = [];
  #pair = null;
  #queued = null;
  #settling = null;

  renderControl() {
    this.setAttribute('role', 'switch');
    this.#thumb = this.el('span', { class: 'helios-mode-switch__thumb' });
    this.#names = [0, 1].map((index) => this.el('span', { class: 'helios-mode-switch__option', 'aria-hidden': 'true', id: this.uid(`option-${index}`) }));
    this.append(this.#thumb, ...this.#names);
  }

  connected() {
    this.listen(this, 'click', () => this.#choose(this.#shownIndex() === 1 ? 0 : 1));
    this.listen(this, 'keydown', (event) => {
      let index;
      if (event.key === ' ' || event.key === 'Enter') index = this.#shownIndex() === 1 ? 0 : 1;
      else if (event.key === 'ArrowLeft' || event.key === 'Home') index = 0;
      else if (event.key === 'ArrowRight' || event.key === 'End') index = 1;
      else return;
      event.preventDefault();
      this.#choose(index);
    });
  }

  updateControl(changed) {
    if (changed.has('options') || !this.#pair) {
      this.#pair = this.options == null ? null : HeliosModeSwitch.pair(this.options);
      this.#names.forEach((name, index) => { name.textContent = this.#pair?.[index].label ?? ''; });
      if (this.#pair && this.#indexOf(this.value) < 0) setInternal(this, 'value', this.normalizeValue(this.value));
    }
    const shown = this.#shownIndex();
    this.setAttribute('aria-checked', String(shown === 1));
    this.setAttribute('data-shown', shown === 1 ? 'on' : 'off');
    this.#names.forEach((name, index) => name.toggleAttribute('data-current', index === shown));
    if (this.#pair) {
      const [off, on] = this.#pair;
      const label = this.accessibleLabel;
      // The name tells the state the switch turns on: "Dimension, 3D".
      if (this.labelledBy) this.setAttribute('aria-labelledby', `${this.labelledBy} ${this.#names[1].id}`);
      else this.setAttribute('aria-label', label ? `${label}, ${on.label}` : on.label);
      // The description says what each state selects, after the hint when the switch has one.
      const modes = this.t('modeSwitch.description', { off: off.label, on: on.label });
      const hint = this.hintText;
      this.setAttribute('aria-description', hint ? `${hint} ${modes}` : modes);
    }
  }

  normalizeValue(value) {
    const pair = this.#pair ?? (this.options == null ? null : HeliosModeSwitch.pair(this.options));
    if (!pair) return value;
    const index = optionIndex(pair, value);
    if (index >= 0) return pair[index].value;
    // A value that matches neither option selects the default, or the first option.
    const fallback = optionIndex(pair, this.defaultValue);
    return pair[fallback >= 0 ? fallback : 0].value;
  }

  /**
   * Queues a value while a change runs, instead of ignoring it as other
   * controls do: the last choice is applied when the running change settles.
   */
  commit(value, options = {}) {
    if (!this.busy || options.whileBusy) return this.#start(value, options);
    if (this.blocked || this.readOnly) return undefined;
    this.#queued = [this.normalizeValue(value)];
    this.requestUpdate('queued');
    return this.#settling ?? undefined;
  }

  /**
   * Applies a value when the control is not bound to a key. Return a promise
   * for a change that takes time; the control is busy until it settles, and
   * returns to the value from before when it rejects. A subclass overrides
   * it; a host with one switch assigns a function to the element.
   * @protected
   * @param {unknown} value
   * @returns {Promise<void> | void}
   */
  // eslint-disable-next-line no-unused-vars
  apply(value) {}

  #indexOf(value) {
    return this.#pair ? optionIndex(this.#pair, value) : -1;
  }

  #shownIndex() {
    const shown = this.#queued ? this.#queued[0] : this.value;
    return this.#indexOf(shown) === 1 ? 1 : 0;
  }

  #choose(index) {
    if (!this.#pair || this.blocked || this.readOnly) return;
    this.commit(this.#pair[index].value);
  }

  #start(value, options) {
    const previous = this.value;
    const wasBound = this.bound;
    let pending = super.commit(value, options);
    if (!wasBound && pending === undefined && !this.valuesEqual(previous, this.value)) {
      const applied = this.apply(this.value);
      if (typeof applied?.then === 'function') pending = this.#applyUnbound(applied, previous);
    }
    if (typeof pending?.then !== 'function') return pending;
    // Hold `busy` across the running change and a queued one after it.
    const release = this.holdBusy();
    const settling = pending.then(() => this.#drain(), (error) => {
      this.#queued = null;
      this.requestUpdate('queued');
      throw error;
    }).finally(release);
    settling.catch(() => {});
    this.#settling = settling;
    settling.finally(() => {
      if (this.#settling === settling) this.#settling = null;
    }).catch(() => {});
    return settling;
  }

  #drain() {
    const queued = this.#queued;
    this.#queued = null;
    this.requestUpdate('queued');
    if (!queued || this.valuesEqual(queued[0], this.value)) return undefined;
    return this.#start(queued[0], { whileBusy: true });
  }

  async #applyUnbound(applied, previous) {
    try {
      await applied;
    } catch (error) {
      setInternal(this, 'value', previous);
      this.emit('helios-error', { error, key: undefined });
      throw error;
    }
  }
}
