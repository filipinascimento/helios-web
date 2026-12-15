/**
 * How many elements have each category of a Category or MultiCategory
 * attribute: the counts at the end of the rows of a rule's Categories list.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, sections 1 and 9.
 *
 * The values live in the network's memory, which an allocation can move. So
 * the values are read inside `network.withBufferAccess`, in slices of 256
 * elements with about 7 milliseconds of work per turn; the views are never
 * kept after a session, and nothing is copied: what is kept is one count per
 * category id.
 */
import { elementIds } from './elementIds.js';
import { EXTENT_SCAN_BUDGET_MS, EXTENT_SCAN_CHUNK } from './extent.js';

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Counts, in slices, how many active elements of a scope have each category
 * of an attribute. For a Category attribute an element has the category of
 * its stored id; for a MultiCategory attribute it has every category among
 * its entries, counted once per element.
 *
 * @param {object} network - The network.
 * @param {'node' | 'edge'} scope - Whose attribute.
 * @param {{ name: string, type: string }} attribute - The attribute, as `describeAttribute` gives it: type `'Category'` or `'MultiCategory'`.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] - Stops the count when it aborts.
 * @param {() => boolean} [options.current] - Asked before each turn; `false` stops the count (a newer one replaced it, the list cannot be seen, or the network is another one).
 * @returns {Promise<Map<number, number> | null>} Category id to the number of elements that have it, or `null` when the count was stopped.
 */
export function scanCategoryCounts(network, scope, attribute, { signal = null, current = () => true } = {}) {
  const api = capital(scope);
  const multi = attribute.type === 'MultiCategory';
  const name = attribute.name;
  // The elements are gone through in the order of their ids: the order the network is drawn in changes between two
  // turns when an element is selected or hovered (elementIds.js).
  const elements = elementIds(network, scope);
  const total = elements.end;
  const counts = new Map();
  const add = (id) => counts.set(id, (counts.get(id) ?? 0) + 1);
  let from = elements.start;
  // One slice of ids: the views are taken, used and let go inside the session.
  const read = (stop) => network.withBufferAccess(() => {
    if (multi) {
      const { offsets, ids: entries } = network[`get${api}MultiCategoryBuffers`](name);
      for (; from < stop; from += 1) {
        if (!elements.has(from)) continue;
        const start = offsets[from];
        const last = offsets[from + 1];
        for (let index = start; index < last; index += 1) {
          const id = entries[index];
          // An id listed twice for one element is counted once.
          let seen = false;
          for (let before = start; before < index && !seen; before += 1) seen = entries[before] === id;
          if (!seen) add(id);
        }
      }
    } else {
      const { view } = network[`get${api}AttributeBuffer`](name);
      for (; from < stop; from += 1) {
        if (!elements.has(from)) continue;
        const id = Number(view[from]);
        if (Number.isFinite(id)) add(id);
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
      while (from < total && performance.now() < deadline) read(Math.min(total, from + EXTENT_SCAN_CHUNK));
      if (from < total) {
        setTimeout(turn, 0);
        return;
      }
      resolve(counts);
    };
    turn();
  });
}

/**
 * The count of each label, in the order of `labels`: the sum of the counts of
 * the ids that have that label.
 *
 * @param {Map<number, string>} labelsById - Category id to label, from `categoryLabels`.
 * @param {Map<number, number>} countsById - Category id to count, from `scanCategoryCounts`.
 * @param {string[]} labels - The labels in the order the list shows them.
 * @returns {number[]} One count per label.
 */
export function countsByLabel(labelsById, countsById, labels) {
  const byLabel = new Map();
  for (const [id, label] of labelsById) byLabel.set(label, (byLabel.get(label) ?? 0) + (countsById.get(id) ?? 0));
  return labels.map((label) => byLabel.get(label) ?? 0);
}
