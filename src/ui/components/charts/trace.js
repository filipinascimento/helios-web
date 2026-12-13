/**
 * The geometry of a trace: where its samples are drawn.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.5.
 */

/** The view box of a trace: it is stretched to the width of its place. */
export const TRACE_BOX = Object.freeze({ width: 120, height: 24 });

/** The least value a logarithmic trace plots. */
const LOG_FLOOR = 1e-6;

const resolve = (bound) => {
  const value = typeof bound === 'function' ? bound() : bound;
  return Number.isFinite(value) ? value : null;
};

const scaled = (value, scale) => (scale === 'log' ? Math.log10(Math.max(LOG_FLOOR, value)) : value);

/**
 * The points of a trace in its view box of 120 by 24: x runs from 1 to 119
 * over the samples (a single sample is at 119), and y is 22 for the least
 * value and 2 for the greatest.
 * @public
 * @param {number[]} samples - Oldest first.
 * @param {object} [options]
 * @param {'linear' | 'log'} [options.scale='linear'] - `log` plots `log10(max(1e-6, value))`.
 * @param {number | (() => number | null) | null} [options.min] - A fixed lower bound. Default: the least sample.
 * @param {number | (() => number | null) | null} [options.max] - A fixed upper bound. Default: the greatest sample.
 * @returns {Array<[number, number]>}
 * @example
 * tracePoints([1, 0.5, 0.25]);   // [[1, 2], [60, 15.33], [119, 22]]
 */
export function tracePoints(samples, { scale = 'linear', min = null, max = null } = {}) {
  const values = samples.filter(Number.isFinite);
  if (!values.length) return [];
  const low = scaled(resolve(min) ?? Math.min(...values), scale);
  const high = scaled(resolve(max) ?? Math.max(...values), scale);
  const span = Math.max(LOG_FLOOR, high - low);
  const last = values.length - 1;
  return values.map((value, index) => {
    const x = last === 0 ? 119 : 1 + (index * 118) / last;
    const position = Math.max(0, Math.min(1, (scaled(value, scale) - low) / span));
    return [Math.round(x * 100) / 100, Math.round((22 - position * 20) * 100) / 100];
  });
}

/**
 * A number with three significant digits, as the reading of a trace shows it.
 * @public
 * @param {number} value
 * @returns {string}
 */
export function formatReading(value) {
  return Number.isFinite(value) ? Number(value.toPrecision(3)).toString() : '';
}
