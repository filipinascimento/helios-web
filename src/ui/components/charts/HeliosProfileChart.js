/**
 * `HeliosProfileChart`: one or two series over an integer x axis.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 10.1 and 10.3.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { frameThrottle } from '../../core/timing.js';
import { profileChartStyles } from './HeliosProfileChart.styles.js';
import { formatTick } from './numbers.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** The geometry of a profile chart in its view box of 280 by 106. */
const PLOT = Object.freeze({ right: 266, bottom: 77, height: 68, labels: 97, gap: 8 });

/** Below this share of the larger end, an end of the y range is drawn as 0. */
const ZERO_SHARE = 1e-7;

/**
 * @typedef {object} ProfileSeries
 * @property {string} id - A name for the series, unique in the chart.
 * @property {string} label - The text of its entry in the key.
 * @property {ArrayLike<number>} values - One value per integer x, from 0. A value that is not finite breaks the line.
 * @property {boolean} [dashed] - Drawn dashed (`4 3`). Default: `true` for the second series and after, so two series differ by more than colour.
 */

/**
 * The y range of a set of series: it spans every finite value and always
 * includes 0, and an end smaller than a ten millionth of the larger is 0.
 * @param {ProfileSeries[]} series
 * @returns {{ low: number, high: number }}
 */
function rangeOf(series) {
  let low = 0;
  let high = 0;
  for (const { values } of series) {
    for (let index = 0; index < (values?.length ?? 0); index += 1) {
      const value = Number(values[index]);
      if (!Number.isFinite(value)) continue;
      if (value < low) low = value;
      if (value > high) high = value;
    }
  }
  const magnitude = Math.max(Math.abs(low), Math.abs(high));
  if (Math.abs(low) < magnitude * ZERO_SHARE) low = 0;
  if (Math.abs(high) < magnitude * ZERO_SHARE) high = 0;
  return { low, high };
}

/**
 * One or two series over an integer x axis, such as the dimension of a
 * network by graph distance, with a key under the plot.
 *
 * The y range spans the finite values and always includes 0. The left margin
 * is 8 units plus the width of the wider y label, measured in the chart's
 * own font once it is laid out, and measured again when the chart is resized.
 *
 * A new `series` patches the paths, labels and key entries in place. It fires
 * no event.
 *
 * @public
 * @example
 * const chart = document.createElement('helios-profile-chart');
 * chart.series = [
 *   { id: 'global', label: 'Global', values: summary.global },
 *   { id: 'local', label: 'Mean per node', values: summary.local },
 * ];
 * chart.xMax = summary.level;
 */
export class HeliosProfileChart extends HeliosElement {
  static tag = 'helios-profile-chart';

  static styles = [profileChartStyles];

  static properties = {
    /** `{ id, label, values, dashed? }[]`: the series, the first drawn solid. Assign a new array to redraw. */
    series: { type: Object, attribute: false, default: null },
    /** The x value at the right end. Default: the length of the longest series less one. */
    xMax: { type: Number, attribute: 'x-max', default: Number.NaN },
    /** The name of the x axis. Default: "Distance (hops)". */
    xLabel: { type: String, attribute: 'x-label', default: '' },
    /** The caption of the figure and the name of the chart. Default: "Dimension by graph distance". */
    caption: { type: String, default: '' },
  };

  #caption = null;
  #plot = null;
  #axes = null;
  #yLabels = null;
  #lines = null;
  #xStart = null;
  #xName = null;
  #xEnd = null;
  #key = null;
  #observer = null;
  #redraw = frameThrottle(() => this.#draw());

