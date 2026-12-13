/**
 * The summary a histogram draws: the bins of a set of numbers.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.2.
 */

/** The most bins a distribution has. */
export const DISTRIBUTION_MAX_BINS = 16;

/**
 * @typedef {object} Distribution
 * @property {number} count - How many finite values there were.
 * @property {number} [min] - The least finite value. Absent when `count` is 0.
 * @property {number} [max] - The greatest finite value. Absent when `count` is 0.
 * @property {number} [mean] - The mean of the finite values. Absent when `count` is 0.
 * @property {number[]} bins - How many values fell in each bin, from the least to the greatest. Empty when `count` is 0.
 */

// One pass over the values: a function is called for each pass, an iterable is iterated again.
function pass(values) {
  const iterable = typeof values === 'function' ? values() : values;
  if (iterable == null || typeof iterable[Symbol.iterator] !== 'function') {
    throw new TypeError('distribution(values): values must be an iterable of numbers, or a function that returns one.');
  }
  const iterator = iterable[Symbol.iterator]();
  // A generator object or another iterator iterates once: a second pass over it would see nothing.
  if (typeof values !== 'function' && iterator === iterable) {
    throw new TypeError('distribution(values): an iterator can be read only once; pass the generator function, or an object whose [Symbol.iterator] is one.');
  }
  return { [Symbol.iterator]: () => iterator };
}

/**
 * The distribution of a set of numbers, in at most 16 bins of equal width.
 *
 * Values that are not finite are skipped. The number of bins is 1 when all
 * values are equal, else `min(16, ceil(sqrt(count)))`. A value goes to bin
 * `floor((value - min) / (max - min) × bins)`, and the greatest value to the
 * last bin.
 *
 * The values are read in two passes (the extent, then the bins) and are never
 * copied: a caller that reads the values inside `network.withBufferAccess`
 * passes a function that opens the session and yields them, once for each
 * pass.
 *
 * @public
 * @param {Iterable<number> | (() => Iterable<number>)} values - An iterable that can be iterated twice (an array, a typed array, an object whose `[Symbol.iterator]` is a generator function), or a function that returns a fresh iterable each time it is called (a generator function). A generator object, which iterates once, is refused.
 * @returns {Distribution} `{ count, min, max, mean, bins }`, or `{ count: 0, bins: [] }` when there is no finite value. A plain object, which can be stored with a result and drawn again.
 * @throws {TypeError} When `values` is neither an iterable nor a function, or is an iterator that cannot be read twice.
 * @example
 * distribution([1, 2, 2, 3]);   // { count: 4, min: 1, max: 3, mean: 2, bins: [1, 3] }
 * distribution(function* () {
 *   // read the attribute inside a session, and yield each value
 * });
 */
export function distribution(values) {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  for (const value of pass(values)) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
    count += 1;
  }
  if (!count) return { count: 0, bins: [] };
  const size = min === max ? 1 : Math.min(DISTRIBUTION_MAX_BINS, Math.ceil(Math.sqrt(count)));
  const bins = new Array(size).fill(0);
  const span = max - min;
  for (const value of pass(values)) {
    if (!Number.isFinite(value)) continue;
    const index = min === max ? 0 : Math.floor(((value - min) / span) * size);
    bins[Math.min(size - 1, index)] += 1;
  }
  return { count, min, max, mean: sum / count, bins };
}
