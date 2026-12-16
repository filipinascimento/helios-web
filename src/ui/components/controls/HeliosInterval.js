import { dragSession } from '../../core/pointer.js';
import { setInternal } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { intervalStyles } from './HeliosInterval.styles.js';
import { HeliosNumberField } from './HeliosNumberField.js';
import {
  canUseLog, clamp, clean, coarseStep, defaultStep, fineStep, formatNumber, fromPosition, isInteger, optionalNumber, resolveRange, snap, snapToStep, toPosition,
} from './numeric.js';

/**
 * Two values that bound a range: a filter between a minimum and a maximum,
 * or the output range of a mapping.
 *
 * The value is `[first, second]`. With `key` it is stored as one array; with
 * `minKey` and `maxKey` each end has its own key and both are written in one
 * transaction.
 *
 * @public
 * @fires input - `{ value, key }` while an end moves
 * @fires change - `{ value, previous, key }` once per commit, with both values
 * @example
 * <helios-interval label="Degree" min="0" max="120" step="1" value="[5, 40]"></helios-interval>
 * <helios-interval label="Size range" min="0" max="50" allow-reverse value="[12, 2]"></helios-interval>
 */
export class HeliosInterval extends HeliosControl {
  static tag = 'helios-interval';

  static styles = [intervalStyles];

  static properties = {
    /** `[first, second]`. Default: the ends of the track. */
    value: { type: Array, attribute: 'value', reflect: false, default: null },
    /** The least value either field accepts. */
    min: { type: Number },
    /** The greatest value either field accepts. */
    max: { type: Number },
    /** The start of the track. Default: `min`. */
    softMin: { type: Number, attribute: 'soft-min' },
    /** The end of the track. Default: `max`. */
    softMax: { type: Number, attribute: 'soft-max' },
    /** The amount an arrow key changes an end. Default: a two-hundredth of the track. */
    step: { type: Number },
    /** Axis scale. Square, square root and symmetric log preserve the sign of negative values. */
    scale: { type: String, default: 'linear', values: ['linear', 'log', 'sqrt', 'square', 'symlog'] },
    /** A compact histogram with bins in the same scale. Drag across its bars to choose an interval. */
    histogram: { type: Object, attribute: false, default: null },
    /** Shown after the number in each field. */
    unit: { type: String, default: '' },
    /** Significant digits the fields show when not editing. */
    digits: { type: Number, default: 4 },
    /** Whole numbers only. Set by itself when `step` is a whole number of 1 or more. */
    integer: { type: Boolean, default: false },
    /** Lets the first value exceed the second, for an inverted range. */
    allowReverse: { type: Boolean, attribute: 'allow-reverse', default: false },
    /** Dragging the fill between the thumbs moves both ends. */
    rangeDrag: { type: Boolean, attribute: 'range-drag', default: true },
    /** The track takes a row of its own, as wide as the control, and the two fields share the row under it: the range of a rule card. Default: the track stands between the fields while there is room. */
    stacked: { type: Boolean, default: false },
    /** A state key for the first value, used with `maxKey` instead of `key`. */
    minKey: { type: String, attribute: 'min-key', default: '' },
    /** A state key for the second value. */
    maxKey: { type: String, attribute: 'max-key', default: '' },
  };

  /**
   * Orders and limits a pair of values.
   * @param {unknown} value
   * @param {{ min?: number, max?: number, softMin?: number, softMax?: number }} range
   * @param {{ allowReverse?: boolean, integer?: boolean }} [options]
   * @returns {[number, number]} A new array.
   */
  static normalizePair(value, range, { allowReverse = false, integer = false } = {}) {
    const source = Array.isArray(value) || ArrayBuffer.isView(value) ? value : [];
    const fallback = [range.softMin ?? range.min ?? 0, range.softMax ?? range.max ?? 1];
    const pair = [0, 1].map((index) => {
      let number = optionalNumber(source[index]) ?? fallback[index];
      if (integer) number = Math.round(number);
      return clamp(number, range.min, range.max);
    });
    if (!allowReverse && pair[0] > pair[1]) pair.reverse();
    return /** @type {[number, number]} */ (pair);
  }

