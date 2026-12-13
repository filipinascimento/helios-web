/**
 * `LogSliderControls` of 0.12, kept with its native elements.
 *
 * Specification: docs/ui/spec/14_compatibility.md, sections 3 and 9.
 *
 * Its contract is two native inputs: hosts (and `tests/logSliderControls.test.js`)
 * read and write `slider.value`, `slider.min`, `input.value` directly. A custom
 * element cannot keep that contract, so this is the 0.12 implementation kept as
 * it was, not a second implementation of `HeliosValueControl`; only its style
 * sheet is new, written with the tokens of the themes.
 */
import { adoptSheets, adoptStyles } from '../core/styles.js';
import { createFpsThrottle } from '../core/timing.js';
import { notice } from './notice.js';
import { logSliderControlsStyles } from './LogSliderControls.styles.js';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function updateSliderVisual(slider) {
  if (!slider) return;
  const min = Number(slider.min);
  const max = Number(slider.max);
  const value = Number(slider.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || min === max) return;
  const pct = ((value - min) / (max - min)) * 100;
  slider.style.setProperty('--pct', String(clamp(pct, 0, 100)));
}

function defaultFormat(value, digits = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '';
  const abs = Math.abs(numeric);
  if ((abs > 0 && abs < 0.01) || abs >= 10000) {
    return numeric.toExponential(Math.max(1, digits - 1));
  }
  return numeric.toFixed(digits);
}

function clampFinite(value, min, max, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return clamp(numeric, min, max);
}

/**
 * A logarithmic slider paired with a numeric input. Append `element` to a
 * panel and call `destroy()` when removing the control. `slider` and `input`
 * are the native `<input type="range">` (in exponent units) and
 * `<input type="number">` (in ordinary units).
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-value-control scale="log">`,
 * whose `min`, `max`, `soft-min` and `soft-max` are values, not exponents.
 * @public
 * @apiSection Interface
 * @example
 * const controls = new LogSliderControls({ value: 0.01, minExp: -4, maxExp: 0, onCommit: (value) => layout.setAlpha(value) });
 * row.append(controls.element);
 */