  render() {
    this.#axes = this.#svg('g', { class: 'helios-profile-chart__axes' });
    this.#yLabels = [0, 1].map(() => this.#svg('text', { class: 'helios-profile-chart__label', 'text-anchor': 'end' }));
    this.#lines = this.#svg('g', { class: 'helios-profile-chart__lines' });
    this.#xStart = this.#svg('text', { class: 'helios-profile-chart__label', y: PLOT.labels });
    this.#xName = this.#svg('text', { class: 'helios-profile-chart__label', x: 150, y: PLOT.labels, 'text-anchor': 'middle' });
    this.#xEnd = this.#svg('text', { class: 'helios-profile-chart__label', x: PLOT.right, y: PLOT.labels, 'text-anchor': 'end' });
    this.#xStart.textContent = '0';
    this.#plot = this.#svg('svg', { class: 'helios-profile-chart__plot', viewBox: '0 0 280 106', role: 'img' });
    this.#plot.append(this.#axes, ...this.#yLabels, this.#lines, this.#xStart, this.#xName, this.#xEnd);
    this.#caption = this.el('figcaption', { class: 'helios-profile-chart__caption' });
    this.#key = this.el('div', { class: 'helios-profile-chart__key' });
    this.append(this.el('figure', { class: 'helios-profile-chart__figure' }, this.#caption, this.#plot, this.#key));
  }

  connected() {
    const view = this.ownerDocument.defaultView;
    if (typeof view?.ResizeObserver !== 'function') return;
    // The labels can be measured only once the chart is laid out, and again when it changes size.
    this.#observer = new view.ResizeObserver(() => this.#redraw());
    this.#observer.observe(this.#plot);
  }

  disconnected() {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#redraw.cancel();
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings' && this.isConnected) this.requestUpdate();
  }

  /** The left margin of the plot in units of the view box: 8 plus the width of the wider y label. @returns {number} */
  get plotLeft() {
    return this.#left;
  }

  #left = PLOT.gap;

  update() {
    const caption = this.caption || this.t('chart.profile.caption');
    this.#caption.textContent = caption;
    this.#plot.setAttribute('aria-label', caption);
    this.#xName.textContent = this.xLabel || this.t('chart.profile.xLabel');
    this.#drawKey();
    this.#draw();
  }

  #list() {
    return Array.isArray(this.series) ? this.series.filter((entry) => entry && entry.values) : [];
  }

  #draw() {
    if (!this.rendered) return;
    const series = this.#list();
    const { low, high } = rangeOf(series);
    let longest = 0;
    for (const { values } of series) longest = Math.max(longest, values.length);
    const xMax = Number.isFinite(this.xMax) ? this.xMax : Math.max(0, longest - 1);
    const ends = low === high ? [low] : [low, high];
    // The labels are written first, then measured in the chart's own font.
    this.#yLabels.forEach((label, index) => {
      label.textContent = index < ends.length ? formatTick(ends[index]) : '';
      label.style.display = index < ends.length ? '' : 'none';
    });
    let widest = 0;
    for (const label of this.#yLabels) if (label.textContent) widest = Math.max(widest, this.#measure(label));
    const left = PLOT.gap + Math.ceil(widest);
    this.#left = left;
    const x = (index) => left + ((PLOT.right - left) * index) / Math.max(1, xMax);
    const y = (value) => PLOT.bottom - (PLOT.height * (value - low)) / (high - low || 1);
    while (this.#axes.children.length > ends.length) this.#axes.lastElementChild.remove();
    while (this.#axes.children.length < ends.length) {
      this.#axes.append(this.#svg('line', { class: 'helios-profile-chart__axis', 'vector-effect': 'non-scaling-stroke' }));
    }
    ends.forEach((value, index) => {
      const at = y(value).toFixed(2);
      const axis = this.#axes.children[index];
      for (const [name, number] of [['x1', left], ['x2', PLOT.right], ['y1', at], ['y2', at]]) axis.setAttribute(name, String(number));
      this.#yLabels[index].setAttribute('x', String(left - 4));
      this.#yLabels[index].setAttribute('y', (Number(at) + 3).toFixed(2));
    });
    while (this.#lines.children.length > series.length) this.#lines.lastElementChild.remove();
    while (this.#lines.children.length < series.length) {
      this.#lines.append(this.#svg('path', { class: 'helios-profile-chart__line', 'vector-effect': 'non-scaling-stroke' }));
    }
    series.forEach((entry, index) => {
      const path = this.#lines.children[index];
      let d = '';
      let pen = false;
      for (let at = 0; at < entry.values.length; at += 1) {
        const value = Number(entry.values[at]);
        if (!Number.isFinite(value)) {
          pen = false;
          continue;
        }
        d += `${pen ? 'L' : 'M'}${x(at).toFixed(2)} ${y(value).toFixed(2)} `;
        pen = true;
      }
      path.setAttribute('d', d.trim());
      path.setAttribute('data-series', String(entry.id ?? index));
      this.#mark(path, index, entry);
    });
    this.#xStart.setAttribute('x', String(left));
    this.#xEnd.textContent = String(xMax);
  }

  #drawKey() {
    const series = this.#list();
    const key = this.#key;
    while (key.children.length > series.length) key.lastElementChild.remove();
    while (key.children.length < series.length) {
      const sample = this.#svg('svg', { class: 'helios-profile-chart__sample', viewBox: '0 0 13 4', 'aria-hidden': 'true' });
      sample.append(this.#svg('line', { class: 'helios-profile-chart__sample-line', x1: 0, x2: 13, y1: 2, y2: 2, 'vector-effect': 'non-scaling-stroke' }));
      key.append(this.el('span', { class: 'helios-profile-chart__entry' }, sample, this.el('span', { class: 'helios-profile-chart__entry-label' })));
    }
    key.hidden = !series.length;
    series.forEach((entry, index) => {
      const item = key.children[index];
      item.lastElementChild.textContent = String(entry.label ?? '');
      this.#mark(item.firstElementChild.firstElementChild, index, entry);
    });
  }

  // The second series and after are drawn in the second ink, dashed unless they say otherwise.
  #mark(node, index, entry) {
    const dashed = entry.dashed ?? index > 0;
    if (dashed) node.setAttribute('data-dashed', '');
    else node.removeAttribute('data-dashed');
    if (index > 0) node.setAttribute('data-second', '');
    else node.removeAttribute('data-second');
  }

  // A chart that is not laid out measures 0: the resize observer draws it again once it is.
  #measure(label) {
    return label.getComputedTextLength();
  }

  #svg(tag, attributes) {
    const node = this.ownerDocument.createElementNS(SVG_NAMESPACE, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
  }
}
