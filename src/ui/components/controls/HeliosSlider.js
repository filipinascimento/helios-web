import { warnOnce } from '../../core/dev.js';
import { isExplicit } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { sliderStyles } from './HeliosSlider.styles.js';
import {
  canUseLog, clamp, clean, coarseStep, defaultStep, fineStep, formatNumber, fromPosition, isInteger, optionalNumber, snap, snapToStep, toPosition,
} from './numeric.js';

/**
 * A track and a thumb. Most settings use `HeliosValueControl`, which pairs
 * this with a number field.
 *
 * `min` and `max` are the ends of the track. A value outside them, set from
 * code, rests the thumb at the nearer end; a value the user gives is always
 * inside them.
 *
 * @public
 * @fires input - `{ value, key }` while the thumb moves
 * @fires change - `{ value, previous, key }` when the thumb is released
 * @example
 * <helios-slider label="Opacity" min="0" max="1" value="0.8"></helios-slider>
 * <helios-slider label="Repulsion" scale="log" min="0.01" max="100" value="1"></helios-slider>
 */
export class HeliosSlider extends HeliosControl {
  static tag = 'helios-slider';

  static styles = [sliderStyles];

  static properties = {
    /** The value. Default: `min`. */
    value: { type: Number, reflect: false },
    /** The start of the track. */
    min: { type: Number, default: 0 },
    /** The end of the track. */
    max: { type: Number, default: 1 },
    /** The amount an arrow key changes the value. Default: a two-hundredth of the track. */
    step: { type: Number },
    /** `'linear'` or `'log'`. `'log'` needs `min` above zero. */
    scale: { type: String, default: 'linear', values: ['linear', 'log'] },
    /** `'horizontal'` or `'vertical'`. */
    orientation: { type: String, default: 'horizontal', values: ['horizontal', 'vertical'] },
    /** Rounds every value to a whole multiple of `step`. Set by itself when `step` is a whole number of 1 or more. */
    integer: { type: Boolean, default: false },
    /** Said after the value by a screen reader, for example `°` or `%`. Not part of the value. */
    unit: { type: String, default: '' },
  };

  /**
   * The scale a slider uses: `'log'` only when the range allows it.
   * @param {'linear' | 'log'} scale
   * @param {{ min: number, max: number }} range
   * @returns {'linear' | 'log'}
   */
  static effectiveScale(scale, range) {
    if (scale !== 'log') return 'linear';
    if (canUseLog(range)) return 'log';
    warnOnce(`slider-log:${range.min}:${range.max}`, `Helios UI: a logarithmic slider needs a range above zero; the range ${range.min} to ${range.max} is shown on a linear scale.`);
    return 'linear';
  }

  #input;
  #track;

  #stopRelease = null;