export class LogSliderControls {
  /**
   * @param {object} options - Slider, input and formatting options.
   * @param {number} options.value - Initial value in ordinary units.
   * @param {number} options.minExp - Lower exponent for the slider.
   * @param {number} options.maxExp - Upper exponent for the slider.
   * @param {number} [options.stepExp] - Step in exponent space.
   * @param {number|null} [options.minValue] - Smallest slider value.
   * @param {number|null} [options.maxValue] - Largest slider value.
   * @param {number|null} [options.inputMin] - Smallest value allowed in the numeric input.
   * @param {number|null} [options.inputMax] - Largest value allowed in the numeric input.
   * @param {number} [options.digits] - Decimal precision for the default formatter.
   * @param {((value: number) => string)|null} [options.format] - Custom display formatter.
   * @param {((value: number) => void)|null} [options.onCommit] - Receives the committed value.
   * @param {object|null} [options.scheduler] - Optional timer scheduler.
   */
  constructor({
    value,
    minExp,
    maxExp,
    stepExp = 0.05,
    minValue = null,
    maxValue = null,
    inputMin = null,
    inputMax = null,
    digits = 2,
    format = null,
    onCommit = null,
    scheduler = null,
  }) {
    notice('LogSliderControls', '<helios-value-control scale="log">');
    const doc = globalThis.document;
    adoptStyles(doc);
    adoptSheets(doc, [logSliderControlsStyles]);
    /** The lower exponent of the slider. @type {number} */
    this.minExp = Number(minExp);
    /** The upper exponent of the slider. @type {number} */
    this.maxExp = Number(maxExp);
    /** The smallest slider value. @type {number} */
    this.minValue = Number.isFinite(minValue) ? Number(minValue) : Math.pow(10, this.minExp);
    /** The largest slider value. @type {number} */
    this.maxValue = Number.isFinite(maxValue) ? Number(maxValue) : Math.pow(10, this.maxExp);
    /** The smallest value the numeric input accepts. @type {number} */
    this.inputMin = Number.isFinite(inputMin) ? Number(inputMin) : this.minValue;
    /** The largest value the numeric input accepts. @type {number} */
    this.inputMax = Number.isFinite(inputMax) ? Number(inputMax) : this.maxValue;
    /** Formats a value for the numeric input. @type {(value: number) => string} */
    this.format = typeof format === 'function' ? format : (next) => defaultFormat(next, digits);
    /** Receives the committed value. @type {((value: number) => void) | null} */
    this.onCommit = onCommit;

    /** The element to place in a page. @type {HTMLElement} */
    this.element = doc.createElement('div');
    this.element.className = 'helios-compat-log-slider helios-ui-slider-controls';

    /** The native range input, in exponent units. @type {HTMLInputElement} */
    this.slider = doc.createElement('input');
    this.slider.type = 'range';
    this.slider.className = 'helios-compat-log-slider__range helios-ui-slider';
    this.slider.min = String(this.minExp);
    this.slider.max = String(this.maxExp);
    this.slider.step = String(stepExp);

    /** The native number input, in ordinary units. @type {HTMLInputElement} */
    this.input = doc.createElement('input');
    this.input.type = 'number';
    this.input.className = 'helios-compat-log-slider__field helios-ui-number';
    this.input.step = 'any';
    this.input.min = String(this.inputMin);
    this.input.max = String(this.inputMax);

    this.element.appendChild(this.slider);
    this.element.appendChild(this.input);

    this.setValue(value ?? this.minValue);
    this._commitSliderValue = createFpsThrottle((nextValue) => {
      this.onCommit?.(nextValue);
    }, { scheduler });

    this._syncInputFromSlider = () => {
      const numeric = this.valueFromExp(this.slider.value);
      this.input.value = this.format(numeric);
      updateSliderVisual(this.slider);
      return numeric;
    };

    this._onSliderInput = () => {
      const numeric = this._syncInputFromSlider();
      this._commitSliderValue(numeric);
    };
    this._onSliderChange = () => {
      const numeric = this._syncInputFromSlider();
      this._commitSliderValue(numeric);
      this._commitSliderValue.flush();
    };
    this._onInputCommit = () => {
      const numeric = Number(this.input.value);
      if (!Number.isFinite(numeric)) return;
      const clamped = clamp(numeric, this.inputMin, this.inputMax);
      this.setValue(clamped);
      this.onCommit?.(clamped);
    };
    this._onInputKeyDown = (event) => {
      if (event.key !== 'Enter') return;
      this._onInputCommit();
      this.input.blur();
    };

    this.slider.addEventListener('input', this._onSliderInput);
    this.slider.addEventListener('change', this._onSliderChange);
    this.input.addEventListener('change', this._onInputCommit);
    this.input.addEventListener('keydown', this._onInputKeyDown);
  }

  /**
   * Clamps an exponent to the slider's range.
   * @param {number} exp
   * @returns {number}
   */
  clampExp(exp) {
    return clamp(Number(exp), this.minExp, this.maxExp);
  }

  /**
   * The slider position of a value.
   * @param {number} value - In ordinary units.
   * @returns {number} An exponent within the slider's range.
   */
  expFromValue(value) {
    const numeric = Number(value);
    const safe = Number.isFinite(numeric) ? clamp(numeric, this.minValue, this.maxValue) : this.minValue;
    return this.clampExp(Math.log10(Math.max(this.minValue, safe)));
  }

  /**
   * The value of a slider position.
   * @param {number} exp - An exponent.
   * @returns {number} In ordinary units, within the slider's values.
   */
  valueFromExp(exp) {
    return clamp(Math.pow(10, this.clampExp(exp)), this.minValue, this.maxValue);
  }

  /**
   * Shows a value, without calling `onCommit`.
   * @param {number} nextValue - In ordinary units.
   * @returns {void}
   */
  setValue(nextValue) {
    const typed = clampFinite(nextValue, this.inputMin, this.inputMax, this.minValue);
    const sliderSource = typed > 0 ? typed : this.minValue;
    const exp = this.expFromValue(sliderSource);
    const actual = this.valueFromExp(exp);
    this.slider.value = String(exp);
    this.input.value = this.format(Number.isFinite(Number(nextValue)) ? typed : actual);
    updateSliderVisual(this.slider);
  }

  /**
   * Removes the listeners and the element; a pending commit is dropped.
   * @returns {void}
   */
  destroy() {
    this._commitSliderValue?.cancel?.();
    this.slider.removeEventListener('input', this._onSliderInput);
    this.slider.removeEventListener('change', this._onSliderChange);
    this.input.removeEventListener('change', this._onInputCommit);
    this.input.removeEventListener('keydown', this._onInputKeyDown);
    this.element.remove();
  }
}