  #fields = [];
  #thumbs = [];
  #track;
  #plot;
  #drag = null;

  renderControl() {
    this.setAttribute('role', 'group');
    this.#fields = [0, 1].map(() => {
      const field = this.el(HeliosNumberField, { embedded: true });
      field.classList.add('helios-interval__field');
      return field;
    });
    const fill = this.el('span', { class: 'helios-interval__fill' });
    const line = this.el('span', { class: 'helios-interval__line' }, fill);
    this.#thumbs = [0, 1].map(() => this.el('span', { class: 'helios-interval__thumb', role: 'slider', attrs: { 'aria-orientation': 'horizontal' } }));
    this.#plot = this.el('div', { class: 'helios-interval__plot', 'aria-hidden': 'true' });
    this.#track = this.el('div', { class: 'helios-interval__track' }, ...this.renderBackdrop(), line, ...this.#thumbs);
    this.append(this.#fields[0], this.#track, this.#fields[1]);
  }

  connected() {
    this.#fields.forEach((field, index) => {
      this.listen(field, 'helios-commit', (event) => {
        this.#setEnd(index, event.detail.value, event.detail.final);
        this.requestUpdate('parts');
      });
      for (const type of ['input', 'change', 'helios-error']) this.listen(field, type, (event) => event.stopPropagation());
      this.listen(field, 'helios-draft', () => this.requestUpdate('parts'));
    });
    this.#thumbs.forEach((thumb, index) => this.listen(thumb, 'keydown', (event) => this.#onKey(event, index)));
    // A touch that does not move takes the nearer thumb on release; a mouse press takes it at once.
    this.listen(this.#track, 'click', (event) => {
      if (this.#refuses()) return;
      const fraction = this.#fractionAt(event.clientX);
      this.#setEnd(this.pickThumb(fraction), this.#valueAt(fraction), true);
    });
    dragSession(this, this.#track, {
      // A tap on a bar moves the closer end. Wait for a drag before starting a brush.
      immediate: (event) => event.pointerType !== 'touch' && !this.#plot.contains(event.target),
      start: ({ x, target }) => this.#startDrag(x, target),
      move: ({ x }) => this.#moveDrag(x, false),
      end: ({ x, reason }) => {
        const drag = this.#drag;
        this.#drag = null;
        if (!drag) return;
        if (reason === 'escape' || reason === 'abort') {
          this.cancelInteraction();
          return;
        }
        // A cancelled pointer (the system took the gesture) commits the value at that moment.
        if (reason === 'release') {
          this.#drag = drag;
          this.#moveDrag(x, false);
          this.#drag = null;
        }
        this.commit(this.value);
        this.requestUpdate('parts');
      },
    });
  }

  get bindingKey() {
    if (this.key) return this.key;
    return this.minKey && this.maxKey ? `${this.minKey}|${this.maxKey}` : '';
  }

  resolveBinding(settings) {
    if (this.key || !(this.minKey && this.maxKey)) return super.resolveBinding(settings);
    const keys = [this.minKey, this.maxKey];
    const entries = keys.map((key) => settings.entry(key));
    const missing = entries.findIndex((entry) => !entry);
    if (missing >= 0) return { missing: keys[missing] };
    const [low, high] = entries;
    const write = (run) => (typeof settings.transaction === 'function' ? settings.transaction(run) : run());
    return {
      // The two entries read as one: the limits of the first, widened by the second's.
      entry: {
        default: [low.default, high.default],
        ui: { ...high.ui, ...low.ui, label: undefined, max: high.ui?.max ?? low.ui?.max },
      },
      get: () => keys.map((key) => settings.get(key)),
      set: (value, options) => write(() => keys.forEach((key, index) => settings.set(key, value[index], options))),
      reset: () => write(() => keys.forEach((key) => settings.reset(key))),
      status: () => (keys.some((key) => settings.status(key).state !== 'default') ? 'changed' : 'default'),
      subscribe: (callback) => {
        const stops = keys.map((key) => settings.subscribe(key, callback));
        return () => stops.forEach((stop) => stop());
      },
    };
  }

  get focusTarget() {
    return this.#fields[0]?.focusTarget ?? this;
  }

  /** The group carries the name; its four parts have names of their own. */
  get nameTarget() {
    return this;
  }

  /** The hard and the soft range. @returns {ReturnType<typeof resolveRange>} */
  get range() {
    return resolveRange({ min: this.min, max: this.max, softMin: this.softMin, softMax: this.softMax });
  }

  /** The ends of the track: the soft range, or 0 to 1 when there is none. @returns {{ min: number, max: number }} */
  get trackRange() {
    if (this.#drag?.track) return this.#drag.track;
    const range = this.range;
    return range.slider ? { min: range.softMin, max: range.softMax } : { min: 0, max: 1 };
  }

  /** Whether the control holds whole numbers. @returns {boolean} */
  get wholeNumbers() {
    return this.integer || isInteger(optionalNumber(this.step));
  }

  /** The step in use. @returns {number} */
  get effectiveStep() {
    const step = optionalNumber(this.step);
    if (step !== undefined && step > 0) return step;
    if (this.wholeNumbers) return 1;
    const { min, max } = this.trackRange;
    return defaultStep(min, max);
  }

  updateControl() {
    if (!Array.isArray(this.value)) setInternal(this, 'value', this.normalizeValue(this.value));
    const value = this.value;
    const range = this.range;
    const track = this.trackRange;
    const scale = this.#scale();
    this.#syncPlot(track, scale);
    const step = this.effectiveStep;
    const blocked = this.blocked;
    const names = [this.t('interval.minimum'), this.t('interval.maximum')];
    const positions = value.map((end) => toPosition(end, track, scale));
    this.style.setProperty('--h-low', String(Math.min(...positions)));
    this.style.setProperty('--h-high', String(Math.max(...positions)));
    this.#fields.forEach((field, index) => {
      Object.assign(field, {
        min: range.min,
        max: range.max,
        step,
        integer: this.wholeNumbers,
        unit: this.unit,
        digits: this.digits,
        value: value[index],
        disabled: blocked,
        readOnly: this.readOnly,
        busy: this.busy,
        label: names[index],
      });
    });
    this.#thumbs.forEach((thumb, index) => {
      thumb.style.setProperty('--h-at', String(positions[index]));
      thumb.tabIndex = blocked ? -1 : 0;
      thumb.setAttribute('aria-label', this.t('valueControl.sliderName', { label: names[index] }));
      thumb.setAttribute('aria-valuemin', String(track.min));
      thumb.setAttribute('aria-valuemax', String(track.max));
      thumb.setAttribute('aria-valuenow', String(clamp(value[index], track.min, track.max)));
      thumb.setAttribute('aria-valuetext', formatNumber(value[index], this.digits, this.wholeNumbers));
      thumb.setAttribute('aria-disabled', String(blocked));
    });
  }

  normalizeValue(value) {
    return HeliosInterval.normalizePair(value, this.range, { allowReverse: this.allowReverse, integer: this.wholeNumbers });
  }

  formatValue(value) {
    const pair = Array.isArray(value) ? value : [];
    return pair.map((end) => formatNumber(optionalNumber(end) ?? 0, this.digits, this.wholeNumbers)).join(' – ');
  }

  /**
   * Decides which thumb a press on the track takes: the nearer one. With both
   * thumbs at the same place, a press at or before them takes the first and a
   * press after them the second.
   * @protected
   * @param {number} fraction - Where the press is, from 0 to 1 along the track.
   * @returns {0 | 1}
   */
  pickThumb(fraction) {
    const [first, second] = this.#positions();
    if (first === second) return fraction > first ? 1 : 0;
    return Math.abs(fraction - first) <= Math.abs(fraction - second) ? 0 : 1;
  }

  /**
   * Nodes drawn behind the track: a histogram of the attribute. Runs once.
   * @protected
   * @returns {Node[]}
   */
  renderBackdrop() {
    return [];
  }

  #syncPlot(track, scale) {
    const chart = this.histogram?.summary?.count ? this.histogram : null;
    this.toggleAttribute('data-histogram', Boolean(chart));
    if (!chart) {
      this.#plot.remove();
      return;
    }
    if (chart.parentNode !== this.#plot) this.#plot.replaceChildren(chart);
    if (this.#plot.parentNode !== this.#track) this.#track.prepend(this.#plot);
    // A manually widened data domain leaves empty space outside the sample.
    const { min, max } = chart.summary;
    const start = toPosition(min, track, scale);
    const end = toPosition(max, track, scale);
    chart.style.insetInlineStart = min === max ? `clamp(0px, ${start * 100}% - 1px, 100% - 2px)` : `${start * 100}%`;
    chart.style.inlineSize = min === max ? '2px' : `${(end - start) * 100}%`;
  }

  #scale() {
    return this.scale === 'log' && !canUseLog(this.trackRange) ? 'linear' : this.scale;
  }

  #positions() {
    const track = this.trackRange;
    const scale = this.#scale();
    const value = Array.isArray(this.value) ? this.value : this.normalizeValue(this.value);
    return value.map((end) => toPosition(end, track, scale));
  }

  #refuses() {
    return this.blocked || this.readOnly || this.busy;
  }

  // Where a pointer is along the track, from 0 to 1, between the centres of a thumb at each end.
  #fractionAt(clientX) {
    const rect = this.#track.getBoundingClientRect();
    const inset = this.#thumbs[0].getBoundingClientRect().width / 2;
    let fraction = (clientX - rect.left - inset) / Math.max(1, rect.width - 2 * inset);
    if (getComputedStyle(this).direction === 'rtl') fraction = 1 - fraction;
    return Math.min(1, Math.max(0, fraction));
  }

  // The value at a position, on the step grid.
  #valueAt(fraction) {
    const track = this.trackRange;
    const scale = this.#scale();
    const value = fromPosition(fraction, track, scale);
    if (fraction <= 0 || fraction >= 1) return value;
    if (this.wholeNumbers) return snap(value, this.effectiveStep, true);
    if (this.histogram && !this.step) return value;
    if (scale === 'linear') return clean(snapToStep(value, this.effectiveStep, track.min));
    return value;
  }

  // Changes one end. Without `allowReverse` the moving end stops at the other, which never moves.
  #setEnd(index, value, final) {
    const next = [...(Array.isArray(this.value) ? this.value : this.normalizeValue(this.value))];
    next[index] = value;
    if (!this.allowReverse) {
      if (index === 0) next[0] = Math.min(next[0], next[1]);
      else next[1] = Math.max(next[1], next[0]);
    }
    this.commit(next, { final });
  }

  #startDrag(x, target) {
    if (this.#refuses()) return false;
    const fraction = this.#fractionAt(x);
    const positions = this.#positions();
    const low = Math.min(...positions);
    const high = Math.max(...positions);
    const track = this.trackRange;
    if (this.#plot.contains(target)) {
      const index = this.pickThumb(fraction);
      const distance = Math.abs(positions[index] - fraction) * this.#plot.getBoundingClientRect().width;
      const edge = distance <= this.#thumbs[0].offsetWidth / 2;
      this.#drag = edge
        ? { mode: 'thumb', index: low === high ? null : index, origin: fraction, track }
        : { mode: 'brush', anchor: this.#valueAt(fraction), track };
      this.beginInteraction();
      return true;
    }
    const pressed = target?.closest?.('.helios-interval__thumb');
    // A press on the fill, between the thumbs, moves both ends.
    if (!pressed && this.rangeDrag && fraction > low && fraction < high) {
      this.#drag = { mode: 'range', track, origin: fraction, values: [...this.value], positions };
      this.beginInteraction();
      return true;
    }
    // A press takes the thumb whose centre is nearer, also where the two overlap. A press on two
    // thumbs at the same place waits for the first movement: forward takes the second, back the first,
    // so that neither end is stuck behind the other.
    const index = pressed && positions[0] === positions[1] ? null : this.pickThumb(fraction);
    this.#drag = { mode: 'thumb', track, index, origin: fraction };
    this.#thumbs[index ?? this.#thumbs.indexOf(pressed)].focus({ preventScroll: true });
    if (!pressed) this.#setEnd(index, this.#valueAt(fraction), false);
    else this.beginInteraction();
    return true;
  }

  #moveDrag(x) {
    const drag = this.#drag;
    if (!drag) return;
    const fraction = this.#fractionAt(x);
    if (drag.mode === 'brush') {
      const value = this.#valueAt(fraction);
      this.commit([Math.min(value, drag.anchor), Math.max(value, drag.anchor)], { final: false });
      return;
    }
    if (drag.mode === 'thumb') {
      if (drag.index === null) {
        if (fraction === drag.origin) return;
        drag.index = fraction > drag.origin ? 1 : 0;
        this.#thumbs[drag.index].focus({ preventScroll: true });
      }
      this.#setEnd(drag.index, this.#valueAt(fraction), false);
      return;
    }
    // Both ends move by the same amount and stop at the ends of the track with the span unchanged.
    const track = this.trackRange;
    const scale = this.#scale();
    const shift = fraction - drag.origin;
    let next;
    if (scale === 'linear') {
      const span = drag.values[1] - drag.values[0];
      let first = drag.values[0] + shift * (track.max - track.min);
      if (this.wholeNumbers) first = snap(first, this.effectiveStep, true);
      else if (!this.histogram || this.step) first = snapToStep(first, this.effectiveStep, track.min);
      let second = first + span;
      const least = Math.min(first, second);
      const most = Math.max(first, second);
      if (least < track.min) {
        first += track.min - least;
        second += track.min - least;
      } else if (most > track.max) {
        first -= most - track.max;
        second -= most - track.max;
      }
      next = this.histogram ? [first, second] : [clean(first), clean(second)];
    } else {
      const least = Math.min(...drag.positions);
      const most = Math.max(...drag.positions);
      const limited = Math.min(1 - most, Math.max(-least, shift));
      next = drag.positions.map((position) => clean(fromPosition(position + limited, track, scale)));
    }
    this.commit(next, { final: false });
  }

  #onKey(event, index) {
    const track = this.trackRange;
    const range = this.range;
    const scale = this.#scale();
    const step = this.effectiveStep;
    const integer = this.wholeNumbers;
    const value = this.value[index];
    const rtl = getComputedStyle(this).direction === 'rtl';
    const limits = { min: range.min ?? track.min, max: range.max ?? track.max, softMin: track.min, softMax: track.max };
    let sign = 0;
    if (event.key === 'ArrowUp' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) sign = 1;
    else if (event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) sign = -1;
    let next;
    const axisStep = (scale === 'symlog' || scale === 'sqrt' || scale === 'square') && !integer && !this.step;
    if (axisStep && (sign || event.key === 'PageUp' || event.key === 'PageDown')) {
      const count = sign || (event.key === 'PageUp' ? 10 : -10);
      next = fromPosition(toPosition(value, track, scale) + count / (event.shiftKey ? 2000 : 200), track, scale);
    } else if (sign) next = event.shiftKey ? fineStep(value, sign, limits, step, scale, integer) : coarseStep(value, sign, limits, step, scale);
    else if (event.key === 'PageUp') next = coarseStep(value, 10, limits, step, scale);
    else if (event.key === 'PageDown') next = coarseStep(value, -10, limits, step, scale);
    else if (event.key === 'Home') next = track.min;
    else if (event.key === 'End') next = track.max;
    else return;
    event.preventDefault();
    if (this.#refuses()) return;
    this.#setEnd(index, next, true);
  }
}