  renderControl() {
    const fill = this.el('span', { class: 'helios-slider__fill' });
    this.#track = this.el('span', { class: 'helios-slider__track' }, fill);
    const thumb = this.el('span', { class: 'helios-slider__thumb' });
    this.#input = this.el('input', { class: 'helios-slider__input', attrs: { type: 'range', min: '0', max: '1', step: 'any' } });
    this.append(this.#track, ...this.renderTrack(), thumb, this.#input);
  }

  connected() {
    const input = this.#input;
    this.listen(input, 'input', (event) => {
      event.stopPropagation();
      this.commit(this.#fromNative(), { final: false });
      this.#showPosition();
    });
    this.listen(input, 'change', (event) => {
      event.stopPropagation();
      this.commit(this.#fromNative());
      this.#showPosition();
    });
    this.listen(input, 'keydown', (event) => this.#onKey(event));
    // An engine sends no change event when the value was corrected during the drag (a snapped
    // position), so the release of the pointer commits. A change event that follows finds
    // the value already committed and does nothing.
    this.listen(input, 'pointerdown', () => {
      this.#stopRelease?.();
      const view = this.ownerDocument.defaultView;
      const release = () => {
        this.#stopRelease?.();
        if (!this.interacting) return;
        this.commit(this.#fromNative());
        this.#showPosition();
      };
      view.addEventListener('pointerup', release, true);
      view.addEventListener('pointercancel', release, true);
      this.#stopRelease = () => {
        view.removeEventListener('pointerup', release, true);
        view.removeEventListener('pointercancel', release, true);
        this.#stopRelease = null;
      };
    });
  }

  disconnected() {
    this.#stopRelease?.();
  }

  get focusTarget() {
    return this.#input ?? this;
  }

  get hintText() {
    return this.hint || (this.embedded ? '' : this.t('slider.hint'));
  }

  /** The ends of the track. @returns {{ min: number, max: number }} */
  get range() {
    const min = optionalNumber(this.min) ?? 0;
    const max = optionalNumber(this.max) ?? 1;
    return { min, max };
  }

  /** The scale in use: `'log'` only when the range allows it. @returns {'linear' | 'log'} */
  get effectiveScale() {
    return HeliosSlider.effectiveScale(this.scale, this.range);
  }

  /** Whether the step, or `integer`, makes this a slider of whole numbers. @returns {boolean} */
  get wholeNumbers() {
    // A composite may compute a whole step for a continuous range.
    if (this.embedded && isExplicit(this, 'integer')) return this.integer;
    return this.integer || isInteger(optionalNumber(this.step));
  }

  /** The step in use: `step`, or a two-hundredth of the track. @returns {number} */
  get effectiveStep() {
    const step = optionalNumber(this.step);
    if (step !== undefined && step > 0) return step;
    const { min, max } = this.range;
    return defaultStep(min, max);
  }

  updateControl() {
    const input = this.#input;
    const { min, max } = this.range;
    const value = optionalNumber(this.value) ?? min;
    input.disabled = this.blocked;
    this.setAttribute('data-orientation', this.orientation);
    input.setAttribute('aria-orientation', this.orientation);
    input.setAttribute('aria-valuemin', String(min));
    input.setAttribute('aria-valuemax', String(max));
    input.setAttribute('aria-valuenow', String(clamp(value, min, max)));
    input.setAttribute('aria-valuetext', this.formatValue(value));
    if (this.readOnly) input.setAttribute('aria-readonly', 'true');
    else input.removeAttribute('aria-readonly');
    this.#showPosition();
  }

  normalizeValue(value) {
    const { min, max } = this.range;
    let number = optionalNumber(value);
    if (number === undefined) number = min;
    if (this.wholeNumbers) number = Math.round(number);
    return clean(clamp(number, min, max));
  }

  formatValue(value) {
    const text = formatNumber(optionalNumber(value) ?? this.range.min, 4, this.wholeNumbers);
    if (!this.unit) return text;
    return /^[a-z]/i.test(this.unit) ? `${text} ${this.unit}` : `${text}${this.unit}`;
  }

  /**
   * The position of a value on the track, from 0 to 1. Override together
   * with `fromPosition` for a scale other than linear or logarithmic.
   * @param {number} value
   * @returns {number}
   */
  toPosition(value) {
    return toPosition(value, this.range, this.effectiveScale);
  }

  /**
   * The value at a position of the track.
   * @param {number} fraction - From 0 to 1.
   * @returns {number}
   */
  fromPosition(fraction) {
    return fromPosition(fraction, this.range, this.effectiveScale);
  }

  /**
   * Extra nodes drawn over the track and under the thumb: tick marks, a
   * gradient, a histogram. Runs once.
   * @protected
   * @returns {Node[]}
   */
  renderTrack() {
    return [];
  }

  // The value at the native input's position, on the step grid.
  #fromNative() {
    const fraction = Number(this.#input.value);
    const { min } = this.range;
    let value = this.fromPosition(fraction);
    // A position lands on the step grid; the ends of the track stay reachable whatever the step.
    if (fraction <= 0 || fraction >= 1) return value;
    if (this.wholeNumbers) return snap(value, this.effectiveStep, true);
    if (this.effectiveScale === 'linear') return snapToStep(value, this.effectiveStep, min);
    return value;
  }

  #showPosition() {
    const value = optionalNumber(this.value) ?? this.range.min;
    const position = this.toPosition(value);
    this.style.setProperty('--h-position', String(position));
    // While the user drags, the native thumb is left where the pointer holds it.
    if (Number(this.#input.value) !== position) this.#input.value = String(position);
  }

  #onKey(event) {
    const { min, max } = this.range;
    // A value beyond the track (a value control's soft range) steps from the end the thumb rests at.
    const value = clamp(optionalNumber(this.value) ?? min, min, max);
    const step = this.effectiveStep;
    const scale = this.effectiveScale;
    const integer = this.wholeNumbers;
    const rtl = this.orientation === 'horizontal' && getComputedStyle(this).direction === 'rtl';
    let sign = 0;
    if (event.key === 'ArrowUp' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) sign = 1;
    else if (event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) sign = -1;
    let next;
    if (sign) {
      next = event.shiftKey
        ? fineStep(value, sign, { min, max }, integer ? Math.max(1, step) : step, scale, integer)
        : coarseStep(value, sign, { min, max }, step, scale);
    } else if (event.key === 'PageUp') next = coarseStep(value, 10, { min, max }, step, scale);
    else if (event.key === 'PageDown') next = coarseStep(value, -10, { min, max }, step, scale);
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    else return;
    event.preventDefault();
    this.commit(next);
  }
}
