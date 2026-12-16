/**
 * `HeliosHistogram`: the bins of a distribution as bars.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 10.1 and 10.2.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { histogramBars } from './distribution.js';
import { histogramStyles } from './HeliosHistogram.styles.js';
import { formatNumber, formatTick } from './numbers.js';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/** The geometry of a histogram in its view box of 280 by 68. */
const PLOT = Object.freeze({ left: 7, width: 266, base: 43, height: 40, axis: 44, labels: 61 });

/**
 * The bins of a distribution as vertical bars, with the least and the
 * greatest value under the axis and a tooltip on each bar.
 *
 * It draws a summary made by `distribution(values)`; it holds no value per
 * node. The numbers it shows are also given as text by the stat list beside
 * it (`renderDistribution` puts one there).
 *
 * With `compact` it has no caption and no axis text and fills its container:
 * the plot above an interval control. Its host then sets `aria-hidden` on it.
 *
 * A new `summary` patches the bars in place: a bar is kept for each bin and
 * only its geometry and tooltip change. It fires no event.
 *
 * @public
 * @example
 * const histogram = document.createElement('helios-histogram');
 * histogram.summary = distribution(values);
 * histogram.caption = 'Degree';
 */
export class HeliosHistogram extends HeliosElement {
  static tag = 'helios-histogram';

  static styles = [histogramStyles];

  static properties = {
    /**
     * `{ count, min, max, mean, bins }`, as `distribution` returns it. Assign a
     * new object to redraw. `null` or a `count` of 0 shows "No finite values".
     */
    summary: { type: Object, attribute: false, default: null },
    /** The caption of the figure and the name of the chart. Default: "Node distribution". */
    caption: { type: String, default: '' },
    /** What is counted, in the tooltips of the bars. Default: "nodes". */
    unit: { type: String, default: '' },
    /** No caption and no axis text, and the chart fills its container: the plot above an interval. */
    compact: { type: Boolean, default: false },
    /** The value axis on which the bins were counted. Log needs a positive extent. Heights show probability density per original data unit. */
    scale: { type: String, default: 'linear', values: ['linear', 'log', 'sqrt', 'square', 'symlog'] },
  };

  #figure = null;
  #caption = null;
  #plot = null;
  #bars = null;
  #axis = null;
  #low = null;
  #high = null;
  #empty = null;
  #releaseTooltips = null;

  render() {
    const doc = this.ownerDocument;
    const make = (tag, attributes) => {
      const node = doc.createElementNS(SVG_NAMESPACE, tag);
      for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
      return node;
    };
    this.#bars = make('g', { class: 'helios-histogram__bars' });
    this.#axis = make('line', { class: 'helios-histogram__axis', x1: 6, x2: 274, y1: PLOT.axis, y2: PLOT.axis, 'vector-effect': 'non-scaling-stroke' });
    this.#low = make('text', { class: 'helios-histogram__label', y: PLOT.labels });
    this.#high = make('text', { class: 'helios-histogram__label', x: 274, y: PLOT.labels, 'text-anchor': 'end' });
    this.#plot = make('svg', { class: 'helios-histogram__plot', viewBox: '0 0 280 68', role: 'img' });
    this.#plot.append(this.#bars, this.#axis, this.#low, this.#high);
    this.#caption = this.el('figcaption', { class: 'helios-histogram__caption' });
    this.#figure = this.el('figure', { class: 'helios-histogram__figure' }, this.#caption, this.#plot);
    this.#empty = this.el('p', { class: 'helios-histogram__empty', hidden: true });
    this.append(this.#figure, this.#empty);
  }

  connected() {
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
  }

  disconnected() {
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (!this.isConnected) return;
    if (key === 'tooltips') {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    }
    if (key === 'strings') this.requestUpdate();
  }

  /** The bar elements, one per bin, in order. A copy of the list. @returns {SVGRectElement[]} */
  get bars() {
    return this.#bars ? [...this.#bars.children] : [];
  }

  update() {
    const caption = this.caption || this.t('chart.histogram.caption');
    this.#caption.textContent = caption;
    this.#caption.hidden = this.compact;
    this.#plot.setAttribute('aria-label', caption);
    // Compact plots use the entire shared axis. No caption or label gutters.
    this.#plot.setAttribute('viewBox', this.compact ? '7 2 266 41' : '0 0 280 68');
    this.#axis.style.display = this.compact ? 'none' : '';
    if (this.compact) this.#plot.setAttribute('preserveAspectRatio', 'none');
    else this.#plot.removeAttribute('preserveAspectRatio');
    const summary = this.summary;
    const bins = Array.isArray(summary?.bins) ? summary.bins : [];
    const empty = !(summary?.count > 0) || !bins.length;
    this.#figure.hidden = empty;
    this.#empty.hidden = !empty || this.compact;
    this.#empty.textContent = this.t('chart.empty');
    if (empty) {
      this.#resize(0);
      return;
    }
    this.#drawBars(summary, bins);
    const { min, max } = summary;
    const equal = min === max;
    this.#low.textContent = formatTick(min);
    this.#low.setAttribute('x', equal ? '140' : '6');
    this.#low.setAttribute('text-anchor', equal ? 'middle' : 'start');
    this.#high.textContent = equal ? '' : formatTick(max);
    this.#low.style.display = this.compact ? 'none' : '';
    this.#high.style.display = this.compact || equal ? 'none' : '';
  }

  #drawBars(summary, bins) {
    const geometry = histogramBars(summary, this.scale);
    const gap = this.compact ? Math.min(2, PLOT.width / bins.length / 5) : 2;
    const width = PLOT.width / bins.length;
    let peak = 0;
    for (const { density } of geometry) if (density > peak) peak = density;
    const unit = this.unit || this.t('chart.histogram.unit');
    this.#resize(bins.length);
    const bars = this.#bars.children;
    bins.forEach((n, index) => {
      const bar = bars[index];
      const { from, to, density } = geometry[index];
      const height = peak > 0 ? PLOT.height * (density / peak) : 0;
      const left = this.compact && index > 0 ? gap / 2 : 0;
      const right = this.compact ? (index === bins.length - 1 ? 0 : gap / 2) : gap;
      bar.setAttribute('x', String(PLOT.left + index * width + left));
      bar.setAttribute('y', String(PLOT.base - height));
      bar.setAttribute('width', String(Math.max(1, width - left - right)));
      bar.setAttribute('height', String(height));
      bar.setAttribute('data-helios-tooltip', from === to
        ? this.t('chart.histogram.binSingle', { value: formatNumber(from), count: n, unit })
        : this.t('chart.histogram.bin', { from: formatNumber(from), to: formatNumber(to), count: n, unit }));
    });
  }

  // Keeps one bar per bin: bars are added or removed at the end, never rebuilt.
  #resize(count) {
    const bars = this.#bars;
    while (bars.children.length > count) bars.lastElementChild.remove();
    while (bars.children.length < count) {
      const bar = this.ownerDocument.createElementNS(SVG_NAMESPACE, 'rect');
      bar.setAttribute('class', 'helios-histogram__bar');
      bar.setAttribute('data-helios-tooltip-kind', 'hint');
      bars.append(bar);
    }
  }
}
