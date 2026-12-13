/**
 * `HeliosTrace`: a short time series with its newest value.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.5.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { traceStyles } from './HeliosTrace.styles.js';
import { formatReading, TRACE_BOX, tracePoints } from './trace.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** How often a trace that can be seen looks whether a sample is due, in milliseconds. */
export const TRACE_TICK_MS = 400;

/** The faint vertical rules behind the line: one every 20 units of the view box. */
const RULES = 'M20 0v24M40 0v24M60 0v24M80 0v24M100 0v24';

/**
 * A short time series: the recent values of a quantity that changes by
 * itself, such as the temperature of a running layout, with the newest value
 * beside it.
 *
 * The trace reads the quantity itself, with `read`, at most once every
 * `sampleMs`, and only while it can be seen: outside the viewport, in a
 * hidden page and while `paused` it takes no sample and runs no timer.
 *
 * @public
 * @example
 * const trace = document.createElement('helios-trace');
 * trace.read = () => simulation.alpha();
 * trace.scale = 'log';
 * trace.max = 1;
 */
export class HeliosTrace extends HeliosElement {
  static tag = 'helios-trace';

  static styles = [traceStyles];

  static properties = {
    /** `() => number`: called to take a sample. A value that is not a finite number is left out. */
    read: { type: Object, attribute: false, default: null },
    /** How many samples are kept: at least two. */
    length: { type: Number, default: 20 },
    /** The least time between two samples, in milliseconds. */
    sampleMs: { type: Number, attribute: 'sample-ms', default: 1000 },
    /** `'linear'`, or `'log'`, which plots `log10(max(1e-6, value))`. */
    scale: { type: String, default: 'linear', values: ['linear', 'log'] },
    /** A fixed lower bound: a number, or a function that returns one. Default: the least sample. */
    min: { type: Object, attribute: false, default: null },
    /** A fixed upper bound: a number, or a function that returns one. Default: the greatest sample. */
    max: { type: Object, attribute: false, default: null },
    /** `(value) => string`: the text of the reading. Default: three significant digits. */
    format: { type: Object, attribute: false, default: null },
    /** Takes no samples by itself. `sample()` still takes one. */
    paused: { type: Boolean, default: false },
    /** The name of the chart for assistive technology. Default: "Recent layout temperature". */
    label: { type: String, default: '' },
  };

  #chart = null;
  #line = null;
  #dot = null;
  #reading = null;
  #samples = [];
  #sampledAt = -Infinity;
  #observer = null;
  #timer = 0;

  render() {
    const doc = this.ownerDocument;
    const make = (tag, attributes) => {
      const node = doc.createElementNS(SVG_NAMESPACE, tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
      return node;
    };
    this.#line = make('polyline', { class: 'helios-trace__line', 'vector-effect': 'non-scaling-stroke' });
    this.#dot = make('line', { class: 'helios-trace__dot', 'vector-effect': 'non-scaling-stroke' });
    this.#chart = make('svg', {
      class: 'helios-trace__chart',
      viewBox: `0 0 ${TRACE_BOX.width} ${TRACE_BOX.height}`,
      preserveAspectRatio: 'none',
      role: 'img',
    });
    this.#chart.append(make('path', { class: 'helios-trace__rules', d: RULES, 'vector-effect': 'non-scaling-stroke' }), this.#line, this.#dot);
    // A reading that changes every second or so is not read out each time: the trace is named, and its host says what state it is in.
    this.#reading = this.el('output', { class: 'helios-trace__reading', 'aria-live': 'off' });
    this.append(this.#chart, this.#reading);
  }

  connected() {
    const view = this.ownerDocument.defaultView;
    if (typeof view?.IntersectionObserver !== 'function') return;
    // A timer only while the trace can be seen.
    this.#observer = new view.IntersectionObserver((entries) => {
      const seen = entries.at(-1)?.isIntersecting === true;
      this.#stopTimer();
      if (seen && this.isConnected) this.#timer = view.setInterval(() => this.#tick(), TRACE_TICK_MS);
    });
    this.#observer.observe(this);
  }

  disconnected() {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#stopTimer();
  }

  update(changed) {
    this.#chart.setAttribute('aria-label', this.label || this.t('trace.label'));
    // A quantity that was just given is shown at once.
    if (changed.has('read') && typeof this.read === 'function' && !this.#samples.length && this.#take(true)) return;
    this.#draw();
  }

  /** The samples that are kept, oldest first. A copy. @returns {number[]} */
  get samples() {
    return [...this.#samples];
  }

  /** Whether the trace looks for samples by itself now: it can be seen. @returns {boolean} */
  get watching() {
    return this.#timer !== 0;
  }

  /**
   * Takes a sample now, whatever `paused` and `sampleMs` say: for a moment
   * the host knows the quantity changed.
   * @returns {boolean} Whether a sample was taken: `false` without `read`, or when it gave no finite number.
   */
  sample() {
    return this.#take(true);
  }

  /** Forgets the samples: for a quantity that started anew. */
  clear() {
    this.#samples = [];
    this.#sampledAt = -Infinity;
    if (this.rendered) this.#draw();
  }

  #tick() {
    if (this.ownerDocument.hidden || this.paused) return;
    this.#take(false);
  }

  #take(force) {
    if (typeof this.read !== 'function') return false;
    const now = performance.now();
    if (!force && now - this.#sampledAt < this.sampleMs) return false;
    const value = Number(this.read());
    if (!Number.isFinite(value)) return false;
    this.#sampledAt = now;
    this.#samples.push(value);
    const limit = Math.max(2, Math.floor(this.length) || 2);
    if (this.#samples.length > limit) this.#samples.splice(0, this.#samples.length - limit);
    if (this.rendered) this.#draw();
    return true;
  }

  #draw() {
    const limit = Math.max(2, Math.floor(this.length) || 2);
    if (this.#samples.length > limit) this.#samples.splice(0, this.#samples.length - limit);
    const points = tracePoints(this.#samples, { scale: this.scale, min: this.min, max: this.max });
    this.#line.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
    const newest = points.at(-1);
    // An SVG element is not hidden by the attribute.
    this.#dot.style.display = newest ? '' : 'none';
    if (newest) {
      const [x, y] = newest;
      for (const [name, value] of [['x1', x], ['y1', y], ['x2', x + 0.01], ['y2', y]]) this.#dot.setAttribute(name, String(value));
    }
    const value = this.#samples.at(-1);
    this.#reading.value = value === undefined ? '' : (typeof this.format === 'function' ? String(this.format(value)) : formatReading(value));
  }

  #stopTimer() {
    if (!this.#timer) return;
    this.ownerDocument.defaultView?.clearInterval(this.#timer);
    this.#timer = 0;
  }
}
