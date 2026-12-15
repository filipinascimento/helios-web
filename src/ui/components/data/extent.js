/**
 * The extent of a numeric attribute, and the bins of its distribution: what
 * the range of a rule spans and the histogram behind it draws.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1, 9 and 10.2.
 *
 * The values live in the network's memory, which an allocation can move. So
 * the values are read inside `network.withBufferAccess`, the view is never
 * kept after the session, and nothing is copied: what is kept is the least
 * and the greatest value and, when asked, at most sixteen counts.
 */
import { DISTRIBUTION_MAX_BINS, distribution } from '../charts/distribution.js';
import { elementIds } from './elementIds.js';

/** Above this many elements the extent is read in slices, and the range waits for it. */
export const EXTENT_SLICED_ABOVE = 200000;
/** How many elements a slice reads in one buffer session. */
export const EXTENT_SCAN_CHUNK = 256;
/** How long a sliced read works before it gives the page a turn, in milliseconds. */
export const EXTENT_SCAN_BUDGET_MS = 7;

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * @typedef {object} AttributeExtent
 * @property {[number, number]} extent - The least and the greatest finite value of the active elements; `[0, 1]` when there is none.
 * @property {number} count - How many active elements have a finite value.
 * @property {import('../charts/distribution.js').Distribution | null} summary - The distribution of the values, as `distribution` gives it, when the bins were asked for; otherwise `null`.
 */

/**
 * The ends of a range control over an extent: the extent itself, or, when
 * its two ends are equal, an upper end one more, so that the range can
 * still move.
 *
 * @param {[number, number]} extent - The least and the greatest value.
 * @returns {[number, number]}
 */
export function extentLimits(extent) {
  const [low, high] = extent;
  return [low, high === low ? low + 1 : high];
}

function finish(count, min, max, summary) {
  return { extent: count ? [min, max] : [0, 1], count, summary };
}

/**
 * Reads the extent of a scalar numeric attribute of the active elements in
 * one pass (two, with the bins), inside one buffer session. Values that are
 * not finite are left out.
 *
 * @param {object} network - The network.
 * @param {'node' | 'edge'} scope - Whose attribute.
 * @param {string} name - The attribute's name. Its type is numeric and its dimension 1.
 * @param {object} [options]
 * @param {boolean} [options.bins=false] - Also counts the values in the bins of `distribution`.
 * @returns {AttributeExtent}
 */
export function readExtent(network, scope, name, { bins = false } = {}) {
  const getter = `get${capital(scope)}AttributeBuffer`;
  // In the order of the ids, as `scanExtent` reads: the mean is a sum, and it is the same number, to the last digit,
  // whatever the order the network is drawn in.
  const elements = elementIds(network, scope);
  return network.withBufferAccess(() => {
    const view = network[getter](name).view;
    if (bins) {
      // The function opens no session of its own: both passes run in this one.
      const summary = distribution(function* values() {
        for (let id = elements.start; id < elements.end; id += 1) if (elements.has(id)) yield Number(view[id]);
      });
      return finish(summary.count, summary.min, summary.max, summary);
    }
    let min = Infinity;
    let max = -Infinity;
    let count = 0;
    for (let id = elements.start; id < elements.end; id += 1) {
      if (!elements.has(id)) continue;
      const value = Number(view[id]);
      if (!Number.isFinite(value)) continue;
      if (value < min) min = value;
      if (value > max) max = value;
      count += 1;
    }
    return finish(count, min, max, null);
  });
}

/**
 * Reads the extent of a scalar numeric attribute in slices: 256 elements
 * per buffer session, about 7 milliseconds per turn, then a pause of one
 * task. With the bins, a second sliced pass counts them. The result equals
 * that of `readExtent`, and its summary that of `distribution`.
 *
 * @param {object} network - The network.
 * @param {'node' | 'edge'} scope - Whose attribute.
 * @param {string} name - The attribute's name. Its type is numeric and its dimension 1.
 * @param {object} [options]
 * @param {boolean} [options.bins=false] - Also counts the values in the bins of `distribution`.
 * @param {AbortSignal} [options.signal] - Stops the read when it aborts.
 * @param {() => boolean} [options.current] - Asked before each turn; `false` stops the read (a newer read replaced it, or the network is another one).
 * @returns {Promise<AttributeExtent | null>} The extent, or `null` when the read was stopped.
 */
export function scanExtent(network, scope, name, { bins = false, signal = null, current = () => true } = {}) {
  const getter = `get${capital(scope)}AttributeBuffer`;
  // The elements are gone through in the order of their ids: the order the network is drawn in changes between two
  // turns when an element is selected or hovered (elementIds.js).
  const elements = elementIds(network, scope);
  const total = elements.end;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  let counts = null;
  let span = 0;
  let pass = 1;
  let from = elements.start;
  // One slice of ids of a pass: the view is taken, used and let go inside the session.
  const read = (stop) => network.withBufferAccess(() => {
    const view = network[getter](name).view;
    if (pass === 1) {
      for (; from < stop; from += 1) {
        if (!elements.has(from)) continue;
        const value = Number(view[from]);
        if (!Number.isFinite(value)) continue;
        if (value < min) min = value;
        if (value > max) max = value;
        sum += value;
        count += 1;
      }
    } else {
      const size = counts.length;
      for (; from < stop; from += 1) {
        if (!elements.has(from)) continue;
        const value = Number(view[from]);
        if (!Number.isFinite(value)) continue;
        const index = size === 1 ? 0 : Math.floor(((value - min) / span) * size);
        counts[Math.min(size - 1, index)] += 1;
      }
    }
  });
  return new Promise((resolve) => {
    const turn = () => {
      if (signal?.aborted || !current()) {
        resolve(null);
        return;
      }
      const deadline = performance.now() + EXTENT_SCAN_BUDGET_MS;
      do {
        read(Math.min(total, from + EXTENT_SCAN_CHUNK));
        if (from >= total && pass === 1 && bins && count) {
          // The second pass counts the bins, as `distribution` does.
          pass = 2;
          from = elements.start;
          span = max - min;
          counts = new Array(min === max ? 1 : Math.min(DISTRIBUTION_MAX_BINS, Math.ceil(Math.sqrt(count)))).fill(0);
        }
      } while (from < total && performance.now() < deadline);
      if (from < total) {
        setTimeout(turn, 0);
        return;
      }
      const summary = bins ? (count ? { count, min, max, mean: sum / count, bins: counts } : { count: 0, bins: [] }) : null;
      resolve(finish(count, min, max, summary));
    };
    turn();
  });
}
