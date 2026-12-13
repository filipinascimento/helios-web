import { setInternal } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { HeliosNumberField } from './HeliosNumberField.js';
import { vectorFieldStyles } from './HeliosVectorField.styles.js';
import { clamp, clean, optionalNumber, parseNumber } from './numeric.js';

const CAPTIONS = Object.freeze(['x', 'y', 'z', 'w']);

/**
 * Two to four numbers edited together: a position, a direction given by its
 * components, an offset. Committing any component commits the whole array.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` with the whole array
 * @example
 * <helios-vector-field label="Light" value="[0.3, 0.65, -0.7]" normalized></helios-vector-field>
 */
export class HeliosVectorField extends HeliosControl {
  static tag = 'helios-vector-field';

  static styles = [vectorFieldStyles];

  static properties = {
    /** The numbers. Default: zeros. */
    value: { type: Array, attribute: 'value', reflect: false, default: null },
    /** How many components: 2, 3 or 4. Default: the length of the value, or 3. */
    size: { type: Number },
    /** The caption of each component. Default: x, y, z, w. */
    labels: { type: Array, attribute: 'labels', default: null },
    /** The least value of each component. */
    min: { type: Number },
    /** The greatest value of each component. */
    max: { type: Number },
    /** The amount an arrow key changes a component. */
    step: { type: Number },
    /** Significant digits shown when not editing. */
    digits: { type: Number, default: 4 },
    /** Rescales to unit length on commit. A zero vector is replaced by the default. */
    normalized: { type: Boolean, default: false },
  };

  /**
   * Reads a list of numbers from pasted text: `0.3, 0.65, -0.7` or `0.3 0.65 -0.7`.
   * @param {string} text
   * @returns {number[] | null} The numbers, or `null` when the text is not a list of two or more.
   */
  static parseList(text) {
    const parts = String(text ?? '').trim().replace(/^[[(]|[\])]$/g, '').split(/[\s,;]+/).filter(Boolean);
    if (parts.length < 2) return null;
    const numbers = parts.map((part) => parseNumber(part));
    return numbers.every((number) => number !== undefined) ? /** @type {number[]} */ (numbers) : null;
  }

  /**
   * Limits each component and, with `normalize`, rescales the vector to unit length.
   * @param {unknown} value
   * @param {{ size: number, min?: number, max?: number, normalize?: boolean, fallback?: unknown }} options - `fallback` replaces a zero vector that is to be normalized.
   * @returns {number[]} A new array.
   */
  static normalizeVector(value, { size, min, max, normalize = false, fallback } = {}) {
    const read = (source) => Array.from({ length: size }, (_, index) => clamp(optionalNumber(source?.[index]) ?? 0, min, max));
    let vector = read(Array.isArray(value) || ArrayBuffer.isView(value) ? value : []);
    if (normalize) {
      let length = Math.hypot(...vector);
      if (length === 0) {
        vector = read(Array.isArray(fallback) ? fallback : []);
        length = Math.hypot(...vector);
      }
      if (length > 0) vector = vector.map((component) => component / length);
    }
    return vector.map(clean);
  }

  #fields = [];
  #captions = [];
  #size = 0;

  renderControl() {
    this.setAttribute('role', 'group');
  }

  get focusTarget() {
    return this.#fields[0]?.focusTarget ?? this;
  }

  /** The group carries the name; each component is named with its caption. */
  get nameTarget() {
    return this;
  }

  /** The number of components. @returns {2 | 3 | 4} */
  get effectiveSize() {
    const wanted = optionalNumber(this.size) ?? (Array.isArray(this.value) ? this.value.length : 3);
    return /** @type {2 | 3 | 4} */ (Math.min(4, Math.max(2, Math.round(wanted))));
  }

  update(changed) {
    if (this.effectiveSize !== this.#size) this.#rebuild();
    super.update(changed);
  }

  updateControl() {
    this.removeAttribute('tabindex');
    if (!Array.isArray(this.value) || this.value.length !== this.#size) setInternal(this, 'value', this.#fit(this.value));
    const label = this.accessibleLabel;
    const captions = Array.isArray(this.labels) ? this.labels : CAPTIONS;
    this.#fields.forEach((field, index) => {
      const caption = String(captions[index] ?? CAPTIONS[index]);
      this.#captions[index].textContent = caption;
      Object.assign(field, {
        value: this.value[index],
        min: this.min,
        max: this.max,
        step: this.step,
        digits: this.digits,
        disabled: this.blocked,
        readOnly: this.readOnly,
        busy: this.busy,
        label: label ? this.t('vector.component', { label, axis: caption }) : caption,
      });
    });
  }

  normalizeValue(value) {
    return HeliosVectorField.normalizeVector(value, {
      size: this.#size || this.effectiveSize,
      min: optionalNumber(this.min),
      max: optionalNumber(this.max),
      normalize: this.normalized,
      fallback: this.defaultValue,
    });
  }

  // The value at the control's size, without normalizing: what a value set from code shows.
  #fit(value) {
    return HeliosVectorField.normalizeVector(value, { size: this.#size });
  }

  #rebuild() {
    this.#size = this.effectiveSize;
    this.#captions = [];
    this.#fields = Array.from({ length: this.#size }, (_, index) => {
      const field = this.el(HeliosNumberField, { embedded: true });
      field.classList.add('helios-vector-field__field');
      field.addEventListener('helios-commit', (event) => {
        const next = [...this.#fit(this.value)];
        next[index] = event.detail.value;
        this.commit(next, { final: event.detail.final });
        this.requestUpdate('parts');
      });
      for (const type of ['input', 'change', 'helios-error']) field.addEventListener(type, (event) => event.stopPropagation());
      field.addEventListener('helios-paste', (event) => {
        // A pasted list fills the components from the first.
        const numbers = HeliosVectorField.parseList(event.detail.text);
        if (!numbers) return;
        event.preventDefault();
        const next = [...this.#fit(this.value)];
        numbers.slice(0, this.#size).forEach((number, at) => { next[at] = number; });
        this.commit(next);
        this.requestUpdate('parts');
      });
      const caption = this.el('span', { class: 'helios-vector-field__caption', 'aria-hidden': 'true' });
      this.#captions.push(caption);
      return field;
    });
    this.replaceChildren(...this.#fields.map((field, index) => this.el('span', { class: 'helios-vector-field__component' }, this.#captions[index], field)));
  }
}
