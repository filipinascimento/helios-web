import { HeliosControl } from './HeliosControl.js';
import { HeliosNumberField } from './HeliosNumberField.js';
import { HeliosSlider } from './HeliosSlider.js';
import { valueControlStyles } from './HeliosValueControl.styles.js';
import { clamp, clean, defaultStep, formatNumber, isInteger, optionalNumber, resolveRange } from './numeric.js';

/**
 * A slider and a number field for one value: the control behind most settings.
 *
 * It has two ranges. The hard range (`min`, `max`) is what the value may be;
 * the soft range (`softMin`, `softMax`) is what the slider covers. The field
 * accepts any value in the hard range.
 *
 * @public
 * @fires input - `{ value, key }` while the value changes
 * @fires change - `{ value, previous, key }` once per commit
 * @example
 * <helios-value-control label="Node size" min="0" max="100" soft-min="0.25" soft-max="3" step="0.01" value="1"></helios-value-control>
 * <helios-value-control key="behaviors.labels.fontSizeScale"></helios-value-control>
 */
export class HeliosValueControl extends HeliosControl {
  static tag = 'helios-value-control';

  static styles = [valueControlStyles];

  static properties = {
    /** The value. */
    value: { type: Number, reflect: false, default: 0 },
    /** The least value the field accepts. Empty for none. */
    min: { type: Number },
    /** The greatest value the field accepts. Empty for none. */
    max: { type: Number },
    /** The start of the slider. Default: `min`. */
    softMin: { type: Number, attribute: 'soft-min' },
    /** The end of the slider. Default: `max`. */
    softMax: { type: Number, attribute: 'soft-max' },
    /** The amount an arrow key changes the value. Default: a two-hundredth of the slider. */
    step: { type: Number },
    /** `'linear'` or `'log'`. */
    scale: { type: String, default: 'linear', values: ['linear', 'log'] },
    /** Shown after the number in the field. */
    unit: { type: String, default: '' },
    /** Significant digits the field shows when not editing. */
    digits: { type: Number, default: 4 },
    /** Whole numbers only. Set by itself when `step` is a whole number of 1 or more. */
    integer: { type: Boolean, default: false },
    /** `false` hides the slider. It is also hidden when no finite soft range exists. */
    slider: { type: Boolean, default: true },
  };

  #slider;
  #field;

  renderControl() {
    this.#slider = this.createSlider();
    this.#slider.classList.add('helios-value-control__slider');
    this.#field = this.createField();
    this.#field.classList.add('helios-value-control__field');
    const accessory = this.renderAccessory();
    this.toggleAttribute('data-accessory', Boolean(accessory));
    this.append(this.#slider, this.#field);
    if (accessory) this.append(accessory);
  }

  connected() {
    for (const child of [this.#slider, this.#field]) {
      this.listen(child, 'helios-commit', (event) => {
        this.commit(event.detail.value, { final: event.detail.final });
        // The parts show the value the control holds, also when the change was refused.
        this.requestUpdate('parts');
      });
      // One setting, one event: the parts' own events do not leave the control.
      for (const type of ['input', 'change', 'helios-error']) this.listen(child, type, (event) => event.stopPropagation());
    }
    this.listen(this.#field, 'helios-draft', (event) => {
      const draft = event.detail.value;
      if (draft === undefined) this.requestUpdate('parts');
      else if (this.#slider.isConnected) this.#slider.value = draft;
    });
  }

  get focusTarget() {
    return this.#field?.focusTarget ?? this;
  }

  /** The slider and the field are named separately. */
  get nameTarget() {
    return null;
  }

  /** The hard and the soft range. @returns {ReturnType<typeof resolveRange>} */
  get range() {
    return resolveRange({ min: this.min, max: this.max, softMin: this.softMin, softMax: this.softMax });
  }

  /** Whether the control holds whole numbers. @returns {boolean} */
  get wholeNumbers() {
    return this.integer || isInteger(optionalNumber(this.step));
  }

  /** The step in use, or `undefined` when there is neither a step nor a slider. @returns {number | undefined} */
  get effectiveStep() {
    const step = optionalNumber(this.step);
    if (step !== undefined && step > 0) return step;
    const range = this.range;
    return range.slider ? defaultStep(range.softMin, range.softMax) : undefined;
  }

  /** The slider part. @returns {HeliosSlider} */
  get sliderElement() { return this.#slider; }

  /** The number field part. @returns {HeliosNumberField} */
  get fieldElement() { return this.#field; }

  updateControl() {
    const range = this.range;
    const showSlider = this.slider && range.slider;
    const step = this.effectiveStep;
    const integer = this.wholeNumbers;
    const label = this.accessibleLabel;
    // The hint describes the first part that takes focus: the slider, or the field when there is no slider. The
    // part after it in the same row does not say it again.
    const hint = this.hintText;
    const shared = { step, integer, value: this.value, disabled: this.blocked, readOnly: this.readOnly, busy: this.busy };
    this.toggleAttribute('data-no-slider', !showSlider);
    if (showSlider) {
      Object.assign(this.#slider, shared, {
        min: range.softMin,
        max: range.softMax,
        scale: this.scale,
        label: label ? this.t('valueControl.sliderName', { label }) : '',
        hint,
      });
      if (this.#slider.parentNode !== this) this.prepend(this.#slider);
    } else {
      this.#slider.remove();
    }
    Object.assign(this.#field, shared, {
      min: range.min,
      max: range.max,
      unit: this.unit,
      digits: this.digits,
      label,
      labelledBy: this.labelledBy,
      hint: showSlider ? '' : hint,
    });
  }

  normalizeValue(value) {
    const range = this.range;
    let number = optionalNumber(value);
    if (number === undefined) number = optionalNumber(this.defaultValue) ?? range.softMin ?? range.min ?? 0;
    if (this.wholeNumbers) number = Math.round(number);
    return clean(clamp(number, range.min, range.max));
  }

  formatValue(value) {
    return formatNumber(optionalNumber(value) ?? 0, this.digits, this.wholeNumbers);
  }

  /**
   * Creates the slider part. Override to use a subclass of `HeliosSlider`.
   * @protected
   * @returns {HeliosSlider}
   */
  createSlider() {
    return this.el(HeliosSlider, { embedded: true });
  }

  /**
   * Creates the field part. Override to use a subclass of `HeliosNumberField`.
   * @protected
   * @returns {HeliosNumberField}
   */
  createField() {
    return this.el(HeliosNumberField, { embedded: true });
  }

  /**
   * An element placed after the field: a unit switch, a "fit to data"
   * button. Runs once.
   * @protected
   * @returns {Element | null}
   */
  renderAccessory() {
    return null;
  }
}
